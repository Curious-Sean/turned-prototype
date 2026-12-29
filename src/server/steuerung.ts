import { denkstufeSchema, reglerstufeSchema, type Denkstufe, type FrageEigenschaft, type Regler, type Reglerstufe, type Stand } from "../shared/schemas";

// Steuerung der Fragen, Ticket 18. Siehe 03-lernablauf.md, "Steuerung der Fragen": Der Code zählt in `versuch`, was
// schon kam, und gibt Turny eine Vorgabe, sobald eine Untergrenze offen ist. Formulierung und Zeitpunkt wählt Turny,
// ausser bei einer harten Vorgabe: Die prüft der Code an den Eigenschaften der Frage, bevor die Person sie sieht.
// Die Regler gewichten, was nach den Untergrenzen übrig bleibt: Hatte das anstehende Lernziel schon eine Frage auf seiner
// Denkstufe, nennt der Code die Denkstufe, die am weitesten unter ihrem Anteil liegt.
// Ticket 92: Das Lernziel der nächsten Lernzielfrage bestimmt der Code, siehe `anstehendesLernziel`.
// Ticket 85: Ist bei einem Lernziel "Aufgabe" an, ersetzt eine Aufgabe die Lernzielfrage. Sie zählt als eine Frage und
// trägt keine Untergrenze, siehe `gestellteFragen` und `ueberblickOffen`.

/**
 * Das anstehende Lernziel: das erste Lernziel des Schritts in der Reihenfolge des Plans, das noch nicht abgeschlossen ist.
 * Abgeschlossen heisst: Eine Lernzielfrage dazu ist in der Session abgeschlossen, also richtig beantwortet oder beim
 * zweiten Ausgang. Ticket 32: Oder das Lernziel hat in der Session "ohne Hilfe später" erreicht, bei welcher Frage auch
 * immer; dann stellt Turny keine neuen Fragen mehr dazu. Ticket 173: Oder die Person hat es selbst abgehakt, Stand
 * "selbst". null, wenn alle Lernziele des Schritts abgeschlossen sind.
 */
export function anstehendesLernziel<L extends ZuSchliessen>(schrittLernziele: L[], versuche: Abschlusslage[]): L | null {
  return schrittLernziele.find((l) => !abgeschlossen(l, versuche)) ?? null;
}

/** Ticket 110: so viele Lernziele des Schritts sind noch nicht abgeschlossen. Turny nennt die Zahl, wenn die Person fragt, wie viel bleibt. */
export function offeneLernziele(schrittLernziele: ZuSchliessen[], versuche: Abschlusslage[]): number {
  return schrittLernziele.filter((l) => !abgeschlossen(l, versuche)).length;
}

/** Was `abgeschlossen` von einem Lernziel braucht. Ticket 173: `stand` ist der Stand am Lernziel, nicht in der Session. */
interface ZuSchliessen {
  kurznummer: string;
  stand?: Stand;
}

/** Was `anstehendesLernziel` und `lernzieleImSchritt` von einem Versuch der Session brauchen. */
interface Abschlusslage {
  art: string;
  lernziel: string | null;
  abgeschlossen: boolean;
  /** Stand des Lernziels nach dem Versuch. */
  stand?: Stand | null;
  /** Ticket 85: bei einer Etappe ihre Nummer und alle Etappen der Aufgabe. */
  aufgabe?: { etappe: number; etappen: readonly unknown[] } | null;
}

/**
 * Ticket 85: Bei einem Lernziel mit Aufgabe ist es erst abgeschlossen, wenn die letzte Etappe abgeschlossen ist
 * (03-lernablauf.md, Punkt 6). "Ohne Hilfe später" in einer Etappe schliesst es nicht ab.
 * Ticket 173: Ein selbst abgehaktes Lernziel ist abgeschlossen, mit oder ohne Aufgabe.
 */
function abgeschlossen(l: ZuSchliessen, versuche: Abschlusslage[]): boolean {
  if (l.stand === "selbst") return true;
  const zu = versuche.filter((v) => v.lernziel === l.kurznummer);
  if (zu.some((v) => v.art === "aufgabe")) {
    return zu.some((v) => v.art === "aufgabe" && v.abgeschlossen && (v.aufgabe?.etappe ?? 0) >= (v.aufgabe?.etappen.length ?? 0));
  }
  return zu.some((v) => (v.art === "lernzielfrage" && v.abgeschlossen) || v.stand === "unaided");
}

/**
 * Ticket 93: Die Lernziele, die Turny bei einer Vorgabe im Schritt sieht: das anstehende und die in der Session
 * abgeschlossenen, diese für integrative Fragen. Reihenfolge wie in `lernziele`. Spätere Lernziele fehlen, damit Turny
 * nicht nach ihnen fragt.
 */
export function lernzieleImSchritt<L extends ZuSchliessen>(lernziele: L[], schrittLernziele: L[], versuche: Abschlusslage[]): L[] {
  const anstehend = anstehendesLernziel(schrittLernziele, versuche)?.kurznummer;
  return lernziele.filter((l) => l.kurznummer === anstehend || abgeschlossen(l, versuche));
}

/** Eine Lernzielfrage, die in der Session schon kam. */
export interface GestellteFrage {
  /** Kurznummer des Lernziels, etwa L2. */
  lernziel: string | null;
  denkstufe: Denkstufe | null;
  eigenschaften: FrageEigenschaft[];
  /** Ticket 85: Es war eine Aufgabe statt einer Lernzielfrage. */
  aufgabe?: boolean;
}

/**
 * Die Lernzielfragen der Session für die Steuerung, älteste zuerst, ohne übersprungene. Ticket 85: Eine ganze Aufgabe
 * zählt als eine Frage, vertreten durch ihre erste Etappe.
 */
export function gestellteFragen(
  versuche: readonly (Omit<GestellteFrage, "aufgabe"> & { art: string; uebersprungen: boolean; aufgabe: { etappe: number } | null })[],
): GestellteFrage[] {
  return versuche
    .filter((v) => (v.art === "lernzielfrage" || (v.art === "aufgabe" && v.aufgabe?.etappe === 1)) && !v.uebersprungen)
    .map((v) => ({ lernziel: v.lernziel, denkstufe: v.denkstufe, eigenschaften: v.eigenschaften, aufgabe: v.art === "aufgabe" }));
}

/**
 * Die Untergrenze "Die erste Inhaltsfrage fragt nach dem Zusammenhang" ist noch offen: Es kam noch keine Lernzielfrage.
 * Ticket 85: Eine Aufgabe trägt die Eigenschaft big_picture nicht, die Untergrenze geht an die nächste Lernzielfrage
 * (03-lernablauf.md, "Untergrenzen pro Session"). Die Regel steht nur hier.
 */
export function ueberblickOffen(fragen: readonly GestellteFrage[]): boolean {
  return !fragen.some((f) => !f.aufgabe);
}

/** Was die Steuerung über die Session wissen muss. */
export interface Steuerlage {
  /** Die Lernzielfragen der Session, älteste zuerst. */
  fragen: GestellteFrage[];
  /** Die Lernziele des laufenden Schritts. */
  schrittLernziele: { kurznummer: string; denkstufe: Denkstufe }[];
  /** Das Lernziel der nächsten Frage, siehe `anstehendesLernziel`. null, wenn der Schritt keine Lernziele hat. */
  anstehend: { kurznummer: string; denkstufe: Denkstufe } | null;
  /** So viele Schritte hat der Plan. */
  schritte: number;
  /** Nach dem laufenden Schritt ist kein Schritt mehr offen. */
  letzterSchritt: boolean;
  /** Ticket 27: Die Person schliesst die Session ab, die Frage ist die letzte vor der Nacherzählung. */
  abschluss?: boolean;
  /** Ticket 85: Statt der Lernzielfrage kommt eine Aufgabe. Sie trägt keine Untergrenze. */
  aufgabe?: boolean;
  regler: Regler;
}

/** Zeilen für <sitzung> und die Eigenschaften, von denen die nächste Frage mindestens eine tragen muss. */
export interface Steuerung {
  zeilen: string[];
  /** Leer heisst: keine harte Vorgabe. */
  verlangt: FrageEigenschaft[];
}

/** Gewicht einer Reglerstufe: aus 0 bis maximal 4. */
function gewicht(stufe: Reglerstufe): number {
  return reglerstufeSchema.options.indexOf(stufe);
}

export const STUFE_TEXT: Record<Reglerstufe, string> = { aus: "aus", wenig: "wenig", standard: "Standard", viel: "viel", maximal: "maximal" };

/**
 * Die Denkstufe, die nach den Reglern am weitesten unter ihrem Anteil liegt, wenn noch eine Frage kommt. Bei Gleichstand
 * die tiefere. null, wenn alle Denkstufen auf "aus" stehen.
 */
export function denkstufeNachReglern(regler: Regler, fragen: GestellteFrage[]): Denkstufe | null {
  const summe = denkstufeSchema.options.reduce((s, d) => s + gewicht(regler[d]), 0);
  if (summe === 0) return null;
  const n = fragen.length + 1;
  let beste: { d: Denkstufe; abstand: number } | null = null;
  for (const d of denkstufeSchema.options) {
    if (gewicht(regler[d]) === 0) continue;
    const abstand = (gewicht(regler[d]) / summe) * n - fragen.filter((f) => f.denkstufe === d).length;
    if (!beste || abstand > beste.abstand + 1e-9) beste = { d, abstand };
  }
  return beste?.d ?? null;
}

/** Die Steuerung für die nächste Lernzielfrage. */
export function steuern(lage: Steuerlage): Steuerung {
  const { fragen } = lage;
  const zahl = (e: FrageEigenschaft) => fragen.filter((f) => f.eigenschaften.includes(e)).length;

  const zeilen: string[] = [];
  if (fragen.length === 0) zeilen.push("Bisher 0 Lernzielfragen.");
  else {
    const nachStufe = denkstufeSchema.options
      .map((d) => [d, fragen.filter((f) => f.denkstufe === d).length] as const)
      .filter(([, k]) => k > 0)
      .map(([d, k]) => `${String(k)} ${d}`);
    zeilen.push(
      `Bisher ${String(fragen.length)} ${fragen.length === 1 ? "Lernzielfrage" : "Lernzielfragen"}: ${nachStufe.length > 0 ? nachStufe.join(", ") : "ohne Denkstufe"}. Eigenschaften: ${String(zahl("big_picture"))} big_picture, ${String(zahl("integrativ"))} integrativ, ${String(zahl("transfer"))} transfer.`,
    );
  }

  const offeneLernziele = lage.schrittLernziele.filter(
    (l) => !fragen.some((f) => f.lernziel === l.kurznummer && f.denkstufe === l.denkstufe),
  );
  const offeneEigenschaften = (["integrativ", "transfer"] as const).filter((e) => zahl(e) === 0);
  const offen = [
    ...offeneLernziele.map((l) => `${l.kurznummer} (${l.denkstufe})`),
    ...offeneEigenschaften.map((e) => (e === "integrativ" ? "eine integrative Frage" : "eine Transferfrage")),
  ];
  zeilen.push(`Offen: ${offen.length > 0 ? offen.join(", ") : "keine Untergrenze"}.`);
  zeilen.push(
    `Regler: ${(["remember", "understand", "apply", "analyse", "evaluate", "create", "integrativ", "transfer"] as const)
      .map((r) => `${r} ${STUFE_TEXT[lage.regler[r]]}`)
      .join(", ")}.`,
  );
  zeilen.push(`Freie Antwort: ${STUFE_TEXT[lage.regler.freieAntwort]}.`);

  const { anstehend } = lage;
  if (anstehend && !fragen.some((f) => f.lernziel === anstehend.kurznummer && f.denkstufe === anstehend.denkstufe)) {
    zeilen.push(`Stelle die Frage auf der Denkstufe ${anstehend.denkstufe} des Lernziels.`);
  } else {
    const stufe = denkstufeNachReglern(lage.regler, fragen);
    const vorher = anstehend ? `${anstehend.kurznummer} hatte schon eine Frage auf seiner Denkstufe. ` : "";
    zeilen.push(
      stufe === null
        ? `${vorher}Wähle die Denkstufe selbst.`
        : `${vorher}Stelle die Frage auf der Denkstufe ${stufe}, sie liegt nach den Reglern am weitesten unter ihrem Anteil.`,
    );
  }

  if (lage.aufgabe) {
    zeilen.push("Die Aufgabe trägt keine Eigenschaft big_picture, integrativ oder transfer.");
    return { zeilen, verlangt: [] };
  }
  if (ueberblickOffen(fragen) && !lage.abschluss) {
    const was =
      lage.schritte > 1
        ? "wie die Lernzielgruppen des Plans zusammenhängen oder sich unterscheiden"
        : "wie die Teile der Lernzielgruppe zusammenhängen oder sich unterscheiden";
    zeilen.push(
      `Untergrenze: Diese Lernzielfrage ist die erste Inhaltsfrage der Session. Sie fragt, ${was}, und trägt die Eigenschaft big_picture.`,
    );
    return { zeilen, verlangt: ["big_picture"] };
  }
  if ((lage.letzterSchritt || lage.abschluss) && offeneEigenschaften.length > 0) {
    const denn = lage.abschluss ? "die Session wird abgeschlossen" : "die Lernzielgruppe ist die letzte des Plans";
    zeilen.push(`Untergrenze: Diese Lernzielfrage trägt die Eigenschaft ${offeneEigenschaften.join(" oder ")}, denn ${denn}.`);
    return { zeilen, verlangt: [...offeneEigenschaften] };
  }
  return { zeilen, verlangt: [] };
}
