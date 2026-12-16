import { gatewayErstellen, type Auftrag, type Kostenlimit, type Verbrauchsprotokoll } from "../src/server/gateway";
import { turnyZugang } from "../src/server/konfiguration";
import { katalogAus, katalogHolen, kopieLesen } from "../src/server/gateway/katalog";

// Probelauf gegen die echte API des eingestellten Anbieters, Ticket 43.
// Schickt dieselbe harmlose Frage zweimal mit demselben langen stabilen Anfang und zeigt Text und Tokens je Aufruf.
// Beim zweiten Aufruf sollte der Anfang aus dem Cache kommen, wo der Anbieter cacht.
//
// Schlüssel, Anbieter und Modell nur aus Umgebungsvariablen. Das Skript liest keine Datei und schreibt keine,
// es berührt keine Datenbank. Die Frage enthält keine Daten einer Person.
//
//   TURNY_ANBIETER=openrouter TURNY_MODELL=anthropic/claude-haiku-5.5 OPENROUTER_API_KEY=… npm run probelauf

/**
 * Ein fester Block von rund 6000 Tokens. Lang genug für die höchste Mindestlänge der Anbieter: 4096 Tokens bei
 * älteren Claude-Modellen (platform.claude.com, Prompt caching, gelesen am 09.12.2026) und bei Gemini Pro (OpenRouter,
 * Prompt caching, gelesen am 09.12.2026). Ändert sich der Text, gilt der Cache des vorigen Laufs nicht mehr.
 */
function stabilerBlock(): string {
  const saetze = [
    "Du bist ein Testassistent in einem Probelauf. Antworte kurz und sachlich auf Deutsch.",
    "Der Probelauf prüft nur, ob Antworten ankommen und wie viele Tokens der Anbieter meldet.",
    "Erfinde keine Fakten. Wenn du etwas nicht weisst, sag das in einem Satz.",
    "Die folgenden Zeilen sind Fülltext mit festen Werten, damit der Anfang lang genug für den Cache ist.",
    "Wasser siedet auf Meereshöhe bei etwa 100 Grad Celsius und gefriert bei 0 Grad Celsius.",
    "Ein Jahr hat zwölf Monate, eine Woche sieben Tage und ein Tag vierundzwanzig Stunden.",
    "Die Erde umkreist die Sonne in etwa 365 Tagen, der Mond die Erde in etwa 27 Tagen.",
    "Ein Dreieck hat drei Seiten, ein Quadrat vier gleich lange Seiten und vier rechte Winkel.",
  ];
  const zeilen: string[] = [];
  for (let i = 1; i <= 28; i++) {
    for (const [j, satz] of saetze.entries()) zeilen.push(`Zeile ${String(i)}.${String(j + 1)}: ${satz}`);
  }
  return zeilen.join("\n");
}

const FRAGE = "Wie viele Tage hat eine Woche? Antworte in einem Satz.";

function zahl(wert: number | null): string {
  return wert === null ? "nicht gemeldet" : String(wert);
}

async function main(): Promise<void> {
  // Ohne Datenbank: der Katalog frisch von models.dev, ohne Netz die Kopie im Repo (Ticket 56).
  const katalog = katalogAus((await katalogHolen(fetch, console.warn)) ?? kopieLesen());
  const zugang = turnyZugang(process.env, katalog);
  let aufruf = 0;
  const protokoll: Verbrauchsprotokoll = (_personId, v, kosten) => {
    aufruf += 1;
    console.log(`\n--- Aufruf ${String(aufruf)}`);
    console.log(`Anbieter:            ${v.anbieter}`);
    console.log(`Modell:              ${v.modell}`);
    console.log(`Eingabe-Tokens:      ${zahl(v.eingabeTokens)} (inklusive Cache)`);
    console.log(`Cache gelesen:       ${zahl(v.cacheGelesenTokens)}`);
    console.log(`Cache geschrieben:   ${zahl(v.cacheGeschriebenTokens)}`);
    console.log(`Ausgabe-Tokens:      ${zahl(v.ausgabeTokens)}`);
    console.log(`Kosten gerechnet:    ${v.kostenDollar === null ? "unbekannt, kein Preis im Katalog" : `${v.kostenDollar.toFixed(6)} USD`}`);
    console.log(`Kosten laut Anbieter: ${kosten === null ? "nicht gemeldet" : `${kosten.toFixed(6)} USD`}`);
    return Promise.resolve();
  };
  // Der Probelauf läuft ohne Datenbank und ohne Person, darum ohne Kostenlimit.
  const ohneLimit: Kostenlimit = { pruefen: () => Promise.resolve({ erreicht: false }) };
  const gateway = gatewayErstellen({ ...zugang, katalog, protokoll, kostenlimit: ohneLimit });
  const auftrag: Auftrag = {
    personId: "probelauf",
    zweck: "gespraech",
    regeln: stabilerBlock(),
    rahmen: "",
    verlauf: [{ rolle: "person", text: FRAGE }],
  };

  console.log(`Probelauf mit ${zugang.anbieter}, Modell ${zugang.modell}. Zwei Aufrufe mit gleichem Anfang.`);
  for (let i = 1; i <= 2; i++) {
    console.log(`\n=== Anfrage ${String(i)}: ${FRAGE}`);
    await gateway.antworten(auftrag, (stueck) => {
      process.stdout.write(stueck);
      return Promise.resolve();
    });
    process.stdout.write("\n");
  }
}

await main();
