// Misst Recall@5 der Suche am Testsatz work/testsatz-suche.md (Ticket 30): einmal nur nach Wortlaut (BM25 und
// Teilwörter), einmal mit Embeddings ohne Reranker, einmal mit Embeddings und Reranker. Kein Vergleich von Modellen.
// Aufruf im Ordner mit .env: npm run suche:messen
// Braucht COHERE_API_KEY in .env und schickt den Text der vier PDFs des Testsatzes an Cohere, Kosten einmal das
// Einbetten von rund 224 Seiten und je Frage zwei Suchen. Kein Sprachmodell: Bildbeschreibungen fehlen, also sind Fragen
// der Art B ohne sie gemessen. Die Datenbank ist ein frischer Postgres, der danach verschwindet.
// Ordner der PDFs: TURNED_WORKSPACE, Standard /workspace, darunter die Orte aus der Tabelle "Material" des Testsatzes.
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { appErstellen } from "../src/server/app";
import { authErstellen } from "../src/server/auth";
import { cohereErstellen, EMBEDDING_MODELL, RERANK_MODELL, type Bedeutung } from "../src/server/bedeutung";
import { alsPerson, datenbankVerbinden } from "../src/server/db/client";
import { migrieren } from "../src/server/db/migrieren";
import { rollenFreischalten } from "../src/server/db/rollen";
import { ablageImOrdner } from "../src/server/dokumente/ablage";
import { einleserErstellen } from "../src/server/dokumente/einleser";
import { warteschlangeSofort } from "../src/server/dokumente/warteschlange";
import { entscheiderFest } from "../src/server/entscheider";
import { gatewayErstellen, kostenlimitAusDatenbank, verbrauchInDatenbank } from "../src/server/gateway";
import { katalogAus, kopieLesen } from "../src/server/gateway/katalog";
import { cohereSchluessel, umgebungLaden } from "../src/server/konfiguration";
import { kontoAnlegen } from "../src/server/konto";
import { suchen } from "../src/server/suche";
import { postgresStarten } from "./db/embedded";
import { cookieAus } from "./http";
import { testordnerAnlegen } from "./testablage";

const schluessel = cohereSchluessel(umgebungLaden());
if (schluessel === null) {
  console.error(
    "COHERE_API_KEY fehlt. Trag den Schlüssel von Cohere in .env ein und starte im Ordner mit .env: npm run suche:messen",
  );
  process.exit(1);
}

const WURZEL = process.env.TURNED_WORKSPACE ?? "/workspace";
const TESTSATZ = join(WURZEL, "turned/prototyp/turned-v1/work/testsatz-suche.md");
const URSPRUNG = "http://localhost:3000";

/** Eine Frage des Testsatzes. `seiten` leer bei Art N. */
interface Frage {
  nr: number;
  frage: string;
  arten: string[];
  seiten: { kurz: string; seite: number }[];
}

/** Liest Material und Fragen aus den Tabellen des Testsatzes. */
function testsatzLesen(text: string): { material: { kurz: string; pfad: string }[]; fragen: Frage[] } {
  const zellen = (zeile: string) => zeile.split("|").slice(1, -1).map((z) => z.trim());
  const material: { kurz: string; pfad: string }[] = [];
  const fragen: Frage[] = [];
  for (const zeile of text.split("\n")) {
    const z = zellen(zeile);
    if (z.length === 4 && /^[A-Z]\d?$/.test(z[0] ?? "") && z[3]?.startsWith("`")) {
      material.push({ kurz: z[0] ?? "", pfad: join(WURZEL, z[3].replaceAll("`", ""), z[1] ?? "") });
    } else if (z.length === 6 && /^\d+$/.test(z[0] ?? "")) {
      const seiten = [...(z[3] ?? "").matchAll(/([A-Z]\d?) (\d+)/g)].map((m) => ({ kurz: m[1] ?? "", seite: Number(m[2]) }));
      fragen.push({ nr: Number(z[0]), frage: z[1] ?? "", arten: (z[2] ?? "").split(",").map((a) => a.trim()), seiten });
    }
  }
  return { material, fragen };
}

const { material, fragen } = testsatzLesen(readFileSync(TESTSATZ, "utf8"));
const gemessen = fragen.filter((f) => !f.arten.includes("N") && f.seiten.length > 0);
console.log(`Testsatz: ${String(material.length)} PDFs, ${String(gemessen.length)} Fragen ohne N.`);

const verzeichnis = testordnerAnlegen("turned-messen-pg-");
const ablageOrdner = testordnerAnlegen("turned-messen-ablage-");
const pg = await postgresStarten({ verzeichnis, persistent: false });
try {
  await migrieren(pg.url);
  const verbindungen = await rollenFreischalten(pg.url, randomBytes(32).toString("hex"));
  const db = datenbankVerbinden(verbindungen.app);
  const anmeldung = authErstellen(verbindungen.auth, {
    secret: randomBytes(32).toString("hex"),
    baseURL: URSPRUNG,
    vertrauteUrspruenge: [],
  });
  // Kein Sprachmodell: Das Kostenlimit 0 hält die Bildbeschreibung vor dem ersten Aufruf an.
  const kostenlimit = kostenlimitAusDatenbank(db, { startwert: 0, zeitzone: "Europe/Zurich" });
  const gateway = gatewayErstellen({
    anbieter: "anthropic",
    modell: "claude-opus-5-5",
    schluessel: "kein-aufruf",
    fetch: () => Promise.reject(new Error("Das Messskript ruft kein Sprachmodell")),
    katalog: katalogAus(kopieLesen()),
    protokoll: verbrauchInDatenbank(db),
    kostenlimit,
  });
  const bedeutung: Bedeutung = cohereErstellen({ schluessel });
  const ablage = ablageImOrdner(ablageOrdner);
  const warteschlange = warteschlangeSofort(einleserErstellen({ db, ablage, guenstig: gateway, bedeutung }));
  const app = appErstellen({
    db,
    auth: anmeldung.auth,
    gateway,
    wochenkosten: kostenlimit.woche,
    dokumente: { ablage, warteschlange },
    entscheider: entscheiderFest({
      weiterleitung: "antwort",
      eigenerVersuch: true,
      diagrammArt: null,
      lernhandlung: "proaktiv",
      art: "antwort_mit_begruendung",
      konfidenz: null,
    }),
    fundstellen: null,
    bedeutung,
  });
  const anfrage = async (pfad: string, body: unknown, cookie?: string) => {
    const headers = new Headers({ origin: URSPRUNG });
    if (!(body instanceof FormData)) headers.set("content-type", "application/json");
    if (cookie) headers.set("cookie", cookie);
    return app.request(`${URSPRUNG}${pfad}`, {
      method: "POST",
      headers,
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  };

  const passwort = `start-${randomUUID()}`;
  const { personId } = await kontoAnlegen(anmeldung.auth, { benutzername: "messung", startpasswort: passwort });
  const cookie = cookieAus(await anfrage("/api/auth/sign-in/username", { username: "messung", password: passwort }));
  await anfrage(
    "/api/erster-login",
    { neuesPasswort: randomUUID(), sprache: "de", zustimmungen: { nutzungsbedingungen: true, datenschutz: true } },
    cookie,
  );
  const thema = z.object({ id: z.uuid() }).parse(await (await anfrage("/api/themen", { name: "ORL" }, cookie)).json());

  const kurzVon = new Map<string, string>();
  for (const m of material) {
    const formular = new FormData();
    formular.set("datei", new File([new Uint8Array(readFileSync(m.pfad))], m.pfad.split("/").at(-1) ?? "x.pdf"));
    formular.set("nichtVertraulich", "true");
    const antwort = await anfrage(`/api/themen/${thema.id}/dokumente`, formular, cookie);
    if (antwort.status !== 201) throw new Error(`Upload von ${m.pfad} gab ${String(antwort.status)}`);
    kurzVon.set(z.object({ id: z.uuid() }).parse(await antwort.json()).id, m.kurz);
    console.log(`Eingelesen und eingebettet: ${m.kurz}`);
  }

  // Wie die Suche ohne Reranker: dieselbe Bedeutung, nur ordnet sie nicht neu.
  const ohneReranker: Bedeutung = { ...bedeutung, neuOrdnen: (_a, texte) => Promise.resolve(texte.map((_, i) => i)) };
  const varianten = [
    { name: "Wortlaut (BM25 und Teilwörter)", bedeutung: null },
    { name: "mit Embeddings, ohne Reranker", bedeutung: ohneReranker },
    { name: "mit Embeddings und Reranker", bedeutung },
  ] as const;

  const treffer: Record<string, Map<number, boolean>> = {};
  for (const v of varianten) {
    const je = new Map<number, boolean>();
    for (const f of gemessen) {
      const erste = await alsPerson(db, personId, (tx) => suchen(tx, f.frage, {}, v.bedeutung && { bedeutung: v.bedeutung, wer: { personId, sessionId: null } }));
      const gefunden = erste
        .slice(0, 5)
        .some((t) => f.seiten.some((s) => s.kurz === kurzVon.get(t.dokumentId) && s.seite === t.seite));
      je.set(f.nr, gefunden);
    }
    treffer[v.name] = je;
  }

  const anteil = (name: string, auswahl: Frage[]) => {
    const n = auswahl.filter((f) => treffer[name]?.get(f.nr)).length;
    return `${String(n)}/${String(auswahl.length)} (${String(Math.round((100 * n) / auswahl.length))} %)`;
  };
  const arten = [...new Set(gemessen.flatMap((f) => f.arten))].sort();
  console.log(`\nRecall@5, ${EMBEDDING_MODELL} und ${RERANK_MODELL}, ${new Date().toISOString().slice(0, 10)}`);
  console.log(`| Art | ${varianten.map((v) => v.name).join(" | ")} |`);
  console.log(`|---|${varianten.map(() => "---").join("|")}|`);
  console.log(`| alle | ${varianten.map((v) => anteil(v.name, gemessen)).join(" | ")} |`);
  for (const a of arten) {
    const auswahl = gemessen.filter((f) => f.arten.includes(a));
    console.log(`| ${a} | ${varianten.map((v) => anteil(v.name, auswahl)).join(" | ")} |`);
  }
  const verfehlt = gemessen.filter((f) => !treffer[varianten[2].name]?.get(f.nr)).map((f) => f.nr);
  console.log(`\nMit Embeddings und Reranker nicht unter den ersten fünf: Fragen ${verfehlt.join(", ") || "keine"}`);
  await Promise.all([db.schliessen(), anmeldung.schliessen()]);
} finally {
  await pg.stoppen();
  rmSync(verzeichnis, { recursive: true, force: true });
  rmSync(ablageOrdner, { recursive: true, force: true });
}
