import { z } from "zod";

// Ein Schema für alle: Browser und Server prüfen mit denselben Schemas, siehe 01-architektur.md.

/** Benutzername: 3 bis 30 Zeichen, Kleinbuchstaben, Ziffern, Punkt und Unterstrich. Wie das Username-Plugin von Better Auth. */
export const benutzernameSchema = z
  .string()
  .min(3)
  .max(30)
  .regex(/^[a-z0-9_.]+$/);

/** Passwortlänge wie die Vorgaben von Better Auth: mindestens 8, höchstens 128 Zeichen. */
export const passwortSchema = z.string().min(8).max(128);

export const spracheSchema = z.enum(["de", "en"]);
export type Sprache = z.infer<typeof spracheSchema>;

/** Zustimmungen beim ersten Login. Ohne sie gibt es kein Konto, siehe 05-transparenz-datenschutz.md. */
export const loginZustimmungSchema = z.enum(["nutzungsbedingungen", "datenschutz"]);
export type LoginZustimmung = z.infer<typeof loginZustimmungSchema>;

/** Alle Arten von Zustimmung. `nicht_vertraulich` holt turned vor jedem Upload ein. */
export const zustimmungsartSchema = z.enum([...loginZustimmungSchema.options, "nicht_vertraulich"]);
export type Zustimmungsart = z.infer<typeof zustimmungsartSchema>;

/** Freier Text in einem Feld wie dem Rahmen oder dem Hintergrund. Leer heisst nicht gesetzt. */
const freierText = z.string().trim().max(2000);

/** Antwort von GET und PATCH /api/ich. `hintergrund` ist "Dein Hintergrund", er gilt für alle Themen der Person. */
export const ichSchema = z.object({
  benutzername: z.string(),
  sprache: spracheSchema,
  mussPasswortWechseln: z.boolean(),
  offeneZustimmungen: z.array(loginZustimmungSchema),
  hintergrund: z.string(),
  /** Zeigt vor jeder Session den Ablenkungs-Hinweis (03-lernablauf.md, "Session starten"). */
  ablenkungsHinweis: z.boolean(),
  /** Pausenlänge des Pomodoro in Minuten (Ticket 37). */
  pomodoroPause: z.number().int(),
  /** Countdown pro Frage an oder aus, und seine Dauer in Sekunden (Ticket 37). */
  countdown: z.boolean(),
  countdownSekunden: z.number().int(),
  /** Ticket 28: Turny führt die Mitschrift während der Session selbst nach. Standard aus (03-lernablauf.md, "Mitschrift"). */
  mitschriftAutomatisch: z.boolean(),
  /** Ticket 40: "Zwischenfrage beim Warten" an oder aus, und nach wie vielen Sekunden sie erscheint. */
  zwischenfrage: z.boolean(),
  zwischenfrageSekunden: z.number().int(),
  /** Ticket 154: "Karteikarten aus allen Themen" für die Zwischenfrage. Standard aus: nur aus dem Thema der Session. */
  karteikartenAlleThemen: z.boolean(),
  /** Ticket 40: "XP anzeigen". */
  xpAnzeigen: z.boolean(),
  /** Ticket 172: "Nachfrage bei Stille" an oder aus. */
  nachfrageBeiStille: z.boolean(),
  /** Ticket 227: "Turny strickt" im Pomodoro an oder aus. */
  stricken: z.boolean(),
  /** Ticket 90: "Turnys Art". Beide Häkchen aus und kein eigener Text heisst sachlich. */
  turnyBegeistert: z.boolean(),
  turnyErmutigend: z.boolean(),
  turnyEigenerText: z.string(),
  /** Ticket 41: Turnys Begrüssung beim ersten Login ist gesehen oder geschlossen. */
  begruessungGesehen: z.boolean(),
  /** Rolle Administrator, ADR 0007. Nur sie sieht die Seite "Modelle". */
  administrator: z.boolean(),
});
export type Ich = z.infer<typeof ichSchema>;

/** Anfrage an PATCH /api/ich. Es ändert sich nur, was die Anfrage nennt. */
/** Grenzen wie in den Einstellungen des Mockups: Pause 1 bis 60 Minuten, Countdown 10 bis 600 Sekunden. */
export const POMODORO_PAUSE_MIN = 1;
export const POMODORO_PAUSE_MAX = 60;
export const COUNTDOWN_SEKUNDEN_MIN = 10;
export const COUNTDOWN_SEKUNDEN_MAX = 600;
/** "Erscheint nach" der Zwischenfrage, Grenzen wie im Mockup (Ticket 40). */
export const ZWISCHENFRAGE_SEKUNDEN_MIN = 1;
export const ZWISCHENFRAGE_SEKUNDEN_MAX = 60;
/** Längengrenze für "Eigener Text" unter "Turnys Art" (Ticket 90). Reicht für einige Sätze zum Ton. */
export const TURNY_EIGENER_TEXT_MAX = 500;

/**
 * Lernzeitziel, Ticket 38 (04-oberflaeche.md, "Motivation"): Minuten pro Tag oder pro Woche. Grenzen wie im Fenster
 * "Was ist dein Ziel?" des Mockups: 5 bis 240 Minuten pro Tag, 30 Minuten bis 20 Stunden pro Woche.
 */
export const LERNZEITZIEL_GRENZEN = { tag: { min: 5, max: 240 }, woche: { min: 30, max: 1200 } } as const;
export const lernzeitzielSchema = z
  .object({ art: z.enum(["tag", "woche"]), minuten: z.number().int() })
  .refine((ziel) => ziel.minuten >= LERNZEITZIEL_GRENZEN[ziel.art].min && ziel.minuten <= LERNZEITZIEL_GRENZEN[ziel.art].max, {
    error: "Lernzeitziel ausserhalb der Grenzen",
  });
export type Lernzeitziel = z.infer<typeof lernzeitzielSchema>;

export const ichAendernSchema = z.object({
  hintergrund: freierText.optional(),
  ablenkungsHinweis: z.boolean().optional(),
  pomodoroPause: z.number().int().min(POMODORO_PAUSE_MIN).max(POMODORO_PAUSE_MAX).optional(),
  countdown: z.boolean().optional(),
  countdownSekunden: z.number().int().min(COUNTDOWN_SEKUNDEN_MIN).max(COUNTDOWN_SEKUNDEN_MAX).optional(),
  mitschriftAutomatisch: z.boolean().optional(),
  sprache: spracheSchema.optional(),
  zwischenfrage: z.boolean().optional(),
  zwischenfrageSekunden: z.number().int().min(ZWISCHENFRAGE_SEKUNDEN_MIN).max(ZWISCHENFRAGE_SEKUNDEN_MAX).optional(),
  karteikartenAlleThemen: z.boolean().optional(),
  xpAnzeigen: z.boolean().optional(),
  nachfrageBeiStille: z.boolean().optional(),
  stricken: z.boolean().optional(),
  turnyBegeistert: z.boolean().optional(),
  turnyErmutigend: z.boolean().optional(),
  turnyEigenerText: z.string().trim().max(TURNY_EIGENER_TEXT_MAX).optional(),
  /** Ticket 41: nur auf gesehen, nicht zurück. */
  begruessungGesehen: z.literal(true).optional(),
  lernzeitziel: lernzeitzielSchema.optional(),
});
export type IchAendern = z.infer<typeof ichAendernSchema>;

/** Anfrage an DELETE /api/konto: das Passwort der Person, erneut eingegeben (Ticket 165). */
export const kontoLoeschenSchema = z.object({ passwort: z.string().min(1).max(128) });
export type KontoLoeschen = z.infer<typeof kontoLoeschenSchema>;

/** Anfrage an POST /api/erster-login. Beide Zustimmungen sind Pflicht. */
export const ersterLoginSchema = z.object({
  neuesPasswort: passwortSchema,
  sprache: spracheSchema,
  zustimmungen: z.object({
    nutzungsbedingungen: z.literal(true),
    datenschutz: z.literal(true),
  }),
});
export type ErsterLogin = z.infer<typeof ersterLoginSchema>;

/**
 * Anfrage an POST /api/zustimmungen: Zustimmung zu einer neuen Textfassung nachholen, ohne neues Passwort.
 * `arten` muss jede offene Zustimmung enthalten.
 */
export const zustimmungNachholenSchema = z.object({
  sprache: spracheSchema,
  arten: z.array(loginZustimmungSchema).min(1),
});
export type ZustimmungNachholen = z.infer<typeof zustimmungNachholenSchema>;

/** Eine gespeicherte Zustimmung, wie GET /api/zustimmungen sie liefert. Zeitpunkte als ISO 8601 mit Zeitzone. */
export const zustimmungSchema = z.object({
  art: zustimmungsartSchema,
  textfassung: z.string(),
  wortlaut: z.string(),
  zeitpunkt: z.iso.datetime({ offset: true }),
  widerrufenAm: z.iso.datetime({ offset: true }).nullable(),
});
export type Zustimmung = z.infer<typeof zustimmungSchema>;

/** Antwort von GET /api/zustimmungen, älteste zuerst. */
export const zustimmungListeSchema = z.array(zustimmungSchema);

/** Wer eine Nachricht im Gespräch geschrieben hat. */
export const rolleSchema = z.enum(["person", "turny"]);
export type Rolle = z.infer<typeof rolleSchema>;

/**
 * Was das günstige Modell zu einer Seite mit eigenem Bild antwortet (Ticket 69). `nichts_noetig`: Das Bild ist Deko.
 * `beschreibung`: Das Bild trägt Inhalt, der im Seitentext fehlt. `abschrift`: Der Inhalt ist vor allem Text im Bild.
 */
export const bildartSchema = z.enum(["nichts_noetig", "beschreibung", "abschrift"]);
export type Bildart = z.infer<typeof bildartSchema>;

/**
 * Zweck des Modellaufrufs: wofür ein Modellaufruf war. Spalte `zweck` in `tokenverbrauch`. Weitere Zwecke kommen mit
 * ihren Tickets. Ticket 85: hiess `aufgabe`, "Aufgabe" meint jetzt nur die Übung zu einem Lernziel (GLOSSARY.md).
 */
export const zweckDesAufrufsSchema = z.enum([
  "gespraech",
  "bildbeschreibung",
  "lernziele",
  "kurzbeschreibung",
  "plan",
  "bewertung",
  "entscheider",
  "karteikarten",
  "mitschrift",
  "neu_gruppieren",
  "nacherzaehlung",
  "kompaktierung",
  "umschrift",
  "einbetten",
  "suche",
]);
export type ZweckDesAufrufs = z.infer<typeof zweckDesAufrufsSchema>;

/** Antwort von POST /api/umschrift (Ticket 79): das Gesprochene als Text, für das Eingabefeld. */
export const umschriftSchema = z.object({ text: z.string() });
export type Umschrift = z.infer<typeof umschriftSchema>;

/** Wer das Modell betreibt, das antwortet. Spalte `anbieter` in `tokenverbrauch`, Einstellung TURNY_ANBIETER. */
export const anbieterSchema = z.enum(["anthropic", "openai", "mistral", "google", "openrouter"]);
export type Anbieter = z.infer<typeof anbieterSchema>;

/**
 * Wer einen erfassten Aufruf beantwortet hat, Spalte `anbieter` in `tokenverbrauch`: die Anbieter des Gateways und
 * TypeSafe für Jev (Ticket 133), Cohere für Embeddings und Reranker (Ticket 158) und Deepgram für die Umschrift des
 * Mikrofons (Ticket 203). Keiner ist ein wählbarer Anbieter, darum nicht in `anbieterSchema`.
 */
export const verbrauchAnbieterSchema = z.enum([...anbieterSchema.options, "typesafe", "cohere", "deepgram"]);
export type VerbrauchAnbieter = z.infer<typeof verbrauchAnbieterSchema>;

/**
 * Was Turny tat, während er antwortete, Ticket 77: eine Suche mit Suchbegriff und Zahl der Treffer, ein "Seiten lesen"
 * mit Kürzel des Dokuments wie D1 und den gelesenen Seiten, oder Reasoning, falls das Modell es liefert. Die Person
 * klappt die Schritte an der Zeile "Turny schreibt …" und danach an der Antwort auf. Sie gehen nie an das Modell.
 */
export const arbeitsschrittSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("suche"), anfrage: z.string(), treffer: z.number().int().nonnegative() }),
  z.object({ art: z.literal("seiten"), dokument: z.string(), von: z.number().int().positive(), bis: z.number().int().positive() }),
  z.object({ art: z.literal("reasoning"), text: z.string() }),
]);
export type Arbeitsschritt = z.infer<typeof arbeitsschrittSchema>;

/**
 * Hängt einen Arbeitsschritt an. Reasoning kommt Stück für Stück: Folgt es auf Reasoning, wächst dessen Text, statt
 * dass ein neuer Schritt beginnt.
 */
export function arbeitsschrittAnhaengen(liste: Arbeitsschritt[], neu: Arbeitsschritt): Arbeitsschritt[] {
  const letzter = liste.at(-1);
  if (neu.art === "reasoning" && letzter?.art === "reasoning") {
    return [...liste.slice(0, -1), { art: "reasoning", text: letzter.text + neu.text }];
  }
  return [...liste, neu];
}

/** Eine gespeicherte Nachricht des Gesprächs mit Turny. Zeitpunkt als ISO 8601 mit Zeitzone. */
export const nachrichtSchema = z.object({
  id: z.uuid(),
  rolle: rolleSchema,
  text: z.string(),
  zeitpunkt: z.iso.datetime({ offset: true }),
  /** Nur bei Turny, wenn er dabei etwas tat: seine Arbeitsschritte (Ticket 77). */
  arbeitsschritte: z.array(arbeitsschrittSchema).optional(),
});
export type Nachricht = z.infer<typeof nachrichtSchema>;

/** Antwort von GET /api/turny/verlauf, älteste zuerst. */
export const verlaufSchema = z.array(nachrichtSchema);

/** Anfrage an POST /api/turny: eine Nachricht der Person. */
export const turnyEingabeSchema = z.object({
  text: z.string().trim().min(1).max(20_000),
});
export type TurnyEingabe = z.infer<typeof turnyEingabeSchema>;

/**
 * Ein Ereignis im SSE-Stream von POST /api/turny. Der Name des SSE-Ereignisses ist `art`.
 * `stueck`: ein Stück der Antwort, sobald das Modell es schreibt.
 * `fertig`: die ganze Antwort, gespeichert. `fehler`: Turny konnte nicht antworten.
 * `pausiert`: Das Kostenlimit der Woche ist erreicht, kein Aufruf ging an das Modell. Turny antwortet wieder ab `bis`,
 * dem Beginn der nächsten Woche, als ISO 8601 mit Zeitzone.
 */
export const turnyEreignisSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("stueck"), text: z.string() }),
  /** Ticket 77: Turny tat einen Arbeitsschritt. Reasoning kommt Stück für Stück, siehe `arbeitsschrittAnhaengen`. */
  z.object({ art: z.literal("arbeitsschritt"), schritt: arbeitsschrittSchema }),
  z.object({ art: z.literal("fertig"), nachricht: nachrichtSchema }),
  /** `kein_schluessel`: Für das Modell ist kein API-Schlüssel eingerichtet (Ticket 70). */
  z.object({ art: z.literal("fehler"), code: z.enum(["turny_fehler", "kein_schluessel"]) }),
  z.object({ art: z.literal("pausiert"), bis: z.iso.datetime({ offset: true }) }),
  /** Der Code verwirft, was bisher kam, und Turny beginnt neu. Etwa wenn eine Frage die Prüfung nicht besteht. */
  z.object({ art: z.literal("neu") }),
  /** Der Code zeigt die Grobfrage hinter der Nachricht der Person, ohne Turny zu rufen (Ticket 19). */
  z.object({ art: z.literal("grobfrage"), nachrichtId: z.uuid() }),
  /**
   * Der Code öffnet einen Weg hinter "Turny fragen" mit dem Text vorausgefüllt, ohne Turny zu rufen (Ticket 120). Etwa
   * für eine getippte Nebenfrage oder die Bitte um ein Diagramm (Ticket 121).
   */
  z.object({ art: z.literal("turny_fragen"), weg: z.enum(["nebenfrage", "diagramm"]), text: z.string() }),
  /** Der Code hat den Planmodus angeschaltet, weil die Eingabe ein Wunsch zum Plan ist. Turny antwortet darin (Ticket 121). */
  z.object({ art: z.literal("planmodus") }),
]);
export type TurnyEreignis = z.infer<typeof turnyEreignisSchema>;

/** Materialtreue: wie weit Turny Modellwissen ohne Beleg einbringen darf, siehe 03-lernablauf.md. Standard strikt. */
export const materialtreueSchema = z.enum(["strikt", "normal", "flexibel"]);
export type Materialtreue = z.infer<typeof materialtreueSchema>;

/**
 * Zweck beim Anlegen eines Themas, gilt fürs ganze Thema. Turny nutzt ihn beim Vorschlagen der Lernziele, die Ansichten
 * beim Wiederholen filtern danach. Er setzt keine Prioritäten. Im Mockup steht "Beides" vorgewählt.
 */
export const zweckSchema = z.enum(["pruefung", "praxis", "beides"]);
export type Zweck = z.infer<typeof zweckSchema>;

/**
 * Die Textfelder des Rahmens in der Reihenfolge des Mockups. Die einzige Liste: zod-Schemas, Tabelle `thema`,
 * die Umwandlung einer Zeile und die Oberfläche leiten ihre Felder davon ab. Die Materialtreue ist kein Text,
 * sie hat eine Werteliste und steht darum überall einzeln.
 */
export const RAHMEN_TEXTFELDER = ["hintergrund", "setting", "weglassen", "tiefenfilter", "exaktWerte"] as const;
export type RahmenTextfeld = (typeof RAHMEN_TEXTFELDER)[number];

/**
 * Die Textfelder, die die Person im Rahmen einstellt, auf der Themenseite und in "Neues Thema". Weglassen und
 * Tiefenfilter stellt sie nur in der Session ein, mit Häkchen "Für alle Sessions dieses Themas" (Ticket 87).
 */
export const RAHMEN_FELDER_IM_THEMA = ["hintergrund", "setting", "exaktWerte"] as const satisfies readonly RahmenTextfeld[];
export type RahmenImThema = Pick<Rahmen, (typeof RAHMEN_FELDER_IM_THEMA)[number]>;

/** Ein Objekt mit einem Eintrag pro Textfeld des Rahmens. */
export function proTextfeld<T>(wert: (feld: RahmenTextfeld) => T): Record<RahmenTextfeld, T> {
  // Object.fromEntries kennt die Schlüssel nicht. Die Liste oben legt sie fest, darum die Typangabe.
  return Object.fromEntries(RAHMEN_TEXTFELDER.map((feld) => [feld, wert(feld)])) as Record<RahmenTextfeld, T>;
}


/**
 * Rahmen eines Themas, siehe 02-datenmodell.md. Alles optional. Weglassen, Tiefenfilter und Materialtreue sind die
 * Startwerte neuer Sessions des Themas, gesetzt von Sessions mit Häkchen "Für alle Sessions dieses Themas" (Ticket 87).
 * Materialtreue null heisst: noch nicht gesetzt, eine neue Session startet dann mit "strikt".
 */
export const rahmenSchema = z.object({
  ...proTextfeld(() => freierText.default("")),
  materialtreue: materialtreueSchema.nullable().default(null),
});
export type Rahmen = z.infer<typeof rahmenSchema>;

/** Name eines Themas oder Ordners. */
const nameSchema = z.string().trim().min(1).max(120);

/** Ein Thema, wie GET /api/themen/:id es liefert. */
export const themaSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  ordnerId: z.uuid().nullable(),
  zweck: zweckSchema,
  rahmen: rahmenSchema,
  /** "Turny hält sich daran" (Ticket 174). Aus: Turny bekommt die Textfelder des Rahmens nicht. */
  rahmenAn: z.boolean(),
  /** Ein Satz von Turny, sobald Lernziele stehen. Leer heisst: noch keine. */
  kurzbeschreibung: z.string(),
});
export type Thema = z.infer<typeof themaSchema>;

/** Ein Ordner der Person. `oberordnerId` null: oberste Ebene (Ticket 98). */
export const ordnerSchema = z.object({ id: z.uuid(), name: z.string(), oberordnerId: z.uuid().nullable() });
export type Ordner = z.infer<typeof ordnerSchema>;

/** Anfrage an POST /api/ordner. Ohne `oberordnerId` auf oberster Ebene. */
export const ordnerAnlegenSchema = z.object({ name: nameSchema, oberordnerId: z.uuid().nullable().default(null) });
export type OrdnerAnlegen = z.input<typeof ordnerAnlegenSchema>;

/**
 * Anfrage an PATCH /api/ordner/:id: umbenennen, verschieben oder beides. `oberordnerId` null verschiebt auf die oberste
 * Ebene. Ein Ordner kommt nie in sich selbst oder einen seiner Unterordner, sonst 409 `ordner_in_sich_selbst`.
 */
export const ordnerAendernSchema = z.object({ name: nameSchema.optional(), oberordnerId: z.uuid().nullable().optional() });
export type OrdnerAendern = z.infer<typeof ordnerAendernSchema>;

/** Anfrage an PUT /api/ordner/reihenfolge: genau alle Ordner der Person, jeder einmal, in der neuen Reihenfolge. */
export const ordnerReihenfolgeSchema = z.object({
  ids: z.array(z.uuid()).refine((ids) => new Set(ids).size === ids.length, "Jeder Ordner nur einmal"),
});
export type OrdnerReihenfolge = z.infer<typeof ordnerReihenfolgeSchema>;

/** Ein Thema in der Seitenleiste: nur, was die Liste zeigt. */
export const themaKurzSchema = themaSchema.pick({ id: true, name: true, ordnerId: true });
export type ThemaKurz = z.infer<typeof themaKurzSchema>;

/** Antwort von GET /api/themen: alle Ordner der Person in ihrer Reihenfolge und alle Themen, älteste zuerst. */
export const themenUebersichtSchema = z.object({
  ordner: z.array(ordnerSchema),
  themen: z.array(themaKurzSchema),
});
export type ThemenUebersicht = z.infer<typeof themenUebersichtSchema>;

/** Anfrage an POST /api/themen: Schritte 1 und 2 von "Neues Thema". */
export const themaAnlegenSchema = z.object({
  name: nameSchema,
  ordnerId: z.uuid().nullable().default(null),
  zweck: zweckSchema.default("beides"),
  rahmen: rahmenSchema.default(rahmenSchema.parse({})),
});
export type ThemaAnlegen = z.input<typeof themaAnlegenSchema>;

/**
 * Anfrage an PATCH /api/themen/:id. `ordnerId` null verschiebt das Thema aus dem Ordner.
 * Im Rahmen ändert sich nur, was die Anfrage nennt. Ohne Vorgabewerte, damit Fehlendes nicht überschreibt.
 */
export const themaAendernSchema = z.object({
  ordnerId: z.uuid().nullable().optional(),
  rahmen: z
    .object({ ...proTextfeld(() => freierText.optional()), materialtreue: materialtreueSchema.nullable().optional() })
    .optional(),
  rahmenAn: z.boolean().optional(),
});
export type ThemaAendern = z.infer<typeof themaAendernSchema>;

/** Art eines Termins, siehe 02-datenmodell.md, "Feste Wertelisten". */
export const terminArtSchema = z.enum(["pruefung", "abgabe", "lerntermin", "uebrige"]);
export type TerminArt = z.infer<typeof terminArtSchema>;

/** Uhrzeit als hh:mm, 24 Stunden. */
const uhrzeitSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/**
 * Ein Termin, wie GET /api/termine ihn liefert. `datum` als JJJJ-MM-TT. Nur ein Lerntermin hat eine `uhrzeit`,
 * die anderen Arten sind ganztägig und haben null.
 */
export const terminSchema = z.object({
  id: z.uuid(),
  themaId: z.uuid(),
  themaName: z.string(),
  name: z.string(),
  art: terminArtSchema,
  datum: z.iso.date(),
  uhrzeit: uhrzeitSchema.nullable(),
});
export type Termin = z.infer<typeof terminSchema>;

/** Anfrage an POST /api/termine. Ein Lerntermin braucht eine `uhrzeit`, die anderen Arten dürfen keine haben. */
export const terminAnlegenSchema = z
  .object({
    themaId: z.uuid(),
    name: nameSchema,
    art: terminArtSchema,
    datum: z.iso.date(),
    uhrzeit: uhrzeitSchema.optional(),
  })
  .refine((t) => (t.art === "lerntermin") === (t.uhrzeit !== undefined), {
    error: "Uhrzeit nur und immer beim Lerntermin",
    path: ["uhrzeit"],
  });
export type TerminAnlegen = z.infer<typeof terminAnlegenSchema>;

/** Zustand eines Todos (Ticket 108). Ein Klick auf den Ring schaltet zum nächsten, nach "erledigt" wieder "offen". */
export const todoZustandSchema = z.enum(["offen", "in_bearbeitung", "erledigt"]);
export type TodoZustand = z.infer<typeof todoZustandSchema>;

/** Todo-Priorität (GLOSSARY), nicht die Lernziel-Priorität: andere Stufen, eigener Typ. Ordnet nur die Todo-Liste. */
export const todoPrioritaetSchema = z.enum(["keine", "niedrig", "normal", "hoch"]);
export type TodoPrioritaet = z.infer<typeof todoPrioritaetSchema>;

/**
 * Felder eines Todos, die die Person setzt. `faellig` als JJJJ-MM-TT, `uhrzeit` als hh:mm in Ortszeit, nur mit Datum.
 * Ort wie bei einer eigenen Notiz: höchstens Ordner oder Thema, beides leer heisst "Nicht zugeordnet".
 */
const todoFelder = {
  titel: nameSchema,
  todoPrioritaet: todoPrioritaetSchema,
  faellig: z.iso.date().nullable(),
  uhrzeit: uhrzeitSchema.nullable(),
  ordnerId: z.uuid().nullable(),
  themaId: z.uuid().nullable(),
};

/** Anfrage an POST /api/todos. Ohne Angabe: Todo-Priorität normal wie bei TaskNotes, ohne Datum, ohne Ort. */
export const todoAnlegenSchema = z
  .object({ ...todoFelder, todoPrioritaet: todoPrioritaetSchema.default("normal") })
  .partial({ todoPrioritaet: true, faellig: true, uhrzeit: true, ordnerId: true, themaId: true })
  .refine((a) => !a.ordnerId || !a.themaId, "Höchstens Ordner oder Thema")
  .refine((a) => !a.uhrzeit || !!a.faellig, { error: "Uhrzeit nur mit Datum", path: ["uhrzeit"] });
export type TodoAnlegen = z.input<typeof todoAnlegenSchema>;

/**
 * Anfrage an PATCH /api/todos/:id: nur die genannten Felder ändern sich. Wer den Ort nennt, setzt ihn ganz, wie beim
 * Verschieben einer Notiz. `faellig: null` nimmt auch die Uhrzeit weg.
 */
export const todoAendernSchema = z
  .object({ ...todoFelder, zustand: todoZustandSchema })
  .partial()
  .refine((a) => !a.ordnerId || !a.themaId, "Höchstens Ordner oder Thema");
export type TodoAendern = z.infer<typeof todoAendernSchema>;

/**
 * Art eines Dokuments, siehe 02-datenmodell.md, "Dokumentart". Text sind .txt und .md, etwa Notizen. Transkripte
 * sind .vtt und .srt, dazu .txt und .md, wenn die Person es beim Upload angibt.
 */
export const dokumentartSchema = z.enum(["pdf", "text", "transkript"]);
export type Dokumentart = z.infer<typeof dokumentartSchema>;

/**
 * Wie die Zeitmarken in einem Transkript aus .txt oder .md stehen, siehe 02-datenmodell.md, "Dokumente in einer
 * Session". Die Person wählt es beim Upload. `eigen`: nach einem Beispiel, das die Person aus ihrer Datei abtippt.
 * .vtt und .srt haben kein Zeitstempelformat, sie folgen immer dem Untertitelformat.
 */
export const zeitstempelformatSchema = z.enum(["zeilenanfang", "youtube", "zeitbereich", "eigen"]);
export type Zeitstempelformat = z.infer<typeof zeitstempelformatSchema>;

/**
 * Wo der Stempel beim eigenen Format steht (Ticket 59): am Zeilenanfang, vorgewählt, oder irgendwo in der Zeile, etwa
 * `Sprecher 1 (00:12:30): Text`. Uhrzeiten ohne die Zeichen des Stempels, etwa "um 14:30", sind nie Zeitmarken.
 */
export const zeitstempelPositionSchema = z.enum(["zeilenanfang", "irgendwo"]);
export type ZeitstempelPosition = z.infer<typeof zeitstempelPositionSchema>;

/**
 * Stand des Einlesens. `bereit`: Der Text ist gezogen, eine Session kann das Dokument nutzen.
 * `ohne_textschicht`: kein Text auf irgendeiner Seite, etwa ein gescanntes PDF (S12 Nr. 4).
 * `fehlgeschlagen`: Die Datei liess sich nicht einlesen.
 */
export const einlesestatusSchema = z.enum(["wird_eingelesen", "bereit", "ohne_textschicht", "fehlgeschlagen"]);
export type Einlesestatus = z.infer<typeof einlesestatusSchema>;

/** Ein Eintrag im Inhaltsverzeichnis eines Dokuments. `ebene` 1 ist die oberste. `seite` zählt ab 1. */
export const inhaltseintragSchema = z.object({
  titel: z.string(),
  seite: z.number().int().positive(),
  ebene: z.number().int().positive(),
});
export type Inhaltseintrag = z.infer<typeof inhaltseintragSchema>;

/**
 * Ein Dokument, wie GET /api/themen/:id/dokumente es liefert. `seitenzahl` zählt bei Text und
 * Transkripten Seiten wie Word beim Drucken auf A4 (Ticket 59), `woerter` ist nur bei Text und Transkripten gesetzt.
 * Es gehört einem Thema (`themaId`) oder einer Session ohne Thema (`sessionId`). Ohne beides liegt es unter "Nicht zugeordnet",
 * hochgeladen bei Thema "Keine" (Tickets 68 und 81).
 */
export const dokumentSchema = z.object({
  id: z.uuid(),
  themaId: z.uuid().nullable(),
  sessionId: z.uuid().nullable(),
  /** Ticket 98: der Ordner eines Dokuments ohne Thema und Session. null mit beiden null: unter "Nicht zugeordnet". */
  ordnerId: z.uuid().nullable(),
  art: dokumentartSchema,
  /** Nur bei Transkripten aus .txt oder .md, sonst null. */
  zeitstempelformat: zeitstempelformatSchema.nullable(),
  /** Nur beim Zeitstempelformat "eigen", sonst null. */
  zeitstempelPosition: zeitstempelPositionSchema.nullable(),
  dateiname: z.string(),
  seitenzahl: z.number().int().nonnegative(),
  /**
   * Die erste Seite im Original, Ticket 66. Lud die Person nur Seiten 22 bis 37 eines PDFs hoch, ist sie 22 und die
   * Seiten zählen 22 bis 37. Sonst 1.
   */
  ersteSeite: z.number().int().positive(),
  woerter: z.number().int().nonnegative().nullable(),
  status: einlesestatusSchema,
});
export type Dokument = z.infer<typeof dokumentSchema>;

/**
 * Antwort auf einen Upload: das Dokument, dazu `ohneZeitmarken`, wenn der Code in einem Transkript keinen Stempel fand,
 * etwa weil die Person ein anderes Zeitstempelformat gewählt hat, als die Datei hat. Die Person sieht dann einen Hinweis.
 */
export const dokumentHochgeladenSchema = dokumentSchema.extend({ ohneZeitmarken: z.boolean() });
export type DokumentHochgeladen = z.infer<typeof dokumentHochgeladenSchema>;

/**
 * Eine eingelesene Seite. `text` ist der Seitentext: die Texte aller Stücke der Seite, wie PDF.js sie liefert,
 * aneinandergehängt, an jedem Zeilenende ein "\n" (seitentext.ts). Ein Zeichenbereich darin zeigt im Viewer Lector auf
 * dieselbe Stelle, nachdem `viewerBereich` die Zeilenumbrüche abgezogen hat. Bei Transkripten der Text wie in der Datei.
 * `zeichen` zählt die Zeichen ausser Leerraum. `bildlastig`: Die Seite hat ein eigenes Bild, unabhängig von der Textmenge.
 * Wiederkehrende und kleine Bilder zählen nicht (Ticket 69, `Bildregeln` in material.ts).
 * `zeitmarke` nur bei Transkripten mit Zeitmarken, der Beginn des Abschnitts.
 * `zeitmarken`: jede Zeitmarke, die auf dieser Seite steht, mit der Stelle im Seitentext, an der ihr Text beginnt.
 * Der Stempel selbst steht nicht im Seitentext.
 */
export const seiteSchema = z.object({
  nr: z.number().int().positive(),
  zeitmarke: z.string().nullable(),
  zeitmarken: z.array(z.object({ zeitmarke: z.string(), stelle: z.number().int().nonnegative() })),
  text: z.string(),
  zeichen: z.number().int().nonnegative(),
  bilder: z.number().int().nonnegative(),
  bildlastig: z.boolean(),
});
export type Seite = z.infer<typeof seiteSchema>;

/**
 * Ein Treffer der Suche im Material auf dem Server (01-architektur.md, "Material und Suche"). `von` und `bis` sind ein
 * Zeichenbereich im Seitentext, `bis` ausschliesslich. Der Viewer rechnet ihn mit `viewerBereich` für Lector um.
 * `ausschnitt`: der Text um den Treffer, Zeilenumbrüche als Leerzeichen, für die Trefferliste.
 */
export const suchtrefferSchema = z.object({
  dokumentId: z.uuid(),
  dateiname: z.string(),
  art: dokumentartSchema,
  /** `null` bei Dokumenten ohne Thema: in einer Session ohne Thema oder unter "Nicht zugeordnet". */
  themaId: z.uuid().nullable(),
  themaName: z.string().nullable(),
  /** Das Dokument liegt unter "Nicht zugeordnet": ohne Thema und ohne gestartete Session (Ticket 82). */
  nichtZugeordnet: z.boolean(),
  /**
   * "inhalt": Die Anfrage steht im Text der Seite, `von` und `bis` zeigen auf die Stelle. "name": Jedes Wort der Anfrage
   * steht im Dateinamen (Ticket 82). Dann ist `seite` die erste Seite, ohne Stelle und ohne Ausschnitt.
   */
  fundort: z.enum(["inhalt", "name"]),
  seitenzahl: z.number().int().nonnegative(),
  seite: z.number().int().positive(),
  von: z.number().int().nonnegative(),
  bis: z.number().int().nonnegative(),
  ausschnitt: z.object({ vor: z.string(), treffer: z.string(), nach: z.string() }),
});
export type Suchtreffer = z.infer<typeof suchtrefferSchema>;

/**
 * Stand der Suche nach Bedeutung (Ticket 30). "bereit": Jedes Dokument im Suchbereich hat Embeddings.
 * "wird_vorbereitet": Mindestens eines noch nicht, die Suche findet dort nur Wortlaut. "aus": Auf dem Server ist
 * Cohere nicht eingerichtet, die Suche findet nur Wortlaut.
 */
export const bedeutungsstandSchema = z.enum(["bereit", "wird_vorbereitet", "aus"]);
export type Bedeutungsstand = z.infer<typeof bedeutungsstandSchema>;

/** Antwort von GET /api/suche, bester Treffer zuerst. */
export const suchergebnisSchema = z.object({ treffer: z.array(suchtrefferSchema), bedeutung: bedeutungsstandSchema });
export type Suchergebnis = z.infer<typeof suchergebnisSchema>;

/**
 * Antwort von GET /api/dokumente/:id/ausschnitt?seite=3&zitat=…&aussage=… oder ?zeitmarke=00:12:30 (Ticket 126): der
 * Satz der belegten Stelle aus dem gespeicherten Seitentext, höchstens etwa 120 Zeichen. Ticket 130: Bei einer Seite
 * steht dabei `bereich`, die Stelle als Zeichenbereich im Seitentext, für die gelbe Marke im Viewer.
 */
export const belegAusschnittSchema = z.object({
  ausschnitt: z.string(),
  bereich: z.object({ von: z.number().int().nonnegative(), bis: z.number().int().nonnegative() }).optional(),
});
export type BelegAusschnitt = z.infer<typeof belegAusschnittSchema>;

/** Antwort von GET /api/dokumente/:id: das Dokument mit Inhaltsverzeichnis und Seiten. */
export const dokumentInhaltSchema = z.object({
  dokument: dokumentSchema,
  inhaltsverzeichnis: z.array(inhaltseintragSchema),
  seiten: z.array(seiteSchema),
});
export type DokumentInhalt = z.infer<typeof dokumentInhaltSchema>;

/** Denkstufe nach Bloom, siehe 02-datenmodell.md, "Feste Wertelisten". Von unten nach oben. */
export const denkstufeSchema = z.enum(["remember", "understand", "apply", "analyse", "evaluate", "create"]);
export type Denkstufe = z.infer<typeof denkstufeSchema>;

/**
 * Ein Lernziel, das Turny vorschlägt, noch nicht gespeichert. `fundstelle` etwa "S. 3", null ohne Fundstelle.
 * `grundlagen`: Stellen anderer Vorschläge in derselben Liste, ab 0, die dieses Lernziel voraussetzt. Sie stehen immer
 * weiter oben, so bleibt der Plangraph ohne Kreis.
 */
export const lernzielVorschlagSchema = z.object({
  wortlaut: z.string(),
  denkstufe: denkstufeSchema,
  erkennbarAn: z.string(),
  fundstelle: z.string().nullable(),
  grundlagen: z.array(z.number().int().nonnegative()),
});
export type LernzielVorschlag = z.infer<typeof lernzielVorschlagSchema>;

/** Antwort von POST /api/themen/:id/lernziele/vorschlag. */
export const lernzielVorschlagListeSchema = z.array(lernzielVorschlagSchema);

/** Wie eine Person ein Lernziel zuletzt gezeigt hat, siehe 02-datenmodell.md, "Feste Wertelisten". Neu ist es offen. */
export const standSchema = z.enum(["unaided", "unaided_now", "hinted", "told", "wrong", "open", "selbst"]);
export type Stand = z.infer<typeof standSchema>;

/**
 * Rang des Stands, schwächster zuerst, wie TL.STAND im Mockup. Ticket 84: "Ohne Hilfe sofort" fehlt im Mockup und steht
 * zwischen "mit Hinweis" und "ohne Hilfe später", wie in der XP-Tabelle (03-lernablauf.md, "XP").
 */
export const STAND_RANG: Record<Stand, number> = { open: 0, wrong: 1, told: 2, hinted: 3, unaided_now: 4, unaided: 5, selbst: 5 };

/**
 * Priorität eines Lernziels, siehe 02-datenmodell.md, "Lernziel". Die einzige Liste der Stufen: Tabelle `lernziel`,
 * API und Oberfläche leiten sie davon ab. Neue Lernziele starten mit normal.
 */
export const prioritaetSchema = z.enum(["niedrig", "normal", "hoch"]);
export type Prioritaet = z.infer<typeof prioritaetSchema>;

/**
 * Ein gespeichertes Lernziel, siehe 02-datenmodell.md, "Lernziel". `kurznummer` etwa "L3", eindeutig im Thema.
 * `grundlagen`: IDs der Lernziele, die dieses voraussetzt. `erkennbarAn` ist leer bei eigenen Lernzielen der Person,
 * bis eine Session es präzisiert.
 */
export const lernzielSchema = z.object({
  id: z.uuid(),
  kurznummer: z.string(),
  wortlaut: z.string(),
  denkstufe: denkstufeSchema,
  erkennbarAn: z.string(),
  prioritaet: prioritaetSchema,
  stand: standSchema,
  ausKontextEntfernt: z.boolean(),
  /** Ticket 85: Turny stellt zu diesem Lernziel eine Aufgabe in Etappen. Standard nein. */
  aufgabe: z.boolean(),
  grundlagen: z.array(z.uuid()),
});
export type Lernziel = z.infer<typeof lernzielSchema>;

/** Antwort von GET und POST /api/themen/:id/lernziele, nach Kurznummer. */
export const lernzielListeSchema = z.array(lernzielSchema);

/**
 * Anfrage an POST /api/themen/:id/lernziele: die gewählten und eigenen Lernziele, angehängt an die bisherigen.
 * `grundlagen` zählt Stellen in derselben Liste ab 0 und zeigt nur nach oben, damit der Plangraph ohne Kreis bleibt.
 */
export const lernzieleSpeichernSchema = z.object({
  lernziele: z
    .array(
      z.object({
        wortlaut: z.string().trim().min(1).max(300),
        denkstufe: denkstufeSchema,
        erkennbarAn: z.string().trim().max(500),
        grundlagen: z.array(z.number().int().nonnegative()).default([]),
      }),
    )
    .max(50)
    .refine((liste) => liste.every((l, stelle) => l.grundlagen.every((g) => g < stelle)), {
      error: "Eine Grundlage steht weiter oben",
    }),
});
export type LernzieleSpeichern = z.input<typeof lernzieleSpeichernSchema>;

/**
 * Eingabe von PATCH /api/lernziele/:id (Ticket 35): die Priorität aus der Spalte "Wichtig" der Themenseite oder der
 * Haken "Selbst abhaken" daneben. Ticket 85: oder der Schalter "Aufgabe". Ticket 224: oder Wortlaut und "Daran erkennst du
 * es" zusammen, mit denselben Grenzen wie beim Speichern. Genau eins davon.
 */
export const lernzielAendernSchema = z.union([
  z.object({ prioritaet: prioritaetSchema }).strict(),
  z.object({ selbst: z.boolean() }).strict(),
  z.object({ aufgabe: z.boolean() }).strict(),
  z.object({ wortlaut: z.string().trim().min(1).max(300), erkennbarAn: z.string().trim().max(500) }).strict(),
]);
export type LernzielAendern = z.infer<typeof lernzielAendernSchema>;

/**
 * Ticket 218: der gemeinsame Plan der Lernziele eines Themas. `schritte` gibt je Lernziel den Schritt ab 1, `null` heisst
 * Zwischenablage. `pfeile` zeigen von der Grundlage zum Lernziel, das darauf aufbaut. Anfrage an PUT
 * /api/themen/:id/lernzielplan.
 */
export const lernzielplanSchema = z.object({
  schritte: z.record(z.uuid(), z.number().int().min(1).max(1000).nullable()),
  pfeile: z
    .array(z.object({ von: z.uuid(), nach: z.uuid() }).refine((p) => p.von !== p.nach, { error: "Pfeil auf sich selbst" }))
    .max(2500),
});
export type Lernzielplan = z.infer<typeof lernzielplanSchema>;

/** Antwort von GET, PUT und DELETE /api/themen/:id/lernzielplan: der Plan und ob er Turnys letztem Vorschlag gleicht. */
export const themenplanSchema = lernzielplanSchema.extend({ wieVorschlag: z.boolean() });
export type Themenplan = z.infer<typeof themenplanSchema>;

/** Status eines Schritts im Plan, siehe 02-datenmodell.md, "Feste Wertelisten". */
export const schrittStatusSchema = z.enum(["offen", "laeuft", "erledigt", "ausgelassen"]);
export type SchrittStatus = z.infer<typeof schrittStatusSchema>;

/**
 * Ein Schritt des Plans einer Session. `nr` zählt ab 1 und gibt die Reihenfolge. `voraussetzungen`: Nummern früherer
 * Schritte, auf denen dieser aufbaut. `grundlage` heisst: Das Lernziel ist kein Ziel der Session, im Plan aber
 * Voraussetzung (GLOSSARY.md, "Grundlage").
 */
export const planSchrittSchema = z.object({
  nr: z.number().int().positive(),
  name: z.string(),
  status: schrittStatusSchema,
  voraussetzungen: z.array(z.number().int().positive()),
  lernziele: z.array(
    z.object({ id: z.uuid(), kurznummer: z.string(), wortlaut: z.string(), grundlage: z.boolean() }),
  ),
});
export type PlanSchritt = z.infer<typeof planSchrittSchema>;

/** Vorwissen beim Start einer Session, wie im Mockup. Ändert nur Ton und Tempo, keine Einstellung. */
export const vorwissenSchema = z.enum(["erstes_lernen", "wiederholen", "vor_pruefung"]);
export type Vorwissen = z.infer<typeof vorwissenSchema>;

/** Fokus einer Session, siehe GLOSSARY.md. Setzt die Startwerte der Regler. */
export const fokusSchema = z.enum(["verstehen", "anwenden"]);
export type Fokus = z.infer<typeof fokusSchema>;

export const tiefeSchema = z.enum(["ueberblick", "standard", "detail"]);
export type Tiefe = z.infer<typeof tiefeSchema>;

/**
 * Abfrage-Abstand, siehe GLOSSARY.md: Abfrage nach jedem Denkschritt, nach jedem Schritt oder nach mehreren. Ticket 86:
 * "nie" heisst keine Abfragen, auch keine als Zwischenfrage. Jeder Schritt wird am Stück geübt (03-lernablauf.md).
 */
export const abfrageAbstandSchema = z.enum(["denkschritt", "schritt", "mehrere_schritte", "nie"]);
export type AbfrageAbstand = z.infer<typeof abfrageAbstandSchema>;

/** Die neun Regler der Feineinstellung in der Reihenfolge des Mockups: sechs Denkstufen, Integrativ, Transfer, Freie Antwort. */
export const REGLER = [...denkstufeSchema.options, "integrativ", "transfer", "freieAntwort"] as const;
export type ReglerName = (typeof REGLER)[number];

/** Fünf Stufen eines Reglers, von unten nach oben. */
export const reglerstufeSchema = z.enum(["aus", "wenig", "standard", "viel", "maximal"]);
export type Reglerstufe = z.infer<typeof reglerstufeSchema>;

export const reglerSchema = z.object(
  Object.fromEntries(REGLER.map((r) => [r, reglerstufeSchema])) as Record<ReglerName, typeof reglerstufeSchema>,
);
export type Regler = z.infer<typeof reglerSchema>;

/**
 * Startwerte der Regler aus dem Fokus, wie im Mockup: alle auf Standard, Freie Antwort auf maximal. Verstehen setzt
 * Erinnern und Verstehen auf maximal, Anwenden die Stufen Anwenden bis Erschaffen.
 */
export function startregler(fokus: Fokus): Regler {
  const betont: ReglerName[] =
    fokus === "verstehen" ? ["remember", "understand"] : ["apply", "analyse", "evaluate", "create"];
  return Object.fromEntries(
    REGLER.map((r) => [r, r === "freieAntwort" || betont.includes(r) ? "maximal" : "standard"]),
  ) as Regler;
}

/** Status einer Session, siehe 02-datenmodell.md, "Feste Wertelisten". */
export const sessionStatusSchema = z.enum(["laeuft", "unterbrochen", "abgeschlossen"]);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

/** Offen ist eine Session, solange sie nicht abgeschlossen ist. Nur ihr gibt die Person noch Material (Ticket 81). */
export function sessionOffen(status: SessionStatus): boolean {
  return status !== "abgeschlossen";
}

/**
 * Ticket 87: das Häkchen "Für alle Sessions dieses Themas" unter Weglassen, Tiefenfilter und Materialtreue, immer
 * vorausgewählt. Mit Häkchen wird der Wert der Session zum Startwert des Themas; eine Session ohne Thema gibt ihn ab,
 * sobald sie einem Thema zugeordnet wird (02-datenmodell.md, "Regeln").
 */
export const fuerThemaSchema = z.object({ weglassen: z.boolean(), tiefenfilter: z.boolean(), materialtreue: z.boolean() });
export type FuerThema = z.infer<typeof fuerThemaSchema>;
export const FUER_THEMA_ALLE: FuerThema = { weglassen: true, tiefenfilter: true, materialtreue: true };

/**
 * Anfrage an POST /api/sessions: die Felder von "Neue Session". Mit Thema braucht es mindestens ein Lernziel,
 * ohne Thema einen Schwerpunkt, denn dann plant Turny danach. Weglassen, Tiefenfilter und Materialtreue ohne Angabe
 * aus dem Rahmen des Themas, die Regler ohne Angabe aus dem Fokus.
 */
export const sessionStartenSchema = z
  .object({
    themaId: z.uuid().nullable(),
    dokumentIds: z.array(z.uuid()).max(100).default([]),
    lernzielIds: z.array(z.uuid()).max(100).default([]),
    schwerpunkt: z.string().trim().max(300).default(""),
    vorwissen: vorwissenSchema.default("erstes_lernen"),
    fokus: fokusSchema.default("verstehen"),
    tiefe: tiefeSchema.default("standard"),
    abfrageAbstand: abfrageAbstandSchema.default("schritt"),
    weglassen: freierText.optional(),
    tiefenfilter: freierText.optional(),
    materialtreue: materialtreueSchema.optional(),
    fuerThema: fuerThemaSchema.default(FUER_THEMA_ALLE),
    regler: reglerSchema.optional(),
  })
  .refine((s) => (s.themaId === null ? s.schwerpunkt !== "" && s.lernzielIds.length === 0 : s.lernzielIds.length > 0), {
    error: "Mit Thema mindestens ein Lernziel, ohne Thema ein Schwerpunkt",
  });
export type SessionStarten = z.input<typeof sessionStartenSchema>;

/**
 * Anfrage an PATCH /api/dokumente/:id: gibt ein Dokument unter "Nicht zugeordnet" einem Thema oder einer offenen Session
 * (Ticket 81). Bei einer Session mit Thema liegt es danach zugleich im Thema.
 */
export const dokumentEinordnenSchema = z.union([
  z.strictObject({ themaId: z.uuid() }),
  z.strictObject({ sessionId: z.uuid() }),
  /** Ticket 98: in diesen Ordner, null unter "Nicht zugeordnet". Nur für ein Dokument ohne Thema und Session. */
  z.strictObject({ ordnerId: z.uuid().nullable() }),
]);
export type DokumentEinordnen = z.infer<typeof dokumentEinordnenSchema>;

/**
 * Anfrage an PATCH /api/sessions/:id: ordnet eine Session ohne Thema einem Thema zu (Ticket 68). Ihre Dokumente gehen
 * in dieses Thema über.
 */
export const sessionZuordnenSchema = z.object({ themaId: z.uuid() });
export type SessionZuordnen = z.infer<typeof sessionZuordnenSchema>;

/**
 * Anfrage an PATCH /api/sessions/:id/einstellungen: "Anpassen" während der Session wie im Mockup, Ticket 18. Die
 * Änderung gilt ab dem nächsten Turn (03-lernablauf.md, "Session starten"). Die Materialtreue ist eine Ausnahme vom
 * Mockup (04-oberflaeche.md). Ohne Material bleibt sie flexibel. Weglassen und Tiefenfilter seit Ticket 87, mit dem
 * Häkchen "Für alle Sessions dieses Themas" wie in "Neue Session".
 */
export const sessionAnpassenSchema = z.strictObject({
  fokus: fokusSchema,
  tiefe: tiefeSchema,
  abfrageAbstand: abfrageAbstandSchema,
  regler: reglerSchema,
  materialtreue: materialtreueSchema.optional(),
  weglassen: freierText.optional(),
  tiefenfilter: freierText.optional(),
  fuerThema: fuerThemaSchema.default(FUER_THEMA_ALLE),
});
export type SessionAnpassen = z.input<typeof sessionAnpassenSchema>;

/**
 * Eine Session, wie GET /api/sessions/:id sie liefert. `name` wie im Mockup: der Schwerpunkt, sonst das erste
 * Lernziel. `plan` ist null, bis Turny ihn geschnitten hat.
 */
/** Stand eines Dokuments in der Session, Ticket 174. "entfernt": die Person nahm ein hinzugefügtes wieder heraus. */
export const dokumentZustandSchema = z.enum(["an", "aus", "entfernt"]);
export type DokumentZustand = z.infer<typeof dokumentZustandSchema>;


export const sessionSchema = z.object({
  id: z.uuid(),
  themaId: z.uuid().nullable(),
  name: z.string(),
  dokumentIds: z.array(z.uuid()),
  lernzielIds: z.array(z.uuid()),
  schwerpunkt: z.string(),
  vorwissen: vorwissenSchema,
  fokus: fokusSchema,
  tiefe: tiefeSchema,
  abfrageAbstand: abfrageAbstandSchema,
  weglassen: z.string(),
  tiefenfilter: z.string(),
  materialtreue: materialtreueSchema,
  regler: reglerSchema,
  status: sessionStatusSchema,
  plan: z.array(planSchrittSchema).nullable(),
  /** Ticket 83: Die Person bespricht den Plan mit Turny. */
  planmodus: z.boolean(),
  /** Ticket 180: der Schalter "Diese Session" im aufgeklappten Plan. */
  planAn: z.boolean(),
});
export type Session = z.infer<typeof sessionSchema>;

/** Eingabe von POST /api/sessions/:id/planmodus (Ticket 83): an mit "Plan ändern", aus mit "Weiter lernen". */
export const planmodusEingabeSchema = z.object({ an: z.boolean() });

/** Eintrag in GET /api/sessions: eine offene Session, zur Wahl beim Hinzufügen von Material (Ticket 81). */
export const sessionKurzSchema = sessionSchema.pick({ id: true, themaId: true, name: true, status: true });
export type SessionKurz = z.infer<typeof sessionKurzSchema>;

/**
 * Art einer Frage im Ablauf eines Schritts, siehe 03-lernablauf.md, "Ablauf pro Schritt". Weitere Arten aus
 * 02-datenmodell.md kommen mit ihren Tickets. `erklaerung`: Turny hat einen Denkschritt erklärt und bittet die Person,
 * ihn wiederzugeben oder den nächsten abzuleiten. `lernzielfrage`: eine Frage zu einem Lernziel des Schritts mit
 * verborgenen Bewertungspunkten (Ticket 15). `schleife`: die Free-Recall-Schleife nach einer Lücke, mit Hinweis und den
 * offenen Bewertungspunkten der Frage davor. `zweiter_ausgang`: Turny nennt nach erfolglosen Hinweisen ein
 * Parallelbeispiel oder die Aussage mit Fundstelle und bittet um die Wiedergabe in eigenen Worten (Ticket 17).
 * `abfrage`: eine Frage zu einem früheren Lernziel ohne Hilfe, wenn der Abfrage-Abstand erreicht ist (Ticket 86).
 * `aufgabe`: eine Etappe einer Aufgabe, die bei eingeschaltetem Schalter "Aufgabe" die Lernzielfrage ersetzt (Ticket 85).
 */
export const frageArtSchema = z.enum([
  "einschaetzung",
  "probe",
  "vermutung",
  "erklaerung",
  "lernzielfrage",
  "schleife",
  "zweiter_ausgang",
  "abfrage",
  "aufgabe",
]);
export type FrageArt = z.infer<typeof frageArtSchema>;

/**
 * Die Art eines Versuchs: eine Frage im Hauptgespräch oder eine Antwort im Seitenzweig der Zwischenfrage (Ticket 26).
 * `karteikarte`: eine fällige Karteikarte. `zwischenfrage`: eine Abfrage als Zwischenfrage, die Turny im Voraus schreibt
 * (Ticket 86). Bis Ticket 140 war es eine früher falsch beantwortete Lernzielfrage im gleichen Wortlaut, alte Zeilen
 * tragen die Art noch. Beide sieht das Hauptgespräch nie.
 */
export const versuchArtSchema = z.enum([...frageArtSchema.options, "zwischenfrage", "karteikarte"]);
export type VersuchArt = z.infer<typeof versuchArtSchema>;

/**
 * Frageformat, siehe 02-datenmodell.md, "Feste Wertelisten", und GLOSSARY.md: Jede Frage hat genau ein Format.
 * Standard ist die offene Free-Recall-Frage. Multiple Choice verlangt immer den Denkweg (03-lernablauf.md, "Format").
 */
export const frageformatSchema = z.enum(["free_recall", "multiple_choice"]);
export type Frageformat = z.infer<typeof frageformatSchema>;

/** So viele Optionen hat eine Multiple-Choice-Frage, A bis F. Startwert ohne Evidenz. */
export const OPTIONEN_MINDESTENS = 2;
export const OPTIONEN_HOECHSTENS = 6;

/** Der Buchstabe einer Option, wie die Person ihn sieht: 0 ist A. */
export function optionBuchstabe(nr: number): string {
  return String.fromCharCode(65 + nr);
}

/**
 * Ergebnis der Prüfung eines Bewertungspunkts an seiner Fundstelle (01-architektur.md, "Prüfung einer Frage vor der
 * Anzeige"). `unbelegt`: ohne Fundstelle, nur bei Materialtreue flexibel.
 */
export const pruefergebnisSchema = z.enum(["gestuetzt", "nicht_gestuetzt", "unbelegt"]);
export type Pruefergebnis = z.infer<typeof pruefergebnisSchema>;

/** Urteil pro Bewertungspunkt, siehe 02-datenmodell.md, "Feste Wertelisten". */
export const urteilSchema = z.enum(["vorhanden", "fehlt", "falsch"]);
export type Urteil = z.infer<typeof urteilSchema>;

/** Wer über einen Bewertungspunkt urteilte (Ticket 91): Jev über der Schwelle, sonst das Lehrmodell. */
export const urteilsquelleSchema = z.enum(["jev", "lehrmodell"]);
export type Urteilsquelle = z.infer<typeof urteilsquelleSchema>;

/**
 * Wer über "Lösung verraten" an einer Antwort von Turny in der Schleife urteilte (Ticket 109): Jev über der Schwelle,
 * sonst der Code mit "nicht verraten", auch bei Ausfall von Jev.
 */
export const verratsquelleSchema = z.enum(["jev", "code"]);
export type Verratsquelle = z.infer<typeof verratsquelleSchema>;

/** Ergebnis eines Versuchs aus den Urteilen pro Punkt, siehe 03-lernablauf.md, "Bewertung". */
export const ergebnisSchema = z.enum(["richtig", "teilweise", "falsch"]);
export type Ergebnis = z.infer<typeof ergebnisSchema>;

/** Hinweiskategorie, siehe 03-lernablauf.md, "Hinweise". Fünf Kategorien ohne Rangfolge. */
export const hinweisKategorieSchema = z.enum(["spiegeln", "eingrenzen", "vergleich", "anker", "widerspruch"]);
export type HinweisKategorie = z.infer<typeof hinweisKategorieSchema>;

/** Frageeigenschaft, mehrere möglich, siehe 02-datenmodell.md, "Feste Wertelisten". */
export const frageEigenschaftSchema = z.enum(["big_picture", "integrativ", "transfer"]);
export type FrageEigenschaft = z.infer<typeof frageEigenschaftSchema>;

/** Sicherheit in Prozent, die sieben Stufen aus 02-datenmodell.md. "Weiss nicht" ist null. */
export const SICHERHEITEN = [0, 10, 30, 50, 70, 90, 100] as const;
export const sicherheitSchema = z.union(SICHERHEITEN.map((w) => z.literal(w)));
export type Sicherheit = z.infer<typeof sicherheitSchema>;

/**
 * Antwort von GET /api/themen/:id/sicherheit (Ticket 35), für die Grafik "Sicherheit gegen Ergebnis": pro Stufe der
 * Sicherheit, wie viele bewertete Antworten im Thema sie trugen und wie viele davon "richtig" waren. Stufen ohne
 * Antwort fehlen.
 */
export const sicherheitZahlSchema = z.object({
  sicherheit: sicherheitSchema,
  anzahl: z.number().int().min(1),
  richtig: z.number().int().min(0),
});
export type SicherheitZahl = z.infer<typeof sicherheitZahlSchema>;
export const sicherheitZahlenSchema = z.array(sicherheitZahlSchema);

/**
 * Wer im Verlauf einer Session schreibt. `material`: das Material des Schritts oder Seiten, die Turny mit "Seiten
 * lesen" geholt hat, als Nachricht im Verlauf gespeichert (01-architektur.md, "Was der Code dem Modell mitgibt").
 * `suchtreffer`: was Turnys Werkzeug "Suche" fand (Ticket 14). Die Person sieht beides nicht als Nachricht.
 */
export const verlaufRolleSchema = z.enum([...rolleSchema.options, "material", "suchtreffer"]);
export type VerlaufRolle = z.infer<typeof verlaufRolleSchema>;

/**
 * Urteil der Quellenprüfung über eine Fundstelle in Turnys Text (Ticket 21, 01-architektur.md, "Entscheider"):
 * die genannte Stelle stützt die Aussage, sie steht auf einer anderen Seite, oder nirgends im Material.
 */
export const quellenurteilSchema = z.enum(["gestuetzt", "andere_seite", "nicht_gestuetzt"]);
export type Quellenurteil = z.infer<typeof quellenurteilSchema>;

/** Ein Beleg wie [D1 S. 3] als Daten: Kürzel des Dokuments, dazu Seite oder Zeitmarke. */
export const belegSchema = z.object({
  dokument: z.string(),
  seite: z.number().int().nullable(),
  zeitmarke: z.string().nullable(),
  /** Ticket 132: die Zeilen der Seite aus der Marke, `bis` eingeschlossen. */
  zeilen: z.object({ von: z.number().int(), bis: z.number().int() }).optional(),
});

/** Das Urteil über eine Fundstelle. `stelle`: bei `andere_seite` die Seite, auf der die Aussage steht, sonst null. */
export const fundstellenpruefungSchema = z.object({
  /** Ticket 132: "stelle_unklar", wenn es die Seite oder die Zeilen der Marke nicht gibt. Urteilt nur der Code. */
  urteil: z.enum([...quellenurteilSchema.options, "stelle_unklar"]),
  stelle: belegSchema.nullable(),
});
export type Fundstellenpruefung = z.infer<typeof fundstellenpruefungSchema>;

/** Eine Nachricht im Gespräch einer Session. Turnys Text enthält Belege wie [D1 S. 3] und am Ende die Frage im Tag <frage>. */
export const sessionNachrichtSchema = z.object({
  id: z.uuid(),
  rolle: rolleSchema,
  text: z.string(),
  /** Nur bei der Person: wie sicher sie war. null: "Weiss nicht" oder keine Angabe. */
  sicherheit: sicherheitSchema.nullable(),
  zeitpunkt: z.iso.datetime({ offset: true }),
  /** Nur bei Turny: das Urteil der Quellenprüfung über jede Fundstelle, in der Reihenfolge von `belegteAbschnitte`. */
  fundstellen: z.array(fundstellenpruefungSchema).optional(),
  /** Nur bei der Person: Die Nachricht hält fest, dass sie die Frage übersprungen hat (Ticket 23). */
  uebersprungen: z.boolean().optional(),
  /** Nur bei der Person: die Skizze, die sie mit der Nachricht schickte (Ticket 24). */
  skizzeId: z.uuid().optional(),
  /** Nur bei der Person: Sie hat nach Ablauf des Countdowns geantwortet (Ticket 37). */
  zeitAbgelaufen: z.boolean().optional(),
  /**
   * Ticket 157: "Speichern" an dieser Nachricht ist an. Bei Turny liegt die Antwort als Notiz oder ihre Diagramme unter
   * Diagramme, bei der Person liegt die Kopie ihrer Skizze unter Skizzen.
   */
  gespeichert: z.boolean().optional(),
  /** Nur bei einer als Notiz gespeicherten Antwort, deren Notiz in einem Thema liegt: der Name des Themas. */
  gespeichertImThema: z.string().optional(),
  /** Nur bei Turny, wenn er dabei etwas tat: seine Arbeitsschritte (Ticket 77). */
  arbeitsschritte: z.array(arbeitsschrittSchema).optional(),
  /** Nur bei Turny (Ticket 110): Er schlägt vor, den Plan anzupassen. Darunter stehen "Plan anpassen" und "Weiter lernen". */
  planwahl: z.boolean().optional(),
  /** Nur bei Turny (Ticket 110): Er verweist auf die Einstellungen. Darunter steht der Link dorthin. */
  einstellungen: z.boolean().optional(),
});
export type SessionNachricht = z.infer<typeof sessionNachrichtSchema>;

/** Ein Dokument der Session mit seinem Kürzel in den Belegen, etwa D1. */
export const belegDokumentSchema = z.object({
  kurz: z.string(),
  id: z.uuid(),
  dateiname: z.string(),
  art: dokumentartSchema,
});
export type BelegDokument = z.infer<typeof belegDokumentSchema>;

/**
 * Antwort von GET und PUT /api/sessions/:id/kontext, Ticket 174 (03-lernablauf.md, "Kontext abwählen"): was Turny in der
 * Session liest, mit den Schaltern. `tokens`: Eingabe des letzten Turns laut Anbieter, null vor dem ersten. `grenze`: ab
 * so vielen Tokens kompaktiert der Code, dort ist die Session voll. Entfernte Dokumente fehlen.
 */
export const kontextSchema = z.object({
  tokens: z.number().int().nullable(),
  grenze: z.number().int(),
  mitschriftAn: z.boolean(),
  /** Ticket 180: der Schalter "Diese Session" im aufgeklappten Plan. Aus: Plan und Lernziele der Session sind ab. */
  planAn: z.boolean(),
  dokumente: z.array(belegDokumentSchema.extend({ an: z.boolean(), hinzugefuegt: z.boolean() })),
  notizen: z.array(z.object({ id: z.uuid(), titel: z.string(), an: z.boolean() })),
  /** Ticket 200: Mitschriften anderer Sessions unter "Von dir hinzugefügt". `titel` ist der Name ihrer Session. */
  mitschriften: z.array(z.object({ id: z.uuid(), titel: z.string(), an: z.boolean() })),
});
export type Kontext = z.infer<typeof kontextSchema>;

/**
 * Body von PUT /api/sessions/:id/kontext: ein Schalter oder "Entfernen". "an" holt ein Dokument oder eine Notiz, die noch
 * nicht zur Session gehört, dazu ("Dokument hinzufügen").
 */
export const kontextAendernSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("dokument"), id: z.uuid(), zustand: dokumentZustandSchema }),
  z.object({ art: z.literal("notiz"), id: z.uuid(), zustand: dokumentZustandSchema }),
  z.object({ art: z.literal("mitschrift"), zustand: dokumentZustandSchema.exclude(["entfernt"]) }),
  /** Ticket 180: der Schalter "Diese Session" schaltet Plan und Lernziele der Session an oder aus. */
  z.object({ art: z.literal("plan"), zustand: dokumentZustandSchema.exclude(["entfernt"]) }),
  /** Ticket 200: die Mitschrift einer anderen Session, über die Suche im Vollbild geholt. */
  z.object({ art: z.literal("andere_mitschrift"), id: z.uuid(), zustand: dokumentZustandSchema }),
]);
export type KontextAendern = z.infer<typeof kontextAendernSchema>;

/** Ein Bewertungspunkt, wie die Person ihn sieht. `beleg.dokument` ist das Kürzel wie D1. null: ohne Fundstelle. */
export const sichtbarerPunktSchema = z.object({
  nr: z.number().int(),
  wortlaut: z.string(),
  urteil: urteilSchema.nullable(),
  beleg: z.object({ dokument: z.string(), seite: z.number().int().nullable(), zeitmarke: z.string().nullable() }).nullable(),
});
export type SichtbarerPunkt = z.infer<typeof sichtbarerPunktSchema>;

/**
 * Die Karte mit dem Ergebnis eines bewerteten Versuchs, im Gespräch hinter der Nachricht mit der Antwort. Wie im
 * Mockup: Ergebnis, Stand, Fehlvorstellung, wackelig, XP, Bewertungspunkte und "Lösung scheint falsch".
 */
export const bewertungskarteSchema = z.object({
  versuchId: z.uuid(),
  nachrichtId: z.uuid(),
  ergebnis: ergebnisSchema,
  stand: standSchema,
  xp: z.number().int(),
  fehlvorstellung: z.boolean(),
  wackelig: z.boolean(),
  /** Die Lösung. Die Karte gibt es erst, wenn der Versuch abgeschlossen ist (03-lernablauf.md). */
  punkte: z.array(sichtbarerPunktSchema),
  /** Nur bei Multiple Choice (Ticket 23): die Optionen, die richtige und die gewählte, ab 0. null: keine gewählt. */
  option: z.object({ optionen: z.array(z.string()), richtig: z.number().int(), gewaehlt: z.number().int().nullable() }).optional(),
  loesungGemeldet: z.boolean(),
  /** Ticket 154: Nur bei einer Abfrage: ob ihr Lesezeichen gesetzt ist. Der Versuch ist `versuchId`. */
  lesezeichen: z.boolean().optional(),
});
export type Bewertungskarte = z.infer<typeof bewertungskarteSchema>;

/**
 * Entscheidung "Weiterleiten" des Entscheiders, 03-lernablauf.md, Tabelle "Weiterleitung" (Ticket 121): was die Eingabe
 * der Person ist. Nur `antwort` beantwortet die offene Frage und wird bewertet.
 */
export const weiterleitungSchema = z.enum(["antwort", "nebenfrage", "visualisierung", "frage_unklar", "plan", "pause", "abweichung", "sonstiges"]);
export type Weiterleitung = z.infer<typeof weiterleitungSchema>;

/**
 * Spalte `abweichung` der Tabelle lernhandlung. Seit Ticket 121 ist jede Abweichung motivational, und der Entscheider
 * nennt keinen Grund mehr. `versteht_nicht` und `anderes_interesse` stehen nur in Zeilen von davor.
 */
export const abweichungSchema = z.enum(["keine", "motivational", "versteht_nicht", "anderes_interesse"]);

/** Lernhandlung einer Eingabe, 03-lernablauf.md, "Lernhandlung": wer denkt. Nur Messung, nie angezeigt. */
export const lernhandlungSchema = z.enum(["proaktiv", "reaktiv", "ki_denkt", "kein_lernanliegen"]);
export type Lernhandlung = z.infer<typeof lernhandlungSchema>;

/** Die Arten jeder Lernhandlung, Spalte "Arten" der Tabelle in 03-lernablauf.md. */
export const ARTEN_DER_LERNHANDLUNG = {
  proaktiv: ["eigene_loesung_pruefen", "antwort_mit_begruendung", "gezielte_frage"],
  reaktiv: ["antwort_ohne_begruendung", "warum_bewertung", "abfragen_lassen"],
  ki_denkt: ["erklaerung_verlangen", "fakt_nachschlagen", "aufgabe_loesen_lassen", "material_erstellen_lassen"],
  kein_lernanliegen: ["gruss", "dank", "organisatorisches", "technisches", "rest"],
} as const satisfies Record<Lernhandlung, readonly string[]>;
export const lernhandlungArtSchema = z.enum(Object.values(ARTEN_DER_LERNHANDLUNG).flat());
export type LernhandlungArt = z.infer<typeof lernhandlungArtSchema>;

/** Die drei Knöpfe der Grobfrage, 03-lernablauf.md, "Abweichung", in ihrer Reihenfolge. Die Person wählt einen. */
export const grobgruppeSchema = z.enum(["prozess", "sinnlos", "angst"]);
export type Grobgruppe = z.infer<typeof grobgruppeSchema>;

/**
 * Wo eine motivationale Abweichung nach der Wahl in der Grobfrage steht (Ticket 110). `feinfrage`: Turny hat die
 * Feinfrage gestellt und wartet. `gespraech`: Die Person hat geantwortet, Turny und sie reden, die offene Frage wartet.
 * `beendet`: Turny ist zur offenen Frage zurückgekehrt oder hat sie ersetzt, oder die Person ging anders weiter.
 */
export const abweichungStandSchema = z.enum(["feinfrage", "gespraech", "beendet"]);
export type AbweichungStand = z.infer<typeof abweichungStandSchema>;

/** So viele Vermutungen bietet Turny in der Feinfrage an, 03-lernablauf.md, "Abweichung". */
export const VERMUTUNGEN_MINDESTENS = 2;
export const VERMUTUNGEN_HOECHSTENS = 3;

/**
 * Eine Grobfrage im Gespräch, hinter der Nachricht der Person, die sie auslöste (Ticket 19 und 110). `gewaehlt`: die
 * Gruppe, die die Person gewählt hat, null davor und nach "Zurück". `feinfrage`: Turnys Feinfrage mit ihren Vermutungen,
 * solange die Person sie nicht beantwortet hat. `laeuft`: Das Gespräch zur Abweichung läuft, die offene Frage wartet,
 * bis Turny zu ihr zurückkehrt oder sie durch eine leichtere ersetzt.
 */
export const grobfrageSchema = z.object({
  nachrichtId: z.uuid(),
  gewaehlt: grobgruppeSchema.nullable(),
  feinfrage: z.object({ text: z.string(), vermutungen: z.array(z.string()) }).nullable(),
  laeuft: z.boolean(),
});
export type Grobfrage = z.infer<typeof grobfrageSchema>;

/** Anfrage an POST /api/sessions/:id/grobfragen/:nachrichtId: die eine gewählte Gruppe. */
export const grobfrageEingabeSchema = z.object({ gruppe: grobgruppeSchema });
export type GrobfrageEingabe = z.infer<typeof grobfrageEingabeSchema>;

/**
 * Eine Nebenfrage über "Turny fragen" (Ticket 120): Turny fragt einmal zurück, was die Person selbst denkt, dann
 * antwortet er. Leer ist, was noch nicht kam.
 */
export const nebenfrageSchema = z.object({
  id: z.uuid(),
  frage: z.string(),
  rueckfrage: z.string().nullable(),
  gedanke: z.string().nullable(),
  antwort: z.string().nullable(),
});
export type Nebenfrage = z.infer<typeof nebenfrageSchema>;

/** Anfrage an POST /api/sessions/:id/nebenfragen: eine neue Nebenfrage oder der Gedanke auf Turnys Rückfrage. */
export const nebenfrageEingabeSchema = z.object({ text: z.string().trim().min(1).max(20_000) });
export type NebenfrageEingabe = z.infer<typeof nebenfrageEingabeSchema>;

/**
 * Antwort von GET /api/sessions/:id/zwischenfrage (Ticket 26, 03-lernablauf.md, "Zwischenfrage"). Der Code wählt sie aus
 * der Datenbank, ohne Modell. Gibt es nichts anzubieten, antwortet der Server mit 204.
 */
export const zwischenfrageSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("energie") }),
  /** Eine fällige Karteikarte, ihre Frage im Wortlaut. */
  z.object({ art: z.literal("karteikarte"), karteId: z.uuid(), frage: z.string() }),
  /**
   * Ticket 86: eine fällige Abfrage, von Turny vorausgeschrieben. `versuchId`: ihr Versuch im Seitenzweig. Ticket 154:
   * `lesezeichen`: Die Frage liegt schon als Karteikarte vor.
   */
  z.object({ art: z.literal("abfrage"), versuchId: z.uuid(), frage: z.string(), lesezeichen: z.boolean() }),
]);
export type Zwischenfrage = z.infer<typeof zwischenfrageSchema>;

/**
 * Anfrage an POST /api/sessions/:id/zwischenfrage/antwort: die Antwort auf eine fällige Karteikarte oder, mit
 * `versuchId`, auf eine Abfrage als Zwischenfrage (Ticket 86), mit der Sicherheit wie im Gespräch (Ticket 156). null:
 * "Weiss nicht".
 */
export const zwischenfrageAntwortEingabeSchema = z.union([
  z.strictObject({ karteId: z.uuid(), text: z.string().trim().min(1).max(20_000), sicherheit: sicherheitSchema.nullable() }),
  z.strictObject({ versuchId: z.uuid(), text: z.string().trim().min(1).max(20_000), sicherheit: sicherheitSchema.nullable() }),
]);
export type ZwischenfrageAntwortEingabe = z.infer<typeof zwischenfrageAntwortEingabeSchema>;

/**
 * Antwort darauf (Ticket 156): der Versuch und was die Person zur Selbstbewertung sieht. Bei einer Abfrage die
 * Bewertungspunkte als Checkliste, bei einer Karteikarte ihre Rückseite als einziger Eintrag.
 */
export const zwischenfrageAntwortSchema = z.object({ versuchId: z.uuid(), punkte: z.array(z.string()) });
export type ZwischenfrageAntwort = z.infer<typeof zwischenfrageAntwortSchema>;

/**
 * Anfrage an POST /api/sessions/:id/zwischenfrage/bewertung, die Selbstbewertung ohne Modell (Ticket 156): bei einer
 * Abfrage die Nummern der abgehakten Bewertungspunkte, bei einer Karteikarte das Ergebnis.
 */
export const zwischenfrageBewertungEingabeSchema = z.union([
  z.strictObject({ versuchId: z.uuid(), abgehakt: z.array(z.number().int().min(1)).max(50) }),
  z.strictObject({ versuchId: z.uuid(), ergebnis: ergebnisSchema }),
]);
export type ZwischenfrageBewertungEingabe = z.infer<typeof zwischenfrageBewertungEingabeSchema>;

/** Antwort darauf: das Ergebnis, ohne Lösung, und ob es richtig, aber wackelig war (Sicherheit bis 70 %). */
export const zwischenfrageErgebnisSchema = z.object({ ergebnis: ergebnisSchema, wackelig: z.boolean() });
export type ZwischenfrageErgebnis = z.infer<typeof zwischenfrageErgebnisSchema>;

/** Die Zeiten zur Energiefrage in Minuten, wie im Mockup. */
export const BEFINDEN_ZEITEN = [15, 30, 60] as const;

/** Anfrage an POST /api/sessions/:id/befinden: die Antwort auf die Energiefrage. Eins von beiden genügt. */
export const befindenEingabeSchema = z
  .object({
    energie: z.number().int().min(1).max(5).optional(),
    zeit: z.union(BEFINDEN_ZEITEN.map((m) => z.literal(m))).optional(),
  })
  .refine((b) => b.energie !== undefined || b.zeit !== undefined);
export type BefindenEingabe = z.infer<typeof befindenEingabeSchema>;

/** Die Arten unter "Visualisieren als …" wie im Mockup (Ticket 120). */
export const diagrammArtSchema = z.enum(["ablauf", "mindmap", "sequenz", "einordnen", "zeitstrahl", "zustaende"]);
export type DiagrammArt = z.infer<typeof diagrammArtSchema>;

/** Anfrage an POST /api/sessions/:id/diagramm. `worueber` leer: der laufende Schritt. */
export const diagrammEingabeSchema = z.object({ art: diagrammArtSchema, worueber: z.string().trim().max(500) });
export type DiagrammEingabe = z.infer<typeof diagrammEingabeSchema>;

/** Ticket 27: Turnys Rückmeldung zur Nacherzählung für einen Schritt des Plans: was kam und was fehlte. */
export const nacherzaehlungSchrittSchema = z.object({
  nr: z.number().int().min(1),
  name: z.string(),
  kam: z.string(),
  fehlte: z.string(),
});
export type NacherzaehlungSchritt = z.infer<typeof nacherzaehlungSchrittSchema>;

/** Die Reibungspunkte der Reibungsfrage, 02-datenmodell.md, "Wertelisten". */
export const reibungspunktSchema = z.enum(["falsche_frage", "einstellung_nicht_gefunden", "einstellung_nicht_verstanden", "warten", "sonstiges"]);
export type Reibungspunkt = z.infer<typeof reibungspunktSchema>;

/**
 * Ticket 27: Wo der Abschluss einer Session steht (03-lernablauf.md, "Ablauf einer Session" Punkte 6 bis 8). Erst die
 * Nacherzählung, dann die Reibungsfrage, dann ist die Session fertig.
 */
export const abschlussSchema = z.object({
  phase: z.enum(["nacherzaehlung", "reibung", "fertig"]),
  /** Die Nummern der ausgelassenen Schritte des Plans. */
  ausgelassen: z.array(z.number().int()),
  /** Turnys Rückmeldung pro Schritt, sobald die Nacherzählung bewertet ist. null davor und nach dem Überspringen. */
  rueckmeldung: z.array(nacherzaehlungSchrittSchema).nullable(),
  /** Die Nacherzählung der Person mit Text und Skizze, für das Gespräch. null davor und nach dem Überspringen. */
  nacherzaehlung: z
    .object({ text: z.string().nullable(), skizzeId: z.uuid().nullable() })
    .nullable(),
  /** Die Person hat die Nacherzählung übersprungen und noch nicht nachgeholt. Turny bietet sie zuerst an. */
  nacherzaehlungOffen: z.boolean(),
});
export type Abschluss = z.infer<typeof abschlussSchema>;

/** Anfrage an POST /api/sessions/:id/nacherzaehlung: freier Text, Skizze oder beides, oder das Überspringen. */
export const nacherzaehlungEingabeSchema = z.union([
  z
    .object({
      text: z.string().trim().max(20_000).optional(),
      skizzeId: z.uuid().optional(),
    })
    .refine((e) => (e.text ?? "") !== "" || e.skizzeId !== undefined, {
      error: "Text oder Skizze",
    }),
  z.object({ ueberspringen: z.literal(true) }),
]);
export type NacherzaehlungEingabe = z.infer<typeof nacherzaehlungEingabeSchema>;

/** Anfrage an POST /api/sessions/:id/reibung: Reibungspunkte und freier Text, beides darf leer sein, oder das Überspringen. */
export const reibungEingabeSchema = z.union([
  z.object({ punkte: z.array(reibungspunktSchema).max(5), text: z.string().trim().max(5000) }),
  z.object({ ueberspringen: z.literal(true) }),
]);
export type ReibungEingabe = z.infer<typeof reibungEingabeSchema>;

/**
 * Antwort von GET /api/weitermachen, Ticket 27: "Weitermachen" auf Heute. Zuerst die Sessions mit übersprungener
 * Nacherzählung (`nacherzaehlung`), dann die unterbrochenen, je neueste zuerst.
 */
export const weitermachenSchema = z.array(
  z.object({
    id: z.uuid(),
    themaId: z.uuid().nullable(),
    name: z.string(),
    art: z.enum(["nacherzaehlung", "unterbrochen"]),
  }),
);
export type Weitermachen = z.infer<typeof weitermachenSchema>;

/**
 * Eine abgeschlossene Session zum Nacherzählen beim Wiederholen, Ticket 33. Antwort von GET /api/wiederholen/sessions,
 * offene Nacherzählungen zuerst, dann die neueste zuerst. `datum`: Tag des Anlegens als YYYY-MM-DD. `schritte`: die
 * Namen der Schritte des Plans für die Frage der Nacherzählung.
 */
export const wiederholSessionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  themaId: z.uuid().nullable(),
  thema: z.string().nullable(),
  datum: z.string(),
  schritte: z.array(z.string()),
  nacherzaehlungOffen: z.boolean(),
});
export type WiederholSession = z.infer<typeof wiederholSessionSchema>;

/**
 * Ticket 167: eine Session auf der Themenseite, wie im Mockup unter "Sessions". Antwort von GET /api/themen/:id/sessions,
 * älteste zuerst. `datum`: Tag des Anlegens als YYYY-MM-DD. `schritte`: die Namen der Schritte des Plans, für die
 * Nacherzählung wie bei `WiederholSession`. `minuten`: aktive Lernminuten in der Session, 0 bei Sessions
 * von vor Ticket 167. `staende`: wie viele Lernziele der Session jeden Stand haben, nur Stände mit mindestens einem.
 * `offen`: noch nicht abgeschlossen, dann "Fortsetzen". `nacherzaehlungOffen` gilt nur für abgeschlossene Sessions.
 */
export const themenSessionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  datum: z.string(),
  minuten: z.number().int().min(0),
  schritteErledigt: z.number().int().min(0),
  schritte: z.array(z.string()),
  staende: z.partialRecord(standSchema, z.number().int().min(1)),
  offen: z.boolean(),
  nacherzaehlungOffen: z.boolean(),
});
export type ThemenSession = z.infer<typeof themenSessionSchema>;

/**
 * Ticket 33: ein Eintrag unter "Meine Fehler" (03-lernablauf.md), wie GET /api/fehler ihn liefert. Eine Frage mit ihren
 * Schleifen ist ein Eintrag, `id` ist die ID ihres ersten Versuchs. `art`: Fehlvorstellung, wenn die Person sich sicher
 * war, sonst Lücke. `antwort`, `sicherheit` und `ursache` stammen vom letzten falschen Versuch. `punkte`: die
 * Bewertungspunkte der Frage. `versuche`: Antworten auf die Frage, auch beim Üben. `behoben`: zuletzt beim Üben richtig.
 * `kannUeben`: Die Frage hat ein Lernziel, also lässt sich eine Karte dazu anlegen.
 */
export const meinFehlerSchema = z.object({
  id: z.uuid(),
  art: z.enum(["fehlvorstellung", "luecke"]),
  status: z.enum(["offen", "behoben"]),
  frage: z.string(),
  antwort: z.string().nullable(),
  sicherheit: z.number().int().nullable(),
  ursache: z.string().nullable(),
  punkte: z.array(z.string()),
  /**
   * Ticket 164: die Fundstelle wie ein Beleg im Gespräch, damit sie das Dokument genau so öffnet: das Dokument der
   * Session mit Kürzel, die Stelle und die Aussage des Bewertungspunkts. null: Kein Punkt nennt eine Fundstelle.
   */
  fundstelle: z
    .object({
      dokument: belegDokumentSchema,
      beleg: z.object({ dokument: z.string(), seite: z.number().int().nullable(), zeitmarke: z.string().nullable() }),
      aussage: z.string(),
    })
    .nullable(),
  themaId: z.uuid().nullable(),
  thema: z.string().nullable(),
  /** Ticket 198: leer, wenn die Session im Papierkorb liegt und die Person ihre Fehler behielt. */
  session: z.string().nullable(),
  /** Ticket 164: die Session, in der der Fehler passiert ist, für "In der Session öffnen". */
  sessionId: z.uuid().nullable(),
  kurznummer: z.string().nullable(),
  datum: z.iso.datetime({ offset: true }),
  versuche: z.number().int(),
  kannUeben: z.boolean(),
});
export type MeinFehler = z.infer<typeof meinFehlerSchema>;

/**
 * Antwort von GET /api/sessions/:id/gespraech. `offen`: die Frage, auf die Turny wartet. null, solange kein Schritt
 * läuft. `dokumente` in der Reihenfolge ihrer Kürzel. `bewertungen` in der Reihenfolge der Versuche.
 */
export const gespraechSchema = z.object({
  nachrichten: z.array(sessionNachrichtSchema),
  /** Die Frage, auf die Turny wartet. `eigenschaften` nur bei einer Lernzielfrage, wie im Mockup über der Frage (Ticket 18). */
  offen: z
    .object({
      art: frageArtSchema,
      text: z.string(),
      eigenschaften: z.array(frageEigenschaftSchema).optional(),
      /** Nur bei einer Lernzielfrage: ihr Format (Ticket 23). */
      format: frageformatSchema.optional(),
      /** Nur bei Multiple Choice: die Optionen in der Reihenfolge A, B, C. Die richtige sieht die Person erst danach. */
      optionen: z.array(z.string()).optional(),
      /** Ticket 154: Nur bei einer Abfrage: ihr Versuch und ob ihr Lesezeichen gesetzt ist. */
      lesezeichen: z.object({ versuchId: z.uuid(), gesetzt: z.boolean() }).optional(),
    })
    .nullable(),
  dokumente: z.array(belegDokumentSchema),
  bewertungen: z.array(bewertungskarteSchema),
  /** Grobfragen nach einer motivationalen Abweichung, in der Reihenfolge der Nachrichten (Ticket 19). */
  grobfragen: z.array(grobfrageSchema),
  /** Die Hinweise der Session mit der Nachricht von Turny, in der sie stehen (Ticket 17). */
  hinweise: z.array(z.object({ nachrichtId: z.uuid(), kategorie: hinweisKategorieSchema })),
  /** Die Nebenfragen der Session, älteste zuerst (Ticket 120). Sie stehen ausserhalb des Hauptchats. */
  nebenfragen: z.array(nebenfrageSchema).optional(),
  /** Ticket 27: der Abschluss, sobald kein Schritt mehr läuft und die Session abgeschlossen ist. Sonst null. */
  abschluss: abschlussSchema.nullable().optional(),
  /**
   * Ticket 94: Der Plan steht, und noch hat niemand etwas gesagt. Die Oberfläche lässt Turny dann über
   * POST /sessions/:id/zusammenhang die Frage zum Zusammenhang der Schritte stellen. Fehlt sonst.
   */
  zusammenhangFaellig: z.literal(true).optional(),
});
export type Gespraech = z.infer<typeof gespraechSchema>;

/** Anfrage an POST /api/sessions/:id/turny: die Antwort der Person auf die offene Frage. */
export const schrittEingabeSchema = z.object({
  text: z.string().trim().min(1).max(20_000),
  sicherheit: sicherheitSchema.nullable(),
  /** Der Knopf "Neu für mich" bei der Einschätzung. `text` ist dann seine Beschriftung. */
  neuFuerMich: z.boolean().default(false),
  /** Nur bei Multiple Choice (Ticket 23): die gewählte Option ab 0, `text` ist dann der Denkweg. null: keine gewählt. */
  option: z
    .number()
    .int()
    .min(0)
    .max(OPTIONEN_HOECHSTENS - 1)
    .nullable()
    .default(null),
  /** Ticket 24: die Skizze, die die Person mit der Antwort schickt, aus POST /api/skizzen. */
  skizzeId: z.uuid().nullable().default(null),
  /**
   * Ticket 110: Die Person klickt in der Feinfrage eine Vermutung an, gezählt ab 0. `text` ist dann ihr Wortlaut. null:
   * Sie antwortet in eigenen Worten.
   */
  vermutung: z
    .number()
    .int()
    .min(0)
    .max(VERMUTUNGEN_HOECHSTENS - 1)
    .nullable()
    .default(null),
  /** Ticket 110: der Knopf "Weiter lernen" unter Turnys Vorschlag, den Plan anzupassen. `text` ist seine Beschriftung. */
  weiterLernen: z.boolean().default(false),
});
export type SchrittEingabe = z.input<typeof schrittEingabeSchema>;

/**
 * Grund beim Überspringen, mehrere möglich, siehe 02-datenmodell.md, "Feste Wertelisten", und 03-lernablauf.md,
 * "Überspringen". Reihenfolge wie im Mockup.
 */
export const ueberspringGrundSchema = z.enum([
  "unklar",
  "passt_nicht_zum_ziel",
  "kann_ich_schon",
  "zu_schwer",
  "keine_energie",
  "anderes_wichtiger",
]);
export type UeberspringGrund = z.infer<typeof ueberspringGrundSchema>;

/**
 * Anfrage an POST /api/sessions/:id/ueberspringen (Ticket 23): die Person überspringt die offene Frage. Mindestens ein
 * Grund oder ein anderer Grund als Text, wie im Mockup.
 */
export const ueberspringenSchema = z
  .object({
    gruende: z.array(ueberspringGrundSchema).max(ueberspringGrundSchema.options.length),
    anderer: z.string().trim().max(500).default(""),
  })
  .refine((u) => u.gruende.length > 0 || u.anderer !== "", { error: "Mindestens ein Grund" })
  .transform((u) => ({ ...u, gruende: [...new Set(u.gruende)] }));
export type Ueberspringen = z.input<typeof ueberspringenSchema>;

/**
 * Antwort von GET /api/aktivitaet (Ticket 37): die aktiven Minuten der Person, älteste zuerst, jede auf die volle
 * Minute abgeschnitten. Eine Minute zählt, wenn darin getippt, geklickt oder gescrollt wurde.
 */
export const aktivitaetSchema = z.object({ minuten: z.array(z.iso.datetime({ offset: true })) });
export type Aktivitaet = z.infer<typeof aktivitaetSchema>;

/**
 * Anfrage an POST /api/aktivitaet (Ticket 38), optional. `lernen`: Die Person ist in einer Session oder beim
 * Wiederholen. Nur solche Minuten zählen für die Streak.
 */
export const aktivitaetMeldenSchema = z.object({
  lernen: z.boolean().default(false),
  /** Ticket 167: die offene Session, in der die Minute lag. Ihre Minuten zeigt die Themenseite. */
  sessionId: z.uuid().optional(),
});
export type AktivitaetMelden = z.input<typeof aktivitaetMeldenSchema>;

/**
 * Antwort von GET /api/profil (Ticket 38, 04-oberflaeche.md, "Motivation"). Tage zählen in der Zeitzone des
 * Kostenlimits. `streak`: Tage in Folge mit mindestens einer Minute in einer Session oder beim Wiederholen, bis heute
 * oder, solange heute noch keine zählt, bis gestern.
 */
export const profilSchema = z.object({
  streak: z.number().int().min(0),
  /**
   * Aktive Minuten pro Tag, 12 Wochen von Montag bis Sonntag der laufenden Woche, wie im Mockup. Jede aktive Minute
   * zählt, auch ausserhalb von Sessions. `minuten` ist leer für Tage nach heute.
   */
  heatmap: z.array(z.object({ tag: z.iso.date(), minuten: z.number().int().min(0).nullable() })).length(84),
  /** Alle XP der Person (03-lernablauf.md, "XP"). */
  xpGesamt: z.number().int().min(0),
  /** Ticket 227: Strickstücke, die Turny im Pomodoro fertig gestrickt hat. */
  strickstuecke: z.number().int().min(0),
  /** XP pro Tag der letzten 14 Tage, heute zuletzt. Ein Versuch zählt am Tag seiner Antwort. */
  xpTage: z.array(z.number().int().min(0)).length(14),
  /** Das Lernzeitziel der Person. */
  ziel: lernzeitzielSchema,
  /** Aktive Minuten von heute beim Ziel pro Tag, seit Montag beim Ziel pro Woche. */
  zielStand: z.number().int().min(0),
  /**
   * Verbrauch wie im Mockup unter "Konto": Kosten dieses Monats in Dollar und Energie als grobe Schätzung ohne Quelle
   * (06-offene-punkte.md). Dazu das Kostenlimit dieser Woche und was davon bleibt (04-oberflaeche.md, "Profil").
   */
  verbrauch: z.object({
    /** null: Im Monat lief ein Aufruf mit eigenem Schlüssel an ein Modell ohne Preis im Katalog (Ticket 51). */
    dollarMonat: z.number().min(0).nullable(),
    kwhMonat: z.number().min(0),
    limitWoche: z.number().min(0),
    restWoche: z.number().min(0),
  }),
});
export type Profil = z.infer<typeof profilSchema>;

/**
 * Attrappen: Knöpfe für Funktionen, die es noch nicht gibt (00-ueberblick.md, Abschnitt Attrappen).
 * `suche_bedeutung` war bis Ticket 124 der Reiter "Bedeutung" der Suchleiste im Viewer; seine Klicks bleiben in
 * attrappe_klick stehen.
 * `externe_evidenz` ist der Knopf "Externe Evidenz suchen" am Widerspruch im Material, bis Stufe 2 (Ticket 22).
 */
export const attrappeSchema = z.enum(["externe_evidenz"]);
export type Attrappe = z.infer<typeof attrappeSchema>;

/**
 * Farben einer Markierung im PDF. Gelb fehlt mit Absicht: Gelb sind die Fundstellen der Suche (04-oberflaeche.md).
 * Die Farbtöne stehen in stil.css.
 */
export const markierungFarbeSchema = z.enum(["gruen", "orange", "rot", "blau"]);
export type MarkierungFarbe = z.infer<typeof markierungFarbeSchema>;

/** Längste Notiz und längster markierter Text. Startwert ohne Evidenz, etwa vier Seiten Fliesstext. */
export const MARKIERUNG_HOECHSTENS_ZEICHEN = 20_000;

/**
 * Eine Fläche einer Markierung auf ihrer Seite, in Punkten der Seite bei Zoom 1, gemessen von oben links.
 * So liegt die Fläche bei jedem Zoom auf demselben Text.
 */
export const rechteckSchema = z.object({
  left: z.number().nonnegative(),
  top: z.number().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
});
export type Rechteck = z.infer<typeof rechteckSchema>;

/** Anfrage an POST /api/dokumente/:id/markierungen. Eine Markierung liegt auf genau einer Seite. */
export const markierungAnlegenSchema = z.object({
  seite: z.number().int().positive(),
  rechtecke: z.array(rechteckSchema).min(1).max(500),
  text: z.string().max(MARKIERUNG_HOECHSTENS_ZEICHEN),
  notiz: z.string().max(MARKIERUNG_HOECHSTENS_ZEICHEN).default(""),
  farbe: markierungFarbeSchema,
});
export type MarkierungAnlegen = z.input<typeof markierungAnlegenSchema>;

/** Anfrage an PATCH /api/markierungen/:id. Nur die Notiz lässt sich ändern, Stelle und Farbe bleiben. */
export const markierungAendernSchema = z.object({ notiz: z.string().max(MARKIERUNG_HOECHSTENS_ZEICHEN) });
export type MarkierungAendern = z.infer<typeof markierungAendernSchema>;

/** Eine Markierung, wie GET /api/dokumente/:id/markierungen sie liefert. Leere Notiz heisst: keine Notiz. */
export const markierungSchema = z.object({
  id: z.uuid(),
  seite: z.number().int().positive(),
  rechtecke: z.array(rechteckSchema),
  text: z.string(),
  notiz: z.string(),
  farbe: markierungFarbeSchema,
});
export type Markierung = z.infer<typeof markierungSchema>;

/** Fehlerantwort des Webservers. Der Browser übersetzt `code` mit dem Wörterbuch. */
export const fehlerSchema = z.object({
  code: z.enum([
    "nicht_angemeldet",
    "ungueltige_eingabe",
    "gleiches_passwort",
    "falsches_passwort",
    "bereits_erledigt",
    "nicht_gefunden",
    "fremde_herkunft",
    "nicht_vertraulich_fehlt",
    "format_unbekannt",
    "datei_unlesbar",
    "svg_unlesbar",
    "datei_zu_gross",
    "bild_zu_gross",
    "zu_viele_seiten",
    "material_wird_eingelesen",
    "kostenlimit_erreicht",
    "kein_audio",
    "kein_schluessel",
    "umschrift_fehler",
    "turny_fehler",
    "versuch_offen",
    "keine_offene_frage",
    "kein_administrator",
    "ungueltige_wahl",
    "schluessel_abgelehnt",
    "mitschrift_geaendert",
    "mitschrift_gesperrt",
    "diagramm",
    "geaendert",
    "in_notiz",
    "eigene_einladung",
    "schon_verbunden",
    "kein_freund",
    "schon_dabei",
    "ordner_in_sich_selbst",
    "letztes_lernziel",
  ]),
  /** Warum der Server ablehnt, für Meldungen ohne Eintrag im Wörterbuch. Heute bei `ungueltige_wahl`, `schluessel_abgelehnt` und `umschrift_fehler`. */
  meldung: z.string().optional(),
});
export type Fehler = z.infer<typeof fehlerSchema>;

/** Ein Modell in der Wahl des Administrators (ADR 0007, Ticket 50). */
export const modellWahlSchema = z.object({ anbieter: z.string().min(1), modell: z.string().min(1) });
export type ModellWahl = z.infer<typeof modellWahlSchema>;

/** Anfrage an PUT /api/admin/modelle: das gute und das günstige Modell für den Modus "Modell von turned". */
export const modelleSpeichernSchema = z.object({ gut: modellWahlSchema, guenstig: modellWahlSchema });
export type ModelleSpeichern = z.infer<typeof modelleSpeichernSchema>;

/** Die Modelle eines Anbieters in einer Auswahlliste, mit Preis in Dollar pro Million Tokens. */
const anbieterAuswahlSchema = z.object({
  anbieter: anbieterSchema,
  modelle: z.array(z.object({ id: z.string(), name: z.string(), eingabe: z.number(), ausgabe: z.number() })),
});

/** Antwort von GET und PUT /api/admin/modelle: die geltende Wahl und je Modellart die Auswahl. */
/**
 * Der Schlüssel eines Anbieters auf der Seite "Modelle" (Ticket 70). Die Seite bekommt nie den ganzen Schlüssel, nur
 * `endung`, die letzten vier Zeichen, und die nur bei Schlüsseln ab 12 Zeichen, sonst leer.
 * `gilt`: welcher Schlüssel für Aufrufe gilt. Der aus der Umgebung oder `.env` geht dem gespeicherten vor.
 * `gespeichert.lesbar`: false, wenn BETTER_AUTH_SECRET nicht mehr das von damals ist. Dann gilt er nicht.
 */
export const anbieterschluesselSchema = z.object({
  anbieter: anbieterSchema,
  gilt: z.enum(["umgebung", "gespeichert"]).nullable(),
  umgebung: z.object({ endung: z.string() }).nullable(),
  gespeichert: z.object({ endung: z.string(), lesbar: z.boolean() }).nullable(),
});
export type Anbieterschluessel = z.infer<typeof anbieterschluesselSchema>;

/** Anfrage an PUT /api/admin/schluessel/:anbieter. */
export const schluesselSpeichernSchema = z.object({ schluessel: z.string().trim().min(1).max(1000) });
export type SchluesselSpeichern = z.infer<typeof schluesselSpeichernSchema>;

export const modellseiteSchema = z.object({
  wahl: modelleSpeichernSchema,
  auswahl: z.object({ gut: z.array(anbieterAuswahlSchema), guenstig: z.array(anbieterAuswahlSchema) }),
  /** Ticket 70: je Anbieter ein Eintrag, in der Reihenfolge von `anbieterSchema`. */
  schluessel: z.array(anbieterschluesselSchema),
  /**
   * Ticket 158: Modelle ausserhalb der Wahl, deren Preis als Konstante im Code steht, weil models.dev keinen nennt.
   * `eingabe` in Dollar pro Million Eingabe-Tokens.
   */
  festpreise: z.array(
    z.object({ aufgabe: z.enum(["embeddings", "reranker"]), anbieter: verbrauchAnbieterSchema, modell: z.string(), eingabe: z.number() }),
  ),
});
export type Modellseite = z.infer<typeof modellseiteSchema>;

/**
 * Ticket 72: Wo das Feedback-Fenster geöffnet wurde. `turny`: Fähnchen an einer Nachricht von Turny. `feedback`: Eintrag
 * in der Seitenleiste. `loesung`: "Lösung scheint falsch". `fehler`: Knopf "Melden" in einer Fehlermeldung.
 */
export const meldeortSchema = z.enum(["turny", "feedback", "loesung", "fehler"]);
export type Meldeort = z.infer<typeof meldeortSchema>;

/** Die Kategorien zum Anklicken je Ort, in der Reihenfolge des Fensters. Eine Fehlermeldung hat keine. */
export const MELDEKATEGORIEN = {
  turny: ["inhalt_falsch", "frage_unklar", "bewertung_unfair", "beleg_passt_nicht", "zu_schwer", "zu_leicht", "technik"],
  feedback: ["fehler", "wunsch", "sonstiges"],
  loesung: ["bewertung", "musterantwort", "quelle"],
  fehler: [],
} as const satisfies Record<Meldeort, readonly string[]>;
export const meldekategorieSchema = z.enum([
  ...MELDEKATEGORIEN.turny,
  ...MELDEKATEGORIEN.feedback,
  ...MELDEKATEGORIEN.loesung,
]);
export type Meldekategorie = z.infer<typeof meldekategorieSchema>;

/**
 * Der Kontext einer Meldung, als Kopie gespeichert. Welche Felder es gibt, hängt vom Ort ab: Turny-Nachricht und "Lösung
 * scheint falsch" mit Wortlaut, Art des Schritts, Modell und Fassung des Prompts, Feedback mit Ansicht, Fehlermeldung mit
 * Fehlertext, Fehlercode, Ansicht und Modell.
 */
export const meldekontextSchema = z.object({
  wortlaut: z.string().optional(),
  schrittArt: z.string().optional(),
  modell: z.string().optional(),
  promptFassung: z.string().optional(),
  ansicht: z.string().optional(),
  fehlertext: z.string().optional(),
  fehlercode: z.string().optional(),
});
export type Meldekontext = z.infer<typeof meldekontextSchema>;

/**
 * Anfrage an POST /api/meldungen. Den Wortlaut einer Nachricht oder eines Versuchs kopiert der Server selbst über
 * `nachrichtId` oder `versuchId`. Beide speichert er nicht. Ohne `kontextMitschicken` liest er nichts davon.
 */
export const meldungEingabeSchema = z.object({
  ort: meldeortSchema,
  kategorien: z.array(meldekategorieSchema).max(10),
  freitext: z.string().max(5000).default(""),
  kontextMitschicken: z.boolean(),
  nachrichtId: z.uuid().optional(),
  versuchId: z.uuid().optional(),
  ansicht: z.string().max(100).optional(),
  fehlertext: z.string().max(1000).optional(),
  fehlercode: z.string().max(100).optional(),
});
export type MeldungEingabe = z.input<typeof meldungEingabeSchema>;

/** Eine Meldung auf der Administrator-Seite. `tag` als JJJJ-MM-TT. `kontext` null: Das Häkchen war aus. */
export const meldungSchema = z.object({
  id: z.uuid(),
  ort: meldeortSchema,
  kategorien: z.array(meldekategorieSchema),
  freitext: z.string(),
  kontext: meldekontextSchema.nullable(),
  haekchenFassung: z.string(),
  tag: z.string(),
});
export type Meldung = z.infer<typeof meldungSchema>;
export const meldungenSchema = z.array(meldungSchema);

/** Wie Turny die Person erreicht (ADR 0007, Ticket 51). Spalte `modus` in `tokenverbrauch`. */
export const modusSchema = z.enum(["turned", "eigenerSchluessel"]);
export type Modus = z.infer<typeof modusSchema>;

/**
 * Der Modellzugang einer Person (Ticket 51). "eigenerSchluessel" gilt, solange ein Schlüssel gespeichert ist. `endung`:
 * die letzten vier Zeichen des Schlüssels, mehr zeigt die Oberfläche nie. `guenstig` leer: Das gute Modell übernimmt.
 */
export const modellzugangStandSchema = z.discriminatedUnion("modus", [
  z.object({ modus: z.literal("turned") }),
  z.object({
    modus: z.literal("eigenerSchluessel"),
    anbieter: anbieterSchema,
    gut: z.string(),
    guenstig: z.string().nullable(),
    endung: z.string(),
  }),
]);
export type ModellzugangStand = z.infer<typeof modellzugangStandSchema>;

/** Die Modelle eines Anbieters für den eigenen Schlüssel. Ohne Preis im Katalog sind `eingabe` und `ausgabe` leer. */
const eigeneAuswahlSchema = z.object({
  anbieter: anbieterSchema,
  modelle: z.array(z.object({ id: z.string(), name: z.string(), eingabe: z.number().nullable(), ausgabe: z.number().nullable() })),
});

/**
 * Antwort von GET, PUT und DELETE /api/modellzugang (Ticket 51). `verfuegbar` falsch: Auf dem Server fehlt das Geheimnis
 * zum Verschlüsseln, ein eigener Schlüssel lässt sich dann nicht speichern.
 */
export const modellzugangSchema = z.object({
  verfuegbar: z.boolean(),
  stand: modellzugangStandSchema,
  auswahl: z.object({ gut: z.array(eigeneAuswahlSchema), guenstig: z.array(eigeneAuswahlSchema) }),
});
export type Modellzugang = z.infer<typeof modellzugangSchema>;

/**
 * Anfrage an PUT /api/modellzugang. Ohne `schluessel` gilt der gespeicherte, wenn er zum selben Anbieter gehört.
 * `guenstig` leer: Das gute Modell übernimmt die Hilfsaufgaben.
 */
export const modellzugangSpeichernSchema = z.object({
  anbieter: anbieterSchema,
  gut: z.string().min(1),
  guenstig: z.string().min(1).nullable(),
  schluessel: z.string().trim().min(1).max(1000).optional(),
});
export type ModellzugangSpeichern = z.infer<typeof modellzugangSpeichernSchema>;

/**
 * Dienste, für die eine Person neben den Sprachmodellen einen eigenen Schlüssel speichern kann: Jev von TypeSafe
 * (Ticket 202) und Deepgram für die Umschrift des Mikrofons (Ticket 203). Der Wert gleicht `anbieter` in `tokenverbrauch`.
 */
export const dienstSchema = z.enum(["typesafe", "deepgram"]);
export type Dienst = z.infer<typeof dienstSchema>;

/**
 * Antwort von GET /api/dienstschluessel und von PUT und DELETE /api/dienstschluessel/<dienst> (Tickets 202 und 203). Pro
 * Dienst die letzten vier Zeichen des gespeicherten Schlüssels oder null ohne Schlüssel. `endung` ist leer, wenn der
 * Server den Schlüssel nicht entschlüsseln kann. `verfuegbar` pro Dienst, falsch: Auf dem Server fehlt
 * SCHLUESSEL_GEHEIMNIS, bei Jev auch TYPESAFE_API_KEY.
 */
export const dienstschluesselSchema = z.object({
  verfuegbar: z.object({ typesafe: z.boolean(), deepgram: z.boolean() }),
  typesafe: z.object({ endung: z.string() }).nullable(),
  deepgram: z.object({ endung: z.string() }).nullable(),
});
export type DienstschluesselStand = z.infer<typeof dienstschluesselSchema>;

/** Anfrage an PUT /api/dienstschluessel/<dienst>. */
export const dienstschluesselSpeichernSchema = z.object({ schluessel: z.string().trim().min(1).max(1000) });

/**
 * Ein Block von BlockNote, so wie der Editor ihn speichert (Ticket 96). Der Server prüft nur die Form, nicht die
 * Blockarten: Was BlockNote schreibt, liest BlockNote wieder. `content` ist Inline-Inhalt, bei Tabellen ein Objekt,
 * bei Blöcken ohne Text (etwa Bild) fehlt es.
 */
export interface NotizBlock {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content?: unknown;
  children: NotizBlock[];
}
export const notizBlockSchema: z.ZodType<NotizBlock> = z.object({
  id: z.string().max(100),
  type: z.string().min(1).max(100),
  props: z.record(z.string(), z.unknown()),
  content: z.unknown().optional(),
  get children() {
    return z.array(notizBlockSchema);
  },
});

/** Titel einer eigenen Notiz. Leer ist erlaubt: Eine neue Notiz hat noch keinen. */
const notizTitelSchema = z.string().trim().max(300);

/**
 * Eine eigene Notiz in Listen: Seitenleiste, "Nicht zugeordnet", Inhalte, Notizen. `themaId` und `ordnerId`: das Thema
 * oder der Ordner, in dem sie liegt, höchstens eines (Ticket 98). Beide null: unter "Nicht zugeordnet".
 */
export const notizKurzSchema = z.object({
  id: z.uuid(),
  titel: z.string(),
  themaId: z.uuid().nullable(),
  ordnerId: z.uuid().nullable(),
});
export type NotizKurz = z.infer<typeof notizKurzSchema>;

/**
 * Eine eigene Notiz, wie GET /api/notizen/:id sie liefert. `thema`: wo sie liegt, null unter "Nicht zugeordnet".
 * `herkunft`: die Antwort von Turny, aus der sie über "Speichern" entstand (Ticket 104), mit ihrer Session. null bei
 * einer selbst angelegten Notiz oder wenn die Session nicht mehr da ist.
 */
export const notizSchema = z.object({
  id: z.uuid(),
  titel: z.string(),
  inhalt: z.array(notizBlockSchema),
  thema: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  herkunft: z.object({ sessionId: z.uuid(), session: z.string(), nachrichtId: z.uuid() }).nullable(),
});
export type Notiz = z.infer<typeof notizSchema>;

/**
 * Anfrage an POST /api/notizen. Ohne `nachrichtId` eine leere Notiz. Mit `nachrichtId`: "Speichern" unter dieser
 * Antwort von Turny (Ticket 104).
 */
export const notizAnlegenSchema = z.object({ nachrichtId: z.uuid().optional() });
export type NotizAnlegen = z.infer<typeof notizAnlegenSchema>;

/**
 * Anfrage an PATCH /api/notizen/:id. Was fehlt, bleibt. `schliessen` sagt: Die Person verlässt die Notiz. Ist der Titel
 * dann leer, vergibt der Server "Unbenannt" mit der nächsten freien Nummer (Ticket 153).
 */
export const notizAendernSchema = z
  .object({
    titel: notizTitelSchema.optional(),
    inhalt: z.array(notizBlockSchema).max(5000).optional(),
    schliessen: z.literal(true).optional(),
    /**
     * Ticket 98: verschiebt die Notiz in diesen Ordner oder dieses Thema, höchstens eines davon. Die andere Angabe wird
     * dabei leer; null bei der genannten heisst: unter "Nicht zugeordnet".
     */
    ordnerId: z.uuid().nullable().optional(),
    themaId: z.uuid().nullable().optional(),
  })
  .refine((a) => !a.ordnerId || !a.themaId, "Höchstens Ordner oder Thema");
export type NotizAendern = z.infer<typeof notizAendernSchema>;

/**
 * Antwort von GET /api/notizen/:id/verlinkt-von (Ticket 100): die eigenen Notizen, die auf diese Notiz oder eine
 * Überschrift darin zeigen, nach Titel sortiert. Die Notiz selbst steht nie darin.
 */
export const verlinktVonSchema = z.array(
  z.object({
    id: z.uuid(),
    titel: z.string(),
    /**
     * Ticket 105: Bei einer Dokumentseite auch Skizzen der Seite, sonst nur Notizen. Ohne: eine Notiz. Ticket 204: eine
     * Mitschrift, `titel` ist der Name ihrer Session.
     */
    art: z.enum(["skizze", "mitschrift"]).optional(),
    /** Ticket 204: bei einer Mitschrift ihre Session. */
    sessionId: z.uuid().optional(),
  }),
);
export type VerlinktVon = z.infer<typeof verlinktVonSchema>;

/**
 * Ticket 101: "Verlinkt von" für mehrere Ziele auf einmal. Schlüssel ist bei GET /api/themen/:id/verlinkt-von die ID
 * eines Lernziels, bei GET /api/dokumente/:id/verlinkt-von die Seite, gezählt wie im Viewer. Ziele ohne Links fehlen.
 */
export const verlinktVonNachZielSchema = z.record(z.string(), verlinktVonSchema);
export type VerlinktVonNachZiel = z.infer<typeof verlinktVonNachZielSchema>;

/**
 * Antwort von GET /api/links/ziele (Ticket 101): was die Person ausser eigenen Notizen verlinken kann. Dokumente sind
 * nur PDFs, ihre Seiten zählen ab `ersteSeite` wie im Viewer. `markierungen[].seite` ebenso.
 */
const linkPdfSchema = z.object({ id: z.uuid(), dateiname: z.string(), ersteSeite: z.number().int(), seitenzahl: z.number().int() });
const linkMarkierungSchema = z.object({ id: z.uuid(), dokumentId: z.uuid(), seite: z.number().int(), text: z.string() });
export const linkZieleSchema = z.object({
  lernziele: z.array(z.object({ id: z.uuid(), themaId: z.uuid(), thema: z.string(), nr: z.number().int(), wortlaut: z.string() })),
  mitschriften: z.array(z.object({ id: z.uuid(), sessionId: z.uuid(), name: z.string() })),
  dokumente: z.array(linkPdfSchema),
  markierungen: z.array(linkMarkierungSchema),
  /**
   * Ticket 197: PDFs im Papierkorb und ihre Markierungen. Die Liste nach "[[" bietet sie nicht an; ein Link darauf
   * zeigt "Im Papierkorb" mit "Wiederherstellen".
   */
  papierkorb: z.object({
    dokumente: z.array(linkPdfSchema),
    markierungen: z.array(linkMarkierungSchema),
    /**
     * Ticket 220: Mitschriften im Papierkorb. Eine Mitschrift geht nur mit ihrer `wurzel` dorthin, einer Session, einem
     * Thema oder Ordner, und kommt nur mit ihr zurück. Fehlt die Wurzel im Papierkorb, ist `wurzel` null.
     */
    mitschriften: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        wurzel: z.object({ art: z.enum(["session", "thema", "ordner"]), id: z.uuid(), name: z.string() }).nullable(),
      }),
    ),
    /** Ticket 220: gespeicherte Diagramme im Papierkorb. */
    diagramme: z.array(z.object({ id: z.uuid(), titel: z.string() })),
  }),
  /** Ticket 220: die gespeicherten Diagramme, für die Liste nach "![[". */
  diagramme: z.array(z.object({ id: z.uuid(), titel: z.string() })),
});
export type LinkZiele = z.infer<typeof linkZieleSchema>;

/** Antwort von POST /api/notizen/:id/bilder: die Adresse, unter der der Editor das Bild zeigt (Ticket 112). */
export const notizBildSchema = z.object({ url: z.string() });
export type NotizBild = z.infer<typeof notizBildSchema>;

/**
 * Die Szene einer Skizze, wie Excalidraw sie liefert (Ticket 24): die Elemente der Zeichnung und eingefügte Bilder.
 * Der Server prüft nur die Hülle. Was in einem Element steht, gehört Excalidraw und kommt unverändert zurück.
 */
export const skizzeSzeneSchema = z.object({
  elements: z.array(z.looseObject({ id: z.string(), type: z.string() })).max(20_000),
  files: z.record(z.string(), z.unknown()).default({}),
});
export type SkizzeSzene = z.infer<typeof skizzeSzeneSchema>;

/** Titel einer Skizze. Leer ist erlaubt. */
export const skizzeTitelSchema = z.string().trim().max(300);

/** Eine Skizze, wie GET /api/skizzen/:id sie liefert. Das PNG liegt unter /api/skizzen/:id/bild. */
export const skizzeSchema = z.object({
  id: z.uuid(),
  titel: z.string(),
  szene: skizzeSzeneSchema,
  /** Ticket 105: die Seite, deren Bild die Skizze trägt, gezählt wie im Viewer. Fehlt bei jeder anderen Skizze. */
  seite: z
    .object({
      dokumentId: z.uuid(),
      dateiname: z.string(),
      seite: z.number().int().min(1),
      /** Ticket 197: Das Dokument liegt im Papierkorb. Der Link zeigt dann "Im Papierkorb" mit "Wiederherstellen". */
      imPapierkorb: z.literal(true).optional(),
    })
    .optional(),
});
export type Skizze = z.infer<typeof skizzeSchema>;

/**
 * Eine Karteikarte (Ticket 25). `kurznummer`: die des Lernziels, etwa "L2". `unklar` ist die Markierung "?".
 * `faellig` rechnet der Code nach FSRS, als ISO-Zeit.
 */
export const karteikarteSchema = z.object({
  id: z.uuid(),
  lernzielId: z.uuid(),
  kurznummer: z.string(),
  frage: z.string(),
  antwort: z.string(),
  unklar: z.boolean(),
  gesperrt: z.boolean(),
  booster: z.boolean(),
  faellig: z.iso.datetime({ offset: true }),
});
export type Karteikarte = z.infer<typeof karteikarteSchema>;

/** Antwort von GET und POST /api/themen/:id/karten. */
export const karteikarteListeSchema = z.array(karteikarteSchema);

/** Anfrage an POST /api/themen/:id/karten: Turny schreibt zu jedem Lernziel eine Karte, auf Wunsch nach `wunsch`. */
export const kartenErstellenSchema = z.object({
  lernzielIds: z.array(z.uuid()).min(1).max(50),
  wunsch: z.string().trim().max(500).default(""),
});
export type KartenErstellen = z.input<typeof kartenErstellenSchema>;

/** Anfrage an PATCH /api/karten/:id: was die Person an der Karte ändert. */
export const karteAendernSchema = z
  .object({
    frage: z.string().trim().min(1).max(1000),
    antwort: z.string().trim().min(1).max(2000),
    unklar: z.boolean(),
    gesperrt: z.boolean(),
    booster: z.boolean(),
  })
  .partial();
export type KarteAendern = z.infer<typeof karteAendernSchema>;

/** Antwort von POST /api/karten/:id/frage: die Frage, wie die Wiederholung sie zeigt. */
export const kartenFrageSchema = z.object({ frage: z.string(), umformuliert: z.boolean() });
export type KartenFrage = z.infer<typeof kartenFrageSchema>;

/**
 * Anfrage an POST /api/karten/:id/wiederholung: die Selbstbewertung beim Wiederholen mit der Sicherheit, null bei "Weiss
 * nicht", und der Antwort der Person (Ticket 156). Das Ergebnis setzt die nächste Fälligkeit nach FSRS und den Stand.
 */
export const wiederholungSchema = z.object({
  ergebnis: ergebnisSchema,
  sicherheit: sicherheitSchema.nullable(),
  antwort: z.string().trim().max(20_000).default(""),
});
export type WiederholungEingabe = z.input<typeof wiederholungSchema>;

/** Die Ansichten beim Wiederholen (Ticket 32), in der Reihenfolge des Mockups. Regeln in 03-lernablauf.md, "Ansichten". */
export const ansichtSchema = z.enum([
  "vor_pruefung_breit",
  "vor_pruefung_tief",
  "breit",
  "praxis",
  "pause",
  "langzeitpflege",
  "markiert",
]);
export type Ansicht = z.infer<typeof ansichtSchema>;

/** Die Uhr beim Wiederholen: verfügbare Minuten. 15, 30 oder 60 Minuten reichen für 5, 10 oder 20 Karten. */
export const uhrSchema = z.union([z.literal(15), z.literal(30), z.literal(60)]);
export type Uhr = z.infer<typeof uhrSchema>;

/** Eine Karte in der Auswahl. Sie nennt Thema und Kurznummer, aber nicht das geprüfte Lernziel (03-lernablauf.md). */
export const wiederholKarteSchema = z.object({
  id: z.uuid(),
  /** Ticket 142: für die Spalte "Wichtig", die die Priorität dieses Lernziels ändert. Die Auswahl zeigt es nicht an. */
  lernzielId: z.uuid(),
  themaId: z.uuid(),
  thema: z.string(),
  kurznummer: z.string(),
  frage: z.string(),
  antwort: z.string(),
  /** Der Stand des Lernziels der Karte. */
  stand: standSchema,
  prioritaet: prioritaetSchema,
  unklar: z.boolean(),
  gesperrt: z.boolean(),
  booster: z.boolean(),
  faellig: z.iso.datetime({ offset: true }),
});
export type WiederholKarte = z.infer<typeof wiederholKarteSchema>;

/**
 * Antwort von GET /api/wiederholen?ansicht=…&zeit=…[&faellig=1][&sets=<id>,<id>]. Mit `sets` (Ticket 142) nur die Karten
 * dieser Sessions, Set für Set in der angegebenen Reihenfolge, ohne Grenze der Uhr. `karten`: die Karten der Ansicht in ihrer Sortierung,
 * höchstens `grenze`. `gesamt`: so viele passen zur Ansicht ohne Grenze. `durchgang`: dieselben Karten als IDs in der
 * Reihenfolge des Abfragens, aufeinanderfolgende aus verschiedenen Themen. `anzahlen`: pro Ansicht, wie viele Karten
 * passen. Mit `faellig=1` zählen nur fällige Karten, wie auf "Heute".
 */
export const wiederholenAuswahlSchema = z.object({
  karten: z.array(wiederholKarteSchema),
  gesamt: z.number().int(),
  grenze: z.number().int().nullable(),
  durchgang: z.array(z.uuid()),
  anzahlen: z.record(ansichtSchema, z.number().int()),
  /**
   * Ticket 142: die Sets wie im Mockup auf "Heute", also jede Session mit Karten in dieser Ansicht, neueste zuerst.
   * `anzahl`: so viele Karten fragt das angekreuzte Set ab. Karten ohne Session gehören zu keinem Set.
   */
  sets: z.array(z.object({ id: z.uuid(), name: z.string(), thema: z.string(), anzahl: z.number().int() })),
});
export type WiederholenAuswahl = z.infer<typeof wiederholenAuswahlSchema>;

/**
 * Ein Diagramm unter Inhalte, Diagramme (Ticket 152): Mermaid-Code mit Titel. `herkunft`: die Antwort von Turny, aus
 * der es über "Speichern" entstand (Ticket 104), mit ihrer Session. null bei "Eigenes Diagramm".
 */
export const diagrammSchema = z.object({
  id: z.uuid(),
  titel: z.string(),
  mermaid: z.string(),
  herkunft: z.object({ sessionId: z.uuid(), session: z.string(), nachrichtId: z.uuid() }).nullable(),
});
export type Diagramm = z.infer<typeof diagrammSchema>;

/** PATCH /api/diagramme/:id: Titel, Code oder beides. */
export const diagrammAendernSchema = z
  .object({ titel: z.string().max(200), mermaid: z.string().max(20_000) })
  .partial()
  .refine((d) => d.titel !== undefined || d.mermaid !== undefined);

/** Eine Skizze in Listen: Inhalte, Skizzen und die Auswahl im Menü "/" einer Notiz (Ticket 102). */
export const skizzeKurzSchema = skizzeSchema.pick({ id: true, titel: true });
export type SkizzeKurz = z.infer<typeof skizzeKurzSchema>;

/**
 * Eine Skizze unter Skizzen, wie GET /api/skizzen sie liefert. Ticket 105: `ort` ist bei der Skizze einer Seite der Ort
 * ihres Dokuments, alle drei leer heisst "Nicht zugeordnet". null bei jeder anderen Skizze, sie steht nur unter Skizzen.
 */
export const skizzeImBaumSchema = skizzeKurzSchema.extend({
  ort: z.object({ themaId: z.uuid().nullable(), ordnerId: z.uuid().nullable(), sessionId: z.uuid().nullable() }).nullable(),
});
export type SkizzeImBaum = z.infer<typeof skizzeImBaumSchema>;

/**
 * Ticket 36: die Arten unter Inhalte mit eigener Seite und Suche im Browser. Ticket 152: dazu die Diagramme. Ticket 157:
 * dazu Quellen und Sessions. Ticket 108: dazu die Todos.
 */
export const inhaltArtSchema = z.enum([
  "karten",
  "lernziele",
  "mitschriften",
  "diagramme",
  "quellen",
  "sessions",
  "notizen",
  "skizzen",
  "todos",
]);
export type InhaltArt = z.infer<typeof inhaltArtSchema>;

/**
 * Ein Eintrag unter Inhalte, wie GET /api/inhalte/:art ihn liefert. Die Suche im Browser läuft über `titel` und `text`.
 * `ort`: Name des Themas, leer ohne Thema. `themaId` und `sessionId` sagen, wohin ein Klick führt.
 * Ticket 152: Was die Seite einer Art darüber hinaus zeigt, steht im Feld dieser Art. `karte`: Stand, Fälligkeit und
 * alles, was "Abfragen" für den Durchgang braucht.
 */
export const inhaltEintragSchema = z.object({
  id: z.uuid(),
  titel: z.string(),
  text: z.string(),
  ort: z.string(),
  themaId: z.uuid().nullable(),
  sessionId: z.uuid().nullable(),
  karte: wiederholKarteSchema.optional(),
  /**
   * Kurznummer, Denkstufe, Stand und die Mitschriften, in denen das Lernziel steht: die der Sessions, in denen es Ziel
   * war, sofern die Session eine Mitschrift hat. Älteste Session zuerst.
   */
  lernziel: z
    .object({
      kurznummer: z.string(),
      denkstufe: denkstufeSchema,
      stand: standSchema,
      mitschriften: z.array(z.object({ sessionId: z.uuid(), name: z.string() })),
    })
    .optional(),
  /**
   * Für die Karte unter Inhalte, Mitschriften wie im Mockup: Status der Session, Tag des Anlegens, Zahl ihrer Lernziele
   * und die Konzepte, also die Überschriften "### " im Abschnitt Konzepte.
   */
  mitschrift: z
    .object({
      status: sessionStatusSchema,
      datum: z.iso.datetime(),
      lernziele: z.number().int(),
      konzepte: z.array(z.string()),
      /** Ticket 198: Die Session liegt im Papierkorb, die Person behielt die Mitschrift. Sie öffnet sich dann allein. */
      ohneSession: z.boolean(),
    })
    .optional(),
  /**
   * Für die Karte unter Inhalte, Diagramme wie im Mockup. `text` ist der Mermaid-Code. `herkunft`: "eigen" über "Eigenes
   * Diagramm", "chat" aus einer Antwort von Turny, "mitschrift" ein Diagramm in einer Mitschrift. `gespeichert`: liegt
   * unter Diagramme, die `id` ist dann die des Diagramms. `inMitschrift`: Der Code steht in der Mitschrift der Session.
   * `nachrichtId`: die Antwort eines ungespeicherten Diagramms aus dem Chat, für "Speichern".
   */
  diagramm: z
    .object({
      herkunft: z.enum(["eigen", "chat", "mitschrift"]),
      gespeichert: z.boolean(),
      inMitschrift: z.boolean(),
      nachrichtId: z.uuid().nullable(),
    })
    .optional(),
  /**
   * Ticket 157, Seite Quellen: Art des Dokuments, damit ein Klick es im Viewer öffnet, und wann es hochgeladen wurde.
   * `titel` ist der Dateiname, `text` der Text aller Seiten. `ort` ist das Thema, bei einem Dokument einer Session ohne
   * Thema deren Name, leer unter "Nicht zugeordnet".
   */
  quelle: z.object({ art: dokumentartSchema, hochgeladen: z.iso.datetime() }).optional(),
  /** Ticket 157, Seite Sessions: Status und Tag des Anlegens. `titel` ist der Name, `text` der Schwerpunkt. */
  session: z.object({ status: sessionStatusSchema, datum: z.iso.datetime() }).optional(),
  /** Ticket 108, Seite Todos und Kalender. `ort` ist der Name des Themas oder Ordners, leer ohne beides. */
  todo: z
    .object({
      zustand: todoZustandSchema,
      todoPrioritaet: todoPrioritaetSchema,
      faellig: z.iso.date().nullable(),
      uhrzeit: uhrzeitSchema.nullable(),
      ordnerId: z.uuid().nullable(),
    })
    .optional(),
});
export type InhaltEintrag = z.infer<typeof inhaltEintragSchema>;

/** Die drei Abschnitte der Mitschrift in ihrer Reihenfolge (03-lernablauf.md, "Mitschrift", Ticket 28). */
export const mitschriftAbschnittSchema = z.enum(["faehigkeiten", "konzepte", "fakten"]);
export type MitschriftAbschnitt = z.infer<typeof mitschriftAbschnittSchema>;

/**
 * Ein Eintrag der Mitschrift, wie Turny ihn als Block mit Marke liest, Inhalt als Markdown. Seit Ticket 204 steht die
 * Mitschrift in einer Notiz, ein Eintrag umfasst dort die Blöcke `blockIds`, `id` ist die ID des ersten. `angehaengt`:
 * kam nach dem Sperren dazu. `aenderungId`: die jüngste Änderung des Systems an diesem Eintrag, die sich rückgängig
 * machen lässt.
 */
export const mitschriftBlockSchema = z.object({
  id: z.string(),
  blockIds: z.array(z.string()),
  abschnitt: mitschriftAbschnittSchema,
  inhalt: z.string(),
  angehaengt: z.boolean(),
  aenderungId: z.uuid().nullable(),
});
export type MitschriftBlock = z.infer<typeof mitschriftBlockSchema>;

/**
 * Die Mitschrift einer Session. Ticket 204, ADR 0009: Sie ist eine Notiz, `notizId` und `inhalt` sind deren ID und
 * BlockNote-JSON. `fassung` zählt jede Änderung am Inhalt; wer speichert, nennt die Fassung, auf der er schrieb.
 * `markdown`: die ganze Mitschrift als Markdown, "##" trennt die Abschnitte. `schreibt`: Das Modell schreibt gerade.
 * `nachrichtIds`: Nachrichten von Turny, die schon in der Mitschrift stehen.
 */
export const mitschriftSchema = z.object({
  notizId: z.uuid(),
  fassung: z.number().int(),
  inhalt: z.array(notizBlockSchema),
  gesperrt: z.boolean(),
  automatisch: z.boolean(),
  schreibt: z.boolean(),
  bloecke: z.array(mitschriftBlockSchema),
  markdown: z.string(),
  nachrichtIds: z.array(z.uuid()),
});
export type Mitschrift = z.infer<typeof mitschriftSchema>;

/**
 * Antwort auf "Neu gruppieren", Ticket 137. `aenderungIds`: eine Änderung pro verschobenem Block, damit die Oberfläche
 * die ganze Neugruppierung auf einmal zurücknehmen kann, der Reihe nach. Leer: Es gab nichts zu ordnen.
 */
export const neuGruppiertSchema = z.object({ mitschrift: mitschriftSchema, aenderungIds: z.array(z.uuid()) });
export type NeuGruppiert = z.infer<typeof neuGruppiertSchema>;

/** Anfrage an PATCH /api/sessions/:id/mitschrift. Es ändert sich nur, was die Anfrage nennt. */
export const mitschriftAendernSchema = z
  .object({
    gesperrt: z.boolean().optional(),
    /** Ticket 204: der ganze Inhalt aus dem Editor, mit der Fassung, auf der die Person schrieb. */
    inhalt: z.array(notizBlockSchema).max(5000).optional(),
    fassung: z.number().int().optional(),
    /** Der ganze Inhalt als Markdown mit "##" vor jedem Abschnitt, wie vor Ticket 204 zum Bearbeiten. */
    markdown: z.string().max(200_000).optional(),
  })
  .refine((e) => e.inhalt === undefined || e.fassung !== undefined, { path: ["fassung"] });
export type MitschriftAendern = z.infer<typeof mitschriftAendernSchema>;

/**
 * Wie etwas in die Mitschrift kommt (Ticket 186). "woertlich": Der Code hängt den Text unverändert unten an, ohne
 * Modell. "umformuliert": Das günstige Modell arbeitet ihn ein.
 */
export const mitschriftWegSchema = z.enum(["woertlich", "umformuliert"]);
export type MitschriftWeg = z.infer<typeof mitschriftWegSchema>;

/**
 * Anfrage an POST /api/sessions/:id/mitschrift/eintraege: "In die Mitschrift" an einer Antwort von Turny. `auswahl`:
 * der Text, den die Person in der Antwort markiert hat. Fehlt sie, geht die ganze Antwort hinein.
 */
export const inDieMitschriftSchema = z.object({
  nachrichtId: z.uuid(),
  weg: mitschriftWegSchema.default("umformuliert"),
  auswahl: z.string().trim().min(1).max(20_000).optional(),
});
export type InDieMitschrift = z.input<typeof inDieMitschriftSchema>;

/**
 * Ein Vorbild der Person (Ticket 38, 04-oberflaeche.md, "Vorbilder"). `echt` ist nur eine Markierung: kein
 * Benutzername, keine Einladung, keine Nachrichten (00-ueberblick.md, "Echte Vorbilder"). `themaId` null heisst
 * "Alle Themen", wie im Mockup.
 */
export const vorbildSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  echt: z.boolean(),
  themaId: z.uuid().nullable(),
  text: z.string(),
});
export type Vorbild = z.infer<typeof vorbildSchema>;

/** Antwort von GET /api/vorbilder: die Vorbilder der Person, neueste zuerst, wie die Liste im Mockup. */
export const vorbilderSchema = z.array(vorbildSchema);

/** Anfrage an POST /api/vorbilder. Name nötig, "Was inspiriert dich an dieser Person?" optional. */
export const vorbildAnlegenSchema = z.object({
  name: nameSchema,
  echt: z.boolean(),
  themaId: z.uuid().nullable(),
  text: z.string().trim().max(500).default(""),
});
export type VorbildAnlegen = z.input<typeof vorbildAnlegenSchema>;

// Ticket 39: Freunde und Challenge (04-oberflaeche.md, "Freunde" und "Challenge"; 05-transparenz-datenschutz.md,
// "Sichtbarkeit"). Was andere Personen sehen, steht nur hier: Benutzername, Streak, XP und ob das Lernzeitziel erreicht ist
// (Ticket 182), nie Inhalte.

/** Eine neue Einladung. `token` steht nur in dieser Antwort, gespeichert ist sein Hash. Der Link ist `/einladung/<token>`. */
export const einladungSchema = z.object({ id: z.uuid(), token: z.string().min(1), gueltigBis: z.iso.datetime({ offset: true }) });
export type Einladung = z.infer<typeof einladungSchema>;

/** Eine offene, eigene Einladung, die sich widerrufen lässt. */
export const offeneEinladungSchema = z.object({ id: z.uuid(), gueltigBis: z.iso.datetime({ offset: true }) });
export type OffeneEinladung = z.infer<typeof offeneEinladungSchema>;

/** Was der Link vor dem Bestätigen zeigt: nur den Benutzernamen der einladenden Person. */
export const einladungVorschauSchema = z.strictObject({ benutzername: z.string() });

/**
 * Ein Freund, wie die Person ihn sieht: alle Zahlen der Karte "Freunde", keine Inhalte (Ticket 182). `xpTage`: XP der
 * letzten 14 Tage, heute zuletzt. `xpWoche`: die letzten 7 davon. "XP anzeigen" des Freundes ändert daran nichts.
 * `zielErreicht`: ob sein Lernzeitziel heute oder diese Woche erreicht ist, ohne das Ziel selbst.
 */
export const freundSchema = z.strictObject({
  benutzername: z.string(),
  streak: z.number().int().min(0),
  xpWoche: z.number().int().min(0),
  xpTage: z.array(z.number().int().min(0)).length(14),
  zielErreicht: z.boolean(),
});
export type Freund = z.infer<typeof freundSchema>;

/** "Blockieren" über den Benutzernamen, den die Person bei Freunden oder in einer Challenge sieht. */
export const blockierenSchema = z.strictObject({ benutzername: z.string().min(1) });

/** Einen Freund in die eigene Challenge einladen, über seinen Benutzernamen. */
export const challengeEinladenSchema = z.strictObject({ benutzername: z.string().min(1) });

/**
 * "Challenge erstellen": XP-Ziel und letzter Tag (Ticket 39) oder, als Lernziel-Challenge (Ticket 169), Name, letzter
 * Tag und eigene Lernziele, deren Kopie die Liste der Challenge wird, in dieser Reihenfolge. Sie beginnt am Tag des Erstellens.
 */
export const challengeAnlegenSchema = z.union([
  z.strictObject({ zielXp: z.number().int().min(1).max(100_000), ende: z.iso.date() }),
  z.strictObject({ name: nameSchema, ende: z.iso.date(), lernziele: z.array(z.uuid()).min(1).max(50) }),
]);
export type ChallengeAnlegen = z.infer<typeof challengeAnlegenSchema>;

/** Ticket 169: Die erstellende Person ändert den Wortlaut eines Lernziels der Liste, wie beim Speichern eines Lernziels. */
export const challengeLernzielAendernSchema = z.strictObject({ wortlaut: z.string().trim().min(1).max(300) });

/** Ticket 169: Die erstellende Person hängt Kopien eigener Lernziele an die Liste an, wie beim Erstellen. */
export const challengeLernzieleHinzufuegenSchema = z.strictObject({ lernziele: z.array(z.uuid()).min(1).max(50) });

/**
 * Eine Challenge, wie die Person sie sieht (04-oberflaeche.md, "Challenge"). `teilnehmende`: die eigene Zeile und alle
 * Beigetretenen, die nicht gegen die Person blockiert sind, nur mit Benutzername und XP im Zeitraum. `xp` anderer ist leer,
 * solange die Person nicht beigetreten ist; dann sieht sie nur die Namen.
 */
export const challengeSchema = z.strictObject({
  id: z.uuid(),
  art: z.enum(["xp", "lernziele"]),
  /** Leer bei einer Lernziel-Challenge. */
  zielXp: z.number().int().min(1).nullable(),
  /** Ticket 169: Name der Lernziel-Challenge und des Themas, das jede teilnehmende Person bekommt. Leer bei XP. */
  name: z.string(),
  beginn: z.iso.date(),
  ende: z.iso.date(),
  /** Die Person hat die Challenge erstellt und ist noch dabei. Nur sie lädt ein und ändert die Liste. */
  eigene: z.boolean(),
  beigetreten: z.boolean(),
  /** Ticket 169: die Liste einer Lernziel-Challenge, nur der Wortlaut. Leer bei XP. */
  lernziele: z.array(z.strictObject({ id: z.uuid(), wortlaut: z.string() })),
  /**
   * `erreicht` (Ticket 169): Lernziele der Liste mit Stand "ohne Hilfe später", leer bei XP. In einer Lernziel-Challenge
   * steht `xp` nur in der eigenen Zeile.
   */
  teilnehmende: z.array(
    z.strictObject({
      benutzername: z.string(),
      du: z.boolean(),
      xp: z.number().int().min(0).nullable(),
      erreicht: z.number().int().min(0).nullable(),
    }),
  ),
});
export type Challenge = z.infer<typeof challengeSchema>;

/**
 * Ticket 99: Was die Person löschen kann und darum im Papierkorb liegen kann. In dieser Reihenfolge löscht das Aufräumen
 * endgültig: Ordner und Themen zuletzt, nach ihrem Inhalt (Ticket 190).
 */
export const PAPIERKORB_ARTEN = ["notiz", "skizze", "diagramm", "karteikarte", "todo", "dokument", "thema", "ordner", "session"] as const;
export type PapierkorbArt = (typeof PAPIERKORB_ARTEN)[number];

/**
 * Arten von Einträgen im Papierkorb. Dazu kommt "bild" (Ticket 192): ein Bild, das die Person aus dem Text einer Notiz
 * gelöscht hat. Es kommt beim Speichern der Notiz in den Papierkorb, nicht über einen eigenen Löschweg.
 */
export const PAPIERKORB_EINTRAG_ARTEN = [...PAPIERKORB_ARTEN, "bild"] as const;
export type PapierkorbEintragArt = (typeof PAPIERKORB_EINTRAG_ARTEN)[number];

/**
 * Ticket 190, DELETE /api/themen/:id: was mit dem Thema in den Papierkorb geht. Abgewählt kommt es unter "Nicht
 * zugeordnet". Nichts ist vorangekreuzt (02-datenmodell.md, Regel "Papierkorb").
 */
export const themaLoeschenWahlSchema = z.strictObject({
  sessions: z.boolean().default(false),
  dokumente: z.boolean().default(false),
  notizen: z.boolean().default(false),
});
export type ThemaLoeschenWahl = z.infer<typeof themaLoeschenWahlSchema>;

/**
 * Ticket 198, DELETE /api/sessions/:id: was mit der Session in den Papierkorb geht. Gespräch und Plan gehen immer mit.
 * Abgewählt kommen die Dokumente unter "Nicht zugeordnet", Mitschrift und "Meine Fehler" bleiben sichtbar. Nichts ist
 * vorangekreuzt (02-datenmodell.md, Regel "Papierkorb").
 */
export const sessionLoeschenWahlSchema = z.strictObject({
  dokumente: z.boolean().default(false),
  mitschrift: z.boolean().default(false),
  fehler: z.boolean().default(false),
});
export type SessionLoeschenWahl = z.infer<typeof sessionLoeschenWahlSchema>;

/**
 * Ticket 198, GET /api/sessions/:id/umfang: was an der Session hängt und zur Wahl steht, für die Warnung vor dem Löschen.
 * `mitschrift`: Zahl ihrer Blöcke. `fehler`: Zahl ihrer Einträge unter "Meine Fehler".
 */
export const sessionUmfangSchema = z.object({
  dokumente: z.number().int(),
  mitschrift: z.number().int(),
  fehler: z.number().int(),
});
export type SessionUmfang = z.infer<typeof sessionUmfangSchema>;

/** Ticket 190, GET /api/themen/:id/umfang: wie viel am Thema hängt, für die Warnung vor dem Löschen. */
export const themaUmfangSchema = z.object({
  sessions: z.number().int(),
  dokumente: z.number().int(),
  notizen: z.number().int(),
  lernziele: z.number().int(),
  termine: z.number().int(),
  karteikarten: z.number().int(),
});
export type ThemaUmfang = z.infer<typeof themaUmfangSchema>;

/**
 * Ein Eintrag im Papierkorb (Ticket 99, GET /api/papierkorb). `titel` ist der Titel, bei einer Karteikarte die Frage,
 * bei einem Dokument der Dateiname (Ticket 189), bei einem Bild der Titel seiner Notiz (Ticket 192);
 * leer bei einem Eintrag ohne Titel. `geloeschtAm` als ISO-Zeitpunkt, nach 30 Tagen ist der Eintrag endgültig weg.
 */
export const papierkorbEintragSchema = z.object({
  art: z.enum(PAPIERKORB_EINTRAG_ARTEN),
  id: z.uuid(),
  titel: z.string(),
  geloeschtAm: z.string(),
});
export type PapierkorbEintrag = z.infer<typeof papierkorbEintragSchema>;
