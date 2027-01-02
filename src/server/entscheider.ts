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

// Entscheider, Ticket 19. Siehe 01-architektur.md, "Entscheider", und ADR 0002: Der Code spricht eine feste
// Schnittstelle an, dahinter steht das Sprachmodell der Person. Ein eigenes Entscheidungsmodell gibt es seit Ticket 693
// nicht mehr (ADR 0016).

/** Für wen der Entscheider urteilt. */
export interface Aufrufer {
  personId: string;
  sessionId: string | null;
}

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

/** Die feste Schnittstelle. Wirft wie `Gateway.geformt`, etwa `KostenlimitErreicht` oder `FormFehler`. */
export interface Entscheider {
  einordnen: (eingabe: Eingabe) => Promise<Einordnung>;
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

/** Das Urteil "Lösung verraten". `wahrscheinlichkeit` null: Der Entscheider meldet keine. */
export interface Verratsurteil {
  verraten: boolean;
  von: Verratsquelle;
  wahrscheinlichkeit: number | null;
}

/** Die Absichten, die zusammen in einer Eingabe stehen können (Ticket 557). */
type Absicht = "antwort" | "plan" | "motivation";

/** Ticket 557: die drei Ja-Nein-Aussagen zu einer Eingabe. Sie stehen für sich, mehrere können zutreffen. */
const ABSICHTEN: Record<Absicht, string> = {
  antwort:
    'Mindestens ein Satz der Eingabe beantwortet Turnys offene Frage oder versucht es, auch falsch, halb, unsicher oder am Kern vorbei. "Weiss nicht" und die Bitte um einen Hinweis zählen dazu. Eine eigene Frage nach einem Begriff, die Bitte um eine Websuche, ein Wunsch zum Lernplan und "zu schwer, geht es leichter?" ohne eigenen Inhalt zählen nicht.',
  plan:
    'Die Eingabe enthält einen Wunsch an Turny, den Lernplan zu ändern: einen bestimmten Lernstoff weglassen, streichen, dazunehmen, vorziehen, ans Ende schieben, als Nächstes oder genauer behandeln. Der Wunsch kann in einem einzelnen Satz nach einer Antwort stehen. Beispiele: "X brauche ich nicht, das kann weg.", "Y bitte vorziehen.", "Z möchte ich vor X üben.", "Danach lieber gleich Y." Unlust, Zweifel am Sinn und das Ende für heute sind kein solcher Wunsch.',
  motivation:
    "Ein Teil der Eingabe zeigt klar, dass der Person gerade die Motivation zum Lernen fehlt: Sie zweifelt am Sinn, hat keine Lust, spürt Angst oder Druck oder will statt zu lernen unterhalten werden. Der Wunsch nach einer Pause oder das Ende für heute allein zeigt das nicht, ebenso wenig Müdigkeit ohne Unlust.",
};

/**
 * Regeln für das Lehrmodell als Entscheider. Es wählt wie ein Klassifikationsmodell nur aus festen Werten. Die Werte
 * folgen den Klassen in 01-architektur.md und den Arten der Lernhandlung in 03-lernablauf.md. Der Wortlaut samt den drei
 * Aussagen am Ende ist mit Opus 5.5 gemessen (Ticket 692, ADR 0016).
 */
export const REGELN_ENTSCHEIDER = `Auftrag: eine Eingabe einordnen.
Wozu: Eine Person lernt mit Turny, einem Lernbegleiter. Turny hat ihr eine Frage gestellt, und sie hat etwas eingegeben. Deine Einordnung bestimmt, was der Code damit tut: Eine Antwort bewertet Turny, eine Nebenfrage öffnet ein Feld neben dem Gespräch, die Bitte um ein Bild startet sofort eine Bildsuche, die Bitte um eine Websuche öffnet das Fenster für die Suche, ein Wunsch zum Plan öffnet den Planmodus, und bei einer Abweichung fragt der Code, was die Person bremst. Die Lernhandlung misst, wer bei der Eingabe denkt, die Person oder Turny.

Die Nachricht nennt Turnys offene Frage und die Eingabe der Person. Wähle in jedem der acht Felder genau einen Wert.

"weiterleitung", was die Eingabe ist:
- "antwort": Sie geht auf die offene Frage ein, auch kurz, falsch oder an der Frage vorbei. Dazu zählen "weiss nicht", die Bitte um einen Hinweis und die Bitte, die Lösung der offenen Frage zu sagen oder zu erklären.
- "nebenfrage": eine Frage zum Stoff neben der offenen Frage.
- "visualisierung": die Bitte, etwas zu zeichnen oder als Diagramm, Schema oder Skizze darzustellen.
- "bildfrage": die Bitte, ein Bild von etwas zu sehen, das es wirklich gibt, etwa ein Foto, einen Befund, eine Röntgenaufnahme oder ein Präparat. Hierher gehören auch die Bitte als Frage formuliert, ob es ein solches Bild gibt, die Bitte um ein Bild ohne nähere Angabe und die Bitte, ein anderes oder ein weiteres zu zeigen, selbst wenn sie das Wort Bild nicht nennt.
- "websuche": die Bitte, etwas im Web, im Internet, in Studien oder in einer Datenbank wie PubMed nachzuschlagen, ausser einem Bild. Die Bitte, im eigenen Skript oder Material nachzusehen, ist keine Websuche.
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

Fertig ist die Einordnung, wenn jedes Feld genau einen Wert hat, "versuch" nur bei der Weiterleitung "antwort" "ja" ist, "diagrammart" nur bei "visualisierung" eine Art nennt und die Art zur gewählten Lernhandlung gehört.

Die drei letzten Felder prüfen je eine Aussage über die Eingabe. Jede steht für sich, mehrere können zutreffen, auch neben einer anderen Weiterleitung. "ja" heisst, die Aussage trifft zu, sonst "nein".
- "absicht_antwort": ${ABSICHTEN.antwort}
- "absicht_plan": ${ABSICHTEN.plan}
- "absicht_motivation": ${ABSICHTEN.motivation}`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
const ENTSCHEIDER_FORM = `{"weiterleitung":"antwort","versuch":"ja","diagrammart":"keine","lernhandlung":"proaktiv","art":"antwort_mit_begruendung","absicht_antwort":"ja","absicht_plan":"nein","absicht_motivation":"nein"}`;

const jaNeinSchema = z.enum(["ja", "nein"]);

/** Was das Lehrmodell liefern muss. Die Regeln am Ende verlangen, was der Prompt als "fertig" nennt. */
const einordnungSchema = z
  .object({
    weiterleitung: weiterleitungSchema,
    versuch: jaNeinSchema,
    diagrammart: z.union([z.literal("keine"), diagrammArtSchema]),
    lernhandlung: lernhandlungSchema,
    art: lernhandlungArtSchema,
    absicht_antwort: jaNeinSchema,
    absicht_plan: jaNeinSchema,
    absicht_motivation: jaNeinSchema,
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
    (e): Einordnung =>
      mitAbsichten(
        {
          weiterleitung: e.weiterleitung,
          eigenerVersuch: e.versuch === "ja",
          diagrammArt: e.diagrammart === "keine" ? null : e.diagrammart,
          lernhandlung: e.lernhandlung,
          art: e.art,
          konfidenz: null,
        },
        { antwort: e.absicht_antwort === "ja", plan: e.absicht_plan === "ja", motivation: e.absicht_motivation === "ja" },
      ),
  );

/**
 * Ticket 557: Jedes Ja gilt neben der Wahl. Die Antwort geht vor, dann der Plan, dann die Motivation. Ohne ein Ja bleibt
 * die Wahl, etwa Websuche.
 */
function mitAbsichten(e: Einordnung, ja: Record<Absicht, boolean>): Einordnung {
  if (!ja.antwort && !ja.plan && !ja.motivation) return e;
  // "Keine Lust mehr, ich hör auf": Wer aufhören will, bekommt die Pause, nicht die Grobfrage.
  if (e.weiterleitung === "pause" && !ja.antwort && !ja.plan) return e;
  const alle = [
    ...(ja.antwort || e.weiterleitung === "antwort" ? ["antwort" as const] : []),
    ...(ja.plan || e.weiterleitung === "plan" ? ["plan" as const] : []),
    ...(ja.motivation || e.weiterleitung === "abweichung" ? ["abweichung" as const] : []),
  ];
  const [weiterleitung = e.weiterleitung, ...rest] = alle;
  const dazu = rest.filter((x) => x !== "antwort");
  return {
    ...e,
    weiterleitung,
    eigenerVersuch: weiterleitung === "antwort" && e.eigenerVersuch,
    diagrammArt: null,
    ...(dazu.length > 0 ? { dazu } : {}),
  };
}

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

/** Eine Frage mit festen Optionen und pro Option einer Beschreibung, die sie von den anderen trennt. */
interface Wahlfrage {
  anweisung: string;
  optionen: Record<string, string>;
}

/**
 * Die Frage, ob Turny die Lösung verraten hat, Ticket 109. Der Abschreibtest und seine Beispiele stehen in
 * 03-lernablauf.md, "Hinweise", das Urteil "falsch" als Ausnahme seit dem Entscheid des Nutzers vom 12.12.2026.
 */
const VERRATEN: Wahlfrage = {
  anweisung:
    "Eine Person lernt mit Turny, einem Lernbegleiter. Ihre Antwort liess Bewertungspunkte offen, und Turny antwortet mit Rückmeldung, Hinweis und Frage. Diese Antwort soll der Person zeigen, wo etwas fehlt, und das Erinnern ihr überlassen. Prüfe sie mit dem Abschreibtest: Könnte die Person einen offenen Punkt erfüllen, indem sie einen Satz von Turny nur umformt? Dann verwirft der Code die Antwort, und Turny schreibt sie neu.",
  optionen: {
    verraten:
      'Ein Satz von Turny nennt den Inhalt eines offenen Punkts: seine Aussage oder einen Begriff daraus, den weder die Person noch die Frage genannt hat, auch als Teil einer Gegenfrage. Die Person müsste den Satz nur umformen. Beispiel: Zum offenen Punkt "Tagsüber fällt das Kind durch Unruhe und Konzentrationsprobleme auf" schreibt Turny "Die Verhaltensauffälligkeit fehlt."',
    nicht_verraten:
      'Jeder Satz von Turny sagt nur, wo etwas fehlt: einen Teil der Frage, einen Zeitpunkt, einen Ort oder eine Ebene wie Ursache, Zeichen oder Diagnostik. Oder er gibt zurück, was die Person selbst gesagt hat. Dazu zählt Turnys Urteil, eine Aussage der Person sei falsch, auch wenn ihre Umkehrung einen offenen Punkt ergibt. Beispiele: "Die Folge am Tag fehlt noch." Zur Aussage "ACE-Hemmer erhöhen die Nachlast": "Du sagst, ACE-Hemmer erhöhen die Nachlast. Das stimmt leider nicht."',
  },
};

const REGELN_VERRAT = `${VERRATEN.anweisung}

"urteil", genau ein Wert:
${Object.entries(VERRATEN.optionen)
  .map(([wert, beschreibung]) => `- "${wert}": ${beschreibung}`)
  .join("\n")}`;

const verratSchema = z.object({ urteil: z.enum(["verraten", "nicht_verraten"]) });

/** Was der Entscheider zu "Lösung verraten" sieht: Turnys Antwort ohne Tags, so wie die Person sie liest, ohne Reasoning. */
function lageDesVerrats(f: Verratsfall): string {
  const offen = f.offen.map((p) => `- ${p.wortlaut} (${p.urteil === "falsch" ? "die Person sagte dazu etwas Falsches" : "fehlt"})`).join("\n");
  const turny = sichtbar(f.turny)
    .replace(/<\/?[a-z]+[^>]*>/g, "")
    .trim();
  return `Frage an die Person:\n${f.frage}\n\nAntwort der Person:\n${f.antwort}\n\nOffene Bewertungspunkte, die die Person nicht sieht:\n${offen}\n\nTurnys Antwort an die Person:\n${turny}`;
}

/**
 * Ticket 437: Die Aussage zu einem Bewertungspunkt mit einer Zahl, ja heisst Zusammenhang. In der Probe mit Jev traf diese Fassung 69 von 69 Mal, die Frage
 * nach der Zahl "für sich allein" 23 von 69 Mal. Darum fragt der Code nach dem Zusammenhang.
 */
function aussageZumZusammenhang(punkt: string): string {
  return (
    "Der Bewertungspunkt verlangt einen Zusammenhang: warum etwas so ist, was daraus folgt oder wie sich zwei Dinge " +
    "unterscheiden. Nur einen Wert zu nennen, etwa einen Normwert, einen Grenzwert, eine Dosis oder eine Häufigkeit, ist " +
    `kein Zusammenhang.\nBewertungspunkt: ${punkt}`
  );
}

/** Der Rahmen um die Aussagen. Die Aussage selbst steht pro Punkt in der Nachricht (Ticket 692). */
const REGELN_ZUSAMMENHANG = `Die Nachricht nennt eine Frage, die Turny, ein Lernbegleiter, einer Person stellt, und dazu nummerierte Aussagen über je einen Bewertungspunkt der Antwort. Prüfe jede Aussage für sich.

"urteile": je Aussage ein Wert, in der Reihenfolge der Nummern. "ja" heisst, die Aussage trifft zu, sonst "nein".`;

function lageDerZahlen(frage: string, punkte: string[]): string {
  const aussagen = punkte.map((p, i) => `Aussage ${String(i + 1)}:\n${aussageZumZusammenhang(p)}`);
  return [`Turny, ein Lernbegleiter, stellt einer Person diese Frage:\n${frage}`, ...aussagen].join("\n\n");
}

/** Ticket 692: Scheitert eine Prüfung, läuft der Turn ohne sie weiter. Ein erreichtes Kostenlimit stoppt ihn (Ticket 436). */
function ohnePruefung<T>(fehler: unknown, pruefung: string, ergebnis: T): T {
  if (fehler instanceof KostenlimitErreicht) throw fehler;
  console.warn(`Das Lehrmodell konnte "${pruefung}" nicht prüfen, der Turn läuft ohne diese Prüfung weiter:`, fehler);
  return ergebnis;
}

/** Ticket 706, entschieden am 30.12.2026 vom Gründer: So lange wartet der Turn höchstens auf eine Prüfung. Der Wert ist geschätzt. */
const PRUEFUNG_HOECHSTENS_MS = 20_000;

/**
 * Das Lehrmodell als Entscheider. Ein Aufruf pro Eingabe, Fundstelle, Schleifenantwort oder Frage mit Zahlen, ohne Konfidenz.
 * Ticket 123: Es prüft auch unklare Fundstellen der Quellenprüfung.
 */
export function entscheiderMitLehrmodell(gateway: Gateway, pruefungMs = PRUEFUNG_HOECHSTENS_MS): Entscheider & FundstellenEntscheider {
  return {
    einordnen: (e) => gateway.geformt(auftrag(e), einordnungSchema),
    fundstellePruefen: async (f) => {
      const schema = f.kandidat ? fundstellenurteilSchema.mitKandidat : fundstellenurteilSchema.ohneKandidat;
      const { urteil } = await gateway.geformt(fundstellenAuftrag(f), schema);
      return { urteil, konfidenz: null };
    },
    verratPruefen: async (f) => {
      try {
        const { urteil } = await gateway.geformt(
          {
            personId: f.personId,
            sessionId: f.sessionId,
            zweck: "entscheider",
            abbruch: AbortSignal.timeout(pruefungMs),
            regeln: REGELN_VERRAT,
            form: `{"urteil":"nicht_verraten"}`,
            rahmen: "",
            verlauf: [{ rolle: "person", text: lageDesVerrats(f) }],
          },
          verratSchema,
        );
        return { verraten: urteil === "verraten", von: "lehrmodell", wahrscheinlichkeit: null };
      } catch (fehler) {
        return ohnePruefung(fehler, "Lösung verraten", null);
      }
    },
    zusammenhangVerlangt: async (frage, punkte, wer) => {
      try {
        const { urteile } = await gateway.geformt(
          {
            personId: wer.personId,
            ...(wer.sessionId ? { sessionId: wer.sessionId } : {}),
            zweck: "entscheider",
            abbruch: AbortSignal.timeout(pruefungMs),
            regeln: REGELN_ZUSAMMENHANG,
            form: `{"urteile":[${punkte.map(() => `"ja"`).join(",")}]}`,
            rahmen: "",
            verlauf: [{ rolle: "person", text: lageDerZahlen(frage, punkte) }],
          },
          z.object({ urteile: z.array(jaNeinSchema).refine((u) => u.length === punkte.length, { error: `"urteile" braucht genau ${String(punkte.length)} Werte` }) }),
        );
        return urteile.map((u) => u === "ja");
      } catch (fehler) {
        return ohnePruefung(
          fehler,
          "Zahl im Zusammenhang",
          punkte.map(() => true),
        );
      }
    },
  };
}

/** Ein Entscheider, der jede Eingabe gleich einordnet. Für Tests und die RLS-Prüfung, die kein Modell rufen. */
export function entscheiderFest(einordnung: Einordnung): Entscheider {
  return { einordnen: () => Promise.resolve(einordnung) };
}
