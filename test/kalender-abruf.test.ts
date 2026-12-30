import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { adresseOeffentlich, kalenderAbrufen, KalenderAbrufFehler, type AbrufOptionen } from "../src/server/kalender-abruf";
import { webAbrufen } from "../src/server/webseite";

// Ticket 393: Der Server ruft den iCal-Link der Person ab. Er darf dabei nur öffentliche Adressen erreichen, nie das
// interne Netz (Schutz vor SSRF, Server-Side Request Forgery).

describe("öffentliche Adresse", () => {
  test.each([
    "127.0.0.1",
    "127.8.9.10",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "64:ff9b::a00:1",
    "2002:a00:1::1",
    "ff02::1",
  ])("%s ist intern", (ip) => {
    expect(adresseOeffentlich(ip)).toBe(false);
  });

  test.each(["8.8.8.8", "142.250.185.78", "172.32.0.1", "2a00:1450:4001:82a::200e", "2606:4700::6810:84e5"])("%s ist öffentlich", (ip) => {
    expect(adresseOeffentlich(ip)).toBe(true);
  });

  test("Text, der keine IP-Adresse ist, gilt nicht als öffentlich", () => {
    expect(adresseOeffentlich("localhost")).toBe(false);
  });
});

// Der echte Abruf über HTTPS gegen einen Server auf diesem Rechner. Ein eigener DNS-Ersatz (`lookup`) löst die
// Testnamen auf 127.0.0.x auf, `erlaubt` gibt vor, welche davon als öffentlich gelten.
describe("Abruf eines iCal-Links", () => {
  let ordner: string;
  let schluessel: string;
  let zertifikat: string;
  let server: Server;
  let port: number;
  const aufrufe: string[] = [];
  /** Antwort je Pfad. Ohne Eintrag antwortet der Server mit einem kleinen Kalender. */
  const antworten = new Map<string, (req: IncomingMessage, res: ServerResponse) => void>();

  beforeAll(async () => {
    ordner = mkdtempSync(join(tmpdir(), "turned-kalender-tls-"));
    // Ein selbst signiertes Zertifikat für die Testnamen, nur für diesen Lauf.
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=kalender.test",
      "-addext", "subjectAltName=DNS:kalender.test,DNS:intern.test,IP:127.0.0.1",
      "-keyout", join(ordner, "k"), "-out", join(ordner, "z"),
    ], { stdio: "ignore" });
    schluessel = readFileSync(join(ordner, "k"), "utf8");
    zertifikat = readFileSync(join(ordner, "z"), "utf8");
    server = createServer({ key: schluessel, cert: zertifikat }, (req, res) => {
      aufrufe.push(`${req.headers.host ?? ""}${req.url ?? ""}`);
      const antwort = antworten.get(req.url ?? "");
      if (antwort) {
        antwort(req, res);
        return;
      }
      res.writeHead(200, { "content-type": "text/calendar" });
      res.end("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");
    });
    await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((fertig) => server.close(fertig));
    rmSync(ordner, { recursive: true, force: true });
  });

  const NAMEN: Record<string, string> = { "kalender.test": "127.0.0.1", "intern.test": "127.0.0.2" };
  const lookup: AbrufOptionen["lookup"] = (name, _optionen, fertig) => {
    const ip = NAMEN[name];
    if (ip) fertig(null, [{ address: ip, family: 4 }]);
    else fertig(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }), []);
  };
  /** Nur kalender.test (127.0.0.1) gilt als öffentlich. */
  const optionen = (mehr: Partial<AbrufOptionen> = {}): AbrufOptionen => ({
    lookup,
    ca: zertifikat,
    erlaubt: (ip) => ip === "127.0.0.1",
    ...mehr,
  });
  const link = (pfad: string, schema = "https", host = "kalender.test") => `${schema}://${host}:${String(port)}${pfad}`;

  async function grundVon(versuch: Promise<unknown>): Promise<string> {
    try {
      await versuch;
    } catch (f) {
      if (f instanceof KalenderAbrufFehler) return f.grund;
      throw f;
    }
    return "kein Fehler";
  }

  test("liest einen Link mit https und einen mit webcal, webcal über https", async () => {
    antworten.set("/a.ics", (_req, res) => {
      res.writeHead(200, { "content-type": "text/calendar" });
      res.end("BEGIN:VCALENDAR\r\nX-WR-CALNAME:Uni\r\nEND:VCALENDAR\r\n");
    });

    expect(await kalenderAbrufen(link("/a.ics"), optionen())).toContain("X-WR-CALNAME:Uni");
    expect(await kalenderAbrufen(link("/a.ics", "webcal"), optionen())).toContain("X-WR-CALNAME:Uni");
  });

  test.each(["http", "ftp", "file", "javascript"])("ein Link mit %s ist ungültig und wird nicht abgerufen", async (schema) => {
    const vorher = aufrufe.length;

    expect(await grundVon(kalenderAbrufen(link("/x.ics", schema), optionen()))).toBe("ungueltig");
    expect(aufrufe.length).toBe(vorher);
  });

  test("Text ohne Link und ein Link mit Benutzername und Passwort sind ungültig", async () => {
    expect(await grundVon(kalenderAbrufen("mein kalender", optionen()))).toBe("ungueltig");
    expect(await grundVon(kalenderAbrufen(`https://ich:geheim@kalender.test:${String(port)}/x.ics`, optionen()))).toBe("ungueltig");
  });

  test("ein Name, der auf eine interne Adresse zeigt, wird nicht abgerufen", async () => {
    const vorher = aufrufe.length;

    expect(await grundVon(kalenderAbrufen(link("/x.ics", "https", "intern.test"), optionen()))).toBe("intern");
    expect(aufrufe.length).toBe(vorher);
  });

  test("ohne Vorgabe gilt Loopback als intern, auch als IP-Adresse im Link", async () => {
    const vorher = aufrufe.length;

    expect(await grundVon(kalenderAbrufen(link("/x.ics"), { lookup, ca: zertifikat }))).toBe("intern");
    expect(await grundVon(kalenderAbrufen(link("/x.ics", "https", "127.0.0.1"), { lookup, ca: zertifikat }))).toBe("intern");
    expect(await grundVon(kalenderAbrufen(link("/x.ics", "https", "[::1]"), { lookup, ca: zertifikat }))).toBe("intern");
    expect(aufrufe.length).toBe(vorher);
  });

  test("eine Weiterleitung ins interne Netz wird nicht verfolgt", async () => {
    antworten.set("/weiter-intern", (_req, res) => {
      res.writeHead(302, { location: link("/ziel.ics", "https", "intern.test") });
      res.end();
    });

    expect(await grundVon(kalenderAbrufen(link("/weiter-intern"), optionen()))).toBe("intern");
    // Ticket 708: Seiten aus dem Web gehen durch denselben Abruf.
    expect(await grundVon(webAbrufen(link("/weiter-intern"), optionen()))).toBe("intern");
    expect(aufrufe.filter((a) => a.startsWith("intern.test"))).toEqual([]);
  });

  test("eine Weiterleitung auf http wird nicht verfolgt, eine auf https schon", async () => {
    antworten.set("/weiter-http", (_req, res) => {
      res.writeHead(301, { location: link("/a.ics", "http") });
      res.end();
    });
    antworten.set("/weiter-https", (_req, res) => {
      res.writeHead(307, { location: "/a.ics" });
      res.end();
    });

    expect(await grundVon(kalenderAbrufen(link("/weiter-http"), optionen()))).toBe("ungueltig");
    expect(await kalenderAbrufen(link("/weiter-https"), optionen())).toContain("X-WR-CALNAME:Uni");
  });

  test("mehr als die Höchstgrösse bricht ab, mit und ohne angekündigte Länge", async () => {
    antworten.set("/gross-angekuendigt", (_req, res) => {
      res.writeHead(200, { "content-length": "5000" });
      res.end("x".repeat(5000));
    });
    antworten.set("/gross-stueckweise", (_req, res) => {
      res.writeHead(200);
      for (let i = 0; i < 50; i++) res.write("x".repeat(100));
      res.end();
    });

    expect(await grundVon(kalenderAbrufen(link("/gross-angekuendigt"), optionen({ hoechstBytes: 1000 })))).toBe("zu_gross");
    expect(await grundVon(kalenderAbrufen(link("/gross-stueckweise"), optionen({ hoechstBytes: 1000 })))).toBe("zu_gross");
  });

  test("ein Server, der nicht fertig wird, bricht am Zeitlimit ab", async () => {
    antworten.set("/langsam", (_req, res) => {
      res.writeHead(200);
      res.write("BEGIN:VCALENDAR\r\n");
    });
    const anfang = Date.now();

    expect(await grundVon(kalenderAbrufen(link("/langsam"), optionen({ zeitlimitMs: 300 })))).toBe("zeitlimit");
    expect(Date.now() - anfang).toBeLessThan(3000);
  });

  test("eine Antwort ausser 200 und ein unbekannter Name sind nicht erreichbar", async () => {
    antworten.set("/fehlt", (_req, res) => {
      res.writeHead(404);
      res.end();
    });

    expect(await grundVon(kalenderAbrufen(link("/fehlt"), optionen()))).toBe("nicht_erreichbar");
    expect(await grundVon(kalenderAbrufen(link("/x.ics", "https", "gibtsnicht.test"), optionen()))).toBe("nicht_erreichbar");
  });
});
