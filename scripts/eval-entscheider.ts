import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { antwortBewerten } from "../src/server/bewertung";
import { entscheiderMitLehrmodell } from "../src/server/entscheider";
import { gatewayErstellen, type Kostenlimit, type Verbrauchsprotokoll } from "../src/server/gateway";
import { katalogAus, katalogHolen, kopieLesen } from "../src/server/gateway/katalog";
import { turnyZugang } from "../src/server/konfiguration";
import { weiterleitungSchema, lernhandlungArtSchema, urteilSchema } from "../src/shared/schemas";

// Eval des Entscheiders, Ticket 20. Siehe 06-offene-punkte.md, "Einstellen des Entscheiders": Das Sprachmodell
// entscheidet an der Sammlung mit vermerkter Klasse, der Code zählt. Eine Messung der Klasse M mit echten Aufrufen,
// darum kein Teil von `npm run pruefen`. Läuft nach jeder Änderung einer Beschreibung.
//
//   npm run eval:entscheider -- [sammlung.json] [--laeufe 3]
//
// Modell und Schlüssel aus der Umgebung und `.env`: TURNY_*. Gesetzte Umgebungsvariablen gehen `.env` vor. Ohne
// Datenbank, ohne Person, ohne Kostenlimit.

const sammlungSchema = z.object({
  einordnung: z.array(
    z.object({
      herkunft: z.string(),
      frage: z.string(),
      text: z.string(),
      erwartet: z.object({ weiterleitung: weiterleitungSchema, versuch: z.enum(["ja", "nein"]), art: lernhandlungArtSchema }),
    }),
  ),
  fortschritt: z.array(
    z.object({
      herkunft: z.string(),
      frage: z.string(),
      offen: z.array(z.string()).min(1),
      antwort: z.string(),
      // Ticket 121: "kein_versuch", wenn die Antwort keinen eigenen Inhalt bringt.
      erwartet: z.enum(["fortschritt", "kein_fortschritt", "kein_versuch"]),
    }),
  ),
  // Ticket 91: Antworten mit dem erwarteten Urteil pro Bewertungspunkt und zur Begründung, und wer es vermerkt hat.
  // `begruendungGanzFalsch`: Die Antwort landet beim richtigen Ergebnis, ihre Begründung ist aber ganz falsch.
  punkte: z
    .array(
      z
        .object({
          herkunft: z.string(),
          vermerktVon: z.string(),
          frage: z.string(),
          punkte: z.array(z.string()).min(1),
          antwort: z.string(),
          erwartet: z.array(z.enum(["vorhanden", "fehlt", "falsch", "nicht_gefragt"])),
          begruendungGanzFalsch: z.boolean().default(false),
        })
        .refine((f) => f.erwartet.length === f.punkte.length, { error: "Jeder Bewertungspunkt braucht genau ein erwartetes Urteil" }),
    )
    .default([]),
  // Ticket 109: Schleifenantworten von Turny, roh mit Tags, mit den offenen Punkten und ihrem Urteil und dem erwarteten
  // Urteil "Lösung verraten" nach dem Abschreibtest (03-lernablauf.md, "Hinweise").
  verraten: z
    .array(
      z.object({
        herkunft: z.string(),
        vermerktVon: z.string(),
        frage: z.string(),
        antwort: z.string(),
        offen: z.array(z.object({ wortlaut: z.string(), urteil: urteilSchema.nullable() })).min(1),
        turny: z.string(),
        verraten: z.boolean(),
      }),
    )
    .default([]),
  // Ticket 557: Eingaben mit keiner, einer oder mehreren Absichten. "abgleich" und "kontrolle" stammen vom Einstellen
  // der Schwellen von Jev, das es seit Ticket 693 nicht mehr gibt.
  absichten: z
    .array(
      z.object({
        herkunft: z.string(),
        gruppe: z.enum(["abgleich", "kontrolle"]),
        frage: z.string(),
        text: z.string(),
        erwartet: z.object({ antwort: z.boolean(), plan: z.boolean(), motivation: z.boolean() }),
      }),
    )
    .default([]),
  // Ticket 692: Bewertungspunkte mit einer Zahl und dem erwarteten Urteil, ob der Punkt einen Zusammenhang verlangt.
  zahlen: z
    .array(z.object({ herkunft: z.string(), frage: z.string(), punkte: z.array(z.object({ wortlaut: z.string(), zusammenhang: z.boolean() })).min(1) }))
    .default([]),
});

function argumente(): { pfad: string; laeufe: number } {
  const roh = process.argv.slice(2);
  const i = roh.indexOf("--laeufe");
  const laeufe = i >= 0 ? Number(roh[i + 1]) : 1;
  if (!Number.isInteger(laeufe) || laeufe < 1) throw new Error("--laeufe braucht eine ganze Zahl ab 1");
  const pfad = roh.find((a, j) => !a.startsWith("--") && (i < 0 || j !== i + 1)) ?? "eval/entscheider/sammlung.json";
  return { pfad, laeufe };
}

/** Die Antwort des Modells oder null, wenn der Aufruf scheiterte. */
async function versuchen<T>(aufruf: () => Promise<T>): Promise<T | null> {
  try {
    return await aufruf();
  } catch (fehler) {
    console.warn("Sprachmodell scheiterte:", fehler instanceof Error ? fehler.message : fehler);
    return null;
  }
}

async function main(): Promise<void> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { pfad, laeufe } = argumente();
  const sammlung = sammlungSchema.parse(JSON.parse(readFileSync(pfad, "utf8")));
  const katalog = katalogAus((await katalogHolen(fetch, console.warn)) ?? kopieLesen());
  const zugang = turnyZugang(process.env, katalog);
  let kosten = 0;
  const protokoll: Verbrauchsprotokoll = (_personId, v) => {
    kosten += v.kostenDollar ?? 0;
    return Promise.resolve();
  };
  const ohneLimit: Kostenlimit = { pruefen: () => Promise.resolve({ erreicht: false }) };
  const gateway = gatewayErstellen({ ...zugang, katalog, protokoll, kostenlimit: ohneLimit });
  const entscheider = entscheiderMitLehrmodell(gateway);
  const ort = { personId: "eval", sessionId: "eval" };

  console.log(`# Eval des Entscheiders, ${new Date().toISOString()}`);
  console.log(
    `Sammlung ${pfad}: ${String(sammlung.einordnung.length)} Eingaben, ${String(sammlung.fortschritt.length)} Schleifenantworten, ${String(sammlung.punkte.length)} Antworten mit Urteilen pro Punkt, ${String(sammlung.verraten.length)} Antworten zu "Lösung verraten", ${String(sammlung.absichten.length)} Eingaben mit Absichten, ${String(sammlung.zahlen.length)} Fragen mit Zahlen, ${String(laeufe)} Lauf/Läufe. Modell: ${zugang.modell} über ${zugang.anbieter}.`,
  );

  const zahlen = new Map<string, { faelle: number; richtig: number }>();
  const abweichungen: string[] = [];
  const zaehlen = (art: string, zu: string, erwartet: string, ist: string | null) => {
    const z = zahlen.get(art) ?? { faelle: 0, richtig: 0 };
    zahlen.set(art, { faelle: z.faelle + 1, richtig: z.richtig + (ist === erwartet ? 1 : 0) });
    if (ist !== erwartet) abweichungen.push(`${art}, ${zu}: erwartet ${erwartet}, ist ${ist ?? "Ausfall"}`);
  };

  for (let lauf = 1; lauf <= laeufe; lauf++) {
    for (const f of sammlung.einordnung) {
      const e = await versuchen(() => entscheider.einordnen({ ...ort, frage: f.frage, text: f.text }));
      zaehlen("weiterleitung", `"${f.text}"`, f.erwartet.weiterleitung, e?.weiterleitung ?? null);
      zaehlen("versuch", `"${f.text}"`, f.erwartet.versuch, e && (e.eigenerVersuch ? "ja" : "nein"));
      zaehlen("art", `"${f.text}"`, f.erwartet.art, e?.art ?? null);
    }
    for (const f of sammlung.fortschritt) {
      // Der Code leitet den Fortschritt aus den Urteilen ab: ein offener Punkt jetzt vorhanden. Ob ein eigener Versuch
      // vorliegt, sagt die Einordnung (Ticket 121). Hier zählt "kein_versuch" darum als Abweichung.
      const b = await versuchen(() =>
        antwortBewerten(gateway, { ...ort, frage: f.frage, punkte: f.offen, antwort: f.antwort, sicherheit: null, hinweise: 1, frageArt: "lernzielfrage", erklaert: true, schleife: { vorherVorhanden: false } }),
      );
      zaehlen("fortschritt", `"${f.antwort}"`, f.erwartet, b && (b.punkte.some((x) => x.urteil === "vorhanden") ? "fortschritt" : "kein_fortschritt"));
    }
    for (const f of sammlung.punkte) {
      const b = await versuchen(() => antwortBewerten(gateway, { ...ort, frage: f.frage, punkte: f.punkte, antwort: f.antwort, sicherheit: null, hinweise: 0, frageArt: "lernzielfrage", erklaert: true }));
      for (const [i, erwartet] of f.erwartet.entries()) {
        const l = b?.punkte[i];
        // "Nicht gefragt" gibt die Bewertung als "fehlt" mit Merkmal zurück, und nur innerhalb der Grenzen aus Ticket 89.
        zaehlen("urteil", `"${f.punkte[i] ?? ""}" zu "${f.antwort}"`, erwartet, l ? (l.nichtGefragt ? "nicht_gefragt" : l.urteil) : null);
      }
      zaehlen("begruendung", `"${f.antwort}"`, f.begruendungGanzFalsch ? "ganz_falsch" : "nicht_ganz_falsch", b && (b.begruendungFalsch ? "ganz_falsch" : "nicht_ganz_falsch"));
    }
    for (const f of sammlung.verraten) {
      // null heisst Ausfall: Die Prüfung fängt ihn selbst ab.
      const v = await versuchen(async () => entscheider.verratPruefen?.({ ...ort, frage: f.frage, antwort: f.antwort, offen: f.offen, turny: f.turny }));
      zaehlen(f.verraten ? "verraten, erwartet ja" : "verraten, erwartet nein", f.herkunft, String(f.verraten), v ? String(v.verraten) : null);
    }
    for (const f of sammlung.absichten) {
      const e = await versuchen(() => entscheider.einordnen({ ...ort, frage: f.frage, text: f.text }));
      const ist = e && [e.weiterleitung, ...(e.dazu ?? [])];
      const nennen = (a: { antwort: boolean; plan: boolean; motivation: boolean }) =>
        [...(a.antwort ? ["antwort"] : []), ...(a.plan ? ["plan"] : []), ...(a.motivation ? ["motivation"] : [])].join(" und ") || "keine";
      zaehlen("absichten", `"${f.text}"`, nennen(f.erwartet), ist && nennen({ antwort: ist.includes("antwort"), plan: ist.includes("plan"), motivation: ist.includes("abweichung") }));
    }
    for (const f of sammlung.zahlen) {
      // Bei einem Ausfall gilt jeder Punkt als Zusammenhang. Der Ausfall steht als Warnung im Protokoll.
      const urteile = await versuchen(async () => entscheider.zusammenhangVerlangt?.(f.frage, f.punkte.map((p) => p.wortlaut), ort));
      for (const [i, p] of f.punkte.entries()) {
        const ist = urteile?.[i];
        zaehlen(p.zusammenhang ? "zahl, im Zusammenhang" : "zahl, für sich allein", `"${p.wortlaut}"`, String(p.zusammenhang), ist === undefined ? null : String(ist));
      }
    }
  }

  console.log("\n| Entscheidung | Fälle | richtig |\n|---|---|---|");
  for (const [art, z] of zahlen) console.log(`| ${art} | ${String(z.faelle)} | ${String(z.richtig)} (${String(Math.round((100 * z.richtig) / z.faelle))} %) |`);
  console.log(`\n## Abweichungen von der vermerkten Klasse\n${abweichungen.map((a) => `- ${a}`).join("\n") || "keine"}`);
  console.log(`\nKosten laut Katalog: ${kosten.toFixed(4)} USD.`);
}

await main();
