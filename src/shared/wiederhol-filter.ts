import { z } from "zod";
import {
  filterwerteSchema,
  spracheSchema,
  type Filterwerte,
  type GespeicherteVorlage,
  type Kartenthema,
  type Listenkarte,
  type Prioritaet,
  type Tiefe,
  type Uhr,
  type Weitermachen,
  type WiederholFokus,
  type WiederholFolge,
  type WiederholSessionEintrag,
  type WiederholTiefe,
  type WiederholWahl,
  type Zweck,
} from "./schemas";
import { uebersetzen } from "./woerterbuch";

// Ticket 482, entschieden am 24. und 25.12.2026 vom Gründer: ein Filter für Sessions, Nacherzählungen und Karten. Siehe
// 03-lernablauf.md, "Ein Filter für Karten und Sessions". Die Übersicht und ihre grosse Ansicht filtern hier, der Server
// wählt mit denselben Regeln die Karten eines Durchgangs.

/** Eine Lernphase ist eine Vorlage, die alle Werte auf einmal setzt. */
export interface Lernphase {
  id: string;
  werte: Filterwerte;
}

/** Die Lernphasen von Turned, die erste ist vorgewählt. Name und Erklärung stehen im Wörterbuch unter `lernphase.<id>`. */
export const LERNPHASEN = [
  { id: "aktiv", werte: { fokus: null, tiefe: "standard", zeit: 30, eintraege: 10, folge: "faellig" } },
  { id: "locker", werte: { fokus: null, tiefe: "standard", zeit: 15, eintraege: 3, folge: "faellig" } },
  { id: "pruefung", werte: { fokus: "pruefung", tiefe: "detail", zeit: 60, eintraege: null, folge: "pruefung" } },
  { id: "langzeitpflege", werte: { fokus: null, tiefe: "standard", zeit: 30, eintraege: 10, folge: "lange" } },
] as const satisfies readonly Lernphase[];

/** Ticket 484: die Vorlagen der Person. Zuerst die vier Lernphasen, geändert oder wie ausgeliefert, dann die eigenen. */
export function vorlagenMitStandard(gespeichert: readonly GespeicherteVorlage[]): GespeicherteVorlage[] {
  return [
    ...LERNPHASEN.map(({ id, werte }) => gespeichert.find((v) => v.id === id) ?? { id, name: null, werte }),
    ...gespeichert.filter((v) => !istLernphase(v.id)),
  ];
}

export const istLernphase = (id: string): boolean => LERNPHASEN.some((l) => l.id === id);

/**
 * Ticket 484: Trägt schon eine andere Vorlage als `id` diesen Namen? Gross- und Kleinschreibung zählen nicht. Der Name
 * einer nicht umbenannten Lernphase folgt der Sprache, darum ist er in jeder Sprache vergeben. `name` null: der Name,
 * den die Lernphase `id` von Turned hat. `id` null: eine neue Vorlage.
 */
export function nameVergeben(gespeichert: readonly GespeicherteVorlage[], id: string | null, name: string | null): boolean {
  const namen = (vorlage: string | null, eigener: string | null) => {
    if (eigener !== null) return [eigener.trim().toLowerCase()];
    const phase = LERNPHASEN.find((l) => l.id === vorlage);
    return phase ? spracheSchema.options.map((s) => uebersetzen(s, `lernphase.${phase.id}`).toLowerCase()) : [];
  };
  const gesucht = namen(id, name);
  return vorlagenMitStandard(gespeichert).some((v) => v.id !== id && namen(v.id, v.name).some((n) => gesucht.includes(n)));
}

/** Die Wahl der Person: die gewählte Lernphase und die Werte, die sie danach vielleicht angepasst hat. */
export interface Filterwahl {
  vorlage: string;
  werte: Filterwerte;
}

export function weichtAb(werte: Filterwerte, vorlage: Filterwerte): boolean {
  return (Object.keys(vorlage) as (keyof Filterwerte)[]).some((k) => werte[k] !== vorlage[k]);
}

/**
 * Ticket 484: `angepasst` steht nur, wenn die Person in der Übersicht von Hand etwas geändert hat. Sonst gelten die Werte
 * der Vorlage, auch wenn die Person sie danach in den Einstellungen oder auf einem anderen Gerät ändert.
 */
const gespeichertSchema = z.object({ vorlage: z.string(), angepasst: filterwerteSchema.nullable() });
/** Gespeichert mit Ticket 482: immer mit Werten. Von Hand angepasst ist nur, was vom Standard abweicht. */
const vor484Schema = z
  .object({ vorlage: z.string(), werte: filterwerteSchema })
  .transform(({ vorlage, werte }) => {
    const standard = LERNPHASEN.find((l) => l.id === vorlage)?.werte;
    return { vorlage, angepasst: standard && !weichtAb(werte, standard) ? null : werte };
  });
/** Gespeichert vor Ticket 482. Die Lage hiess dort "pause" statt "locker". */
const altSchema = z.object({ wahl: z.object({ lage: z.enum(["aktiv", "pause", "langzeitpflege"]) }) });

function json(text: string | null): unknown {
  try {
    return JSON.parse(text ?? "null");
  } catch {
    return null;
  }
}

/**
 * Die gemerkte Wahl aus dem Speicher des Browsers. `alt`: der Eintrag von vor Ticket 482, von ihm bleibt die Lernphase
 * mit ihren neuen Werten. Unlesbares und eine Vorlage, die es nicht mehr gibt, ergeben die erste Lernphase.
 */
export function filterLesen(neu: string | null, alt: string | null, phasen: readonly Lernphase[] = LERNPHASEN): Filterwahl {
  const gelesen = z.union([gespeichertSchema, vor484Schema]).safeParse(json(neu));
  const gewaehlt = gelesen.success ? phasen.find((p) => p.id === gelesen.data.vorlage) : undefined;
  if (gelesen.success && gewaehlt) return { vorlage: gewaehlt.id, werte: gelesen.data.angepasst ?? gewaehlt.werte };
  const vorher = altSchema.safeParse(json(alt));
  const lage = neu === null && vorher.success ? vorher.data.wahl.lage : "aktiv";
  const phase = phasen.find((p) => p.id === (lage === "pause" ? "locker" : lage)) ?? LERNPHASEN[0];
  return { vorlage: phase.id, werte: phase.werte };
}

/** Der Eintrag für den Speicher des Browsers, den `filterLesen` liest. */
export function filterSchreiben({ vorlage, werte }: Filterwahl, phasen: readonly Lernphase[]): string {
  const phase = phasen.find((p) => p.id === vorlage);
  return JSON.stringify({ vorlage, angepasst: phase && !weichtAb(werte, phase.werte) ? null : werte } satisfies z.infer<typeof gespeichertSchema>);
}

/**
 * Welche Karten zusammen in einer Zeile stehen: die eines Themas, ohne Thema die einer Session (Ticket 498, entschieden
 * am 25.12.2026 vom Gründer). "ohne": weder Thema noch Session.
 */
export function stapelVon(themaId: string | null, session: { id: string } | null): string {
  return themaId ?? (session ? `session:${session.id}` : "ohne");
}

/** Karten pro Durchgang (03-lernablauf.md, "Karten abfragen"). */
export const KARTEN_NACH_UHR: Record<Uhr, number> = { 15: 5, 30: 10, 60: 20 };
/** Eine Karte dauert so lange, wie die Uhr rechnet: 15 Minuten für 5 Karten. */
export const MINUTEN_JE_KARTE = 3;
/** Für eine Nacherzählung rechnet Turned 15 Minuten (Ticket 394, entschieden am 22.12.2026 vom Gründer). */
export const MINUTEN_NACHERZAEHLUNG = 15;

type Inhalt = Pick<WiederholWahl, "fokus" | "tiefe">;

const PRIORITAETEN: Record<WiederholTiefe, readonly Prioritaet[]> = {
  ueberblick: ["hoch"],
  standard: ["normal", "hoch"],
  detail: ["niedrig", "normal", "hoch"],
};
const TIEFEN: Record<WiederholTiefe, readonly Tiefe[]> = {
  ueberblick: ["ueberblick"],
  standard: ["ueberblick", "standard"],
  detail: ["ueberblick", "standard", "detail"],
};

/** Ohne Thema gibt es keinen Zweck, das passt nur ohne Fokus. */
const imFokus = (zweck: Zweck | null, fokus: WiederholFokus | null) => fokus === null || zweck === fokus || zweck === "beides";

export function karteImFilter(k: { zweck: Zweck | null; prioritaet: Prioritaet }, { fokus, tiefe }: Inhalt): boolean {
  return PRIORITAETEN[tiefe ?? "detail"].includes(k.prioritaet) && imFokus(k.zweck, fokus);
}

function sessionImFilter(s: { zweck: Zweck | null; tiefe: Tiefe }, { fokus, tiefe }: Inhalt): boolean {
  return TIEFEN[tiefe ?? "detail"].includes(s.tiefe) && imFokus(s.zweck, fokus);
}

interface Rang {
  /** Fällig seit, in Millisekunden. */
  faelligSeit: number;
  /** Zuletzt drangekommen, in Millisekunden. null: nie. */
  zuletzt: number | null;
  /** Erstellt, in Millisekunden. */
  erstellt: number;
  /** Ticket 491: nur Karten, deren Lernziel noch nie beantwortet ist. */
  nurNeue?: boolean;
  pruefungInTagen: number | null;
}

/** Bei Gleichstand, etwa demselben Prüfungstermin, entscheidet "Am längsten fällig". */
function vergleich(folge: WiederholFolge): (a: Rang, b: Rang) => number {
  const wert = (r: Rang): number => {
    switch (folge) {
      case "faellig":
        return 0;
      case "lange":
        // Neues ist nichts zum Auffrischen und steht darum am Schluss.
        return r.nurNeue ? Number.MAX_SAFE_INTEGER : (r.zuletzt ?? 0);
      case "pruefung":
        return r.pruefungInTagen ?? Number.MAX_SAFE_INTEGER;
      case "erstellt":
        return -r.erstellt;
    }
  };
  return (a, b) => wert(a) - wert(b) || a.faelligSeit - b.faelligSeit;
}

const rangDerNacherzaehlung = (s: WiederholSessionEintrag): Rang => ({
  faelligSeit: Date.parse(s.faellig),
  zuletzt: Date.parse(s.zuletztNacherzaehlt ?? s.abgeschlossenAm),
  erstellt: Date.parse(s.angelegtAm),
  pruefungInTagen: s.pruefungInTagen,
});

/** Was die Übersicht lädt, ohne die Session, die gross steht. `minuten`: die geschätzte Restzeit der Session. */
export interface UebersichtDaten {
  sessions: (Weitermachen[number] & { thema: string | null; minuten: number })[];
  nacherzaehlungen: WiederholSessionEintrag[];
  karten: Kartenthema[];
}

/** Eine Zeile unter der grossen Session. */
export type Zeile = Rang & { schluessel: string; minuten: number } & (
    | { art: "session"; name: string; thema: string | null; session: Weitermachen[number] }
    | { art: "nacherzaehlung"; name: string; thema: string | null; session: WiederholSessionEintrag }
    /** `passend`: so viele fällige Karten passen, `anzahl`: so viele davon kommen in einem Durchgang dran. `stapel`: siehe `stapelVon`. `name` null: weder Thema noch Session. */
    | { art: "karten"; name: string | null; stapel: string; passend: number; anzahl: number }
  );

function kartenZeile(k: Kartenthema, stapel: Kartenthema["stapel"], zeit: Uhr | null): Zeile {
  const passend = stapel.reduce((n, s) => n + s.anzahl, 0);
  const anzahl = zeit === null ? passend : Math.min(passend, KARTEN_NACH_UHR[zeit]);
  return {
    art: "karten",
    schluessel: `karten:${stapelVon(k.themaId, k.session)}`,
    name: k.thema ?? k.session?.name ?? null,
    stapel: stapelVon(k.themaId, k.session),
    passend,
    anzahl,
    minuten: anzahl * MINUTEN_JE_KARTE,
    faelligSeit: Math.min(...stapel.map((s) => Date.parse(s.faelligSeit))),
    zuletzt: k.zuletzt === null ? null : Date.parse(k.zuletzt),
    erstellt: Math.max(...stapel.map((s) => Date.parse(s.erstelltAm))),
    nurNeue: stapel.every((s) => !s.geprueft),
    pruefungInTagen: k.pruefungInTagen,
  };
}

type Sessionzeile = Extract<Zeile, { art: "session" | "nacherzaehlung" }>;

const passtZeit = (minuten: number, zeit: Uhr | null) => zeit === null || minuten <= zeit;

/** Die Zeilen der Sessions. `passt`: der Filter zeigt sie. `faellig`: jetzt dran, sonst erst später nachzuerzählen. */
function sessionZeilen(daten: Pick<UebersichtDaten, "sessions" | "nacherzaehlungen">, werte: Filterwerte, jetzt: number): { zeile: Sessionzeile; passt: boolean; faellig: boolean }[] {
  return [
    ...daten.sessions.map(({ minuten, thema, ...session }) => {
      const zuletzt = Date.parse(session.zuletztGelernt);
      return {
        zeile: { art: "session" as const, schluessel: session.id, name: session.name, thema, session, minuten, faelligSeit: zuletzt, zuletzt, erstellt: Date.parse(session.angelegtAm), pruefungInTagen: session.pruefungInTagen },
        passt: sessionImFilter(session, werte) && passtZeit(minuten, werte.zeit),
        faellig: true,
      };
    }),
    ...daten.nacherzaehlungen.map((session) => {
      const rang = rangDerNacherzaehlung(session);
      return {
        zeile: { art: "nacherzaehlung" as const, schluessel: session.id, name: session.name, thema: session.thema, session, minuten: MINUTEN_NACHERZAEHLUNG, ...rang },
        passt: sessionImFilter(session, werte) && passtZeit(MINUTEN_NACHERZAEHLUNG, werte.zeit),
        // Nie nacherzählt ist fällig, auch wenn die Uhr des Browsers hinter der des Servers geht.
        faellig: session.zuletztNacherzaehlt === null || rang.faelligSeit <= jetzt,
      };
    }),
  ];
}

/**
 * Die Zeilen der Übersicht in ihrer Reihenfolge, und getrennt davon, was der Filter ausblendet. `alles`: Ticket 570, die
 * Themenseite blendet nichts aus. Die Zeit begrenzt dort nur, wie viele Karten ein Durchgang hat.
 */
export function uebersichtZeilen(daten: UebersichtDaten, gewaehlt: Filterwerte, jetzt: number, alles = false): { zeilen: Zeile[]; ausgeblendet: Zeile[] } {
  const werte: Filterwerte = alles ? { ...gewaehlt, fokus: null, tiefe: null, folge: "faellig" } : gewaehlt;
  const zeilen: Zeile[] = [];
  const ausgeblendet: Zeile[] = [];
  for (const { zeile, passt, faellig } of sessionZeilen(daten, werte, jetzt)) if (faellig) (passt || alles ? zeilen : ausgeblendet).push(zeile);
  for (const k of daten.karten) {
    if (k.stapel.length === 0) continue;
    const passend = k.stapel.filter((s) => karteImFilter({ ...s, zweck: k.zweck }, werte));
    // Ausgeblendet zählt die Zeile alle fälligen Karten des Themas, so viele startet auch ihr Knopf.
    if (passend.length > 0) zeilen.push(kartenZeile(k, passend, werte.zeit));
    else ausgeblendet.push(kartenZeile(k, k.stapel, werte.zeit));
  }
  return { zeilen: zeilen.sort(vergleich(werte.folge)), ausgeblendet: ausgeblendet.sort(vergleich(werte.folge)) };
}

/** Eine Zeile mit Karten in der grossen Ansicht. `karten`: alle passenden in ihrer Reihenfolge, `faellige`: davon jetzt fällig. */
export type Stapelzeile = Rang & { art: "karten"; schluessel: string; minuten: number; name: string | null; stapel: string; karten: Listenkarte[]; faellige: Listenkarte[] };
export type GrosseZeile = Sessionzeile | Stapelzeile;

const kartenRang = (k: Listenkarte): Rang => ({
  faelligSeit: Date.parse(k.faellig),
  zuletzt: k.zuletzt === null ? null : Date.parse(k.zuletzt),
  erstellt: Date.parse(k.erstelltAm),
  nurNeue: k.stand === "open",
  pruefungInTagen: k.pruefungInTagen,
});

/** `alle`: jede Karte des Stapels, auch vom Filter ausgeblendete. Wie auf der Übersicht zählt für "zuletzt" jede davon. */
function stapelZeile(stapel: string, karten: Listenkarte[], alle: Listenkarte[], werte: Filterwerte, jetzt: number): Stapelzeile {
  const faellige = karten.filter((k) => Date.parse(k.faellig) <= jetzt);
  const massgebend = (faellige.length > 0 ? faellige : karten).map(kartenRang);
  const zuletzt = Math.max(...alle.map((k) => kartenRang(k).zuletzt ?? 0));
  const ordnung = vergleich(werte.folge);
  const geordnet = [...karten].sort((a, b) => ordnung(kartenRang(a), kartenRang(b)));
  const anzahl = massgebend.length;
  return {
    art: "karten",
    schluessel: `karten:${stapel}`,
    stapel,
    name: karten[0]?.thema ?? karten[0]?.session?.name ?? null,
    karten: geordnet,
    faellige: geordnet.filter((k) => faellige.includes(k)),
    minuten: (werte.zeit === null ? anzahl : Math.min(anzahl, KARTEN_NACH_UHR[werte.zeit])) * MINUTEN_JE_KARTE,
    faelligSeit: Math.min(...massgebend.map((r) => r.faelligSeit)),
    zuletzt: zuletzt === 0 ? null : zuletzt,
    erstellt: Math.max(...massgebend.map((r) => r.erstellt)),
    nurNeue: massgebend.every((r) => r.nurNeue),
    pruefungInTagen: karten[0]?.pruefungInTagen ?? null,
  };
}

/**
 * Ticket 498, entschieden am 25.12.2026 vom Gründer: die Zeilen der grossen Ansicht in zwei Gruppen. Ein Thema ist jetzt
 * dran, sobald eine seiner passenden Karten fällig ist. `markiert`: nur die Karten mit "?", Filter und Sessions entfallen.
 */
export function grosseZeilen(
  daten: Pick<UebersichtDaten, "sessions" | "nacherzaehlungen"> & { karten: Listenkarte[] },
  werte: Filterwerte,
  markiert: boolean,
  jetzt: number,
): { jetzt: GrosseZeile[]; spaeter: GrosseZeile[]; ausgeblendet: GrosseZeile[] } {
  const gruppen = { jetzt: [] as GrosseZeile[], spaeter: [] as GrosseZeile[], ausgeblendet: [] as GrosseZeile[] };
  if (!markiert) for (const { zeile, passt, faellig } of sessionZeilen(daten, werte, jetzt)) gruppen[!passt ? "ausgeblendet" : faellig ? "jetzt" : "spaeter"].push(zeile);
  const stapel = new Map<string, Listenkarte[]>();
  for (const k of daten.karten) {
    const s = stapelVon(k.themaId, k.session);
    stapel.set(s, [...(stapel.get(s) ?? []), k]);
  }
  const umfang = markiert ? { ...werte, zeit: null } : werte;
  for (const [s, alle] of stapel) {
    const passend = alle.filter((k) => (markiert ? k.unklar : karteImFilter(k, werte)));
    if (passend.length > 0) {
      const zeile = stapelZeile(s, passend, alle, umfang, jetzt);
      gruppen[zeile.faellige.length > 0 ? "jetzt" : "spaeter"].push(zeile);
    } else if (!markiert) gruppen.ausgeblendet.push(stapelZeile(s, alle, alle, umfang, jetzt));
  }
  for (const zeilen of Object.values(gruppen)) zeilen.sort(vergleich(werte.folge));
  return gruppen;
}
