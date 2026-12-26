// Erfundene Beispieldaten für die Bilder im README, englisch wie das README. Den Stand der Lernziele und die Fälligkeit
// der Karten setzt aufnehmen.ts direkt in seiner eigenen Datenbank, damit das Konto aussieht wie nach einigen Wochen Lernen.
import type { Denkstufe, Prioritaet, Stand } from "../../src/shared/schemas";

export interface Beispielziel {
  wortlaut: string;
  denkstufe: Denkstufe;
  stand: Stand;
  prioritaet?: Prioritaet;
  /** Frage, Antwort und in wie vielen Tagen die Karte fällig ist. Negativ heisst überfällig. */
  karte?: [frage: string, antwort: string, faelligIn: number];
}
export interface Beispielthema {
  name: string;
  pruefungIn?: number;
  ziele: Beispielziel[];
  /** Abgeschlossene Session, deren Nacherzählung in so vielen Tagen fällig ist. */
  abgeschlossen?: { name: string; faelligIn: number };
}

/** Das Thema mit dem PDF. Seine Lernziele schlägt Turny vor. */
export const HAUPTTHEMA = { name: "Cardiology", pruefungIn: 26 };
/** Stand und Priorität der Lernziele des Hauptthemas ab dem ersten, das nicht in der Session liegt. */
export const STAENDE_HAUPTTHEMA: [Stand, Prioritaet][] = [["unaided", "hoch"], ["hinted", "hoch"], ["retained", "normal"], ["wrong", "hoch"], ["unaided", "normal"], ["open", "niedrig"]];

export const THEMEN: Beispielthema[] = [
  {
    name: "Respiratory physiology",
    pruefungIn: 40,
    abgeschlossen: { name: "Ventilation and perfusion", faelligIn: -1 },
    ziele: [
      { wortlaut: "Distinguish ventilation from perfusion", denkstufe: "understand", stand: "retained", karte: ["What happens to blood oxygen when a lung region is perfused but not ventilated?", "The blood passes without taking up oxygen. This is a shunt, and arterial oxygen falls.", 9] },
      { wortlaut: "Explain a right shift of the oxygen dissociation curve", denkstufe: "understand", stand: "unaided", karte: ["Name two causes of a right shift of the oxygen dissociation curve.", "For example fever and a low pH. Haemoglobin then releases oxygen more easily.", -2] },
      { wortlaut: "Tell obstructive from restrictive disorders by lung volumes", denkstufe: "apply", stand: "hinted", karte: ["Which value is reduced in an obstructive disorder?", "The ratio of FEV1 to vital capacity.", -4] },
      { wortlaut: "Describe how breathing is controlled", denkstufe: "remember", stand: "open" },
    ],
  },
  {
    name: "Renal physiology",
    pruefungIn: 54,
    ziele: [
      { wortlaut: "Name the sections of the nephron and their tasks", denkstufe: "remember", stand: "retained", karte: ["Where is most of the filtered sodium reabsorbed?", "In the proximal tubule.", 6] },
      { wortlaut: "Explain how the glomerular filtration rate is regulated", denkstufe: "understand", stand: "unaided", karte: ["How does constriction of the efferent arteriole affect filtration pressure?", "It raises the pressure in the glomerulus.", -1] },
      { wortlaut: "Classify acid-base disorders from blood gas values", denkstufe: "apply", stand: "wrong", prioritaet: "hoch", karte: ["pH low, bicarbonate low: which disorder?", "Metabolic acidosis.", -6] },
      { wortlaut: "Compare the sites of action of diuretics", denkstufe: "analyse", stand: "told", karte: ["Where do loop diuretics act?", "In the thick ascending limb of the loop of Henle.", -3] },
      { wortlaut: "Describe the effect of aldosterone", denkstufe: "understand", stand: "open" },
    ],
  },
  {
    name: "Pharmacology",
    abgeschlossen: { name: "Half-life and steady state", faelligIn: 5 },
    ziele: [
      { wortlaut: "Calculate the half-life from a concentration curve", denkstufe: "apply", stand: "unaided", karte: ["After how many half-lives is a steady state roughly reached?", "After four to five.", 12] },
      { wortlaut: "Distinguish agonists, partial agonists and antagonists", denkstufe: "understand", stand: "retained", karte: ["What does a partial agonist do in the presence of a full agonist?", "It lowers the overall effect, because it occupies receptors with a weaker effect.", 15] },
      { wortlaut: "Explain the first-pass effect", denkstufe: "understand", stand: "unaided_now", karte: ["Which route of administration bypasses the first-pass effect?", "For example intravenous or sublingual.", 0] },
    ],
  },
  {
    name: "Neuroanatomy",
    ziele: [
      { wortlaut: "Trace the pyramidal tract from cortex to muscle", denkstufe: "understand", stand: "hinted", karte: ["Where do most fibres of the pyramidal tract cross?", "In the medulla oblongata, at the pyramidal decussation.", -1] },
      { wortlaut: "Assign sensory loss to a spinal cord lesion", denkstufe: "analyse", stand: "open" },
      { wortlaut: "Name the cranial nerves and their functions", denkstufe: "remember", stand: "unaided", karte: ["Which cranial nerve moves the lateral rectus muscle?", "The abducens nerve, cranial nerve VI.", 3] },
    ],
  },
  {
    name: "Immunology",
    ziele: [
      { wortlaut: "Compare innate and adaptive immunity", denkstufe: "understand", stand: "unaided", karte: ["Which cells present antigen to naive T cells most effectively?", "Dendritic cells.", 8] },
      { wortlaut: "Classify hypersensitivity reactions into four types", denkstufe: "apply", stand: "open" },
    ],
  },
];

export const TERMINE = [
  { thema: "Cardiology", name: "Study group: heart and circulation", art: "lerntermin", in: 3, uhrzeit: "14:00" },
  { thema: "Renal physiology", name: "Hand in case report", art: "abgabe", in: 11, prioritaet: "hoch" },
];
export const TODOS = [
  { titel: "Summarise the heart failure handout", in: 2, thema: "Cardiology", prioritaet: "hoch" },
  { titel: "Work through blood gas examples", in: 4, thema: "Renal physiology" },
  { titel: "Get past exam questions", in: 6 },
];
