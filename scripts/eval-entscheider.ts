import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { antwortBewerten, bewertungLage } from "../src/server/bewertung";
import {
  entscheiderMitLehrmodell,
  JEV_EINORDNUNG,
  JEV_FORTSCHRITT,
  JEV_VERRATEN,
  jevBewertungsfragen,
  lageDerEingabe,
  lageDerSchleife,
  lageDesVerrats,
} from "../src/server/entscheider";
import { auswerten, bewertungsaufrufe, urteileVergleichen, type Messpunkt } from "../src/server/entscheider-eval";
import { gatewayErstellen, type Kostenlimit, type Verbrauchsprotokoll } from "../src/server/gateway";
import { katalogAus, katalogHolen, kopieLesen } from "../src/server/gateway/katalog";
import { jevErstellen, type Wahl } from "../src/server/jev";
import { jevEinstellung, turnyZugang } from "../src/server/konfiguration";
import { weiterleitungSchema, lernhandlungArtSchema, urteilSchema } from "../src/shared/schemas";

// Eval des Entscheiders, Ticket 20, ab Ticket 91 mit dem Urteil pro Bewertungspunkt und zur Begründung, ab Ticket 109
// mit dem Urteil "Lösung verraten" über Schleifenantworten von Turny. Siehe 06-offene-punkte.md, "Einstellen des Entscheiders": Jev und das Lehrmodell
// entscheiden an der Sammlung mit vermerkter Klasse, der Code zählt. Eine Messung der Klasse M mit echten Aufrufen,
// darum kein Teil von `npm run pruefen`. Läuft nach jeder Änderung einer Beschreibung oder Schwelle.
//
//   npm run eval:entscheider -- [sammlung.json] [--laeufe 3]
//
// Schlüssel und Modelle aus der Umgebung und `.env`: TYPESAFE_API_KEY für Jev, TURNY_* für das Lehrmodell. Gesetzte
// Umgebungsvariablen gehen `.env` vor. Ohne Datenbank, ohne Person, ohne Kostenlimit.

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
});

const SCHWELLEN = [0.5, 0.6, 0.7, 0.8, 0.9, 0.95];

function argumente(): { pfad: string; laeufe: number } {
  const roh = process.argv.slice(2);
  const i = roh.indexOf("--laeufe");
  const laeufe = i >= 0 ? Number(roh[i + 1]) : 1;
  if (!Number.isInteger(laeufe) || laeufe < 1) throw new Error("--laeufe braucht eine ganze Zahl ab 1");
  const pfad = roh.find((a, j) => !a.startsWith("--") && j !== i + 1) ?? "eval/entscheider/sammlung.json";
  return { pfad, laeufe };
}

/** Jevs Wahl oder null, wenn der Aufruf scheiterte. */
async function jevWahl(aufruf: () => Promise<Record<string, Wahl>>): Promise<Record<string, Wahl> | null> {
  try {
    return await aufruf();
  } catch (fehler) {
    console.warn("Jev scheiterte:", fehler instanceof Error ? fehler.message : fehler);
    return null;
  }
}

async function lehrmodellWahl<T>(aufruf: () => Promise<T>): Promise<T | null> {
  try {
    return await aufruf();
  } catch (fehler) {
    console.warn("Lehrmodell scheiterte:", fehler instanceof Error ? fehler.message : fehler);
    return null;
  }
}

function prozent(teil: number, ganz: number): string {
  return ganz === 0 ? "-" : `${String(Math.round((100 * teil) / ganz))} %`;
}

function tabelle(name: string, punkte: Messpunkt[]): void {
  const a = auswerten(punkte, SCHWELLEN);
  console.log(`\n## ${name}: ${String(a.faelle)} Entscheidungen`);
  console.log(`Jev richtig: ${String(a.jevRichtig)} (${prozent(a.jevRichtig, a.faelle)}). Lehrmodell richtig: ${String(a.lehrmodellRichtig)} (${prozent(a.lehrmodellRichtig, a.faelle)}).`);
  console.log("| Schwelle | Jev entscheidet | davon richtig | Entscheider gesamt richtig |");
  console.log("|---|---|---|---|");
  for (const s of a.schwellen) {
    console.log(
      `| ${String(s.schwelle)} | ${String(s.jevEntscheidet)} | ${String(s.jevRichtigDarueber)} (${prozent(s.jevRichtigDarueber, s.jevEntscheidet)}) | ${String(s.zusammenRichtig)} (${prozent(s.zusammenRichtig, a.faelle)}) |`,
    );
  }
}

async function main(): Promise<void> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { pfad, laeufe } = argumente();
  const sammlung = sammlungSchema.parse(JSON.parse(readFileSync(pfad, "utf8")));
  const einstellung = jevEinstellung(process.env);
  if (!einstellung) throw new Error("TYPESAFE_API_KEY fehlt. Ohne Jev gibt es nichts zu vergleichen.");
  const jev = jevErstellen({ schluessel: einstellung.schluessel });
  const katalog = katalogAus((await katalogHolen(fetch, console.warn)) ?? kopieLesen());
  const zugang = turnyZugang(process.env, katalog);
  let kosten = 0;
  const protokoll: Verbrauchsprotokoll = (_personId, v) => {
    kosten += v.kostenDollar ?? 0;
    return Promise.resolve();
  };
  const ohneLimit: Kostenlimit = { pruefen: () => Promise.resolve({ erreicht: false }) };
  const gateway = gatewayErstellen({ ...zugang, katalog, protokoll, kostenlimit: ohneLimit });
  const lehrmodell = entscheiderMitLehrmodell(gateway);
  const ort = { personId: "eval", sessionId: "eval" };

  console.log(`# Eval des Entscheiders, ${new Date().toISOString()}`);
  console.log(
    `Sammlung ${pfad}: ${String(sammlung.einordnung.length)} Eingaben, ${String(sammlung.fortschritt.length)} Schleifenantworten, ${String(sammlung.punkte.length)} Antworten mit Urteilen pro Punkt, ${String(sammlung.verraten.length)} Schleifenantworten von Turny, ${String(laeufe)} Lauf/Läufe.`,
  );
  console.log(`Jev: jev-latest, Schwelle in .env ${String(einstellung.schwelle)}. Lehrmodell: ${zugang.modell} über ${zugang.anbieter}.`);

  const felder = ["weiterleitung", "versuch", "art"] as const;
  const punkte: Record<(typeof felder)[number] | "fortschritt" | "urteil" | "begruendung" | "verraten", Messpunkt[]> = {
    weiterleitung: [],
    versuch: [],
    art: [],
    fortschritt: [],
    urteil: [],
    begruendung: [],
    verraten: [],
  };
  /** Pro Antwort Jevs Wahrscheinlichkeiten für alle Punkte und die Begründung, null bei Ausfall. */
  const jevProAntwort: (number | null)[][] = [];
  const abweichungen: string[] = [];

  for (let lauf = 1; lauf <= laeufe; lauf++) {
    for (const f of sammlung.einordnung) {
      const eingabe = { ...ort, frage: f.frage, text: f.text };
      const [j, e] = await Promise.all([jevWahl(() => jev.waehlen(lageDerEingabe(eingabe), JEV_EINORDNUNG, ort)), lehrmodellWahl(() => lehrmodell.einordnen(eingabe))]);
      const l = e && { weiterleitung: e.weiterleitung, versuch: e.eigenerVersuch ? "ja" : "nein", art: e.art };
      for (const feld of felder) {
        const w = j?.[feld];
        const p: Messpunkt = { erwartet: f.erwartet[feld], jev: w ? { wahl: w.wahl, wahrscheinlichkeit: w.wahrscheinlichkeit } : null, lehrmodell: l?.[feld] ?? null };
        punkte[feld].push(p);
        if (p.jev?.wahl !== p.erwartet || p.lehrmodell !== p.erwartet) {
          abweichungen.push(`Lauf ${String(lauf)}, ${feld}, "${f.text}": erwartet ${p.erwartet}, Jev ${p.jev ? `${p.jev.wahl} ${p.jev.wahrscheinlichkeit.toFixed(2)}` : "Ausfall"}, Lehrmodell ${p.lehrmodell ?? "Ausfall"}`);
        }
      }
    }
    for (const f of sammlung.fortschritt) {
      const fall = { ...ort, frage: f.frage, offen: f.offen, antwort: f.antwort };
      const [j, b] = await Promise.all([
        jevWahl(() => jev.waehlen(lageDerSchleife(fall), JEV_FORTSCHRITT, ort)),
        // Ohne Jev leitet der Code den Fortschritt aus den Urteilen des Lehrmodells ab: ein offener Punkt jetzt vorhanden.
        // Ob ein eigener Versuch vorliegt, sagt dann die Einordnung (Ticket 121). Hier zählt "kein_versuch" darum beim
        // Lehrmodell als Abweichung.
        lehrmodellWahl(() =>
          antwortBewerten(gateway, { ...ort, frage: f.frage, punkte: f.offen, antwort: f.antwort, sicherheit: null, hinweise: 1, frageArt: "lernzielfrage", erklaert: true, schleife: { vorherVorhanden: false } }),
        ),
      ]);
      const erwartet = f.erwartet;
      const w = j?.fortschritt;
      const p: Messpunkt = {
        erwartet,
        jev: w ? { wahl: w.wahl, wahrscheinlichkeit: w.wahrscheinlichkeit } : null,
        lehrmodell: b ? (b.punkte.some((x) => x.urteil === "vorhanden") ? "fortschritt" : "kein_fortschritt") : null,
      };
      punkte.fortschritt.push(p);
      if (p.jev?.wahl !== erwartet || p.lehrmodell !== erwartet) {
        abweichungen.push(`Lauf ${String(lauf)}, fortschritt, "${f.antwort}": erwartet ${erwartet}, Jev ${p.jev ? `${p.jev.wahl} ${p.jev.wahrscheinlichkeit.toFixed(2)}` : "Ausfall"}, Lehrmodell ${p.lehrmodell ?? "Ausfall"}`);
      }
    }
    // Ticket 91: Jev ohne Schwelle, damit die Eval jede Wahrscheinlichkeit sieht. Das Lehrmodell allein, wie ohne Jev
    // oder bei seinem Ausfall.
    for (const f of sammlung.punkte) {
      const auftrag = { ...ort, frage: f.frage, punkte: f.punkte, antwort: f.antwort, sicherheit: null, hinweise: 0, frageArt: "lernzielfrage" as const, erklaert: true };
      const [j, b] = await Promise.all([
        jevWahl(() => jev.waehlen(bewertungLage(auftrag), jevBewertungsfragen(f.punkte), ort)),
        lehrmodellWahl(() => antwortBewerten(gateway, auftrag)),
      ]);
      for (const [i, erwartet] of f.erwartet.entries()) {
        const w = j?.[`punkt_${String(i + 1)}`];
        const l = b?.punkte[i];
        const p: Messpunkt = {
          erwartet,
          jev: w ? { wahl: w.wahl, wahrscheinlichkeit: w.wahrscheinlichkeit } : null,
          // "Nicht gefragt" gibt die Bewertung als "fehlt" mit Merkmal zurück, und nur innerhalb der Grenzen aus Ticket 89.
          lehrmodell: l ? (l.nichtGefragt ? "nicht_gefragt" : l.urteil) : null,
        };
        punkte.urteil.push(p);
        if (p.jev?.wahl !== erwartet || p.lehrmodell !== erwartet) {
          abweichungen.push(`Lauf ${String(lauf)}, urteil, "${f.punkte[i] ?? ""}" zu "${f.antwort}": erwartet ${erwartet}, Jev ${p.jev ? `${p.jev.wahl} ${p.jev.wahrscheinlichkeit.toFixed(2)}` : "Ausfall"}, Lehrmodell ${p.lehrmodell ?? "Ausfall"}`);
        }
      }
      const erwartet = f.begruendungGanzFalsch ? "ganz_falsch" : "nicht_ganz_falsch";
      const w = j?.begruendung;
      const p: Messpunkt = {
        erwartet,
        jev: w ? { wahl: w.wahl, wahrscheinlichkeit: w.wahrscheinlichkeit } : null,
        lehrmodell: b ? (b.begruendungFalsch ? "ganz_falsch" : "nicht_ganz_falsch") : null,
      };
      punkte.begruendung.push(p);
      if (p.jev?.wahl !== erwartet || p.lehrmodell !== erwartet) {
        abweichungen.push(`Lauf ${String(lauf)}, begruendung, "${f.antwort}": erwartet ${erwartet}, Jev ${p.jev ? `${p.jev.wahl} ${p.jev.wahrscheinlichkeit.toFixed(2)}` : "Ausfall"}, Lehrmodell ${p.lehrmodell ?? "Ausfall"}`);
      }
      jevProAntwort.push([...f.punkte.map((_, i) => j?.[`punkt_${String(i + 1)}`]?.wahrscheinlichkeit ?? null), w?.wahrscheinlichkeit ?? null]);
    }
    // Ticket 109: Unter der Schwelle fragt niemand das Lehrmodell, der Code nimmt "nicht verraten". In der Tabelle steht
    // das in der Spalte des Lehrmodells.
    for (const f of sammlung.verraten) {
      const j = await jevWahl(() => jev.waehlen(lageDesVerrats({ ...ort, frage: f.frage, antwort: f.antwort, offen: f.offen, turny: f.turny }), JEV_VERRATEN, ort));
      const erwartet = f.verraten ? "verraten" : "nicht_verraten";
      const w = j?.verraten;
      const p: Messpunkt = { erwartet, jev: w ? { wahl: w.wahl, wahrscheinlichkeit: w.wahrscheinlichkeit } : null, lehrmodell: "nicht_verraten" };
      punkte.verraten.push(p);
      if (p.jev?.wahl !== erwartet) {
        abweichungen.push(`Lauf ${String(lauf)}, verraten, ${f.herkunft}: erwartet ${erwartet}, Jev ${p.jev ? `${p.jev.wahl} ${p.jev.wahrscheinlichkeit.toFixed(2)}` : "Ausfall"}`);
      }
    }
  }

  for (const feld of [...felder, "fortschritt", "urteil", "begruendung"] as const) tabelle(feld, punkte[feld]);
  tabelle('verraten (statt Lehrmodell: der Code mit "nicht verraten")', punkte.verraten);
  const vergleich = urteileVergleichen(punkte.urteil, einstellung.schwelle);
  console.log(
    `\nUrteil pro Punkt: Das Lehrmodell urteilt ${String(vergleich.lehrmodellMilder)}-mal milder als Jev, Jev ${String(vergleich.jevMilder)}-mal milder als das Lehrmodell.`,
  );
  console.log(
    `Jev zuerst, bei Schwelle ${String(einstellung.schwelle)}: Von ${String(jevProAntwort.length)} Antworten bräuchten ${String(bewertungsaufrufe(jevProAntwort, einstellung.schwelle))} den Aufruf "Bewertung" an das Lehrmodell, dazu ${String(vergleich.kurzeAufrufe)} kurze Aufrufe für Aussage und Ursache.`,
  );
  console.log(`\n## Abweichungen von der vermerkten Klasse\n${abweichungen.map((a) => `- ${a}`).join("\n") || "keine"}`);
  console.log(`\nKosten des Lehrmodells laut Katalog: ${kosten.toFixed(4)} USD.`);
}

await main();
