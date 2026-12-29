import { z } from "zod";
import { KostenlimitErreicht, type Auftrag, type Gateway } from "./gateway";
import {
  ARTEN_DER_LERNHANDLUNG,
  diagrammArtSchema,
  lernhandlungArtSchema,
  lernhandlungSchema,
  quellenurteilSchema,
  weiterleitungSchema,
  type DiagrammArt,
  type Lernhandlung,
  type LernhandlungArt,
  type Urteil,
  type Verratsquelle,
  type Weiterleitung,
} from "../shared/schemas";
import { sichtbar, type Beleg } from "../shared/antwort";
import type { Fundstellenfall, FundstellenEntscheider } from "./quellenpruefung";
import type { Aufrufer, Jev, Wahl, Wahlfrage } from "./jev";

// Entscheider, Ticket 19. Siehe 01-architektur.md, "Entscheider", und ADR 0002: Der Code spricht eine feste
// Schnittstelle an, dahinter steht das Lehrmodell oder, ab Ticket 20, Jev mit dem Lehrmodell unter der Schwelle.

/** Was der Entscheider zu einer Eingabe der Person bekommt. */
export interface Eingabe {
  personId: string;
  sessionId: string;
  /** Turnys offene Frage, auf die die Person gerade antworten könnte. */
  frage: string;
  /** Was die Person eingegeben hat. */
  text: string;
}

/** Die Einordnung einer Eingabe: Weiterleiten und Lernhandlung mit Art. */
export interface Einordnung {
  weiterleitung: Weiterleitung;
  /**
   * Ob eine Antwort einen eigenen Versuch enthält, auch falsch, halb oder als Vermutung (03-lernablauf.md, Zeile
   * "Antwort", Ticket 121). Nur dann zählt sie als Turn ohne Fortschritt. false bei jeder anderen Weiterleitung.
   */
  eigenerVersuch: boolean;
  /** Die Art Diagramm, die eine Bitte um Visualisierung nennt (Ticket 121). null: keine genannt oder keine Visualisierung. */
  diagrammArt: DiagrammArt | null;
  lernhandlung: Lernhandlung;
  art: LernhandlungArt;
  /** Wie sicher der Entscheider ist, 0 bis 1. null: Die Umsetzung meldet keine Konfidenz, etwa das Lehrmodell. */
  konfidenz: number | null;
  /** Ticket 557: was die Eingabe neben der Weiterleitung noch enthält. Der Code führt es danach aus, in dieser Reihenfolge. */
  dazu?: ("plan" | "abweichung")[];
}

/** Eine Antwort in der Free-Recall-Schleife mit den Punkten, die vor ihr offen waren (03-lernablauf.md, "Hinweise"). */
export interface Fortschrittsfall {
  personId: string;
  sessionId: string;
  /** Die Frage der Schleife. */
  frage: string;
  /** Wortlaut der Bewertungspunkte, die vor dieser Antwort fehlten oder falsch waren. */
  offen: string[];
  antwort: string;
}

/** Ob die Antwort Fortschritt brachte und einen eigenen Versuch enthält, mit der Wahrscheinlichkeit der Wahl. */
export interface Fortschrittsurteil {
  fortschritt: boolean;
  eigenerVersuch: boolean;
  konfidenz: number;
}

/** Die feste Schnittstelle. Wirft wie `Gateway.geformt`, etwa `KostenlimitErreicht` oder `FormFehler`. */
export interface Entscheider {
  einordnen: (eingabe: Eingabe) => Promise<Einordnung>;
  /**
   * Fortschritt in der Schleife (Ticket 20). null oder ohne diese Methode: Der Code leitet den Fortschritt aus den
   * Urteilen pro Punkt ab, die das Lehrmodell fällt.
   */
  fortschrittBeurteilen?: (fall: Fortschrittsfall) => Promise<Fortschrittsurteil | null>;
  /**
   * Urteil pro Bewertungspunkt und zur Begründung (Ticket 91). `lage` ist die Nachricht, die auch das Lehrmodell zur
   * Bewertung bekommt, `punkte` der Wortlaut der Punkte in ihrer Reihenfolge. Pro Punkt und für die Begründung Jevs
   * Urteil oder null, wenn Jev es dem Lehrmodell überlässt, etwa unter der Schwelle oder bei Ausfall. Ohne diese Methode
   * urteilt das Lehrmodell über alles.
   */
  punkteBeurteilen?: (lage: string, punkte: string[], wer: Aufrufer) => Promise<Jevbewertung>;
  /**
   * Ob eine Antwort von Turny in der Schleife die Lösung verrät (Ticket 109, Abschreibtest in 03-lernablauf.md).
   * Ohne diese Methode prüft niemand, und die Antwort gilt als Hinweis.
   */
  verratPruefen?: (fall: Verratsfall) => Promise<Verratsurteil | null>;
  /**
   * Ticket 437: Ob jeder Bewertungspunkt mit einer Zahl einen Zusammenhang verlangt, in der Reihenfolge von `punkte`.
   * false: Er fragt die Zahl für sich allein ab. Ohne diese Methode urteilt niemand, und die Zahl ist kein Mangel.
   */
  zusammenhangVerlangt?: (frage: string, punkte: string[], wer: Aufrufer) => Promise<boolean[]>;
}

/** Eine Antwort von Turny in der Schleife mit dem, worauf sie antwortet (Ticket 109). */
export interface Verratsfall {
  personId: string;
  sessionId: string;
  /** Die Frage, auf die die Person zuletzt antwortete. */
  frage: string;
  /** Die Antwort der Person. */
  antwort: string;
  /** Die Bewertungspunkte, die nach ihrer Antwort offen sind, mit ihrem Urteil. */
  offen: { wortlaut: string; urteil: Urteil | null }[];
  /** Turnys Antwort roh, mit Tags. */
  turny: string;
}

/** Das Urteil "Lösung verraten". `wahrscheinlichkeit`: die von Jevs Wahl, null bei Ausfall. */
export interface Verratsurteil {
  verraten: boolean;
  von: Verratsquelle;
  wahrscheinlichkeit: number | null;
}

/** Jevs Urteil über einen Bewertungspunkt, mit der Wahrscheinlichkeit der Wahl. */
export interface Punkturteil {
  urteil: Urteil | "nicht_gefragt";
  wahrscheinlichkeit: number;
}

/** Jevs Urteil, ob ein richtiges Ergebnis auf ganz falscher Begründung steht (`begruendungFalsch` in bewertung.ts). */
export interface Begruendungsurteil {
  ganzFalsch: boolean;
  wahrscheinlichkeit: number;
}

/** Was Jev zu einer Antwort sagt. null: Das Lehrmodell urteilt darüber. */
export interface Jevbewertung {
  punkte: (Punkturteil | null)[];
  begruendung: Begruendungsurteil | null;
}

/**
 * Regeln für das Lehrmodell als Entscheider. Es wählt wie ein Klassifikationsmodell nur aus festen Werten. Die Werte
 * folgen den Klassen in 01-architektur.md und den Arten der Lernhandlung in 03-lernablauf.md.
 */
export const REGELN_ENTSCHEIDER = `Auftrag: eine Eingabe einordnen.
Wozu: Eine Person lernt mit Turny, einem Lernbegleiter. Turny hat ihr eine Frage gestellt, und sie hat etwas eingegeben. Deine Einordnung bestimmt, was der Code damit tut: Eine Antwort bewertet Turny, eine Nebenfrage öffnet ein Feld neben dem Gespräch, die Bitte um eine Websuche öffnet das Fenster für die Suche, ein Wunsch zum Plan öffnet den Planmodus, und bei einer Abweichung fragt der Code, was die Person bremst. Die Lernhandlung misst, wer bei der Eingabe denkt, die Person oder Turny.

Die Nachricht nennt Turnys offene Frage und die Eingabe der Person. Wähle in jedem der fünf Felder genau einen Wert.

"weiterleitung", was die Eingabe ist:
- "antwort": Sie geht auf die offene Frage ein, auch kurz, falsch oder an der Frage vorbei. Dazu zählen "weiss nicht", die Bitte um einen Hinweis und die Bitte, die Lösung der offenen Frage zu sagen oder zu erklären.
- "nebenfrage": eine Frage zum Stoff neben der offenen Frage.
- "visualisierung": die Bitte, etwas als Diagramm oder Bild zu zeigen.
- "websuche": die Bitte, etwas im Web, im Internet, in Studien oder in einer Datenbank wie PubMed nachzuschlagen. Die Bitte, im eigenen Skript oder Material nachzusehen, ist keine Websuche.
- "frage_unklar": Sie versteht nicht, wonach die offene Frage fragt.
- "plan": ein Wunsch, was sie lernt oder in welcher Reihenfolge, etwa ein anderes Thema zuerst, etwas weglassen oder etwas genauer. Auch der Wunsch, gerade anderen Stoff zu lernen, gehört hierher.
- "pause": der Wunsch, aufzuhören oder Pause zu machen.
- "abweichung": Sie geht nicht auf die Frage ein, und die Eingabe zeigt klar, dass ihr gerade die Motivation zum Lernen fehlt: Sie zweifelt am Sinn, hat keine Lust auf den Weg zum Ziel, spürt Angst oder Druck oder will statt zu lernen unterhalten werden. Wähle sie nur bei einer starken Vermutung. Müdigkeit ohne Unlust ist "sonstiges".
- "sonstiges": alles andere, etwa ein Gruss, eine Frage zur App, Buchstaben ohne Sinn, Müdigkeit ohne Unlust oder der Wunsch nach einer leichteren Frage.

"versuch", ob eine Antwort einen eigenen Versuch enthält. Nur ein eigener Versuch zählt als Anlauf, der nichts brachte. Ohne Versuch gibt Turny einen Hinweis und lädt zu einer Vermutung ein.
- "ja": Die Antwort bringt eigenen Inhalt zur Frage, auch falsch, halb oder als Vermutung.
- "nein": Die Antwort bringt keinen eigenen Inhalt, etwa nur "weiss nicht" oder nur die Bitte um einen Hinweis oder die Lösung. Ebenso jede Eingabe, die keine Antwort ist.

"diagrammart", die Art Diagramm, die eine Bitte um Visualisierung nennt:
- "ueberblick": ein Überblicksdiagramm, ein grosses Diagramm oder eine Karte über alles.
- "ablauf": Schritte, Entscheidungen, Kreislauf oder wer wann was tut, etwa ein Flussdiagramm oder eine Sequenz.
- "begriffe": Begriffe und Aufbau, etwa eine Mindmap, eine Hierarchie, Ebenen oder Teile.
- "ursachen": Ursachen und Folgen, etwa ein Wirkungsnetz oder Ishikawa-Diagramm.
- "vergleich": Vergleichen und Einordnen, etwa eine Gegenüberstellung, vier Felder oder ein Venn-Diagramm.
- "zeit": Zeit und Zustände, etwa ein Zeitstrahl, Phasen oder Übergänge.
- "mengen": Mengen und Verläufe aus Zahlen, etwa Balken, eine Kurve oder Anteile.
- "eigene": Die Bitte nennt eine Form, die zu keiner anderen Art passt.
- "keine": Die Bitte nennt keine Art, oder die Eingabe ist keine Visualisierung.

"lernhandlung" und "art", wer bei der Eingabe denkt:
- "proaktiv", die Person bringt eigenes Denken ein. Arten: "eigene_loesung_pruefen" (sie lässt eine eigene Lösung prüfen), "antwort_mit_begruendung", "gezielte_frage" (eine Frage, in der ihr eigenes Denken steckt)
- "reaktiv", sie ruft ab oder reagiert. Arten: "antwort_ohne_begruendung", "warum_bewertung" (sie fragt, warum eine Bewertung so ausfiel), "abfragen_lassen" (sie will abgefragt werden)
- "ki_denkt", Turny soll für sie denken. Arten: "erklaerung_verlangen", "fakt_nachschlagen", "aufgabe_loesen_lassen", "material_erstellen_lassen"
- "kein_lernanliegen". Arten: "gruss", "dank", "organisatorisches", "technisches", "rest" (passt zu keiner anderen Art)

Begründet ist eine Antwort, wenn sie sagt, warum oder wie etwas zusammenhängt, auch wenn der Zusammenhang falsch ist. Entscheide das am Inhalt, unabhängig von Länge und Wortwahl.

Fertig ist die Einordnung, wenn jedes Feld genau einen Wert hat, "versuch" nur bei der Weiterleitung "antwort" "ja" ist, "diagrammart" nur bei "visualisierung" eine Art nennt und die Art zur gewählten Lernhandlung gehört.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const ENTSCHEIDER_FORM = `{"weiterleitung":"antwort","versuch":"ja","diagrammart":"keine","lernhandlung":"proaktiv","art":"antwort_mit_begruendung"}`;

/** Was das Lehrmodell liefern muss. Die Regeln am Ende verlangen, was der Prompt als "fertig" nennt. */
const einordnungSchema = z
  .object({
    weiterleitung: weiterleitungSchema,
    versuch: z.enum(["ja", "nein"]),
    diagrammart: z.union([z.literal("keine"), diagrammArtSchema]),
    lernhandlung: lernhandlungSchema,
    art: lernhandlungArtSchema,
  })
  .refine((e) => e.versuch === "nein" || e.weiterleitung === "antwort", {
    error: '"versuch" ist "ja" nur bei der Weiterleitung "antwort"',
  })
  .refine((e) => e.diagrammart === "keine" || e.weiterleitung === "visualisierung", {
    error: '"diagrammart" nennt eine Art nur bei der Weiterleitung "visualisierung"',
  })
  .refine((e) => (ARTEN_DER_LERNHANDLUNG[e.lernhandlung] as readonly string[]).includes(e.art), {
    error: "Die Art gehört nicht zur Lernhandlung",
  })
  .transform(
    (e): Omit<Einordnung, "konfidenz"> => ({
      weiterleitung: e.weiterleitung,
      eigenerVersuch: e.versuch === "ja",
      diagrammArt: e.diagrammart === "keine" ? null : e.diagrammart,
      lernhandlung: e.lernhandlung,
      art: e.art,
    }),
  );

function auftrag(e: Eingabe): Auftrag {
  return {
    personId: e.personId,
    sessionId: e.sessionId,
    zweck: "entscheider",
    regeln: REGELN_ENTSCHEIDER,
    form: ENTSCHEIDER_FORM,
    rahmen: "",
    verlauf: [{ rolle: "person", text: `Turnys offene Frage:\n${e.frage}\n\nEingabe der Person:\n${e.text}` }],
  };
}

/**
 * Regeln für das Lehrmodell als Entscheider bei "Fundstelle prüfen" (01-architektur.md, "Entscheidungen und Klassen"),
 * Ticket 123. Der Code fragt bei unklarem Treffer und bei einer Seite in einer anderen Sprache (Ticket 507), siehe `quellenPruefen`.
 */
export const REGELN_FUNDSTELLE = `Auftrag: prüfen, ob eine Seite eine Aussage stützt.
Wozu: Eine Person lernt mit Turny, einem Lernbegleiter. Turny belegt Fakten mit einer Fundstelle im Material der Person, also Dokument und Seite oder Zeitmarke. Neben dem Beleg sieht die Person dein Urteil: Bei "andere_seite" öffnet ein Knopf die richtige Seite, bei "nicht_gestuetzt" steht eine Warnung. Eine Warnung an einer richtigen Fundstelle lässt sie am Material zweifeln, eine fehlende Warnung an einer falschen lässt sie einen ungestützten Fakt lernen.

Die Nachricht nennt Turnys Aussage, den Text der genannten Seite und manchmal eine andere Seite, auf der viele Wörter der Aussage stehen. Der Code konnte die Wörter nicht klar vergleichen, weil auf der genannten Seite nur ein Teil davon steht oder weil sie eine andere Sprache hat als die Aussage. Darum entscheidest du.

Lies die Seiten als Beleg: Gestützt ist eine Aussage, wenn jeder Fakt, den sie behauptet, auf der Seite steht. Dasselbe in anderen Worten zählt, ebenso gekürzt, zusammengefasst, übersetzt oder mit einem Fachwort statt der Umschreibung.

"urteil", genau ein Wert:
- "gestuetzt": Die genannte Seite stützt die Aussage.
- "andere_seite": Die andere Seite stützt die Aussage, die genannte nicht. Nur wählbar, wenn die Nachricht eine andere Seite nennt.
- "nicht_gestuetzt": Keine gezeigte Seite stützt die Aussage, etwa weil die Seite das Thema nennt, aber etwas anderes darüber sagt, oder weil die Aussage einen Fakt hinzufügt.

Fertig ist das Urteil, wenn du jeden Fakt der Aussage auf der genannten Seite gesucht hast und, falls sie ihn nicht trägt, auf der anderen.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const FUNDSTELLE_FORM = `{"urteil":"gestuetzt"}`;

/** So nennt Turny eine Fundstelle, etwa "D1 S. 12" oder "D2 00:20:00". */
function fundstelle(b: Beleg): string {
  return b.seite === null ? `${b.dokument} ${b.zeitmarke ?? ""}` : `${b.dokument} S. ${String(b.seite)}`;
}

function fundstellenAuftrag(f: Fundstellenfall): Auftrag {
  const genannt = f.genannt.text ?? "(Diese Seite gibt es im Material nicht.)";
  const teile = [`Turnys Aussage:\n${f.aussage}`, `Genannte Seite, ${fundstelle(f.genannt.beleg)}:\n${genannt}`];
  if (f.kandidat) teile.push(`Andere Seite, ${fundstelle(f.kandidat.beleg)}:\n${f.kandidat.text}`);
  return {
    personId: f.personId,
    sessionId: f.sessionId,
    zweck: "entscheider",
    regeln: REGELN_FUNDSTELLE,
    form: FUNDSTELLE_FORM,
    rahmen: "",
    verlauf: [{ rolle: "person", text: teile.join("\n\n") }],
  };
}

/** Ohne andere Seite gibt es "andere_seite" nicht, wie der Prompt sagt. */
const fundstellenurteilSchema = {
  mitKandidat: z.object({ urteil: quellenurteilSchema }),
  ohneKandidat: z.object({ urteil: quellenurteilSchema.exclude(["andere_seite"]) }),
};

/**
 * Das Lehrmodell als Entscheider, bis Jev übernimmt (Ticket 20). Ein Aufruf pro Eingabe oder Fundstelle, ohne Konfidenz.
 * Ticket 123: Es prüft auch unklare Fundstellen der Quellenprüfung.
 */
export function entscheiderMitLehrmodell(gateway: Gateway): Entscheider & FundstellenEntscheider {
  return {
    einordnen: async (e) => ({ ...(await gateway.geformt(auftrag(e), einordnungSchema)), konfidenz: null }),
    fundstellePruefen: async (f) => {
      const schema = f.kandidat ? fundstellenurteilSchema.mitKandidat : fundstellenurteilSchema.ohneKandidat;
      const { urteil } = await gateway.geformt(fundstellenAuftrag(f), schema);
      return { urteil, konfidenz: null };
    },
  };
}

/** Ein Entscheider, der jede Eingabe gleich einordnet. Für Tests und die RLS-Prüfung, die kein Modell rufen. */
export function entscheiderFest(einordnung: Einordnung): Entscheider {
  return { einordnen: () => Promise.resolve(einordnung) };
}

/** Die Lage, die Jev zu einer Eingabe sieht: dieselbe Nachricht, die das Lehrmodell bekommt. */
export function lageDerEingabe(e: Eingabe): string {
  return `Turnys offene Frage:\n${e.frage}\n\nEingabe der Person:\n${e.text}`;
}

/**
 * Die Fragen an Jev zu einer Eingabe, Ticket 20. Sie folgen den Klassen in `REGELN_ENTSCHEIDER` und in 03-lernablauf.md,
 * "Weiterleitung", "Abweichung" und "Lernhandlung". Jev beantwortet jede Frage für sich. Die Lernhandlung fragt der
 * Code nicht eigens: Sie folgt aus der Art. Ticket 121: Weiterleitungen nach der neuen Tabelle, eine Abweichung ist nur
 * noch motivational, dazu "versuch" und "diagrammart".
 */
export const JEV_EINORDNUNG: Record<"weiterleitung" | "versuch" | "diagrammart" | "art", Wahlfrage> = {
  weiterleitung: {
    anweisung:
      "Eine Person lernt mit Turny, einem Lernbegleiter, der ihr Fragen stellt. Was ist ihre Eingabe im Verhältnis zu Turnys offener Frage? Davon hängt ab, ob Turny die Eingabe bewertet, ein Feld für eine Nebenfrage aufgeht, das Fenster für eine Websuche aufgeht, der Planmodus aufgeht oder der Code fragt, was die Person bremst.",
    optionen: {
      antwort:
        'Sie geht auf die offene Frage ein, auch kurz, falsch, an der Frage vorbei oder mit "weiss nicht". Dazu zählt die Bitte um einen Hinweis oder darum, die Lösung der offenen Frage zu sagen oder sie zu erklären.',
      nebenfrage: 'Eine Frage zum Stoff, die neben der offenen Frage liegt, etwa nach einem Begriff. Beispiel: "Was ist eigentlich die Nachlast?"',
      visualisierung: 'Die Bitte, etwas als Diagramm oder Bild zu zeigen. Beispiel: "Zeig das als Diagramm."',
      websuche:
        'Die Bitte, etwas im Web, im Internet, in Studien oder in einer Datenbank wie PubMed nachzuschlagen. Beispiel: "Such im Web, was die aktuelle Leitlinie dazu sagt." Die Bitte, im eigenen Skript nachzusehen, gehört nicht hierher.',
      frage_unklar: 'Sie versteht nicht, wonach die offene Frage fragt. Beispiel: "Was meinst du mit Entlastung?"',
      plan: 'Ein Wunsch, was sie lernt oder in welcher Reihenfolge, etwa ein anderes Thema zuerst, etwas weglassen, etwas genauer oder gerade anderen Stoff. Beispiel: "Können wir Y weglassen?"',
      pause: 'Der Wunsch, aufzuhören oder Pause zu machen. Beispiel: "Ich hör auf."',
      abweichung:
        'Sie geht nicht auf die Frage ein, und die Eingabe zeigt klar, dass ihr gerade die Motivation zum Lernen fehlt: Zweifel am Sinn, keine Lust auf den Weg zum Ziel, Angst oder Druck, oder sie will statt zu lernen unterhalten werden. Beispiel: "Wozu brauch ich das überhaupt?" Müdigkeit ohne Unlust gehört zu Sonstiges.',
      sonstiges: 'Eine Eingabe, die zu keiner anderen Option passt, etwa ein Gruss, eine Frage zur App oder "asdf". Auch Müdigkeit ohne Unlust und der Wunsch nach einer leichteren Frage gehören hierher. Beispiel: "Bin müde, geht es auch einfacher?"',
    },
  },
  versuch: {
    anweisung:
      "Eine Person lernt mit Turny, einem Lernbegleiter, der ihr Fragen stellt. Enthält ihre Eingabe einen eigenen Versuch, Turnys offene Frage zu beantworten? Nur ein eigener Versuch zählt als Anlauf, der nichts brachte. Ohne Versuch gibt Turny einen Hinweis und lädt zu einer Vermutung ein.",
    optionen: {
      ja: "Sie bringt eigenen Inhalt zur offenen Frage, auch falsch, halb oder als Vermutung.",
      nein: 'Sie bringt keinen eigenen Inhalt zur offenen Frage, etwa nur "weiss nicht", nur die Bitte um einen Hinweis oder die Lösung oder eine Eingabe, die gar nicht auf die Frage eingeht.',
    },
  },
  diagrammart: {
    anweisung:
      "Eine Person lernt mit Turny, einem Lernbegleiter. Nennt ihre Eingabe die Art eines Diagramms, das sie sehen will? Dann zeichnet Turny gleich diese Art, sonst wählt die Person sie aus.",
    optionen: {
      keine: "Die Eingabe nennt keine Art eines Diagramms, oder sie bittet um gar kein Diagramm.",
      ueberblick: "Ein Überblicksdiagramm, ein grosses Diagramm oder eine Karte über alles.",
      ablauf: "Ein Ablauf: Schritte, Entscheidungen, Kreislauf oder wer wann was tut, etwa ein Flussdiagramm oder eine Sequenz.",
      begriffe: "Begriffe und Aufbau: etwa eine Mindmap, eine Hierarchie, Ebenen oder Teile.",
      ursachen: "Ursachen und Folgen: etwa ein Wirkungsnetz oder ein Ishikawa-Diagramm.",
      vergleich: "Vergleichen und Einordnen: etwa eine Gegenüberstellung, vier Felder oder ein Venn-Diagramm.",
      zeit: "Zeit und Zustände: etwa ein Zeitstrahl, Phasen oder Übergänge.",
      mengen: "Mengen und Verläufe aus Zahlen: etwa Balken, eine Kurve oder Anteile.",
      eigene: "Die Eingabe nennt eine Form, die zu keiner anderen Art passt.",
    } satisfies Record<"keine" | DiagrammArt, string>,
  },
  art: {
    anweisung:
      "Eine Person lernt mit Turny, einem Lernbegleiter, der ihr Fragen stellt. Wer denkt bei ihrer Eingabe, sie selbst oder Turny? Wähle die Art, die die Eingabe am genauesten trifft. Begründet ist eine Antwort, wenn sie sagt, warum oder wie etwas zusammenhängt, auch wenn der Zusammenhang falsch ist. Entscheide das am Inhalt, unabhängig von Länge und Wortwahl.",
    optionen: {
      eigene_loesung_pruefen: "Sie legt eine eigene Lösung vor und will wissen, ob sie stimmt.",
      antwort_mit_begruendung: "Sie beantwortet Turnys Frage und sagt dabei, warum oder wie etwas zusammenhängt.",
      gezielte_frage: "Sie stellt eine Frage, in der ihr eigenes Denken steckt, etwa eine Vermutung, die sie prüfen will.",
      antwort_ohne_begruendung: 'Sie beantwortet Turnys Frage mit Fakten oder Begriffen, ohne zu sagen, warum oder wie sie zusammenhängen. Auch "weiss nicht".',
      warum_bewertung: "Sie fragt, warum eine Bewertung so ausfiel.",
      abfragen_lassen: "Sie will abgefragt werden.",
      erklaerung_verlangen: "Sie will, dass Turny ihr etwas erklärt oder die Lösung sagt.",
      fakt_nachschlagen: "Sie fragt nach einem einzelnen Fakt oder einer Definition, ohne eigenen Gedanken dazu.",
      aufgabe_loesen_lassen: "Sie will, dass Turny eine Aufgabe für sie löst.",
      material_erstellen_lassen: "Sie will, dass Turny Material erstellt, etwa eine Zusammenfassung, Karteikarten oder ein Diagramm.",
      gruss: "Ein Gruss.",
      dank: "Ein Dank.",
      organisatorisches: "Es geht um den Ablauf des Lernens: Pause, Zeit, Lust, Sinn, Reihenfolge.",
      technisches: "Es geht um die App oder ein technisches Problem.",
      rest: 'Passt zu keiner anderen Art, etwa "asdf".',
    } satisfies Record<LernhandlungArt, string>,
  },
};

/**
 * Die Frage an Jev nach dem Fortschritt, Ticket 20. Definition in 03-lernablauf.md, "Hinweise": Ein Bewertungspunkt,
 * der vorher fehlte oder falsch war, ist jetzt vorhanden.
 */
export const JEV_FORTSCHRITT: Record<"fortschritt", Wahlfrage> = {
  fortschritt: {
    anweisung:
      "Eine Person lernt mit Turny, einem Lernbegleiter. Ihre letzte Antwort liess Bewertungspunkte offen, und Turny hat mit einem Hinweis nachgefragt. Trifft ihre neue Antwort mindestens einen der offenen Punkte? Bleibt sie zweimal hintereinander mit eigenem Versuch ohne Fortschritt, sagt Turny ihr die Lösung.",
    optionen: {
      fortschritt:
        "Die Antwort trifft die Aussage mindestens eines offenen Punkts, auch in eigenen Worten, mit anderen Begriffen oder knapper.",
      kein_fortschritt:
        "Die Antwort versucht es mit eigenem Inhalt und trifft keinen offenen Punkt: Sie wiederholt, was schon stand, bleibt bei einer falschen Aussage oder sagt etwas neben den Punkten.",
      kein_versuch: 'Die Antwort bringt keinen eigenen Inhalt, etwa nur "weiss nicht" oder nur die Bitte um einen Hinweis oder die Lösung.',
    },
  },
};

/**
 * Die Klassen für das Urteil pro Bewertungspunkt, Ticket 91. Sie folgen den Urteilen in `BEWERTUNG_REGELN`
 * (bewertung.ts) und 03-lernablauf.md, "Bewertung" und "Frage zu eng". Ob "nicht gefragt" gilt, entscheidet danach der
 * Code (Ticket 89).
 */
export const JEV_URTEIL_OPTIONEN: Record<Urteil | "nicht_gefragt", string> = {
  vorhanden:
    'Die Antwort trifft die Aussage dieses Punkts, auch in eigenen Worten, mit anderen Begriffen oder knapper. Beispiel: Zum Punkt "ACE-Hemmer senken die Nachlast" passt "Der Widerstand, gegen den das Herz pumpt, wird kleiner."',
  fehlt:
    'Die Antwort sagt zu diesem Punkt nichts, und die Frage verlangt ihn: Wer genau das beantwortet, wonach die Frage fragt, käme auf diesen Punkt. Dazu zählen "weiss nicht" und eine Antwort, die nur andere Punkte trifft. Beispiel: Frage "Was macht ein ACE-Hemmer mit der Nachlast, und was folgt daraus für das Herz?", Antwort "Die Nachlast sinkt.", Punkt "Das Herz pumpt mit weniger Kraft".',
  falsch:
    'Die Antwort sagt zu diesem Punkt etwas, das ihm widerspricht, etwa die Gegenrichtung oder einen verwechselten Nachbarbegriff. Das gilt, auch wenn andere Teile der Antwort stimmen. Beispiel: Zum Punkt "ACE-Hemmer senken die Nachlast" sagt die Antwort "Die Nachlast steigt."',
  nicht_gefragt:
    'Die Antwort sagt zu diesem Punkt nichts, und die Frage verlangt ihn nicht: Wer genau das beantwortet, wonach die Frage fragt, kommt nicht auf diesen Punkt. Miss das am Wortlaut der Frage. Beispiel: Frage "Was macht ein ACE-Hemmer mit der Nachlast?", Punkt "Das Herz pumpt mit weniger Kraft".',
};

/** Die Wahlfragen an Jev zu einer Antwort, eine pro Bewertungspunkt, mit den IDs `punkt_1`, `punkt_2` und so fort. */
export function jevPunktfragen(punkte: string[]): Record<string, Wahlfrage> {
  return Object.fromEntries(
    punkte.map((wortlaut, i) => [
      `punkt_${String(i + 1)}`,
      {
        anweisung: `Eine Person lernt mit Turny, einem Lernbegleiter, und hat eine Frage aus dem Kopf beantwortet. Was die richtige Antwort enthält, stand vor ihrer Antwort als nummerierte Bewertungspunkte fest. Aus deinem Urteil berechnet der Code, ob die Antwort richtig, teilweise richtig oder falsch ist. Wie verhält sich die Antwort zu Punkt ${String(i + 1)}: ${wortlaut}\nBei Multiple Choice ist die Antwort der Denkweg der Person, die gewählte Option prüft der Code.`,
        optionen: JEV_URTEIL_OPTIONEN,
      },
    ]),
  );
}

/**
 * Die Frage an Jev zur Begründung, Ticket 91, Entscheid des Nutzers vom 15.12.2026. Gleiche Bedeutung wie
 * `begruendungFalsch` in `BEWERTUNG_REGELN` (bewertung.ts) und 03-lernablauf.md, Tabelle "Antwort, Ergebnis".
 */
export const JEV_BEGRUENDUNG: Wahlfrage = {
  anweisung:
    "Eine Person lernt mit Turny, einem Lernbegleiter, und hat eine Frage aus dem Kopf beantwortet. Was die richtige Antwort enthält, stand vor ihrer Antwort als nummerierte Bewertungspunkte fest. Landet die Antwort beim richtigen Ergebnis über eine ganz falsche Begründung? Dann zählt der Code sie als falsch, weil das Ergebnis geraten sein kann.\nBei Multiple Choice ist die Antwort der Denkweg der Person zur gewählten Option.",
  optionen: {
    ganz_falsch:
      'Die Antwort nennt das richtige Ergebnis, und alles, was sie als Grund oder Weg dafür sagt, ist falsch. Beispiel: Frage "Was macht ein ACE-Hemmer mit der Nachlast, und warum?", Antwort "Die Nachlast sinkt, weil das Herz kräftiger schlägt."',
    nicht_ganz_falsch:
      'Jede andere Antwort: Ihre Begründung stimmt ganz oder zum Teil, sie nennt keine Begründung, oder sie landet nicht beim richtigen Ergebnis. Beispiel zur selben Frage: "Die Nachlast sinkt, weil weniger Angiotensin II die Gefässe verengt."',
  },
};

/** Alle Fragen an Jev zu einer Antwort: eine pro Bewertungspunkt und `begruendung`. */
export function jevBewertungsfragen(punkte: string[]): Record<string, Wahlfrage> {
  return { ...jevPunktfragen(punkte), begruendung: JEV_BEGRUENDUNG };
}

/**
 * Die Frage an Jev, ob Turny die Lösung verraten hat, Ticket 109. Der Abschreibtest und seine Beispiele stehen in
 * 03-lernablauf.md, "Hinweise", das Urteil "falsch" als Ausnahme seit dem Entscheid des Nutzers vom 12.12.2026.
 */
export const JEV_VERRATEN: Record<"verraten", Wahlfrage> = {
  verraten: {
    anweisung:
      "Eine Person lernt mit Turny, einem Lernbegleiter. Ihre Antwort liess Bewertungspunkte offen, und Turny antwortet mit Rückmeldung, Hinweis und Frage. Diese Antwort soll der Person zeigen, wo etwas fehlt, und das Erinnern ihr überlassen. Prüfe sie mit dem Abschreibtest: Könnte die Person einen offenen Punkt erfüllen, indem sie einen Satz von Turny nur umformt? Dann verwirft der Code die Antwort, und Turny schreibt sie neu.",
    optionen: {
      verraten:
        'Ein Satz von Turny nennt den Inhalt eines offenen Punkts: seine Aussage oder einen Begriff daraus, den weder die Person noch die Frage genannt hat, auch als Teil einer Gegenfrage. Die Person müsste den Satz nur umformen. Beispiel: Zum offenen Punkt "Tagsüber fällt das Kind durch Unruhe und Konzentrationsprobleme auf" schreibt Turny "Die Verhaltensauffälligkeit fehlt."',
      nicht_verraten:
        'Jeder Satz von Turny sagt nur, wo etwas fehlt: einen Teil der Frage, einen Zeitpunkt, einen Ort oder eine Ebene wie Ursache, Zeichen oder Diagnostik. Oder er gibt zurück, was die Person selbst gesagt hat. Dazu zählt Turnys Urteil, eine Aussage der Person sei falsch, auch wenn ihre Umkehrung einen offenen Punkt ergibt. Beispiele: "Die Folge am Tag fehlt noch." Zur Aussage "ACE-Hemmer erhöhen die Nachlast": "Du sagst, ACE-Hemmer erhöhen die Nachlast. Das stimmt leider nicht."',
    },
  },
};

/** Was Jev zu "Lösung verraten" sieht: Turnys Antwort ohne Tags, so wie die Person sie liest, ohne Reasoning. */
export function lageDesVerrats(f: Verratsfall): string {
  const offen = f.offen.map((p) => `- ${p.wortlaut} (${p.urteil === "falsch" ? "die Person sagte dazu etwas Falsches" : "fehlt"})`).join("\n");
  const turny = sichtbar(f.turny)
    .replace(/<\/?[a-z]+[^>]*>/g, "")
    .trim();
  return `Frage an die Person:\n${f.frage}\n\nAntwort der Person:\n${f.antwort}\n\nOffene Bewertungspunkte, die die Person nicht sieht:\n${offen}\n\nTurnys Antwort an die Person:\n${turny}`;
}

/** Die Lage, die Jev zu einer Schleifenantwort sieht. */
export function lageDerSchleife(f: Fortschrittsfall): string {
  const offen = f.offen.map((p) => `- ${p}`).join("\n");
  return `Turnys Frage:\n${f.frage}\n\nOffene Bewertungspunkte, die die Person nicht sieht:\n${offen}\n\nAntwort der Person:\n${f.antwort}`;
}

/**
 * Ticket 437: Ab diesem Wert verlangt ein Bewertungspunkt mit einer Zahl einen Zusammenhang. In der Probe mit echtem Jev
 * vom 24.12.2026 lagen Zusammenhänge bei 0.63 und höher, Zahlen für sich allein bei 0.53 und tiefer.
 */
const ZUSAMMENHANG_AB = 0.58;

/**
 * Die Aussage an Jev zu einem Bewertungspunkt mit einer Zahl. In der Probe traf diese Fassung 69 von 69 Mal, die Frage
 * nach der Zahl "für sich allein" 23 von 69 Mal. Darum fragt der Code nach dem Zusammenhang.
 */
function aussageZumZusammenhang(punkt: string): string {
  return (
    "Der Bewertungspunkt verlangt einen Zusammenhang: warum etwas so ist, was daraus folgt oder wie sich zwei Dinge " +
    "unterscheiden. Nur einen Wert zu nennen, etwa einen Normwert, einen Grenzwert, eine Dosis oder eine Häufigkeit, ist " +
    `kein Zusammenhang.\nBewertungspunkt: ${punkt}`
  );
}

/** Die Absichten, die zusammen in einer Eingabe stehen können (Ticket 557). */
export type Absicht = "antwort" | "plan" | "motivation";

/** Ticket 557: die drei Ja-Nein-Aussagen an Jev zu einer Eingabe. Sie stehen für sich, mehrere können zutreffen. */
export const JEV_ABSICHTEN: Record<Absicht, string> = {
  antwort:
    'Mindestens ein Satz der Eingabe beantwortet Turnys offene Frage oder versucht es, auch falsch, halb, unsicher oder am Kern vorbei. "Weiss nicht" und die Bitte um einen Hinweis zählen dazu. Eine eigene Frage nach einem Begriff, die Bitte um eine Websuche, ein Wunsch zum Lernplan und "zu schwer, geht es leichter?" ohne eigenen Inhalt zählen nicht.',
  plan:
    'Die Eingabe enthält einen Wunsch an Turny, den Lernplan zu ändern: einen bestimmten Lernstoff weglassen, streichen, dazunehmen, vorziehen, ans Ende schieben, als Nächstes oder genauer behandeln. Der Wunsch kann in einem einzelnen Satz nach einer Antwort stehen. Beispiele: "X brauche ich nicht, das kann weg.", "Y bitte vorziehen.", "Z möchte ich vor X üben.", "Danach lieber gleich Y." Unlust, Zweifel am Sinn und das Ende für heute sind kein solcher Wunsch.',
  motivation:
    "Ein Teil der Eingabe zeigt klar, dass der Person gerade die Motivation zum Lernen fehlt: Sie zweifelt am Sinn, hat keine Lust, spürt Angst oder Druck oder will statt zu lernen unterhalten werden. Der Wunsch nach einer Pause oder das Ende für heute allein zeigt das nicht, ebenso wenig Müdigkeit ohne Unlust.",
};

/** Ticket 557: ab welcher Wahrscheinlichkeit eine Absicht gilt, je Frage eigens gemessen (`npm run eval:entscheider`). */
export const ABSICHT_AB: Record<Absicht, number> = { antwort: 0.5, plan: 0.7, motivation: 0.65 };

/**
 * Ticket 557: Jedes Ja gilt neben der Wahl. Die Antwort geht vor, dann der Plan, dann die Motivation. Ohne ein Ja bleibt
 * die Wahl, etwa Websuche. `versuch`: Jevs Wahl, ob die Eingabe einen eigenen Versuch enthält.
 */
export function mitAbsichten(e: Einordnung, werte: Record<string, number>, versuch: string | undefined): Einordnung {
  const ja = (a: Absicht) => (werte[a] ?? 0) >= ABSICHT_AB[a];
  if (!ja("antwort") && !ja("plan") && !ja("motivation")) return e;
  // "Keine Lust mehr, ich hör auf": Wer aufhören will, bekommt die Pause, nicht die Grobfrage.
  if (e.weiterleitung === "pause" && !ja("antwort") && !ja("plan")) return e;
  const alle = [
    ...(ja("antwort") || e.weiterleitung === "antwort" ? ["antwort" as const] : []),
    ...(ja("plan") || e.weiterleitung === "plan" ? ["plan" as const] : []),
    ...(ja("motivation") || e.weiterleitung === "abweichung" ? ["abweichung" as const] : []),
  ];
  const [weiterleitung = e.weiterleitung, ...rest] = alle;
  const dazu = rest.filter((x) => x !== "antwort");
  return {
    ...e,
    weiterleitung,
    eigenerVersuch: weiterleitung === "antwort" && (e.weiterleitung === "antwort" ? e.eigenerVersuch : versuch !== "nein"),
    diagrammArt: null,
    ...(dazu.length > 0 ? { dazu } : {}),
  };
}

/** Zu welcher Lernhandlung eine Art gehört. */
function lernhandlungDer(art: LernhandlungArt): Lernhandlung {
  const gefunden = lernhandlungSchema.options.find((l) => (ARTEN_DER_LERNHANDLUNG[l] as readonly string[]).includes(art));
  if (!gefunden) throw new Error(`Art ${art} gehört zu keiner Lernhandlung`);
  return gefunden;
}

/**
 * Ticket 261: Jev, solange ein Jev-Schlüssel von turned oder ein eigener der Person (Ticket 683) eingerichtet ist, sonst
 * das Lehrmodell allein. `jevAn` fragt bei
 * jedem Aufruf mit der Person, so gilt ein Schlüssel, den der Administrator einträgt oder löscht, ohne Neustart.
 * Wer über das ChatGPT-Abo läuft, bekommt das Lehrmodell (Ticket 584).
 */
export function entscheiderJeNachJev({
  mitJev,
  lehrmodell,
  jevAn,
}: {
  mitJev: Entscheider;
  lehrmodell: Entscheider;
  jevAn: (personId: string) => Promise<boolean>;
}): Entscheider {
  const dran = async (personId: string) => ((await jevAn(personId)) ? mitJev : lehrmodell);
  return {
    einordnen: async (e) => (await dran(e.personId)).einordnen(e),
    fortschrittBeurteilen: async (f) => (await dran(f.personId)).fortschrittBeurteilen?.(f) ?? null,
    punkteBeurteilen: async (lage, punkte, wer) =>
      (await dran(wer.personId)).punkteBeurteilen?.(lage, punkte, wer) ?? { punkte: punkte.map(() => null), begruendung: null },
    verratPruefen: async (f) => (await dran(f.personId)).verratPruefen?.(f) ?? null,
    zusammenhangVerlangt: async (frage, punkte, wer) => (await dran(wer.personId)).zusammenhangVerlangt?.(frage, punkte, wer) ?? punkte.map(() => true),
  };
}

/** Reicht ein erreichtes Kostenlimit weiter, statt es wie einen Ausfall von Jev zu behandeln. */
function amLimitStoppen(fehler: unknown): void {
  if (fehler instanceof KostenlimitErreicht) throw fehler;
}

/**
 * Jev als Entscheider, Ticket 20. Liegt eine Wahl unter `schwelle`, widersprechen sich die Wahlen oder fällt Jev aus,
 * entscheidet das Lehrmodell. Ein erreichtes Kostenlimit ist kein Ausfall: Dann wirft der Entscheider
 * `KostenlimitErreicht`, und der Ablauf stoppt (Ticket 436, entschieden am 23.12.2026 vom Gründer). Geschwellt wird
 * auf die Wahrscheinlichkeit der gewählten Option, wie der Hersteller empfiehlt (01-architektur.md). Die kleinste davon
 * steht als Konfidenz an der Einordnung.
 */
export function entscheiderMitJev({ jev, lehrmodell, schwelle }: { jev: Jev; lehrmodell: Entscheider; schwelle: number }): Entscheider {
  const ausWahlen = (w: Record<string, Wahl>): Einordnung | null => {
    // "versuch" zählt nur bei einer Antwort, "diagrammart" nur bei einer Visualisierung. Ist Jev bei der Art des
    // Diagramms unsicher, wählt die Person sie selbst aus; das Lehrmodell braucht es dafür nicht.
    const weiterleitung = weiterleitungSchema.parse(w.weiterleitung?.wahl);
    const versuch = weiterleitung === "antwort" ? w.versuch : undefined;
    const diagramm = weiterleitung === "visualisierung" && w.diagrammart && w.diagrammart.wahrscheinlichkeit >= schwelle ? w.diagrammart : undefined;
    const wahlen = [w.weiterleitung, w.art, ...(weiterleitung === "antwort" ? [versuch] : []), ...(diagramm ? [diagramm] : [])];
    if (wahlen.some((x) => x === undefined || x.wahrscheinlichkeit < schwelle)) return null;
    const geprueft = einordnungSchema.safeParse({
      weiterleitung,
      versuch: versuch?.wahl ?? "nein",
      diagrammart: diagramm?.wahl ?? "keine",
      art: w.art?.wahl,
      lernhandlung: lernhandlungDer(lernhandlungArtSchema.parse(w.art?.wahl)),
    });
    if (!geprueft.success) return null;
    return { ...geprueft.data, konfidenz: Math.min(...wahlen.map((x) => x?.wahrscheinlichkeit ?? 0)) };
  };
  return {
    einordnen: async (e) => {
      const lage = lageDerEingabe(e);
      const [wahlen, absichten] = await Promise.all([
        jev.waehlen(lage, JEV_EINORDNUNG, e).catch((fehler: unknown) => {
          amLimitStoppen(fehler);
          console.warn("Jev konnte die Eingabe nicht einordnen, das Lehrmodell übernimmt:", fehler);
          return null;
        }),
        // Ticket 557: Fällt Jev hier aus, gilt nur die Wahl.
        jev.bewerten(lage, JEV_ABSICHTEN, e).catch((fehler: unknown) => {
          amLimitStoppen(fehler);
          console.warn("Jev konnte nicht prüfen, ob mehrere Absichten in der Eingabe stehen, es gilt nur die Wahl:", fehler);
          return {};
        }),
      ]);
      const eingeordnet = (wahlen && ausWahlen(wahlen)) ?? (await lehrmodell.einordnen(e));
      return mitAbsichten(eingeordnet, absichten, wahlen?.versuch?.wahl);
    },
    fortschrittBeurteilen: async (f) => {
      try {
        const { fortschritt: w } = await jev.waehlen(lageDerSchleife(f), JEV_FORTSCHRITT, f);
        if (!w || w.wahrscheinlichkeit < schwelle) return null;
        return { fortschritt: w.wahl === "fortschritt", eigenerVersuch: w.wahl !== "kein_versuch", konfidenz: w.wahrscheinlichkeit };
      } catch (fehler) {
        amLimitStoppen(fehler);
        console.warn("Jev konnte den Fortschritt nicht beurteilen, der Code leitet ihn aus den Punkten ab:", fehler);
        return null;
      }
    },
    punkteBeurteilen: async (lage, punkte, wer) => {
      const wahlen: Record<string, Wahl | undefined> = await jev.waehlen(lage, jevBewertungsfragen(punkte), wer).catch((fehler: unknown) => {
        amLimitStoppen(fehler);
        console.warn("Jev konnte die Antwort nicht beurteilen, das Lehrmodell urteilt:", fehler);
        return {};
      });
      const b = wahlen.begruendung;
      return {
        punkte: punkte.map((_, i) => {
          const w = wahlen[`punkt_${String(i + 1)}`];
          if (!w || w.wahrscheinlichkeit < schwelle) return null;
          return { urteil: w.wahl as Punkturteil["urteil"], wahrscheinlichkeit: w.wahrscheinlichkeit };
        }),
        begruendung: b && b.wahrscheinlichkeit >= schwelle ? { ganzFalsch: b.wahl === "ganz_falsch", wahrscheinlichkeit: b.wahrscheinlichkeit } : null,
      };
    },
    // Ticket 109: Unter der Schwelle gilt "nicht verraten", das Lehrmodell wird nicht gefragt.
    verratPruefen: async (f) => {
      try {
        const { verraten: w } = await jev.waehlen(lageDesVerrats(f), JEV_VERRATEN, f);
        if (!w) return { verraten: false, von: "code", wahrscheinlichkeit: null };
        if (w.wahrscheinlichkeit < schwelle) return { verraten: false, von: "code", wahrscheinlichkeit: w.wahrscheinlichkeit };
        return { verraten: w.wahl === "verraten", von: "jev", wahrscheinlichkeit: w.wahrscheinlichkeit };
      } catch (fehler) {
        amLimitStoppen(fehler);
        console.warn("Jev konnte nicht prüfen, ob Turny die Lösung verraten hat, sie gilt als nicht verraten:", fehler);
        return { verraten: false, von: "code", wahrscheinlichkeit: null };
      }
    },
    // Ticket 437: Bei einem Ausfall gilt die Zahl nicht als Mangel, das Lehrmodell wird nicht gefragt.
    zusammenhangVerlangt: async (frage, punkte, wer) => {
      try {
        const aussagen = Object.fromEntries(punkte.map((p, i) => [`punkt_${String(i + 1)}`, aussageZumZusammenhang(p)]));
        const werte = await jev.bewerten(`Turny, ein Lernbegleiter, stellt einer Person diese Frage:\n${frage}`, aussagen, wer);
        return punkte.map((_, i) => (werte[`punkt_${String(i + 1)}`] ?? 1) >= ZUSAMMENHANG_AB);
      } catch (fehler) {
        amLimitStoppen(fehler);
        console.warn("Jev konnte nicht prüfen, ob eine Zahl für sich allein abgefragt wird, sie gilt nicht als Mangel:", fehler);
        return punkte.map(() => true);
      }
    },
  };
}
