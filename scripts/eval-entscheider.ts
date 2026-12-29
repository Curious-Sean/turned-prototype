import { existsSync, readFileSync } from "node:fs";
import { setTimeout as warten } from "node:timers/promises";
import { deflateSync, crc32 } from "node:zlib";
import { z } from "zod";
import { antwortBewerten, bewertungLage } from "../src/server/bewertung";
import {
  entscheiderMitJev,
  entscheiderMitLehrmodell,
  type Entscheider,
  ABSICHT_AB,
  JEV_ABSICHTEN,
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
import { JEV_PREIS, jevErstellen, type Jev, type Wahl } from "../src/server/jev";
import { jevEinstellung, turnyZugang } from "../src/server/konfiguration";
import { weiterleitungSchema, lernhandlungArtSchema, urteilSchema } from "../src/shared/schemas";

// Eval des Entscheiders, Ticket 20, ab Ticket 91 mit dem Urteil pro Bewertungspunkt und zur Begründung, ab Ticket 109
// mit dem Urteil "Lösung verraten" über Schleifenantworten von Turny. Siehe 06-offene-punkte.md, "Einstellen des Entscheiders": Jev und das Lehrmodell
// entscheiden an der Sammlung mit vermerkter Klasse, der Code zählt. Eine Messung der Klasse M mit echten Aufrufen,
// darum kein Teil von `npm run pruefen`. Läuft nach jeder Änderung einer Beschreibung oder Schwelle.
//
//   npm run eval:entscheider -- [sammlung.json] [--laeufe 3] [--nur-absichten] [--nur-weg]
//   npm run eval:entscheider -- --nur-entscheider [--openrouter <modell>] [--jeder 4]
//
// Ticket 683: --nur-entscheider misst Jev allein, ohne Lehrmodell, mit --openrouter ein Entscheidungsmodell bei OpenRouter
// (OPENROUTER_API_KEY). Es hält 20 Anfragen pro Minute ein. --jeder 4 nimmt nur jeden vierten Fall, für die Tagesgrenze.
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
  // Ticket 557: Eingaben mit keiner, einer oder mehreren Absichten. An "abgleich" sind die Schwellen eingestellt,
  // "kontrolle" prüft sie an Sätzen, die beim Einstellen nicht dabei waren.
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
});

const SCHWELLEN = [0.5, 0.6, 0.7, 0.8, 0.9, 0.95];

function argumente(): { pfad: string; laeufe: number; nurAbsichten: boolean; nurWeg: boolean; nurEntscheider: boolean; openrouter: string | null; jeder: number } {
  const roh = process.argv.slice(2);
  const i = roh.indexOf("--laeufe");
  const laeufe = i >= 0 ? Number(roh[i + 1]) : 1;
  if (!Number.isInteger(laeufe) || laeufe < 1) throw new Error("--laeufe braucht eine ganze Zahl ab 1");
  const o = roh.indexOf("--openrouter");
  const openrouter = o >= 0 ? (roh[o + 1] ?? null) : null;
  const n = roh.indexOf("--jeder");
  const jeder = n >= 0 ? Number(roh[n + 1]) : 1;
  if (!Number.isInteger(jeder) || jeder < 1) throw new Error("--jeder braucht eine ganze Zahl ab 1");
  const werte = [i, o, n].filter((x) => x >= 0).map((x) => x + 1);
  const pfad = roh.find((a, j) => !a.startsWith("--") && !werte.includes(j)) ?? "eval/entscheider/sammlung.json";
  return { pfad, laeufe, nurAbsichten: roh.includes("--nur-absichten"), nurWeg: roh.includes("--nur-weg"), nurEntscheider: roh.includes("--nur-entscheider"), openrouter, jeder };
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

/** Ticket 557: Trefferquote der drei Ja-Nein-Fragen und die Werte, zwischen denen ihre Schwelle liegen muss. */
async function absichtenMessen(jev: Jev, faelle: z.infer<typeof sammlungSchema>["absichten"], laeufe: number): Promise<void> {
  const werte: { fall: (typeof faelle)[number]; w: Record<string, number> }[] = [];
  let ausfaelle = 0;
  for (let lauf = 1; lauf <= laeufe; lauf++) {
    for (const fall of faelle) {
      const eingabe = { personId: "eval", sessionId: "eval", frage: fall.frage, text: fall.text };
      const w = await jev.bewerten(lageDerEingabe(eingabe), JEV_ABSICHTEN, eingabe).catch(() => null);
      if (w) werte.push({ fall, w });
      else ausfaelle += 1;
    }
  }
  console.log(`\n## Absichten (Ticket 557): ${String(faelle.length)} Eingaben, ${String(ausfaelle)} Ausfälle`);
  console.log("| Gruppe | Absicht | Schwelle | richtig | übersehen | falsches Ja | tiefstes Ja | höchstes Nein |");
  console.log("|---|---|---|---|---|---|---|---|");
  const fehler: string[] = [];
  for (const gruppe of ["abgleich", "kontrolle"] as const) {
    for (const absicht of ["antwort", "plan", "motivation"] as const) {
      const zeilen = werte.filter((x) => x.fall.gruppe === gruppe).map((x) => ({ text: x.fall.text, soll: x.fall.erwartet[absicht], wert: x.w[absicht] ?? 0 }));
      const ab = ABSICHT_AB[absicht];
      const uebersehen = zeilen.filter((z) => z.soll && z.wert < ab);
      const falsch = zeilen.filter((z) => !z.soll && z.wert >= ab);
      const tiefstes = Math.min(...zeilen.filter((z) => z.soll).map((z) => z.wert));
      const hoechstes = Math.max(...zeilen.filter((z) => !z.soll).map((z) => z.wert));
      const richtig = zeilen.length - uebersehen.length - falsch.length;
      console.log(`| ${gruppe} | ${absicht} | ${String(ab)} | ${String(richtig)} von ${String(zeilen.length)} (${prozent(richtig, zeilen.length)}) | ${String(uebersehen.length)} | ${String(falsch.length)} | ${tiefstes.toFixed(2)} | ${hoechstes.toFixed(2)} |`);
      for (const z of [...uebersehen, ...falsch]) fehler.push(`${gruppe}, ${absicht}, "${z.text}": ${z.wert.toFixed(2)}, erwartet ${z.soll ? "ja" : "nein"}`);
    }
  }
  console.log(`\nFehler:\n${fehler.map((f) => `- ${f}`).join("\n") || "keine"}`);
}

/** Ticket 612: die Weiterleitung, die in der App gilt: Wahl mit Schwelle, sonst Lehrmodell, danach die Absichten. */
async function wegMessen(entscheider: Entscheider, faelle: z.infer<typeof sammlungSchema>["einordnung"], laeufe: number): Promise<void> {
  const falsch: string[] = [];
  for (let lauf = 1; lauf <= laeufe; lauf++) {
    for (const f of faelle) {
      const e = await lehrmodellWahl(() => entscheider.einordnen({ personId: "eval", sessionId: "eval", frage: f.frage, text: f.text }));
      const dazu = e?.dazu?.length ? ` und danach ${e.dazu.join(", ")}` : "";
      if (e?.weiterleitung !== f.erwartet.weiterleitung || dazu) falsch.push(`Lauf ${String(lauf)}, "${f.text}": erwartet ${f.erwartet.weiterleitung}, ist ${e?.weiterleitung ?? "Ausfall"}${dazu}`);
    }
  }
  const alle = faelle.length * laeufe;
  console.log(`\n## Weiterleitung in der App (Ticket 612): ${String(alle - falsch.length)} von ${String(alle)} richtig\n${falsch.map((x) => `- ${x}`).join("\n")}`);
}

/** Ein einfarbig rotes PNG, 300 mal 300 Pixel. */
function rotesBild(): Uint8Array {
  const teil = (art: string, daten: Buffer) => {
    const inhalt = Buffer.concat([Buffer.from(art), daten]);
    const rahmen = Buffer.alloc(8);
    rahmen.writeUInt32BE(daten.length, 0);
    rahmen.writeUInt32BE(crc32(inhalt), 4);
    return Buffer.concat([rahmen.subarray(0, 4), inhalt, rahmen.subarray(4)]);
  };
  const kopf = Buffer.from([0, 0, 1, 44, 0, 0, 1, 44, 8, 2, 0, 0, 0]);
  const zeile = Buffer.concat([Buffer.from([0]), Buffer.alloc(900, Buffer.from([220, 20, 20]))]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    teil("IHDR", kopf),
    teil("IDAT", deflateSync(Buffer.concat(Array.from({ length: 300 }, () => zeile)))),
    teil("IEND", Buffer.alloc(0)),
  ]);
}

/** Ticket 683: das Entscheidungsmodell allein. Nach drei Ausfällen in Folge hört die Messung auf, etwa an der Tagesgrenze. */
async function entscheiderMessen(jev: Jev, sammlung: z.infer<typeof sammlungSchema>, schwelle: number, jeder: number, pauseMs: number): Promise<void> {
  const ort = { personId: "eval", sessionId: "eval" };
  const treffer = new Map<string, { richtig: boolean; p: number }[]>();
  const zeiten: number[] = [];
  const merken = (art: string, richtig: boolean, p: number) => treffer.set(art, [...(treffer.get(art) ?? []), { richtig, p }]);
  const wahlMerken = (art: string, w: Wahl | undefined, soll: string) => {
    if (w) merken(art, w.wahl === soll, w.wahrscheinlichkeit);
  };
  const auszug = <T>(faelle: T[]) => faelle.filter((_, i) => i % jeder === 0);
  const aufrufe: (() => Promise<void>)[] = [
    ...auszug(sammlung.einordnung).map((f) => async () => {
      const w = await jev.waehlen(lageDerEingabe({ ...ort, frage: f.frage, text: f.text }), JEV_EINORDNUNG, ort);
      for (const feld of ["weiterleitung", "versuch", "art"] as const) wahlMerken(feld, w[feld], f.erwartet[feld]);
    }),
    ...auszug(sammlung.punkte).map((f) => async () => {
      const lage = bewertungLage({ ...ort, frage: f.frage, punkte: f.punkte, antwort: f.antwort, sicherheit: null, hinweise: 0, frageArt: "lernzielfrage", erklaert: true });
      const w = await jev.waehlen(lage, jevBewertungsfragen(f.punkte), ort);
      for (const [i, soll] of f.erwartet.entries()) wahlMerken("urteil", w[`punkt_${String(i + 1)}`], soll);
      wahlMerken("begruendung", w.begruendung, f.begruendungGanzFalsch ? "ganz_falsch" : "nicht_ganz_falsch");
    }),
    ...auszug(sammlung.fortschritt).map((f) => async () => {
      const w = await jev.waehlen(lageDerSchleife({ ...ort, frage: f.frage, offen: f.offen, antwort: f.antwort }), JEV_FORTSCHRITT, ort);
      wahlMerken("fortschritt", w.fortschritt, f.erwartet);
    }),
    ...auszug(sammlung.verraten).map((f) => async () => {
      const w = await jev.waehlen(lageDesVerrats({ ...ort, frage: f.frage, antwort: f.antwort, offen: f.offen, turny: f.turny }), JEV_VERRATEN, ort);
      wahlMerken("verraten", w.verraten, f.verraten ? "verraten" : "nicht_verraten");
    }),
    ...auszug(sammlung.absichten).map((f) => async () => {
      const w = await jev.bewerten(lageDerEingabe({ ...ort, frage: f.frage, text: f.text }), JEV_ABSICHTEN, ort);
      for (const a of ["antwort", "plan", "motivation"] as const) merken(`absicht ${a}`, (w[a] ?? 0) >= ABSICHT_AB[a] === f.erwartet[a], 1);
    }),
    async () => {
      const w = await jev.bildWaehlen(rotesBild(), { anweisung: "Welche Farbe hat `bild`?", optionen: { blau: "Das Bild ist blau.", gruen: "Das Bild ist grün.", rot: "Das Bild ist rot." } }, ort);
      merken("bild", Object.entries(w.wahrscheinlichkeiten).sort((a, b) => b[1] - a[1])[0]?.[0] === "rot", w.wahrscheinlichkeiten.rot ?? 0);
    },
  ];
  let ausfaelle = 0;
  let inFolge = 0;
  let gemacht = 0;
  let gedrosselt = 0;
  for (const aufruf of aufrufe) {
    if (inFolge === 3) break;
    const start = performance.now();
    gemacht += 1;
    try {
      // Drosselt der Anbieter (HTTP 429), wartet die Messung und versucht es bis zu fünfmal erneut.
      for (let versuch = 1; ; versuch++) {
        const beginn = performance.now();
        try {
          await aufruf();
          zeiten.push(performance.now() - beginn);
          break;
        } catch (fehler) {
          if (versuch === 6 || !(fehler instanceof Error) || !fehler.message.includes("HTTP 429")) throw fehler;
          gedrosselt += 1;
          await warten(20_000);
        }
      }
      inFolge = 0;
    } catch (fehler) {
      ausfaelle += 1;
      inFolge += 1;
      console.warn("Ausfall:", fehler instanceof Error ? fehler.message : fehler);
    }
    await warten(Math.max(0, pauseMs - (performance.now() - start)));
  }
  zeiten.sort((a, b) => a - b);
  console.log(`${String(gemacht)} von ${String(aufrufe.length)} Aufrufen, ${String(ausfaelle)} Ausfälle, ${String(gedrosselt)}-mal gedrosselt (HTTP 429), Antwortzeit im Median ${String(Math.round(zeiten[Math.floor(zeiten.length / 2)] ?? 0))} ms, längste ${String(Math.round(zeiten.at(-1) ?? 0))} ms`);
  console.log(`| Aufgabe | richtig | ab ${String(schwelle)} entschieden | davon richtig |\n|---|---|---|---|`);
  for (const [art, liste] of treffer) {
    const sicher = liste.filter((x) => x.p >= schwelle);
    const richtig = (l: typeof liste) => l.filter((x) => x.richtig).length;
    console.log(`| ${art} | ${String(richtig(liste))} von ${String(liste.length)} (${prozent(richtig(liste), liste.length)}) | ${String(sicher.length)} | ${String(richtig(sicher))} (${prozent(richtig(sicher), sicher.length)}) |`);
  }
}

async function main(): Promise<void> {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { pfad, laeufe, nurAbsichten, nurWeg, nurEntscheider, openrouter, jeder } = argumente();
  const sammlung = sammlungSchema.parse(JSON.parse(readFileSync(pfad, "utf8")));
  const einstellung = jevEinstellung(process.env);
  if (nurEntscheider) {
    const schluessel = openrouter === null ? einstellung?.schluessel : process.env.OPENROUTER_API_KEY;
    if (!schluessel) throw new Error(openrouter === null ? "TYPESAFE_API_KEY fehlt." : "OPENROUTER_API_KEY fehlt.");
    console.log(`\n# ${openrouter ?? "Jev"}, ${new Date().toISOString()}, jeder ${String(jeder)}. Fall`);
    if (openrouter !== null) {
      const konto = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${schluessel}` } });
      const { data } = z.object({ data: z.object({ is_free_tier: z.boolean() }) }).parse(await konto.json());
      console.log(`Tagesgrenze für kostenlose Modelle: ${data.is_free_tier ? "50" : "1000"} Anfragen`);
    }
    const allein = jevErstellen({ schluessel, eigenerSchluessel: () => Promise.resolve({ schluessel, modell: openrouter }) });
    await entscheiderMessen(allein, sammlung, einstellung?.schwelle ?? 0.7, jeder, openrouter === null ? 0 : 3100);
    return;
  }
  if (!einstellung) throw new Error("TYPESAFE_API_KEY fehlt. Ohne Jev gibt es nichts zu vergleichen.");
  let jevTokens = 0;
  const jevProtokoll: Verbrauchsprotokoll = (_personId, v) => {
    jevTokens += v.eingabeTokens ?? 0;
    return Promise.resolve();
  };
  const jev = jevErstellen({ schluessel: einstellung.schluessel, protokoll: jevProtokoll });
  if (!nurWeg) {
    await absichtenMessen(jev, sammlung.absichten, laeufe);
    const proTausend = (jevTokens / Math.max(1, sammlung.absichten.length * laeufe)) * 1000;
    console.log(`\nJev-Tokens dafür: ${String(jevTokens)}, pro 1000 Eingaben ${((proTausend * JEV_PREIS.eingabe) / 1e6).toFixed(4)} USD.`);
  }
  if (nurAbsichten) return;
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
  await wegMessen(entscheiderMitJev({ jev, lehrmodell, schwelle: einstellung.schwelle }), sammlung.einordnung, laeufe);
  if (nurWeg) return;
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
