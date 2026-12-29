import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { claudeCodeDesktopErstellen } from "../src/server/claude-code-desktop";
import { lokaleUmschriftErstellen } from "../src/server/umschrift-lokal";
import { umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 446: Die Adresse eines Endpunkts steht als Route am Server und als Text in `src/web`. Die übrigen Tests rufen den
// Server direkt auf und merken nicht, wenn die Oberfläche eine Adresse nennt, die es am Server nicht gibt.

let u: Umgebung;
beforeAll(async () => {
  // Mit den Wegen der Desktop-App (Tickets 618 und 662). Der Ordner fehlt, der Test ruft sie nicht auf.
  u = await umgebungErstellen([], undefined, {
    claudeCodeDesktop: claudeCodeDesktopErstellen({ ordner: "/gibt-es-nicht", kandidaten: () => [] }),
    lokaleUmschrift: lokaleUmschriftErstellen({ ordner: "/gibt-es-nicht" }),
  });
});
afterAll(async () => {
  await u.schliessen();
});

const WEB = new URL("../src/web/", import.meta.url);
/** Ein Teil der Adresse, der erst beim Aufruf feststeht: `:id` am Server, `${…}` im Browser. */
const OFFEN = ":";

/**
 * Die Adresse ab `anfang` im Quelltext, bis ihr Anführungszeichen schliesst. Jeder Platzhalter `${…}` wird zu `OFFEN`,
 * auch wenn in ihm Klammern oder Anführungszeichen stehen.
 */
function adresseLesen(quelle: string, anfang: number): string {
  const zeichen = quelle[anfang - 1];
  let adresse = "";
  for (let i = anfang; i < quelle.length && quelle[i] !== zeichen; i++) {
    if (zeichen === "`" && quelle.startsWith("${", i)) {
      let tiefe = 1;
      for (i += 2; tiefe > 0 && i < quelle.length; i++) tiefe += quelle[i] === "{" ? 1 : quelle[i] === "}" ? -1 : 0;
      i--;
      adresse += OFFEN;
    } else adresse += quelle.charAt(i);
  }
  return adresse;
}

/** Die Adressen in `src/web`, die mit `/api/` beginnen, als Teile zwischen den Schrägstrichen. Ohne Anfrageteil. */
function adressenImBrowser(): { datei: string; adresse: string; teile: string[] }[] {
  const dateien = readdirSync(WEB, { recursive: true, encoding: "utf8" }).filter((d) => /\.tsx?$/.test(d));
  return dateien.flatMap((datei) => {
    const quelle = readFileSync(new URL(datei, WEB), "utf8");
    return [...quelle.matchAll(/["`](?=\/api\/)/g)].map((treffer) => {
      const adresse = adresseLesen(quelle, treffer.index + 1);
      const teile = adresse
        .replace(/\?.*$/, "")
        .split("/")
        .slice(1)
        // Endet die Adresse mit einem Schrägstrich, hängt der Code den letzten Teil an. Ein Platzhalter hinter Text hängt
        // einen Anfrageteil an, etwa `umzug${suche}`.
        .map((teil) => (teil === "" || teil === OFFEN ? OFFEN : teil.split(OFFEN)[0] ?? ""));
      return { datei, adresse, teile };
    });
  });
}

/** Ein fester Teil im Browser braucht denselben festen Teil am Server: `/ordner/reihenfolgen` passt nicht auf `/ordner/:id`. */
function passt(browser: string[], server: string[]): boolean {
  return browser.length === server.length && browser.every((teil, i) => teil === OFFEN || teil === server[i]);
}

test("jede Adresse in src/web hat eine Route am Server", () => {
  const routen = u.app.routes
    .filter((r) => !r.path.includes("*"))
    .map((r) => r.path.split("/").filter(Boolean).map((teil) => (teil.startsWith(":") ? OFFEN : teil)));
  const adressen = adressenImBrowser();
  // Die Anmeldung bedient Better Auth unter einer Route mit Stern.
  const ohneRoute = adressen.filter((a) => !a.adresse.startsWith("/api/auth/") && !routen.some((r) => passt(a.teile, r)));

  expect(adressen.length).toBeGreaterThan(150);
  expect(ohneRoute.map((a) => `${a.datei}: ${a.adresse}`)).toEqual([]);
});
