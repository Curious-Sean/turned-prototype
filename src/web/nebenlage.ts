import { antwortZerlegen } from "../shared/antwort";
import type { Gespraech, Grobfrage, Neben, SessionNachricht } from "../shared/schemas";
import type { Nebengroesse } from "./Nebenfenster";

// Ticket 668: was neben dem Lerngespräch offen ist, was die Eingabe in "Frage" sperrt und wohin die nächste Eingabe geht.
// Ohne React, damit die Regeln ohne Browser prüfbar sind. Darstellung und Fokus bleiben in Schrittgespraech.tsx.

/** Ob Turnys Text schon etwas fürs Gespräch enthält: eine Aussage oder einen Hinweis. */
export function sichtbarerTeil(text: string): boolean {
  const z = antwortZerlegen(text);
  return z.abschnitte.length > 0 || z.hinweis !== undefined || z.diagramme !== undefined || z.zeichnet === true || z.fachzeichen !== undefined;
}

/** Die letzte Eingabe der Person im Lerngespräch, also ohne den Nebenkontext. Die Eingabe hinter einer Grobfrage zählt dazu. */
function letzteEigene(g: Gespraech): SessionNachricht | undefined {
  return g.nachrichten.filter((n) => n.rolle === "person" && (!n.neben || g.grobfragen.some((f) => f.nachrichtId === n.id))).at(-1);
}

/** Ticket 222: Die Grobfrage wartet, solange die Person nichts gewählt hat und im Lerngespräch nichts Neueres schrieb. */
function grobfrageWartet(g: Gespraech): Grobfrage | undefined {
  const letzte = letzteEigene(g)?.id;
  return g.grobfragen.find((f) => f.gewaehlt === null && f.feinfrage === null && !f.laeuft && f.nachrichtId === letzte);
}

/**
 * Tickets 222 und 554: was neben dem Lerngespräch auf die Person wartet, als Schlüssel, oder null. Ändert sich der
 * Schlüssel, zeigt es sich von selbst (`wartet` in `naechsteLage`). Die Zwischenfrage ist ein Angebot (03-lernablauf.md) und
 * zählt darum nur, wenn die Person sie behalten hat.
 */
function wartetNebenbei(g: Gespraech | null, planmodus: boolean, zwischenfrage: boolean): string | null {
  if (!g || g.abschluss) return null;
  if (planmodus) return "plan";
  if (g.grobfragen.some((f) => f.laeuft)) return "abweichung";
  const fein = g.grobfragen.find((f) => f.feinfrage !== null);
  if (fein) return `fein-${fein.nachrichtId}`;
  const grob = grobfrageWartet(g);
  if (grob) return `grob-${grob.nachrichtId}`;
  // Turnys Rückfrage zur Nebenfrage. Eine liegengebliebene aus der Zeit vor dem Nebenfenster sperrt nichts.
  const neben = (g.nebenfragen ?? []).at(-1);
  if (neben && neben.rueckfrage !== null && neben.gedanke === null && (neben.zeitpunkt ?? "") > (letzteEigene(g)?.zeitpunkt ?? "")) {
    return `neben-${neben.id}`;
  }
  return zwischenfrage ? "zwischen" : null;
}

export interface Nebenlage {
  /** Ticket 222: das Nebenfenster rechts. */
  fenster: Nebengroesse;
  /** Ticket 321: die Karte für die Nebenfrage. `anker`: die Nachricht, an der die Frage entstand. */
  karte: { anker: string | null } | null;
  /**
   * Ticket 321: die grün umrandete Nachricht. Sie bleibt nach dem Schliessen der Karte, bis die Person im Lerngespräch
   * weiterschreibt, damit sie weiss, wo sie weiterliest.
   */
  marke: string | null;
  /** Ticket 321: Die Person hat die Karte rechts angedockt. Solange das Fenster offen ist, öffnet sich keine Karte. */
  angedockt: boolean;
  /** Ticket 475: Die Person hat Karte oder Fenster geschlossen. Turnys Rückfrage öffnet sie dann nicht wieder. */
  geschlossen: boolean;
  /** Die Zwischenfrage hat das Fenster geöffnet. Verschwindet sie ungenutzt, schliesst es wieder. */
  vonZwischenfrage: boolean;
}

export const LAGE_AM_ANFANG: Nebenlage = { fenster: "zu", karte: null, marke: null, angedockt: false, geschlossen: false, vonZwischenfrage: false };

/** Ob die Nebenfrage rechts im Fenster steht statt in der Karte. */
const rechts = (l: Nebenlage) => l.angedockt && l.fenster !== "zu";

/** Was neben dem Lerngespräch gilt. */
export interface Nebenstand {
  /** Worauf Turny wartet, siehe `wartetNebenbei`. */
  wartet: string | null;
  /** Ticket 475: Rückfrage und Zwischenfrage gibt die Person frei, indem sie Karte oder Fenster schliesst. */
  schliessenGibtFrei: boolean;
  /** Ticket 554: Turny wartet im grauen Block im Verlauf, im Planmodus oder nach einer Abweichung. */
  imBlock: boolean;
  /**
   * Die Eingabe in "Frage" ist gesperrt. Ticket 475, entschieden am 24.12.2026 vom Gründer: Turnys Rückfrage zur
   * Nebenfrage und die Zwischenfrage sperren nur, solange sie offen dastehen. Schliesst die Person sie, geht es sofort mit
   * der Lernfrage weiter.
   */
  gesperrt: boolean;
  /** Der Block, in den die nächste Eingabe geht, null das Lerngespräch. */
  feld: Neben | null;
  /** Ticket 263: Die Nebenfrage gibt es nur an einer Lernfrage, solange kein Block wartet. */
  nebenfrageMoeglich: boolean;
}

export function nebenstand(
  lage: Nebenlage,
  gespraech: Gespraech | null,
  session: { planmodus: boolean; frei: boolean; /** Die Person hat die Zwischenfrage behalten. */ zwischenfrage: boolean },
): Nebenstand {
  const wartet = wartetNebenbei(gespraech, session.planmodus, session.zwischenfrage);
  const schliessenGibtFrei = wartet === "zwischen" || wartet?.startsWith("neben-") === true;
  const abweichung = gespraech?.grobfragen.some((g) => g.laeuft || g.feinfrage !== null) === true;
  return {
    wartet,
    schliessenGibtFrei,
    imBlock: wartet !== null && !schliessenGibtFrei,
    gesperrt: wartet !== null && (lage.fenster !== "zu" || lage.karte !== null || !schliessenGibtFrei),
    feld: session.planmodus ? "plan" : abweichung ? "abweichung" : null,
    nebenfrageMoeglich: gespraech !== null && gespraech.offen !== null && !session.planmodus && !session.frei && !abweichung && grobfrageWartet(gespraech) === undefined,
  };
}

export type Nebenereignis =
  /** Das Gespräch ist da, oder Turny wartet auf etwas anderes als vorher. */
  | { art: "wartet"; stand: Nebenstand; gespraech: Gespraech }
  /** Eine Zwischenfrage erscheint oder verschwindet. */
  | { art: "zwischenfrage"; da: boolean; stand: Nebenstand }
  /** Die Person fragt nebenbei, zitiert in die Nebenfrage oder folgt einem Link dorthin. */
  | { art: "nebenfrage"; gespraech: Gespraech | null }
  /** Die Person klickt am geschlossenen Fenster auf den Hinweis, dass Turny wartet. */
  | { art: "hinweis"; stand: Nebenstand; gespraech: Gespraech | null }
  /** Die Person stellt die Grösse des Fensters. */
  | { art: "fenster"; groesse: Nebengroesse }
  /** Tickets 222 und 476: Die Person will den Reiter oder den Viewer sehen, das grosse Fenster deckt beide zu. */
  | { art: "platz_machen" }
  | { art: "karte_schliessen" }
  /** Ticket 321: "Anheften" dockt die Karte rechts im Nebenfenster an. */
  | { art: "anheften" }
  /** Ticket 321: Die Person schreibt im Lerngespräch weiter und braucht die Marke nicht mehr. */
  | { art: "weitergeschrieben" };

/**
 * Ticket 321: die Nachricht, an der eine Nebenfrage entsteht: Turnys letzte sichtbare Nachricht im
 * Lerngespräch, ohne sie die letzte Nachricht dort. Turnys Frage selbst steht in "Frage", nicht im Verlauf.
 */
function ankerNachricht(g: Gespraech | null): string | null {
  const haupt = (g?.nachrichten ?? []).filter((n) => !n.neben && !n.uebersprungen);
  return (haupt.filter((n) => n.rolle === "turny" && sichtbarerTeil(n.text)).at(-1) ?? haupt.at(-1))?.id ?? null;
}

/** Öffnet die Karte unter der Nachricht, an der die Frage entsteht. Eine offene Karte bleibt an ihrer Nachricht. */
function mitKarte(l: Nebenlage, g: Gespraech | null): Nebenlage {
  const anker = ankerNachricht(g);
  return { ...l, geschlossen: false, karte: l.karte && l.karte.anker !== null ? l.karte : { anker }, marke: anker ?? l.marke };
}

/** Öffnet das Fenster, falls es zu ist. Sonst bleibt die Grösse, wie die Person sie gewählt hat. */
const mitFenster = (l: Nebenlage): Nebenlage => ({ ...l, fenster: l.fenster === "zu" ? "normal" : l.fenster });

/** Die Person stellt die Grösse selbst. Danach schliesst das Fenster nicht mehr von selbst. */
const gestellt = (l: Nebenlage, groesse: Nebengroesse): Nebenlage => ({
  ...l,
  fenster: groesse,
  vonZwischenfrage: false,
  angedockt: l.angedockt && groesse !== "zu",
  geschlossen: groesse === "zu",
});

export function naechsteLage(l: Nebenlage, e: Nebenereignis): Nebenlage {
  switch (e.art) {
    case "wartet":
      // Was im Block wartet, steht im Verlauf und braucht weder Karte noch Fenster.
      if (e.stand.wartet === null || e.stand.imBlock) return l;
      if (e.stand.wartet === "zwischen") return mitFenster(l);
      return rechts(l) || l.geschlossen ? l : mitKarte(l, e.gespraech);
    case "zwischenfrage":
      if (e.da) return l.fenster === "zu" ? { ...mitFenster(l), vonZwischenfrage: true } : l;
      if (!l.vonZwischenfrage) return l;
      return { ...l, vonZwischenfrage: false, fenster: e.stand.wartet === null ? "zu" : l.fenster };
    case "nebenfrage":
      return rechts(l) ? { ...l, geschlossen: false } : mitKarte(l, e.gespraech);
    case "hinweis":
      return e.stand.wartet?.startsWith("neben-") ? mitKarte(l, e.gespraech) : gestellt(l, "normal");
    case "fenster":
      return gestellt(l, e.groesse);
    case "platz_machen":
      return l.fenster === "gross" ? gestellt(l, "normal") : l;
    case "karte_schliessen":
      return { ...l, karte: null, geschlossen: true };
    case "anheften":
      return { ...gestellt(l, "normal"), karte: null, angedockt: true };
    case "weitergeschrieben":
      return { ...l, marke: null };
  }
}
