import { z } from "zod";
import { partieEndeSchema, partiewahlSchema, schachzugSchema } from "./schach-formen";
import { istSvgDiagramm } from "./svg-diagramm";
import { SCHALTPLAN_LAENGE_MAX, THEMA_FACHZEICHEN } from "./fachzeichen";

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
// Ticket 42: "material_weitergeben", das Häkchen beim Erstellen eines E-Learnings mit Dokumenten.
export const zustimmungsartSchema = z.enum([...loginZustimmungSchema.options, "nicht_vertraulich", "material_weitergeben"]);
export type Zustimmungsart = z.infer<typeof zustimmungsartSchema>;

/** Freier Text in einem Feld wie dem Rahmen oder dem Hintergrund. Leer heisst nicht gesetzt. */
/** Längste Eingabe in den Feldern des Rahmens und in "Dein Hintergrund". */
export const FREITEXT_MAX = 2000;
const freierText = z.string().trim().max(FREITEXT_MAX);

/** Antwort von GET und PATCH /api/ich. `hintergrund` ist "Dein Hintergrund", er gilt für alle Themen der Person. */
/** Ticket 290: die Kästen der Übersicht in ihrer Reihenfolge. Die Person blendet jeden aus und wieder ein. */
export const UEBERSICHT_KAESTEN = ["start", "themen", "termine", "todos"] as const;
export const uebersichtKastenSchema = z.enum(UEBERSICHT_KAESTEN);
export type UebersichtKasten = z.infer<typeof uebersichtKastenSchema>;

/**
 * Die gespeicherte Auswahl der Person. Ticket 456: "Weitermachen" und "Wiederholen" sind ein Kasten, "start". Er ist nur
 * ausgeblendet, wenn vorher beide ausgeblendet waren.
 */
export function uebersichtAusgeblendetLesen(gespeichert: string[]): UebersichtKasten[] {
  const beide = gespeichert.includes("weitermachen") && gespeichert.includes("wiederholen");
  return UEBERSICHT_KAESTEN.filter((k) => gespeichert.includes(k) || (k === "start" && beide));
}

/** Detailtiefe: Überblick nur Priorität hoch, Standard normal oder hoch, Detail auch niedrig. */
export const wiederholTiefeSchema = z.enum(["ueberblick", "standard", "detail"]);
export type WiederholTiefe = z.infer<typeof wiederholTiefeSchema>;
/** Fokus: wofür man lernt. Gilt für Themen mit diesem Zweck oder "beides". */
export const wiederholFokusSchema = z.enum(["pruefung", "praxis"]);
export type WiederholFokus = z.infer<typeof wiederholFokusSchema>;
/** Reihenfolge: am längsten fällig, am längsten nicht wiederholt, frühester Prüfungstermin, zuletzt erstellt (Ticket 491). */
export const wiederholFolgeSchema = z.enum(["faellig", "lange", "pruefung", "erstellt"]);
export type WiederholFolge = z.infer<typeof wiederholFolgeSchema>;
/** Die Uhr beim Wiederholen: verfügbare Minuten. 15, 30 oder 60 Minuten reichen für 5, 10 oder 20 Karten. */
export const uhrSchema = z.union([z.literal(15), z.literal(30), z.literal(60)]);
export type Uhr = z.infer<typeof uhrSchema>;

/** So viele Zeilen zeigt die Übersicht höchstens. */
export const EINTRAEGE = [3, 5, 10] as const;

/** Die Werte des Filters. null: Die Gruppe schränkt nicht ein. */
export const filterwerteSchema = z.object({
  fokus: wiederholFokusSchema.nullable(),
  tiefe: wiederholTiefeSchema.nullable(),
  /** Zeit pro Durchgang in Minuten. */
  zeit: uhrSchema.nullable(),
  /** Zeilen in der Übersicht. null: alle. */
  eintraege: z.literal(EINTRAEGE).nullable(),
  folge: wiederholFolgeSchema,
});
export type Filterwerte = z.infer<typeof filterwerteSchema>;

/** Ticket 484: die Werte einer Vorlage. Detailtiefe und Zeit sind immer gewählt. */
export const vorlagenwerteSchema = filterwerteSchema.extend({ tiefe: wiederholTiefeSchema, zeit: uhrSchema });
export type Vorlagenwerte = z.infer<typeof vorlagenwerteSchema>;
export const VORLAGENNAME_MAX = 30;
export const EIGENE_VORLAGEN_MAX = 10;
const vorlagennameSchema = z.string().trim().min(1).max(VORLAGENNAME_MAX);
/** Anfrage an POST /api/vorlagen. */
export const vorlageAnlegenSchema = z.object({ name: vorlagennameSchema, werte: vorlagenwerteSchema });
/** Anfrage an PUT /api/vorlagen/:id. `name` null: der Name der Lernphase aus dem Wörterbuch, nur bei den vier von Turned. */
export const vorlageAendernSchema = z.object({ name: vorlagennameSchema.nullable(), werte: vorlagenwerteSchema });
export type VorlageAendern = z.infer<typeof vorlageAendernSchema>;
/**
 * Was die Person an den Vorlagen gespeichert hat: ihre eigenen und jede Lernphase von Turned, die vom Standard abweicht.
 * `id` ist bei einer Lernphase deren Name in `LERNPHASEN` (wiederhol-filter.ts), sonst eine UUID.
 */
export const vorlagenSchema = z.array(z.object({ id: z.string(), name: z.string().nullable(), werte: vorlagenwerteSchema }));
export type GespeicherteVorlage = z.infer<typeof vorlagenSchema>[number];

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
  /** Ticket 470: Signalton am Anfang und Ende der Pomodoro-Pause. */
  pausenton: z.boolean(),
  /** Countdown pro Frage an oder aus, und seine Dauer in Sekunden (Ticket 37). */
  countdown: z.boolean(),
  countdownSekunden: z.number().int(),
  /** Ticket 28: Turny führt die Mitschrift während der Session selbst nach. Standard aus (03-lernablauf.md, "Mitschrift"). */
  mitschriftAutomatisch: z.boolean(),
  /** Ticket 40: "Zwischenfrage beim Warten" an oder aus, und nach wie vielen Sekunden sie erscheint. */
  zwischenfrage: z.boolean(),
  zwischenfrageSekunden: z.number().int(),
  zusammenfassenAb: z.number().int(),
  /** Ticket 154: "Karteikarten aus allen Themen" für die Zwischenfrage. Standard aus: nur aus dem Thema der Session. */
  karteikartenAlleThemen: z.boolean(),
  /** Ticket 419: "Zahlen nur im Zusammenhang abfragen". Aus: Turny darf jede Zahl für sich allein abfragen. */
  zahlenImZusammenhang: z.boolean(),
  /** Ticket 40: "XP anzeigen". */
  xpAnzeigen: z.boolean(),
  /** Ticket 269: "Streak anzeigen". Aus gilt auch für das, was Freunde sehen. */
  streakAnzeigen: z.boolean(),
  /** Ticket 244: "Kontext getrennt bestimmen". Aus: Was im Viewer liegt, liest Turny. An: je Zeile ein Schalter. */
  kontextGetrennt: z.boolean(),
  /** Ticket 172: "Nachfrage bei Stille" an oder aus. */
  nachfrageBeiStille: z.boolean(),
  /** Ticket 469: "Turny strickt Socken". Gilt für das Stricken im Pomodoro, das Glücksrad und die Socken unter Streak. */
  stricken: z.boolean(),
  /** Ticket 90: "Turnys Art". Beide Häkchen aus und kein eigener Text heisst sachlich. */
  turnyBegeistert: z.boolean(),
  turnyErmutigend: z.boolean(),
  turnyEigenerText: z.string(),
  /** Ticket 290: die Kästen der Übersicht, die die Person ausgeblendet hat. */
  uebersichtAusgeblendet: z.array(uebersichtKastenSchema),
  /** Ticket 305: die Websites der Person für "Leitlinien & Behörden", als Hostnamen. */
  leitlinienWebsites: z.array(z.string()),
  /** Ticket 205: was der Person guttut und wie sie einen Lernerfolg feiert. */
  ressourcen: z.array(z.string()),
  feiern: z.array(z.string()),
  /** Ticket 345: der Satz der Person, welche Bilder für sie Lerninhalt sind. Leer: kein Satz. */
  bildkriterium: z.string(),
  /** Ticket 562: "Mistral OCR verwenden". Aus: Das günstige Modell liest, was sonst an Mistral ginge. */
  mistralOcr: z.boolean(),
  /** Ticket 359: "Tag endet um" als hh:mm Ortszeit, Standard 00:00. Bis dahin gelten Tages-Todos. */
  tagEndetUm: z.string(),
  /** Ticket 431: Faktor für jede geschätzte Lernzeit des Kontos, Standard 1. */
  zeitfaktor: z.number(),
  /** Ticket 484: eigene und geänderte Vorlagen der Übersicht. Ändern geht nur über /api/vorlagen. */
  vorlagen: vorlagenSchema,
  /** Ticket 41: Turnys Begrüssung beim ersten Login ist gesehen oder geschlossen. */
  begruessungGesehen: z.boolean(),
  /** Rolle Administrator, ADR 0007. Nur sie sieht die Seite "Modelle". */
  administrator: z.boolean(),
  /** Ticket 649: Ein Administrator sieht das Symbol "Verwaltung" nur, wenn er es nicht ausgeblendet hat. */
  verwaltungAnzeigen: z.boolean(),
  /** Ticket 540: Ein Administrator hat das Passwort zurückgesetzt. Steht da, bis die Person ein eigenes wählt. */
  passwortZurueckgesetztAm: z.iso.datetime().optional(),
});
export type Ich = z.infer<typeof ichSchema>;

/** Ticket 540: ein Konto in der Verwaltung. Mehr sieht der Administrator nicht, auch keine letzte Anmeldung. */
export const kontoSchema = z.object({
  id: z.string(),
  benutzername: z.string(),
  administrator: z.boolean(),
  gesperrt: z.boolean(),
  /** Das Konto des Administrators, der die Liste öffnet. Er ändert es nicht hier. */
  eigenes: z.boolean(),
});
export type Konto = z.infer<typeof kontoSchema>;
export const kontenSchema = z.object({ konten: z.array(kontoSchema) });
export type Konten = z.infer<typeof kontenSchema>;

export const kontoAnlegenSchema = z.object({
  benutzername: z.string().trim().toLowerCase().pipe(benutzernameSchema),
  administrator: z.boolean(),
});
export type KontoAnlegen = z.input<typeof kontoAnlegenSchema>;

/** Sperren oder entsperren, Rolle vergeben oder entziehen. Immer genau eines. */
export const kontoAendernSchema = z.union([z.strictObject({ gesperrt: z.boolean() }), z.strictObject({ administrator: z.boolean() })]);
export type KontoAendern = z.infer<typeof kontoAendernSchema>;

/** Antwort nach dem Anlegen oder Zurücksetzen. Das Startpasswort gibt es nur hier, einmal. */
export const startpasswortSchema = kontenSchema.extend({ benutzername: z.string(), startpasswort: z.string() });
export type Startpasswort = z.infer<typeof startpasswortSchema>;

/** Anfrage an PATCH /api/ich. Es ändert sich nur, was die Anfrage nennt. */
/** Grenzen wie in den Einstellungen des Mockups: Pause 1 bis 60 Minuten, Countdown 10 bis 600 Sekunden. */
export const POMODORO_PAUSE_MIN = 1;
export const POMODORO_PAUSE_MAX = 60;
export const COUNTDOWN_SEKUNDEN_MIN = 10;
export const COUNTDOWN_SEKUNDEN_MAX = 600;
/**
 * Ticket 634: "Gespräch zusammenfassen ab", in Tokens. Oben die Grenze, die der Gründer am 09.12.2026 für alle festlegte:
 * Die Modelle von turned haben 200 000 Tokens Kontextfenster.
 */
export const ZUSAMMENFASSEN_AB_MIN = 8_000;
export const ZUSAMMENFASSEN_AB_MAX = 170_000;

/** "Erscheint nach" der Zwischenfrage, Grenzen wie im Mockup (Ticket 40). */
export const ZWISCHENFRAGE_SEKUNDEN_MIN = 1;
export const ZWISCHENFRAGE_SEKUNDEN_MAX = 60;
/** Ticket 431: "Zeitschätzung anpassen", Schritte von 0,1. Startwert 1 ist die Schätzung der App. */
export const ZEITFAKTOR_MIN = 0.5;
export const ZEITFAKTOR_MAX = 3;
export const ZEITFAKTOR_SCHRITT = 0.1;
/** Längengrenze für "Eigener Text" unter "Turnys Art" (Ticket 90). Reicht für einige Sätze zum Ton. */
/**
 * Ticket 531: die Abschnitte von Turnys Anweisungen, die eine Person durch einen eigenen Text ersetzt, in der Reihenfolge
 * der Einstellungen. "eigene" sind die Eigenen Anweisungen, sie ergänzen und ersetzen nichts.
 */
export const anweisungSchluesselSchema = z.enum([
  "eigene",
  "gespraech",
  "fragen",
  "hinweise",
  "abschreibtest",
  "rueckmeldung",
  "motivation",
  "diagramme",
  "planmodus",
  "lernziele",
  "karteikarten",
  "mitschrift",
]);
export type AnweisungSchluessel = z.infer<typeof anweisungSchluesselSchema>;
/** Höchstens so viele Zeichen pro eigenem Text. Das längste Original hat rund 2700. */
export const ANWEISUNG_MAX = 8000;
/** Abschnitte, die der Code ausliest. Die Person liest sie, ändern kann sie sie nicht. */
export const gesperrteAnweisungSchema = z.enum(["tags", "json", "belege", "bewertung"]);
export type GesperrteAnweisung = z.infer<typeof gesperrteAnweisungSchema>;
export const anweisungenSchema = z.object({
  abschnitte: z.array(
    z.object({
      schluessel: anweisungSchluesselSchema,
      /** Leer bei "eigene". */
      original: z.string(),
      /** Der eigene Text, `null` ohne. Er bleibt gespeichert, wenn der Schalter aus ist. */
      text: z.string().nullable(),
      aktiv: z.boolean(),
      /** Das Original hat sich geändert, seit die Person ihren Text gespeichert hat. */
      originalGeaendert: z.boolean(),
    }),
  ),
  gesperrt: z.array(z.object({ schluessel: gesperrteAnweisungSchema, original: z.string() })),
});
export type AnweisungenStand = z.infer<typeof anweisungenSchema>;
/** Ohne `text` ändert sich nur der Schalter. Ein leerer Text oder der des Originals löscht den eigenen. */
export const anweisungAendernSchema = z.object({ text: z.string().trim().max(ANWEISUNG_MAX).optional(), aktiv: z.boolean() });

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

/** Ticket 661: "routine": das Routineziel gilt jeden Tag, der Plan steht daneben. "plan": Es zählt nur das Planungsziel. */
export const zielWahlSchema = z.enum(["routine", "plan"]);
export type ZielWahl = z.infer<typeof zielWahlSchema>;

/** Ticket 345: Längengrenze für den Satz zu den Bildern. Ein Satz, kein Absatz. */
export const BILDKRITERIUM_MAX = 300;

/** Ticket 345: eine Beispielseite für den Vorschlag, mit der Seitenzahl wie im Original (Ticket 66). */
export const beispielseiteSchema = z.object({ dokumentId: z.uuid(), seite: z.number().int().min(1) });
export type Beispielseite = z.infer<typeof beispielseiteSchema>;

/** Ticket 345: ein PDF der Person, aus dem sie Beispielseiten wählen kann. Seiten zählen ab `ersteSeite`. */
export const beispieldokumentSchema = z.object({ id: z.uuid(), dateiname: z.string(), ersteSeite: z.number().int(), originalseiten: z.array(z.number().int()).nullish(), seitenzahl: z.number().int() });
export type Beispieldokument = z.infer<typeof beispieldokumentSchema>;

/** Ticket 345: höchstens so viele Beispielseiten, entschieden am 21.12.2026 vom Gründer (Ticket 259). */
export const BEISPIELSEITEN_MAX = 3;

/** Anfrage an POST /api/bildkriterium/vorschlag. */
export const bildkriteriumAnfrageSchema = z.object({ seiten: z.array(beispielseiteSchema).min(1).max(BEISPIELSEITEN_MAX) });
export type BildkriteriumAnfrage = z.infer<typeof bildkriteriumAnfrageSchema>;

/** Antwort von POST /api/bildkriterium/vorschlag: der Satz, gespeichert ist er damit noch nicht. */
export const bildkriteriumVorschlagSchema = z.object({ satz: z.string() });
export type BildkriteriumVorschlag = z.infer<typeof bildkriteriumVorschlagSchema>;

/** Ticket 305: höchstens so viele Websites für "Leitlinien & Behörden". */
export const LEITLINIEN_WEBSITES_MAX = 20;
/** Ticket 205: höchstens vier Einträge je Liste, entschieden am 16.12.2026 vom Gründer. */
export const GUTTUN_MAX = 4;
export const GUTTUN_LAENGE_MAX = 100;
/** Ticket 205: die zwei Listen der Person: was ihr guttut und wie sie einen Lernerfolg feiert. */
export const guttunListeSchema = z.enum(["ressourcen", "feiern"]);
export type GuttunListe = z.infer<typeof guttunListeSchema>;

/**
 * Ticket 305: Hostname einer Website, wie die Person ihn eingibt, auch als Adresse. Gross- und Kleinschreibung, Schema,
 * Port, Pfad und "www." fallen weg. Abgelehnt: ohne Punkt, mit Leerzeichen, als IP-Adresse.
 */
export function websiteNormalisieren(eingabe: string): string | null {
  const roh = eingabe.trim().toLowerCase();
  if (roh === "" || /\s/.test(roh)) return null;
  const host = (roh.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0] ?? "").replace(/:\d+$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || host.length > 253) return null;
  if (/^[\d.]+$/.test(host)) return null;
  if (host.split(".").some((teil) => teil === "" || teil.startsWith("-") || teil.endsWith("-"))) return null;
  return host;
}

const websiteSchema = z.string().max(300).transform((eingabe, ctx) => {
  const host = websiteNormalisieren(eingabe);
  if (host === null) {
    ctx.addIssue({ code: "custom", message: "keine Website" });
    return z.NEVER;
  }
  return host;
});

const guttunEintraegeSchema = z
  .array(z.string().trim().min(1).max(GUTTUN_LAENGE_MAX).transform((e) => e.replace(/\s+/g, " ")))
  .max(GUTTUN_MAX)
  .transform((liste) => [...new Set(liste)]);

export const ichAendernSchema = z.object({
  ressourcen: guttunEintraegeSchema.optional(),
  feiern: guttunEintraegeSchema.optional(),
  hintergrund: freierText.optional(),
  ablenkungsHinweis: z.boolean().optional(),
  pomodoroPause: z.number().int().min(POMODORO_PAUSE_MIN).max(POMODORO_PAUSE_MAX).optional(),
  pausenton: z.boolean().optional(),
  countdown: z.boolean().optional(),
  countdownSekunden: z.number().int().min(COUNTDOWN_SEKUNDEN_MIN).max(COUNTDOWN_SEKUNDEN_MAX).optional(),
  mitschriftAutomatisch: z.boolean().optional(),
  sprache: spracheSchema.optional(),
  zwischenfrage: z.boolean().optional(),
  zwischenfrageSekunden: z.number().int().min(ZWISCHENFRAGE_SEKUNDEN_MIN).max(ZWISCHENFRAGE_SEKUNDEN_MAX).optional(),
  zusammenfassenAb: z.number().int().min(ZUSAMMENFASSEN_AB_MIN).max(ZUSAMMENFASSEN_AB_MAX).optional(),
  karteikartenAlleThemen: z.boolean().optional(),
  zahlenImZusammenhang: z.boolean().optional(),
  xpAnzeigen: z.boolean().optional(),
  streakAnzeigen: z.boolean().optional(),
  kontextGetrennt: z.boolean().optional(),
  nachfrageBeiStille: z.boolean().optional(),
  stricken: z.boolean().optional(),
  turnyBegeistert: z.boolean().optional(),
  turnyErmutigend: z.boolean().optional(),
  turnyEigenerText: z.string().trim().max(TURNY_EIGENER_TEXT_MAX).optional(),
  uebersichtAusgeblendet: z.array(uebersichtKastenSchema).max(UEBERSICHT_KAESTEN.length).optional(),
  leitlinienWebsites: z
    .array(websiteSchema)
    .max(LEITLINIEN_WEBSITES_MAX)
    .transform((liste) => [...new Set(liste)])
    .optional(),
  bildkriterium: z.string().trim().max(BILDKRITERIUM_MAX).optional(),
  mistralOcr: z.boolean().optional(),
  /** Ticket 41: nur auf gesehen, nicht zurück. */
  begruessungGesehen: z.literal(true).optional(),
  verwaltungAnzeigen: z.boolean().optional(),
  lernzeitziel: lernzeitzielSchema.optional(),
  /** Ticket 661 */
  zielWahl: zielWahlSchema.optional(),
  /** Ticket 359: beliebige Uhrzeit, entschieden am 22.12.2026 vom Gründer. */
  tagEndetUm: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  /** Ticket 431: auf eine Dezimalstelle genau, sonst speichert der Server eine Zahl, die die Einstellung nicht zeigt. */
  zeitfaktor: z
    .number()
    .min(ZEITFAKTOR_MIN)
    .max(ZEITFAKTOR_MAX)
    .refine((n) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-9)
    .optional(),
});
export type IchAendern = z.infer<typeof ichAendernSchema>;

/** Anfrage an DELETE /api/konto: das Passwort der Person, erneut eingegeben (Ticket 165). */
export const kontoLoeschenSchema = z.object({ passwort: z.string().min(1).max(128) });
export type KontoLoeschen = z.infer<typeof kontoLoeschenSchema>;

/** Anfrage an POST /api/konto/zuruecksetzen (Ticket 623). `einstellungen`: Auch die Einstellungen gehen, nicht nur die Inhalte. */
export const turnedZuruecksetzenSchema = kontoLoeschenSchema.extend({ einstellungen: z.boolean() });
export type TurnedZuruecksetzen = z.infer<typeof turnedZuruecksetzenSchema>;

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
 * Welchen Leser Jev für eine gemeldete Seite wählt (Ticket 343, 01-architektur.md, "Pipeline zum Einlesen").
 * `mistral`: Mistral OCR für Text, Tabellen und Diagramme mit Beschriftung. `bildmodell`: das günstige Modell.
 * `keines`: Die Seite geht an kein Modell.
 */
export const leserSchema = z.enum(["mistral", "bildmodell", "keines"]);
export type Leser = z.infer<typeof leserSchema>;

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
  // Ticket 201: "Neu schreiben" in der Mitschrift.
  "neu_schreiben",
  "nacherzaehlung",
  "kompaktierung",
  "umschrift",
  "einbetten",
  "suche",
  "websuche",
  "tagesschritte",
  /** Ticket 583: "Ziel genauer machen" in der Planung. */
  "ziel_genauer",
  // Ticket 420: Turny sucht zur Umschreibung unter Exakt-Werte die Zahlen im Material.
  "exakt_werte",
]);
export type ZweckDesAufrufs = z.infer<typeof zweckDesAufrufsSchema>;

/** Antwort von POST /api/umschrift (Ticket 79): das Gesprochene als Text, für das Eingabefeld. */
export const umschriftSchema = z.object({ text: z.string() });
export type Umschrift = z.infer<typeof umschriftSchema>;

/** Ticket 662: worüber das Mikrofon umschreibt. `modell`: das angebundene Sprachmodell. `rechner`: ein Modell auf diesem Computer. */
export const mikrofonWegSchema = z.enum(["deepgram", "modell", "rechner"]);
export type MikrofonWeg = z.infer<typeof mikrofonWegSchema>;

/** Ein Modell der Liste von Handy, wie die Einstellungen es für die gewählte Sprache zeigen. */
const mikrofonModellSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Bytes zum Herunterladen. */
  groesse: z.number(),
  lizenz: z.string(),
  rollen: z.array(z.enum(["best", "fast", "accurate"])),
  /** Note für die Sprache nach dem Datensatz FLEURS, "A" bis "F". null: nicht gemessen. */
  note: z.string().nullable(),
  /** Gemessene Sekunden für 30 Sekunden Sprechen auf einem Laptop von 2020 ohne Grafikkarte. */
  sekunden: z.number().nullable(),
  geladen: z.boolean(),
});
export type MikrofonModell = z.infer<typeof mikrofonModellSchema>;

const mikrofonVorgangSchema = z.object({
  modell: z.string(),
  geladen: z.number(),
  groesse: z.number(),
  /** Warum das Herunterladen scheiterte. null: Es läuft. */
  fehler: z.string().nullable(),
});
export type MikrofonVorgang = z.infer<typeof mikrofonVorgangSchema>;

/** Antwort von /api/mikrofon. `rechner` ist null, wenn Turned nicht lokal läuft. */
export const mikrofonSchema = z.object({
  weg: mikrofonWegSchema,
  /** Das angebundene Modell, wenn es laut Modellkatalog Ton versteht. */
  modell: z.string().nullable(),
  rechner: z
    .object({
      sprache: z.string(),
      sprachen: z.array(z.string()),
      modell: z.string().nullable(),
      modelle: z.array(mikrofonModellSchema),
      vorgang: mikrofonVorgangSchema.nullable(),
    })
    .nullable(),
});
export type MikrofonStand = z.infer<typeof mikrofonSchema>;

export const mikrofonAendernSchema = z.object({
  weg: mikrofonWegSchema.optional(),
  sprache: z.string().min(2).max(10).optional(),
  modell: z.string().min(1).max(100).optional(),
});
export type MikrofonAendern = z.infer<typeof mikrofonAendernSchema>;

/** Wer das Modell betreibt, das antwortet. Spalte `anbieter` in `tokenverbrauch`, Einstellung TURNY_ANBIETER. */
export const anbieterSchema = z.enum(["anthropic", "openai", "mistral", "google", "openrouter"]);
export type Anbieter = z.infer<typeof anbieterSchema>;
/** Woher eine Antwort von Turny kommt: von einem Anbieter oder vom Modellserver unter der eigenen Adresse (Ticket 634). */
export type Modellquelle = Anbieter | "lokal";

/**
 * Wer einen erfassten Aufruf beantwortet hat, Spalte `anbieter` in `tokenverbrauch`: die Anbieter des Gateways und
 * TypeSafe für Jev (Ticket 133), Cohere für Embeddings und Reranker (Ticket 158) und Deepgram für die Umschrift des
 * Mikrofons (Ticket 203), Tavily für die Websuche (Ticket 291), Mistral OCR zum Einlesen (Ticket 344). Keiner ist ein wählbarer Anbieter, darum nicht in `anbieterSchema`.
 */
export const verbrauchAnbieterSchema = z.enum([...anbieterSchema.options, "typesafe", "cohere", "deepgram", "tavily", "mistral-ocr", "lokal"]);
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

/**
 * Ticket 333: wo die Ursache eines Fehlers liegt. `anbieter`: der Anbieter des Sprachmodells. `websuche`: der Suchdienst.
 * `spracherkennung`: Deepgram oder das Modell auf diesem Computer. `netz`: keine Verbindung. `eingabe`: Turned lehnt die Anfrage ab. `turned`: Turned selbst.
 */
export const FEHLERHERKUNFT = ["anbieter", "websuche", "spracherkennung", "netz", "eingabe", "turned"] as const;
export const fehlerherkunftSchema = z.enum(FEHLERHERKUNFT);
export type Fehlerherkunft = z.infer<typeof fehlerherkunftSchema>;

/**
 * Ticket 333, entschieden am 21.12.2026 vom Gründer: der Grund eines Fehlers, für alle Fehler in derselben Form.
 * `wortlaut`: die Meldung der Ursache unverändert, nur Zeichenfolgen wie API-Schlüssel ersetzt durch "…". `quelle`: wer
 * meldet, etwa "OpenRouter". `modell` und `status`: Modell und HTTP-Status beim Anbieter. `id`: kurze ID, unter der der
 * Server den Fehler ins Protokoll schreibt.
 */
export const fehlergrundSchema = z.object({
  herkunft: fehlerherkunftSchema,
  quelle: z.string().optional(),
  modell: z.string().optional(),
  status: z.number().int().optional(),
  wortlaut: z.string(),
  id: z.string(),
});
export type Fehlergrund = z.infer<typeof fehlergrundSchema>;

/**
 * Ticket 602: Was die Person unter "Visualisieren als …" bestimmt. Eine Art nennt den Zweck, die Form wählt Turny.
 * Bei "eigene" nennt die Person die Form selbst.
 */
export const diagrammArtSchema = z.enum(["ueberblick", "ablauf", "begriffe", "ursachen", "vergleich", "zeit", "mengen", "eigene"]);
export type DiagrammArt = z.infer<typeof diagrammArtSchema>;

/** Ticket 556: Die Person wählt eine Art oder überlässt sie Turny ("automatisch"). */
export const diagrammWahlSchema = z.enum(["automatisch", ...diagrammArtSchema.options]);
export type DiagrammWahl = z.infer<typeof diagrammWahlSchema>;

/**
 * Ein Ereignis im SSE-Stream von POST /api/sessions/:id/turny. Der Name des SSE-Ereignisses ist `art`.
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
  /**
   * `kein_schluessel`: Für das Modell ist kein API-Schlüssel eingerichtet (Ticket 70). `bilder_abgelehnt`: Der Anbieter
   * lehnt die Bilder der Nachricht ab, etwa zu viele oder zu grosse (Ticket 278).
   */
  z.object({
    art: z.literal("fehler"),
    code: z.enum(["turny_fehler", "kein_schluessel", "bilder_abgelehnt", "diagramm_unbrauchbar"]),
    /** Ticket 333: Herkunft, Wortlaut und ID wie in `Fehler`. */
    grund: fehlergrundSchema.optional(),
  }),
  z.object({ art: z.literal("pausiert"), bis: z.iso.datetime({ offset: true }) }),
  /** Der Code verwirft, was bisher kam, und Turny beginnt neu. Etwa wenn eine Frage die Prüfung nicht besteht. */
  z.object({ art: z.literal("neu") }),
  /** Der Code zeigt die Grobfrage hinter der Nachricht der Person, ohne Turny zu rufen (Ticket 19). */
  z.object({ art: z.literal("grobfrage"), nachrichtId: z.uuid() }),
  /**
   * Der Code öffnet einen Weg hinter "Turny fragen" mit dem Text vorausgefüllt, ohne Turny zu rufen (Ticket 120). Etwa
   * für eine getippte Nebenfrage oder die Bitte um ein Diagramm (Ticket 121).
   * `zeichnen`: Die Bitte nennt die Art und die Machart ist "nachbearbeitbar". Die Auswahl zeichnet sofort (Ticket 604).
   */
  z.object({ art: z.literal("turny_fragen"), weg: z.enum(["nebenfrage", "diagramm"]), text: z.string(), zeichnen: diagrammWahlSchema.optional() }),
  /**
   * Ticket 303: Die Person bittet im Chat um eine Websuche. Turny sucht nicht selbst, die Oberfläche öffnet das Fenster
   * "Externe Evidenz suchen" mit `text` unter "Was suchst du?".
   */
  z.object({ art: z.literal("websuche"), text: z.string() }),
  /** Die Eingabe ist ein Wunsch zum Plan. Turny ändert ihn ohne Rückfrage, beides steht als Block im Verlauf (Ticket 554). */
  z.object({ art: z.literal("planwunsch") }),
  /** Ticket 557: Turny hat auf die Antwort reagiert und ändert jetzt den Plan, weil derselbe Text auch einen Wunsch dazu enthielt. */
  z.object({ art: z.literal("planwunsch_danach") }),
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

/**
 * Ticket 420: eine Zahl, die Turny aus der Umschreibung unter Exakt-Werte im Material gefunden hat. `wert` ist die Zahl
 * mit Einheit, wie sie im Material steht, `fundstelle` die Seite in `dokument`, etwa "S. 12". Gestrichene Zahlen bleiben
 * in der Liste, damit ein neuer Vorschlag sie nicht wieder bringt. Alle übrigen gelten als Exakt-Werte.
 */
export const exaktVorschlagSchema = z.object({
  wert: z.string(),
  bedeutung: z.string(),
  fundstelle: z.string(),
  dokument: z.string(),
  gestrichen: z.boolean(),
});
export type ExaktVorschlag = z.infer<typeof exaktVorschlagSchema>;

/**
 * Ticket 422: Anfrage an POST /api/exakt-werte/vorschlag aus "Neue Session" ohne Thema. Die Session gibt es noch nicht,
 * darum kommen das gewählte Material, die Umschreibung und die bisherige Liste mit. Die Antwort ist die neue Liste.
 */
export const exaktVorschlagOhneThemaSchema = z.object({
  dokumentIds: z.array(z.uuid()).max(100).default([]),
  umschreibung: z.string().trim().max(2000),
  bisher: z.array(exaktVorschlagSchema).max(200).default([]),
});
export type ExaktVorschlagOhneThema = z.input<typeof exaktVorschlagOhneThemaSchema>;

/** Anfrage an PATCH /api/themen/:id/exakt-werte (Ticket 420): eine vorgeschlagene Zahl streichen oder zurückholen. */
export const exaktStreichenSchema = z.object({ wert: z.string().min(1).max(200), gestrichen: z.boolean() });
export type ExaktStreichen = z.infer<typeof exaktStreichenSchema>;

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
/** Ticket 309, entschieden am 21.12.2026 vom Gründer: Namen von Ordnern und Themen haben höchstens 50 Zeichen. */
export const LEISTENNAME_MAX = 50;
const leistennameSchema = z.string().trim().min(1).max(LEISTENNAME_MAX);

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
  /** Ticket 341: angepasste zur geschätzten Zeit bis alles sitzt. Leer heisst: die Schätzung von Turned gilt. */
  lernzeitFaktor: z.number().nullable(),
  /** Ticket 420: die Zahlen, die Turny zur Umschreibung unter Exakt-Werte vorschlug, mit gestrichenen. */
  exaktVorschlaege: z.array(exaktVorschlagSchema),
  /** Ticket 555: die Fachzeichen, die Turny ausser Formeln einsetzt. Vorschlag von Turned, bis die Person wählt. */
  fachzeichen: z.array(z.enum(THEMA_FACHZEICHEN)).default([]),
  /** Ticket 42: gesetzt, wenn das Thema als Kopie eines E-Learnings entstand. */
  // Lazy: Fokus, Tiefe und Abfrage-Abstand stehen weiter unten in der Datei.
  eLearning: z.lazy(() => themaAusELearningSchema).nullable().default(null),
});
export type Thema = z.infer<typeof themaSchema>;

/** Ein Ordner der Person. `oberordnerId` null: oberste Ebene (Ticket 98). */
export const ordnerSchema = z.object({ id: z.uuid(), name: z.string(), oberordnerId: z.uuid().nullable() });
export type Ordner = z.infer<typeof ordnerSchema>;

/** Ticket 577: ein Ordner innerhalb eines Themas. `oberordnerId` null: direkt im Thema. */
export const themenOrdnerSchema = ordnerSchema.extend({ themaId: z.uuid() });
export type ThemenOrdner = z.infer<typeof themenOrdnerSchema>;

/**
 * Anfrage an POST /api/ordner. Ohne `oberordnerId` auf oberster Ebene. Ticket 577: mit `themaId` in diesem Thema, ein
 * Oberordner gehört dann zum selben Thema.
 */
export const ordnerAnlegenSchema = z.object({
  name: leistennameSchema,
  oberordnerId: z.uuid().nullable().default(null),
  themaId: z.uuid().nullable().default(null),
});
export type OrdnerAnlegen = z.input<typeof ordnerAnlegenSchema>;

/**
 * Anfrage an PATCH /api/ordner/:id: umbenennen, verschieben oder beides. `oberordnerId` null verschiebt auf die oberste
 * Ebene. Ein Ordner kommt nie in sich selbst oder einen seiner Unterordner, sonst 409 `ordner_in_sich_selbst`.
 */
export const ordnerAendernSchema = z.object({ name: leistennameSchema.optional(), oberordnerId: z.uuid().nullable().optional() });
export type OrdnerAendern = z.infer<typeof ordnerAendernSchema>;

/**
 * Anfrage an PUT /api/ordner/reihenfolge: genau alle gewöhnlichen Ordner der Person oder, seit Ticket 577, genau alle
 * Ordner eines Themas, jeder einmal, in der neuen Reihenfolge.
 */
export const ordnerReihenfolgeSchema = z.object({
  ids: z.array(z.uuid()).refine((ids) => new Set(ids).size === ids.length, "Jeder Ordner nur einmal"),
});
export type OrdnerReihenfolge = z.infer<typeof ordnerReihenfolgeSchema>;

/**
 * Ticket 251: Plätze der Einträge im Reiter "Ordner", je ID der Platz unter den Geschwistern gleicher Art. Wer fehlt, hat
 * noch keinen Platz.
 */
export const leisteReihenfolgeSchema = z.record(z.uuid(), z.number().int());
export type LeisteReihenfolge = z.infer<typeof leisteReihenfolgeSchema>;

/** Anfrage an PUT /api/leiste/reihenfolge: die Geschwister einer Art an einem Ort, jedes einmal, in der neuen Reihenfolge. */
export const leisteReihenfolgeSetzenSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(5000).refine((ids) => new Set(ids).size === ids.length, "Jeder Eintrag nur einmal"),
});
export type LeisteReihenfolgeSetzen = z.infer<typeof leisteReihenfolgeSetzenSchema>;

/** Ein Thema in der Seitenleiste: nur, was die Liste zeigt. */
export const themaKurzSchema = themaSchema.pick({ id: true, name: true, ordnerId: true });
export type ThemaKurz = z.infer<typeof themaKurzSchema>;

/**
 * Antwort von GET /api/themen: alle Ordner der Person in ihrer Reihenfolge und alle Themen, älteste zuerst. Die Ordner
 * innerhalb von Themen stehen getrennt, weil nur der Reiter "Ordner" sie zeigt (Ticket 577). Die Aufnahme des
 * Schaufensters kennt sie nicht, darum dürfen sie fehlen.
 */
export const themenUebersichtSchema = z.object({
  ordner: z.array(ordnerSchema),
  themenOrdner: z.array(themenOrdnerSchema).optional(),
  themen: z.array(themaKurzSchema),
});
export type ThemenUebersicht = z.infer<typeof themenUebersichtSchema>;

/** Anfrage an POST /api/themen: Schritte 1 und 2 von "Neues Thema". */
export const themaAnlegenSchema = z.object({
  name: leistennameSchema,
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
  /** Ticket 236: Name und Zweck aus "Neues Thema" lassen sich auf der Themenseite nachträglich ändern. */
  name: leistennameSchema.optional(),
  zweck: zweckSchema.optional(),
  ordnerId: z.uuid().nullable().optional(),
  rahmen: z
    .object({ ...proTextfeld(() => freierText.optional()), materialtreue: materialtreueSchema.nullable().optional() })
    .optional(),
  rahmenAn: z.boolean().optional(),
  /** Ticket 341: null setzt auf die Schätzung von Turned zurück. */
  lernzeitFaktor: z.number().positive().max(1000).nullable().optional(),
  /** Ticket 555: die ganze Wahl der Person. Sie ersetzt den Vorschlag von Turned. */
  fachzeichen: z.array(z.enum(THEMA_FACHZEICHEN)).max(THEMA_FACHZEICHEN.length).optional(),
});
export type ThemaAendern = z.infer<typeof themaAendernSchema>;

/**
 * Art eines Termins, siehe 02-datenmodell.md, "Feste Wertelisten". Ticket 389, entschieden am 22.12.2026 vom Gründer:
 * dazu der persönliche Meilenstein, eine Markierung im Kalender ohne weitere Wirkung.
 */
export const terminArtSchema = z.enum(["pruefung", "abgabe", "lerntermin", "meilenstein", "uebrige"]);
export type TerminArt = z.infer<typeof terminArtSchema>;

/** Uhrzeit als hh:mm, 24 Stunden. */
const uhrzeitSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** Todo-Priorität (GLOSSARY), nicht die Lernziel-Priorität: andere Stufen, eigener Typ. Ticket 389: auch beim Termin. */
export const todoPrioritaetSchema = z.enum(["keine", "niedrig", "normal", "hoch"]);
export type TodoPrioritaet = z.infer<typeof todoPrioritaetSchema>;

/**
 * Ein Termin, wie GET /api/termine ihn liefert. Ticket 389, entschieden am 22.12.2026 vom Gründer: Thema oder keines,
 * Priorität wie beim Todo, Anfang (`datum`, `uhrzeit`) und optional Ende (`endeDatum`, `endeUhrzeit`), je mit Datum
 * als JJJJ-MM-TT und optional Uhrzeit als hh:mm, für alle Arten.
 */
export const terminSchema = z.object({
  id: z.uuid(),
  themaId: z.uuid().nullable(),
  themaName: z.string().nullable(),
  name: z.string(),
  art: terminArtSchema,
  prioritaet: todoPrioritaetSchema,
  datum: z.iso.date(),
  uhrzeit: uhrzeitSchema.nullable(),
  endeDatum: z.iso.date().nullable(),
  endeUhrzeit: uhrzeitSchema.nullable(),
});
export type Termin = z.infer<typeof terminSchema>;

/** Ticket 595, POST /api/termine/:id/erledigt. `planungEndet`: Die Planung des Themas kommt morgen in den Papierkorb. */
export const terminErledigtSchema = z.object({ planungEndet: z.boolean() });
export type TerminErledigt = z.infer<typeof terminErledigtSchema>;

/** Stunden in halben Schritten. */
const halbeStundenSchema = z.number().multipleOf(0.5);

const planungTextSchema = z.string().max(4000);

/** Ticket 583, Planung: die Zielfragen zu einem Thema, freiwillig. Leer heisst nicht beantwortet. Wortlaut im Wörterbuch. */
export const PLANUNG_ZIELFRAGEN = ["zielErkennbar", "zielWichtig", "zielNutzen", "zielProblem"] as const;
/** Ticket 583, Planung: die Fragen zur Umsetzung, freiwillig. */
export const PLANUNG_UMSETZUNGSFRAGEN = ["ausloeser", "naechsterSchritt", "hindernisse", "vorankommen", "pruefer"] as const;
export type PlanungFrage = (typeof PLANUNG_ZIELFRAGEN)[number] | (typeof PLANUNG_UMSETZUNGSFRAGEN)[number];

const planungAntworten = {
  zielErkennbar: planungTextSchema,
  zielWichtig: planungTextSchema,
  zielNutzen: planungTextSchema,
  zielProblem: planungTextSchema,
  hindernisse: planungTextSchema,
  pruefer: planungTextSchema,
  ausloeser: planungTextSchema,
  vorankommen: planungTextSchema,
  naechsterSchritt: planungTextSchema,
} satisfies Record<PlanungFrage, z.ZodString>;

/** Ticket 583: der Teil der Planung zu einem Thema. `stunden` leer: noch nicht geschätzt, dann gibt es keinen Vorschlag. */
/**
 * Ticket 670, entschieden am 29.12.2026 vom Gründer: wie sich die Lernzeit eines Themas über die Tage verteilt.
 * "anfang": zuerst mehr, dann immer weniger.
 */
export const verteilungSchema = z.enum(["anfang", "gleichmaessig"]);
export type Verteilung = z.infer<typeof verteilungSchema>;

export const planungTeilSchema = z.object({
  id: z.uuid(),
  themaId: z.uuid(),
  themaName: z.string(),
  stunden: halbeStundenSchema.min(0.5).max(1000).nullable(),
  verteilung: verteilungSchema,
  ...planungAntworten,
});
export type PlanungTeil = z.infer<typeof planungTeilSchema>;

/** Ticket 583, PATCH /api/planung/themen/:id: nur die geänderten Angaben. */
export const planungTeilAendernSchema = planungTeilSchema.omit({ id: true, themaId: true, themaName: true }).partial().strict();
export type PlanungTeilAendern = z.infer<typeof planungTeilAendernSchema>;

/**
 * Ticket 583: wann die Person Zeit hat. `gesperrt` nennt Stunden der Woche: 0 ist Montag 0 bis 1 Uhr, 167 Sonntag 23 bis
 * 24 Uhr. `ausnahmen` ersetzen an einem Tag die Höchststunden, 0 heisst: an diesem Tag gar nicht.
 */
export const planungZeitSchema = z.object({
  von: z.iso.date().nullable(),
  bis: z.iso.date().nullable(),
  gesperrt: z.array(z.number().int().min(0).max(167)).max(168),
  /** Leer heisst keine Grenze. */
  maxStunden: halbeStundenSchema.min(0.5).max(24).nullable(),
  ausnahmen: z.array(z.object({ datum: z.iso.date(), stunden: halbeStundenSchema.min(0).max(24) })).max(200),
  /** Ob 20 Prozent der Lernzeit als Reserve dazukommen (Ticket 598). */
  reserve: z.boolean(),
});
export type PlanungZeit = z.infer<typeof planungZeitSchema>;

/** Ticket 583, PATCH /api/planung/zeit: nur die geänderten Angaben. */
export const planungZeitAendernSchema = planungZeitSchema.partial().strict();
export type PlanungZeitAendern = z.infer<typeof planungZeitAendernSchema>;

/**
 * Ticket 583, GET /api/planung: der eine Plan der Person. `zeit` leer: noch keine Zeiten gewählt. `lerntermine` sind die
 * künftigen Termine, die der Plan eingetragen hat; ein neuer Vorschlag ersetzt sie. `nachholen` (Ticket 661): nicht
 * gelernte Planzeit je Thema, auf halbe Stunden gerundet, nur am Sonntag.
 */
export const planungSchema = z.object({
  zeit: planungZeitSchema.nullable(),
  teile: z.array(planungTeilSchema),
  lerntermine: z.array(z.uuid()),
  nachholen: z.array(z.object({ themaId: z.uuid(), minuten: z.number().int().positive() })),
});
export type Planung = z.infer<typeof planungSchema>;

/** Ticket 583, POST /api/planung/themen: nimmt ein Thema in den Plan. */
export const planungThemaWaehlenSchema = z.object({ themaId: z.uuid() });

/** Ticket 583: ein vorgeschlagener oder bestätigter Lerntermin, am selben Tag von `uhrzeit` bis `endeUhrzeit`, höchstens 23:59. */
export const planungLernterminSchema = z
  .object({ themaId: z.uuid(), name: nameSchema, datum: z.iso.date(), uhrzeit: uhrzeitSchema, endeUhrzeit: uhrzeitSchema })
  .refine((l) => l.uhrzeit < l.endeUhrzeit, { error: "Ende vor dem Anfang", path: ["endeUhrzeit"] });
export type PlanungLerntermin = z.infer<typeof planungLernterminSchema>;

/**
 * Ticket 583, PUT /api/planung/lerntermine: die Person hat diese Lerntermine bestätigt. `dazu` (Ticket 661, "Neu
 * verteilen"): Sie kommen zu den künftigen dazu, statt sie zu ersetzen. Eine leere Liste heisst dann: nicht nachholen.
 */
export const planungBestaetigenSchema = z.object({ lerntermine: z.array(planungLernterminSchema).max(1000), dazu: z.boolean().default(false) });

/** Ticket 583, POST /api/planung/themen/:id/ziel-genauer. */
export const zielGenauerAnfrageSchema = z.object({ antwort: planungTextSchema.trim().min(1) });

/** Ticket 583: was "Ziel genauer machen" zurückgibt. `rueckfrage` ist leer, wenn das Ziel schon klar genug ist. */
export const zielGenauerSchema = z.object({ rueckfrage: z.string().trim().max(400), vorschlag: z.string().trim().min(1).max(1500) });
export type ZielGenauer = z.infer<typeof zielGenauerSchema>;

/**
 * Ticket 393: ein Termin aus einem externen Kalender, grau und nicht änderbar. `quelle` ist der Name des Kalenders.
 */
export const externerTerminSchema = z.object({
  id: z.uuid(),
  kalenderId: z.uuid(),
  quelle: z.string(),
  name: z.string(),
  datum: z.iso.date(),
  uhrzeit: uhrzeitSchema.nullable(),
  endeDatum: z.iso.date().nullable(),
  endeUhrzeit: uhrzeitSchema.nullable(),
});
export type ExternerTermin = z.infer<typeof externerTerminSchema>;

/** Ticket 393: Antwort von /api/kalender-extern. Der Link fehlt mit Absicht, er ist ein Geheimnis der Person. */
export const externeKalenderSchema = z.object({
  /** `veraltet`: Der letzte Abruf ist gescheitert, die Termine stammen von einem früheren (Ticket 594). */
  kalender: z.array(z.object({ id: z.uuid(), name: z.string(), veraltet: z.boolean() })),
  termine: z.array(externerTerminSchema),
});
export type ExterneKalender = z.infer<typeof externeKalenderSchema>;

/** Ticket 393: Anfrage an POST /api/kalender-extern. Ob der Link gültig ist, prüft der Abruf. */
export const kalenderVerbindenSchema = z.object({ link: z.string().trim().min(1).max(2000) });

/** Ein Tag mit Uhrzeit. Leer heisst ohne Uhrzeit, wie in den Formularen. */
interface Zeitangabe {
  datum: string;
  uhrzeit?: string | null | undefined;
}

/**
 * Ob ein Termin oder Todo vor seinem Anfang endet. Ohne Uhrzeit zählt beim Anfang der Beginn des Tages, beim Ende sein
 * Schluss, wie in der ICS-Datei.
 */
export function endetVorAnfang(anfang: Zeitangabe, ende: Zeitangabe): boolean {
  return `${ende.datum} ${ende.uhrzeit || "24:00"}` < `${anfang.datum} ${anfang.uhrzeit || "00:00"}`;
}

/**
 * Anfrage an POST /api/termine und PATCH /api/termine/:id. Ohne `themaId` hat der Termin kein Thema. Die Endzeit gibt es
 * nur mit Enddatum, das Ende liegt nicht vor dem Anfang. PATCH ersetzt alle Angaben, wie beim Anlegen (Ticket 236).
 */
export const terminAnlegenSchema = z
  .object({
    themaId: z.uuid().nullable().optional(),
    name: nameSchema,
    art: terminArtSchema,
    prioritaet: todoPrioritaetSchema.default("normal"),
    datum: z.iso.date(),
    uhrzeit: uhrzeitSchema.optional(),
    endeDatum: z.iso.date().optional(),
    endeUhrzeit: uhrzeitSchema.optional(),
  })
  .refine((t) => t.endeUhrzeit === undefined || t.endeDatum !== undefined, {
    error: "Endzeit nur mit Enddatum",
    path: ["endeUhrzeit"],
  })
  .refine(
    (t) => t.endeDatum === undefined || !endetVorAnfang(t, { datum: t.endeDatum, uhrzeit: t.endeUhrzeit }),
    { error: "Ende vor dem Anfang", path: ["endeDatum"] },
  );
export type TerminAnlegen = z.input<typeof terminAnlegenSchema>;

/** Anfrage an PATCH /api/termine/:id (Ticket 236), seit Ticket 389 mit Thema. Dieselben Regeln wie beim Anlegen. */
export const terminAendernSchema = terminAnlegenSchema;
export type TerminAendern = TerminAnlegen;

/** Zustand eines Todos (Ticket 108). Ein Klick auf den Ring schaltet zum nächsten, nach "erledigt" wieder "offen". */
export const todoZustandSchema = z.enum(["offen", "in_bearbeitung", "erledigt"]);
export type TodoZustand = z.infer<typeof todoZustandSchema>;

/**
 * Felder eines Todos, die die Person setzt. `faellig` als JJJJ-MM-TT, `uhrzeit` als hh:mm in Ortszeit, nur mit Datum.
 * Ort wie bei einer eigenen Notiz: höchstens Ordner oder Thema, beides leer heisst "Nicht zugeordnet".
 */
const todoFelder = {
  titel: nameSchema,
  todoPrioritaet: todoPrioritaetSchema,
  faellig: z.iso.date().nullable(),
  uhrzeit: uhrzeitSchema.nullable(),
  /** Ticket 461: wann die Person das Todo eingeplant hat, siehe `todoZeitFehler`. Ohne `ende` ein Zeitpunkt oder Tag. */
  anfang: z.iso.date().nullable(),
  anfangUhrzeit: uhrzeitSchema.nullable(),
  ende: z.iso.date().nullable(),
  endeUhrzeit: uhrzeitSchema.nullable(),
  ordnerId: z.uuid().nullable(),
  themaId: z.uuid().nullable(),
};

/** Was an den Zeiten eines Todos nicht geht. Zugleich das Ende des Schlüssels im Wörterbuch, `todo.<fehler>`. */
export type TodoZeitFehler = "ende_vor_anfang" | "eingeplant_nach_faellig";

/**
 * Ticket 461, entschieden am 24.12.2026 vom Gründer: Die eingeplante Zeit (`anfang` bis `ende`) und die Fälligkeit sind
 * zwei getrennte Angaben. Die eingeplante Zeit endet nicht vor ihrem Anfang und liegt nicht nach der Fälligkeit. Ohne
 * Uhrzeit gilt die Fälligkeit bis zum Ende ihres Tages. Eine eingeplante Zeit ohne Uhrzeit zählt nur mit dem Tag.
 */
export function todoZeitFehler(t: {
  anfang?: string | null | undefined;
  anfangUhrzeit?: string | null | undefined;
  ende?: string | null | undefined;
  endeUhrzeit?: string | null | undefined;
  faellig?: string | null | undefined;
  uhrzeit?: string | null | undefined;
}): TodoZeitFehler | null {
  if (!t.anfang) return null;
  const anfang = { datum: t.anfang, uhrzeit: t.anfangUhrzeit };
  const ende = t.ende ? { datum: t.ende, uhrzeit: t.endeUhrzeit } : anfang;
  if (t.ende && endetVorAnfang(anfang, ende)) return "ende_vor_anfang";
  if (!t.faellig) return null;
  const faellig = { datum: t.faellig, uhrzeit: t.uhrzeit };
  return endetVorAnfang(anfang, faellig) || endetVorAnfang(ende, faellig) ? "eingeplant_nach_faellig" : null;
}

/** Anfrage an POST /api/todos. Ohne Angabe: Todo-Priorität normal wie bei TaskNotes, ohne Datum, ohne Ort. */
export const todoAnlegenSchema = z
  .object({
    ...todoFelder,
    todoPrioritaet: todoPrioritaetSchema.default("normal"),
    /** Ticket 359: "Flüchtiges Todo" legt ein Tages-Todo an, ohne Datum und Uhrzeit. */
    nurHeute: z.boolean().default(false),
  })
  .partial({
    todoPrioritaet: true,
    faellig: true,
    uhrzeit: true,
    anfang: true,
    anfangUhrzeit: true,
    ende: true,
    endeUhrzeit: true,
    ordnerId: true,
    themaId: true,
    nurHeute: true,
  })
  .refine((a) => !a.ordnerId || !a.themaId, "Höchstens Ordner oder Thema")
  .refine((a) => !a.nurHeute || (!a.faellig && !a.anfang), { error: "Tages-Todo ohne Datum", path: ["faellig"] })
  .refine((a) => !a.uhrzeit || !!a.faellig, { error: "Uhrzeit nur mit Datum", path: ["uhrzeit"] })
  .refine((a) => todoZeitFehler(a) === null, { error: "Eingeplante Zeit endet vor ihrem Anfang oder liegt nach der Fälligkeit", path: ["anfang"] })
  .refine((a) => !a.ende || !!a.anfang, { error: "Ende nur mit Anfang", path: ["ende"] })
  .refine((a) => !a.endeUhrzeit || !!a.ende, { error: "Endzeit nur mit Ende", path: ["endeUhrzeit"] })
  .refine((a) => !a.anfangUhrzeit || !!a.anfang, { error: "Anfangszeit nur mit Anfang", path: ["anfangUhrzeit"] });
export type TodoAnlegen = z.input<typeof todoAnlegenSchema>;

/**
 * Anfrage an PATCH /api/todos/:id: nur die genannten Felder ändern sich. Wer den Ort nennt, setzt ihn ganz, wie beim
 * Verschieben einer Notiz. `faellig: null` nimmt auch die Uhrzeit weg, `anfang: null` die ganze
 * eingeplante Zeit.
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
  /** Ticket 629: die Seiten im Original, nur bei Lücken. */
  originalseiten: z.array(z.number().int()).nullish(),
  woerter: z.number().int().nonnegative().nullable(),
  status: einlesestatusSchema,
  /** Ticket 303: die Adresse eines Funds aus "Externe Evidenz suchen". Fehlt oder null bei hochgeladenen Dokumenten. */
  webadresse: z.string().nullable().optional(),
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
 * `dokument`: bei mehreren Dokumenten im Thema die Stelle des Dokuments der Fundstelle, ab 0 in der Reihenfolge des
 * Hochladens. Fehlt bei einem Dokument und ohne erkennbares Dokument (Ticket 196).
 * `grundlagen`: Stellen anderer Vorschläge in derselben Liste, ab 0, die dieses Lernziel voraussetzt. Sie stehen immer
 * weiter oben, so bleibt der Plangraph ohne Kreis.
 */
export const lernzielVorschlagSchema = z.object({
  wortlaut: z.string(),
  denkstufe: denkstufeSchema,
  erkennbarAn: z.string(),
  fundstelle: z.string().nullable(),
  dokument: z.number().int().nonnegative().optional(),
  grundlagen: z.array(z.number().int().nonnegative()),
  /** Ticket 298: der Name der Lernzielgruppe, die Turny vorschlägt. */
  gruppe: z.string().optional(),
});
export type LernzielVorschlag = z.infer<typeof lernzielVorschlagSchema>;

/** Antwort von POST /api/themen/:id/lernziele/vorschlag und POST /api/lernziele/vorschlag. */
export const lernzielVorschlagListeSchema = z.array(lernzielVorschlagSchema);

/**
 * Anfrage an POST /api/themen/:id/lernziele/vorschlag. Ticket 561: `entwuerfe` sind die Wortlaute, die im Dialog "Neues
 * Thema" schon stehen und noch nicht gespeichert sind. Turny schlägt sie nicht noch einmal vor.
 */
export const vorschlagImThemaSchema = z.object({ entwuerfe: z.array(z.string().trim().max(300)).max(200).default([]) });
export type VorschlagImThema = z.input<typeof vorschlagImThemaSchema>;

/** Ticket 294: Anfrage an POST /api/lernziele/vorschlag, das Material und der Schwerpunkt einer neuen Session ohne Thema. */
export const vorschlagOhneThemaSchema = z.object({
  dokumentIds: z.array(z.uuid()).max(100).default([]),
  schwerpunkt: z.string().trim().max(300).default(""),
});
export type VorschlagOhneThema = z.input<typeof vorschlagOhneThemaSchema>;

/** Wie eine Person ein Lernziel zuletzt gezeigt hat, siehe 02-datenmodell.md, "Feste Wertelisten". Neu ist es offen. */
export const standSchema = z.enum(["retained", "unaided", "unaided_now", "hinted", "told", "wrong", "open", "selbst"]);
export type Stand = z.infer<typeof standSchema>;

/**
 * Rang des Stands, schwächster zuerst, wie TL.STAND im Mockup. Ticket 84: "Ohne Hilfe sofort" fehlt im Mockup und steht
 * zwischen "mit Hinweis" und "ohne Hilfe später", wie in der XP-Tabelle (03-lernablauf.md, "XP"). Ticket 271: "Gefestigt"
 * fehlt im Mockup und steht über "ohne Hilfe später".
 */
export const STAND_RANG: Record<Stand, number> = { open: 0, wrong: 1, told: 2, hinted: 3, unaided_now: 4, unaided: 5, selbst: 5, retained: 6 };

/**
 * Das Lernziel sitzt: gefestigt, später ohne Hilfe gekonnt oder selbst so gesetzt. Es braucht keine Wiederholung und ist
 * bei einer neuen Session nicht vorausgewählt. Ticket 84: "Ohne Hilfe sofort" sitzt nicht.
 */
export function sitzt(stand: Stand): boolean {
  return stand === "retained" || stand === "unaided" || stand === "selbst";
}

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

/** So viele Lernziele lassen sich auf einmal speichern. */
export const LERNZIELE_MAX = 50;

/**
 * Anfrage an POST /api/themen/:id/lernziele: die gewählten und eigenen Lernziele, angehängt an die bisherigen.
 * `grundlagen` zählt Stellen in derselben Liste ab 0 und zeigt nur nach oben, damit der Plangraph ohne Kreis bleibt.
 */
const neueLernzieleSchema = z
  .array(
    z.object({
      wortlaut: z.string().trim().min(1).max(300),
      denkstufe: denkstufeSchema,
      erkennbarAn: z.string().trim().max(500),
      grundlagen: z.array(z.number().int().nonnegative()).default([]),
      /** Ticket 298: Name der Lernzielgruppe aus Turnys Vorschlag. Gleicher Name heisst gleiche Gruppe. */
      gruppe: z.string().trim().min(1).max(100).optional(),
      /** Ticket 326: Priorität und Aufgabe, in "Neue Session" ohne Thema schon vor dem Start gesetzt. Fehlen sie, gilt der Standard der Tabelle. */
      prioritaet: prioritaetSchema.optional(),
      aufgabe: z.boolean().optional(),
    }),
  )
  .max(LERNZIELE_MAX)
  .refine((liste) => liste.every((l, stelle) => l.grundlagen.every((g) => g < stelle)), {
    error: "Eine Grundlage steht weiter oben",
  });
export const lernzieleSpeichernSchema = z.object({ lernziele: neueLernzieleSchema });
export type LernzieleSpeichern = z.input<typeof lernzieleSpeichernSchema>;

/**
 * Eingabe von PATCH /api/lernziele/:id (Ticket 35): die Priorität aus der Spalte "Wichtig" der Themenseite oder der
 * Haken "Selbst abhaken" daneben. Ticket 85: oder der Schalter "Aufgabe". Ticket 224: oder Wortlaut und "Daran erkennst du
 * es" zusammen, mit denselben Grenzen wie beim Speichern. Ticket 245: dazu die Aufgabe, die die Person seither beim
 * Bearbeiten einstellt. Genau eins davon.
 */
export const lernzielAendernSchema = z.union([
  z.object({ prioritaet: prioritaetSchema }).strict(),
  z.object({ selbst: z.boolean() }).strict(),
  z.object({ aufgabe: z.boolean() }).strict(),
  z
    .object({ wortlaut: z.string().trim().min(1).max(300), erkennbarAn: z.string().trim().max(500), aufgabe: z.boolean().optional() })
    .strict(),
]);
export type LernzielAendern = z.infer<typeof lernzielAendernSchema>;

/**
 * Ticket 218: der gemeinsame Plan der Lernziele eines Themas. `schritte` gibt je Lernziel den Schritt ab 1, `null` heisst
 * Zwischenablage. `pfeile` zeigen von der Grundlage zum Lernziel, das darauf aufbaut. Anfrage an PUT
 * /api/themen/:id/lernzielplan.
 */
/**
 * Ticket 298: eine Lernzielgruppe im Plan des Themas, getrennt vom Platz im Pfad. `lernziele` in der Reihenfolge der
 * Gruppe. Ein Lernziel steht in höchstens einer Gruppe, eines ohne Gruppe ist erlaubt.
 */
export const lernzielgruppeSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(100),
  lernziele: z.array(z.uuid()).max(500),
});
export type Lernzielgruppe = z.infer<typeof lernzielgruppeSchema>;

const gruppenSchema = z
  .array(lernzielgruppeSchema)
  .max(200)
  .refine((g) => new Set(g.map((x) => x.id)).size === g.length, { error: "Gruppe doppelt" })
  .refine((g) => {
    const alle = g.flatMap((x) => x.lernziele);
    return new Set(alle).size === alle.length;
  }, { error: "Lernziel in zwei Gruppen" });

const pfadUndPfeile = {
  schritte: z.record(z.uuid(), z.number().int().min(1).max(1000).nullable()),
  pfeile: z
    .array(z.object({ von: z.uuid(), nach: z.uuid() }).refine((p) => p.von !== p.nach, { error: "Pfeil auf sich selbst" }))
    .max(2500),
};

/** Der aufgelöste Plan des Themas, wie die Person ihn sieht. */
export const lernzielplanSchema = z.object({ ...pfadUndPfeile, gruppen: gruppenSchema });
export type Lernzielplan = z.infer<typeof lernzielplanSchema>;

/** Eingabe von PUT /api/themen/:id/lernzielplan. Fehlen die Gruppen, bleiben sie, wie sie sind. */
export const lernzielplanSetzenSchema = z.object({ ...pfadUndPfeile, gruppen: gruppenSchema.optional() });
export type LernzielplanSetzen = z.infer<typeof lernzielplanSetzenSchema>;

/**
 * Ticket 377: die Pfeile im Plan einer Session ohne Thema und ihre Lernziele. Eingabe von PUT
 * /api/sessions/:id/lernzielplan ist `{ pfeile }`.
 */
export const sessionPfeileSetzenSchema = z.object({ pfeile: pfadUndPfeile.pfeile });
export const sessionPfeileSchema = z.object({ pfeile: pfadUndPfeile.pfeile, ziele: z.array(lernzielSchema) });
export type SessionPfeile = z.infer<typeof sessionPfeileSchema>;

/**
 * Ticket 223: Eingabe von PUT /api/sessions/:id/pfad. `folge`: die Lernziele der offenen Stücke in der neuen Reihenfolge,
 * ab dem laufenden. Fehlt ein bisheriges, kommt es aus der Session heraus; ein Lernziel des Themas ausserhalb kommt hinzu.
 * `gruppen`: Lernziele, die in eine andere Gruppe des Themas wechseln. `stand`: `planStand` der Session, die die Person sah.
 */
export const pfadSetzenSchema = z.object({
  folge: z.array(z.uuid()).min(1).max(500),
  gruppen: z.array(z.object({ lernziel: z.uuid(), gruppe: z.uuid() })).max(500).optional(),
  stand: z.number().int(),
});
export type PfadSetzen = z.infer<typeof pfadSetzenSchema>;

/** Tickets 553 und 593: Eingabe von POST /api/sessions/:id/als-naechstes, das Lernziel, zu dem Turny sofort wechselt. */
export const alsNaechstesSchema = z.object({ lernziel: z.uuid() });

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
  /**
   * Ticket 299: Ein Schritt der Session ist ein Stück des Pfads, aufeinanderfolgende Lernziele derselben Lernzielgruppe.
   * `gruppe` ist die ID der Lernzielgruppe im Plan des Themas. Zwei Stücke derselben Gruppe teilen Namen und Farbe.
   * null: ohne Gruppe des Themas, etwa ohne Thema. Dann ist das Stück eine Gruppe für sich.
   */
  gruppe: z.uuid().nullable(),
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
    /**
     * Ticket 294, ADR 0011: Ohne Thema die Lernziele, die die Person in "Neue Session" schreibt oder aus Turnys Vorschlag
     * wählt. Sie gehören danach der Session. Mit Thema speichert die Oberfläche sie vorher im Thema.
     */
    neueLernziele: neueLernzieleSchema.default([]),
    /**
     * Ticket 422: Ohne Thema die Exakt-Werte aus "Neue Session", die Eingabe der Person und Turnys Vorschläge mit
     * gestrichenen. Sie gehören danach der Session. Mit Thema gelten die des Themas, der Server übergeht diese Felder.
     */
    exaktWerte: freierText.default(""),
    exaktVorschlaege: z.array(exaktVorschlagSchema).max(200).default([]),
  })
  .refine(
    (s) =>
      s.themaId === null
        ? (s.schwerpunkt !== "" || s.neueLernziele.length > 0) && s.lernzielIds.length === 0
        : s.lernzielIds.length > 0 && s.neueLernziele.length === 0,
    { error: "Mit Thema mindestens ein Lernziel, ohne Thema ein Schwerpunkt oder ein neues Lernziel" },
  );
export type SessionStarten = z.input<typeof sessionStartenSchema>;

/**
 * Anfrage an PATCH /api/dokumente/:id: gibt ein Dokument unter "Nicht zugeordnet" einem Thema oder einer offenen Session
 * (Ticket 81). Bei einer Session mit Thema liegt es danach zugleich im Thema.
 */
export const dokumentEinordnenSchema = z.union([
  z.strictObject({ themaId: z.uuid() }),
  z.strictObject({ sessionId: z.uuid() }),
  /** Ticket 98: in diesen Ordner, null unter "Nicht zugeordnet". Für ein Dokument ohne Thema und Session und, seit Ticket 251, für eines im Thema, das keine Session nutzt. */
  z.strictObject({ ordnerId: z.uuid().nullable() }),
]);
export type DokumentEinordnen = z.infer<typeof dokumentEinordnenSchema>;

/**
 * Anfrage an PATCH /api/sessions/:id: ordnet eine Session ohne Thema einem Thema zu (Ticket 68). Ihre Dokumente gehen
 * in dieses Thema über. Eine Session mit Thema zieht nur mit `bestaetigt` in ein anderes: Die Person hat gesehen, was
 * mitgeht (Ticket 221).
 */
/** Anfrage an PATCH /api/sessions/:id. `themaId` null zieht die Session auf die oberste Ebene (Ticket 268). */
/**
 * PATCH /api/sessions/:id: in ein Thema oder ohne Thema auf die oberste Ebene. Ticket 340: `ordnerId` mit `themaId` null
 * legt die Session ohne Thema in diesen Ordner. Ticket 577: mit `themaId` in diesen Ordner des Themas, null direkt ins Thema.
 */
export const sessionZuordnenSchema = z.object({
  themaId: z.uuid().nullable(),
  ordnerId: z.uuid().nullable().default(null),
  bestaetigt: z.boolean().default(false),
});
export type SessionZuordnen = z.input<typeof sessionZuordnenSchema>;

/**
 * Ticket 221, GET /api/sessions/:id/umzug: was mit der Session in ein anderes Thema geht, für die Meldung vor dem
 * Verschieben. `bleiben`: Lernziele, die auch andere Sessions nutzen; das andere Thema bekommt eine Kopie. `pfeile`: Zahl
 * der Pfeile im Plan des alten Themas, die ein wanderndes mit einem bleibenden Lernziel verbinden und wegfallen.
 */
export const sessionUmzugSchema = z.object({
  wandern: z.array(z.object({ kurznummer: z.string(), wortlaut: z.string() })),
  bleiben: z.array(
    z.object({
      kurznummer: z.string(),
      wortlaut: z.string(),
      sessions: z.array(z.object({ name: z.string().nullable(), imPapierkorb: z.boolean() })),
    }),
  ),
  /** Namen der Dokumente, die mitgehen. */
  dokumente: z.array(z.string()),
  pfeile: z.number().int(),
});
export type SessionUmzug = z.infer<typeof sessionUmzugSchema>;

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
  /** Ticket 223: Stand des Plans, für PUT /api/sessions/:id/pfad. Jede Änderung am Plan zählt ihn hoch. */
  planStand: z.number().int(),
  /** Ticket 180: der Schalter "Diese Session" im aufgeklappten Plan. */
  planAn: z.boolean(),
  /**
   * Ticket 408: der Titel des ersten Dokuments der Session (Dateiname ohne Endung) und die Zahl der weiteren Dokumente,
   * leer ohne Dokumente. Für die Frage während der Planerstellung ohne Thema.
   */
  abrufMaterial: z.object({ titel: z.string(), weitere: z.number().int().nonnegative() }).nullable(),
});
export type Session = z.infer<typeof sessionSchema>;

/** Ticket 407, Anfrage an PATCH /api/sessions/:id/name: der Name von Hand, höchstens 50 Zeichen wie bei Ordnern und Themen. */
export const sessionUmbenennenSchema = z.object({ name: leistennameSchema });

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
 * Ticket 366: die Antwort, die die Person während der Planerstellung vorgemerkt hat (03-lernablauf.md, "Abruf während der
 * Planerstellung"). Sie liegt auf dem Server, bis Turny die Frage zum Zusammenhang dazu stellt. Eingabe von
 * PUT /api/sessions/:id/abruf, in GET dieselbe Form oder null.
 */
export const abrufantwortSchema = z.strictObject({
  text: z.string().trim().min(1).max(20_000),
  sicherheit: sicherheitSchema.nullable(),
  skizzeId: z.uuid().nullable(),
  /** Ticket 504: die weiteren Anhänge nach `skizzeId`, eingefügte Bilder und Skizzen. Fehlt bei älteren Antworten. */
  weitereSkizzen: z.array(z.uuid()).default([]),
});
export type Abrufantwort = z.infer<typeof abrufantwortSchema>;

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

/**
 * Ticket 263: woher ein Zitat stammt. `name`: bei einem Dokument der Dateiname, bei einer Notiz ihr Titel. `seite`: nur
 * bei einem Dokument, gezählt wie im Viewer.
 */
export const zitatQuelleSchema = z.object({
  art: z.enum(["turny", "du", "dokument", "notiz", "mitschrift"]),
  name: z.string().trim().max(300).optional(),
  seite: z.number().int().min(1).optional(),
});
export type ZitatQuelle = z.infer<typeof zitatQuelleSchema>;

/** Ticket 263: Text, den die Person angestrichen hat und mit einer Nachricht an Turny schickt (03-lernablauf.md, "Text anstreichen"). */
export const zitatSchema = z.object({ text: z.string().trim().min(1).max(5000), quelle: zitatQuelleSchema });
export type Zitat = z.infer<typeof zitatSchema>;

/** Höchstens so viele Zitate gehen mit einer Nachricht. */
export const ZITATE_HOECHSTENS = 5;
const zitateSchema = z.array(zitatSchema).max(ZITATE_HOECHSTENS);

/**
 * Nachrichten im Nebenkontext (Ticket 554): das Gespräch zum Plan und das Gespräch nach einer Abweichung. Sie stehen als
 * grauer Block im Verlauf, und Turny liest sie beim Lernen nicht.
 */
export const nebenSchema = z.enum(["plan", "abweichung"]);
export type Neben = z.infer<typeof nebenSchema>;

/**
 * Ticket 554: der Stand einer Planänderung von Turny. "fest": Seither änderte sich der Plan oder der Fortschritt darin,
 * "Rückgängig" gibt es dann nicht mehr.
 */
export const planGeaendertSchema = z.enum(["rueckgaengig_moeglich", "zurueckgenommen", "fest"]);
export type PlanGeaendert = z.infer<typeof planGeaendertSchema>;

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
  /** Nur bei der Person (Ticket 278): die weiteren eingefügten Bilder der Nachricht, je unter /api/skizzen/:id. */
  weitereSkizzen: z.array(z.uuid()).optional(),
  /** Nur bei der Person (Ticket 263): die Zitate, die sie mit der Nachricht schickte. */
  zitate: zitateSchema.optional(),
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
  /** Nur bei Turny (Ticket 205): Er fragt, wie die Person feiert. Darunter stehen ihre Einträge als Knöpfe. */
  feiern: z.boolean().optional(),
  /** Nur bei Turny (Ticket 205): Er bietet an, etwas Neues in einer der zwei Listen zu speichern. */
  merken: z.array(z.object({ liste: guttunListeSchema, text: z.string() })).optional(),
  /** Ticket 554: Die Nachricht gehört zum Nebenkontext. Fehlt im Lerngespräch. */
  neben: nebenSchema.optional(),
  /** Nur bei Turny, wenn er damit den Plan änderte (Ticket 554). */
  planGeaendert: planGeaendertSchema.optional(),
});
export type SessionNachricht = z.infer<typeof sessionNachrichtSchema>;

/** Ein Dokument der Session mit seinem Kürzel in den Belegen, etwa D1. */
export const belegDokumentSchema = z.object({
  kurz: z.string(),
  id: z.uuid(),
  dateiname: z.string(),
  art: dokumentartSchema,
  /** Ticket 303: die Adresse eines Funds aus "Externe Evidenz suchen", sonst fehlt sie oder ist leer. */
  webadresse: z.string().nullable().optional(),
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

const sichtbarerBelegSchema = z.object({ dokument: z.string(), seite: z.number().int().nullable(), zeitmarke: z.string().nullable() });

/**
 * Ein Bewertungspunkt, wie die Person ihn sieht. `beleg.dokument` ist das Kürzel wie D1. null: ohne Fundstelle.
 * Ticket 400: `weitereBelege`: die Marken der Fundstelle nach der ersten. Fehlt bei einer Marke.
 */
export const sichtbarerPunktSchema = z.object({
  nr: z.number().int(),
  wortlaut: z.string(),
  urteil: urteilSchema.nullable(),
  beleg: sichtbarerBelegSchema.nullable(),
  weitereBelege: z.array(sichtbarerBelegSchema).optional(),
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
export const weiterleitungSchema = z.enum([
  "antwort",
  "nebenfrage",
  "visualisierung",
  "websuche",
  "frage_unklar",
  "plan",
  "pause",
  "abweichung",
  "sonstiges",
]);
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
 * Ticket 297, das Kreuz an der Grobfrage: `verworfen`: Die Grobfrage ist weg, die Eingabe davor bleibt ohne Bewertung,
 * etwa weil die offene Frage eine Option verlangt. `antwort`: Die Eingabe davor gilt als Antwort auf die offene Frage.
 */
export const abweichungStandSchema = z.enum(["feinfrage", "gespraech", "beendet", "verworfen", "antwort"]);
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
  /** Ticket 263: die Zitate, die mit der Frage kamen, und die, die mit dem Gedanken kamen. */
  zitate: zitateSchema.optional(),
  gedankeZitate: zitateSchema.optional(),
  /** Ticket 264: das Bild, das mit der Frage kam, und das, das mit dem Gedanken kam, je unter /api/skizzen/:id. */
  skizzeId: z.uuid().nullish(),
  gedankeSkizzeId: z.uuid().nullish(),
  /** Ticket 278: die weiteren Bilder zur Frage und zum Gedanken. */
  weitereSkizzen: z.array(z.uuid()).optional(),
  gedankeWeitereSkizzen: z.array(z.uuid()).optional(),
  /** Ticket 222: wann die Person fragte, für die Reihenfolge im Nebenfenster. */
  zeitpunkt: z.iso.datetime({ offset: true }).optional(),
});
export type Nebenfrage = z.infer<typeof nebenfrageSchema>;

/**
 * Ticket 278: die weiteren eingefügten Bilder einer Eingabe nach `skizzeId`, aus POST /api/skizzen. Nur zusammen mit
 * `skizzeId` und jedes höchstens einmal, das prüft der Server. turned setzt keine Obergrenze.
 */
const weitereSkizzenSchema = z.array(z.uuid()).default([]);

/**
 * Ticket 604: wie das Diagramm entsteht. "schnell": Mermaid, "hochwertig": SVG nach dem Skill diagram-design,
 * "nachbearbeitbar": Zeichnung für Excalidraw unter Skizzen, über POST /api/sessions/:id/zeichnung.
 */
export const machartSchema = z.enum(["schnell", "hochwertig", "nachbearbeitbar"]);
export type Machart = z.infer<typeof machartSchema>;
const chatMachartSchema = machartSchema.exclude(["nachbearbeitbar"]);
/** Die Macharten, deren Diagramm im Gespräch steht. */
export type ChatMachart = z.infer<typeof chatMachartSchema>;

/**
 * Anfrage an POST /api/sessions/:id/diagramm. `worueber` leer: der laufende Schritt, bei "ueberblick" die ganze Session.
 * `form`: nur bei "eigene", das gewünschte Diagramm in den Worten der Person.
 */
export const diagrammEingabeSchema = z
  .object({ art: diagrammWahlSchema, worueber: z.string().trim().max(500), form: z.string().trim().max(100).default(""), machart: chatMachartSchema.default("schnell") })
  .refine((e) => (e.art === "eigene") === (e.form !== ""), { error: '"form" gehört zu "eigene" und nur dorthin' });
export type DiagrammEingabe = z.infer<typeof diagrammEingabeSchema>;

/**
 * Ticket 556: Turnys Zeichnung in der Machart "nachbearbeitbar". Turny nennt Formen auf einem Raster und Pfeile zwischen ihnen,
 * Koordinaten rechnet der Browser (zeichnungsplan.ts). So überlappen keine Formen, und Turny braucht wenig Text.
 */
const zeichnungsformSchema = z.object({
  id: z.string().trim().min(1),
  form: z.enum(["kasten", "oval", "raute", "text"]),
  spalte: z.number().int(),
  zeile: z.number().int(),
  text: z.string().trim().min(1),
  farbe: z.enum(["neutral", "blau", "gruen", "gelb", "rot", "violett"]),
});
export type Zeichnungsform = z.infer<typeof zeichnungsformSchema>;

/** So viele Spalten und Zeilen hat das Raster, so viele Zeichen trägt eine Form höchstens. */
export const ZEICHNUNG_SPALTEN = 8;
export const ZEICHNUNG_ZEILEN = 12;
const ZEICHNUNG_TEXT = 200;

export const turnysZeichnungSchema = z
  .object({
    titel: z.string().trim().min(1),
    formen: z.array(zeichnungsformSchema),
    pfeile: z.array(z.object({ von: z.string().trim(), nach: z.string().trim(), text: z.string().trim() })),
  })
  .superRefine(({ titel, formen, pfeile }, c) => {
    const fehler = (message: string) => {
      c.addIssue({ code: "custom", message });
    };
    const ids = new Set(formen.map((f) => f.id));
    if (formen.length < 2) fehler("Die Zeichnung braucht mindestens zwei Formen");
    if (ids.size !== formen.length) fehler("Jede Form braucht eine eigene ID");
    if (new Set(formen.map((f) => `${String(f.spalte)}/${String(f.zeile)}`)).size !== formen.length) fehler("Ein Feld trägt höchstens eine Form");
    if (formen.some((f) => f.spalte < 1 || f.spalte > ZEICHNUNG_SPALTEN || f.zeile < 1 || f.zeile > ZEICHNUNG_ZEILEN)) fehler("Eine Form liegt ausserhalb des Rasters");
    if (pfeile.some((p) => p.von === p.nach || !ids.has(p.von) || !ids.has(p.nach))) fehler("Ein Pfeil verbindet zwei verschiedene Formen der Zeichnung");
    if (pfeile.length > 200) fehler("Zu viele Pfeile");
    if ([titel, ...formen.map((f) => f.text), ...pfeile.map((p) => p.text)].some((text) => text.length > ZEICHNUNG_TEXT)) fehler("Ein Text ist zu lang");
  });
export type TurnysZeichnung = z.infer<typeof turnysZeichnungSchema>;

/** Anfrage an POST /api/sessions/:id/nebenfragen: eine neue Nebenfrage oder der Gedanke auf Turnys Rückfrage. */
export const nebenfrageEingabeSchema = z.object({
  text: z.string().trim().min(1).max(20_000),
  zitate: zitateSchema.default([]),
  /** Ticket 264: das eingefügte Bild, aus POST /api/skizzen. */
  skizzeId: z.uuid().nullable().default(null),
  /** Ticket 278: die weiteren eingefügten Bilder. Nur zusammen mit `skizzeId`, ohne Obergrenze. */
  weitereSkizzen: weitereSkizzenSchema,
  /** Ticket 374: Turny erklärt als Diagramm, in der Karte der Nebenfrage. `text` ist dann die Bitte, ohne Rückfrage. */
  diagramm: diagrammEingabeSchema.optional(),
});
export type NebenfrageEingabe = z.input<typeof nebenfrageEingabeSchema>;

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
 * Antwort von GET /api/weitermachen, Ticket 27: die unterbrochenen Sessions, neueste zuerst. Seit Ticket 482 stehen die
 * Nacherzählungen nach ihrer Fälligkeit in GET /api/wiederholen/sessions.
 */
export const weitermachenSchema = z.array(
  z.object({
    id: z.uuid(),
    themaId: z.uuid().nullable(),
    name: z.string(),
    /** Ticket 241: erledigte und alle Schritte des Plans, für die Kästchen der Karte wie im Mockup. 0 ohne Plan. */
    schritteErledigt: z.number().int().min(0),
    schritte: z.number().int().min(0),
    /** Ticket 482: wonach die Übersicht filtert und ordnet. `zweck` und `pruefungInTagen` wie bei `WiederholSessionEintrag`. */
    tiefe: tiefeSchema,
    zweck: zweckSchema.nullable(),
    pruefungInTagen: z.number().int().nullable(),
    /** Die letzte aktive Lernminute in der Session, sonst ihr Anlegen. */
    zuletztGelernt: z.iso.datetime(),
    angelegtAm: z.iso.datetime(),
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
 * Ticket 394: eine Session in der Liste beim Wiederholen, mit den Werten, nach denen die Gruppen Detailtiefe, Fokus und
 * Lernphase filtern und ordnen. Antwort von GET /api/wiederholen/sessions.
 */
export const wiederholSessionEintragSchema = wiederholSessionSchema.extend({
  /** Tiefe der Session, für die Gruppe Detailtiefe. */
  tiefe: tiefeSchema,
  /** Zweck des Themas, für die Gruppe Fokus. null: Session ohne Thema. */
  zweck: zweckSchema.nullable(),
  /** Tage bis zur nächsten Prüfung des Themas ab heute. null: keine Prüfung angesetzt. */
  pruefungInTagen: z.number().int().nullable(),
  angelegtAm: z.iso.datetime(),
  /** Ticket 482: wann die Person die Session abschloss. */
  abgeschlossenAm: z.iso.datetime(),
  /** Ticket 482: ab wann die Nacherzählung nach FSRS wieder fällig ist. Ohne bewertete Nacherzählung der Abschluss. */
  faellig: z.iso.datetime(),
  /** Zeitpunkt der letzten Nacherzählung mit Text oder Skizze. null: nie nacherzählt. */
  zuletztNacherzaehlt: z.string().nullable(),
});
export type WiederholSessionEintrag = z.infer<typeof wiederholSessionEintragSchema>;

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
 * Ticket 258: ein Treffer der Lernsuche auf der Übersicht. `art` "session" öffnet die Session, "deck" fragt ihre Karten
 * ab. `id` ist in beiden Fällen die Session, `karten` die Zahl ihrer Karten mit geprüftem Lernziel.
 */
export const lerntrefferSchema = z.object({
  art: z.enum(["session", "deck"]),
  id: z.uuid(),
  name: z.string(),
  thema: z.string().nullable(),
  status: sessionStatusSchema,
  karten: z.number().int().min(0),
});
export type Lerntreffer = z.infer<typeof lerntrefferSchema>;

/**
 * Antwort von GET /api/lernsuche: höchstens fünf Treffer, der passendste zuerst. `geordnetVon` "stichwort": Jev fiel aus
 * oder das Kostenlimit ist erreicht, die Reihenfolge stammt von der Stichwortsuche.
 */
export const lernsucheSchema = z.object({ geordnetVon: z.enum(["jev", "stichwort"]), treffer: z.array(lerntrefferSchema).max(5) });
export type Lernsuche = z.infer<typeof lernsucheSchema>;

/**
 * Ticket 241: eine Themenkarte der Übersicht, wie GET /api/themenkarten sie liefert, älteste Themen zuerst. `staende`: wie
 * viele Lernziele des Themas jeden Stand haben, nur Stände mit mindestens einem.
 */
export const themenkarteSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  staende: z.partialRecord(standSchema, z.number().int().min(1)),
  /** Ticket 341: wie `Thema.lernzeitFaktor`. */
  lernzeitFaktor: z.number().nullable(),
  /** Ticket 494: Das Thema entstand als Kopie eines E-Learnings. Fehlt bei eigenen Themen. */
  kopie: z.literal(true).optional(),
});
export type Themenkarte = z.infer<typeof themenkarteSchema>;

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
  /** Ticket 488: Die Frage liegt schon als Karteikarte vor, aus "Als Karteikarte speichern" oder "Nochmal üben". */
  alsKarte: z.boolean(),
});
export type MeinFehler = z.infer<typeof meinFehlerSchema>;

/**
 * Ticket 222: eine beantwortete Zwischenfrage der Session, zum Nachlesen im Nebenfenster. `ergebnis` fehlt, solange
 * die Person sich nicht selbst bewertet hat.
 */
export const zwischenfrageRueckblickSchema = z.object({
  versuchId: z.uuid(),
  frage: z.string(),
  antwort: z.string(),
  ergebnis: ergebnisSchema.nullable(),
  zeitpunkt: z.iso.datetime({ offset: true }),
});
export type ZwischenfrageRueckblick = z.infer<typeof zwischenfrageRueckblickSchema>;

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
  /** Ticket 222: die beantworteten Zwischenfragen der Session, älteste zuerst. */
  zwischenfragen: z.array(zwischenfrageRueckblickSchema).optional(),
  /** Ticket 27: der Abschluss, sobald kein Schritt mehr läuft und die Session abgeschlossen ist. Sonst null. */
  abschluss: abschlussSchema.nullable().optional(),
  /**
   * Ticket 94: Der Plan steht, und noch hat niemand etwas gesagt. Die Oberfläche lässt Turny dann über
   * POST /sessions/:id/zusammenhang die Frage zum Zusammenhang der Schritte stellen. Fehlt sonst.
   */
  zusammenhangFaellig: z.literal(true).optional(),
  /** Ticket 264: Das Modell der Person liest laut Modellkatalog keine Bilder. Chat und Skizze nehmen dann keine an. */
  ohneBilder: z.literal(true).optional(),
});
export type Gespraech = z.infer<typeof gespraechSchema>;

/** Anfrage an POST /api/sessions/:id/turny: die Antwort der Person auf die offene Frage. */
export const schrittEingabeSchema = z.object({
  text: z.string().trim().min(1).max(20_000),
  sicherheit: sicherheitSchema.nullable(),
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
   * Ticket 264: Die Skizze ist ein eingefügtes Bild mit eigenem Text der Person. Dann ordnet der Entscheider die Eingabe
   * ein. Sonst gilt eine Skizze immer als Antwort.
   */
  eingefuegt: z.boolean().default(false),
  /** Ticket 278: die weiteren eingefügten Bilder nach `skizzeId`. Nur zusammen mit `skizzeId`. */
  weitereSkizzen: weitereSkizzenSchema,
  /** Ticket 263: Text, den die Person angestrichen hat und mit der Antwort schickt. */
  zitate: zitateSchema.default([]),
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
  /** Ticket 604: die vorgewählte Machart. Sie zählt nur, wenn `text` um ein Diagramm bittet und dessen Art nennt. */
  machart: machartSchema.default("schnell"),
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
  /** Ticket 661: das Thema der Karte beim Wiederholen. */
  themaId: z.uuid().optional(),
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
  /** Ticket 307: fertige Socken pro Tag, dieselben Tage wie `heatmap`, leer für Tage nach heute. */
  sockenTage: z.array(z.number().int().min(0).nullable()).length(84),
  /** Alle XP der Person (03-lernablauf.md, "XP"). */
  xpGesamt: z.number().int().min(0),
  /** Ticket 227: Socken, die Turny im Pomodoro fertig gestrickt hat (bis Ticket 307 "Strickstücke"). */
  strickstuecke: z.number().int().min(0),
  /** Ticket 385: Socken im Besitz, die gestrickten minus die Drehs am Glücksrad. */
  sockenImBesitz: z.number().int().min(0),
  /** XP pro Tag der letzten 14 Tage, heute zuletzt. Ein Versuch zählt am Tag seiner Antwort. */
  xpTage: z.array(z.number().int().min(0)).length(14),
  /** Das Lernzeitziel der Person. */
  ziel: lernzeitzielSchema,
  /** Aktive Minuten von heute beim Ziel pro Tag, seit Montag beim Ziel pro Woche. */
  zielStand: z.number().int().min(0),
  /** Ticket 661: null, solange Turned noch nicht gefragt hat. */
  zielWahl: zielWahlSchema.nullable(),
  /** Ticket 661: geplante Minuten von heute und was davon im geplanten Thema gelernt ist. null: heute kein Lerntermin. */
  plan: z.object({ geplant: z.number().int().positive(), gelernt: z.number().int().min(0) }).nullable(),
  /** Ticket 661: Am Sonntag lässt sich nicht gelernte Planzeit neu verteilen. */
  nachholen: z.boolean(),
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
    /** Ende der laufenden Woche, Montag 00:00 in der Zeitzone des Servers, als ISO-Zeitpunkt (Ticket 319). */
    bisWoche: z.iso.datetime({ offset: true }),
  }),
  /**
   * Ticket 354: was Turnys Satz in der Ansicht "Streak" aufgreifen kann, null, wenn nichts passt. `letztesThema`: das
   * Thema der letzten Session mit Lernminuten in den letzten 14 Tagen. `pruefung`: die nächste Prüfung in 1 bis 14
   * Tagen. `sicherstesThema`: das Thema mit den meisten sicheren Lernzielen, ab 3. Sicher heisst wie in der Übersicht: "gefestigt", "ohne Hilfe später" oder selbst abgehakt.
   */
  anlaesse: z.object({
    letztesThema: z.string().nullable(),
    pruefung: z.object({ name: z.string(), thema: z.string(), tage: z.number().int().min(1) }).nullable(),
    sicherstesThema: z.object({ thema: z.string(), anzahl: z.number().int().min(1) }).nullable(),
  }),
});
export type Profil = z.infer<typeof profilSchema>;

/**
 * Attrappen: Knöpfe für Funktionen, die es noch nicht gibt (00-ueberblick.md, Abschnitt Attrappen).
 * `suche_bedeutung` war bis Ticket 124 der Reiter "Bedeutung" der Suchleiste im Viewer; seine Klicks bleiben in
 * attrappe_klick stehen.
 * `externe_evidenz` ist der Knopf "Externe Evidenz suchen" am Widerspruch im Material, bis Stufe 2 (Ticket 22).
 */
export const attrappeSchema = z.enum(["externe_evidenz", "woche_schenken"]);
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

/** Ticket 560: Quelltext in CircuiTikZ, den der Server als SVG zeichnet. */
export const schaltplanAnfrageSchema = z.object({ quelltext: z.string().trim().min(1).max(SCHALTPLAN_LAENGE_MAX) });
export const schaltplanSchema = z.object({ svg: z.string() });
export type Schaltplan = z.infer<typeof schaltplanSchema>;

/** Fehlerantwort des Webservers. Der Browser übersetzt `code` mit dem Wörterbuch. */
export const fehlerSchema = z.object({
  code: z.enum([
    "nicht_angemeldet",
    "startpasswort",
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
    "modell_ohne_bilder",
    "zu_viele_seiten",
    "material_wird_eingelesen",
    "kostenlimit_erreicht",
    "kein_audio",
    "kein_schluessel",
    "umschrift_fehler",
    "keine_websuche",
    "websuche_fehler",
    "turny_fehler",
    "versuch_offen",
    "keine_offene_frage",
    "kein_administrator",
    "entwicklung_nicht_erreicht",
    // Ticket 540: Konten in der Verwaltung.
    "konto_gesperrt",
    "eigenes_konto",
    "benutzername_vergeben",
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
    "schon_beigetreten",
    // Ticket 385: Ein Dreh am Glücksrad braucht eine Socke im Besitz.
    "keine_socke",
    /** Ticket 626: Zur Auswahl für die Schachpartie gibt es keine Karteikarte. */
    "keine_karten",
    // Ticket 393: externer Kalender über einen iCal-Link.
    "kalender_link_ungueltig",
    "kalender_link_intern",
    "kalender_nicht_erreichbar",
    "kalender_zu_gross",
    "kein_kalender",
    "zu_viele_kalender",
    // Ticket 484: Vorlagen für die Übersicht.
    "name_vergeben",
    "zu_viele_vorlagen",
    // Ticket 42: E-Learning erstellen und öffnen.
    "rechte_fehlen",
    "e_learning_gesperrt",
    // Ticket 505: Der QR-Code nimmt keine weiteren Fotos vom Handy.
    "zu_viele_fotos",
    "anfrage_zu_gross",
    "zu_viele_versuche",
    // Ticket 508: Der Tunnel für das Handy läuft nicht oder ist noch nicht verbunden.
    "tunnel_nicht_bereit",
    /** Ticket 333: ein Fehler, den keine Route abfängt. */
    "unerwartet",
  ]),
  /** Warum der Server ablehnt, für Meldungen ohne Eintrag im Wörterbuch. Heute bei `ungueltige_wahl`, `schluessel_abgelehnt` und `umschrift_fehler`. */
  meldung: z.string().optional(),
  /** Ticket 333: Herkunft, Wortlaut und ID. Die Mitte von `appErstellen` ergänzt ihn bei jeder Fehlerantwort. */
  grund: fehlergrundSchema.optional(),
});
export type Fehler = z.infer<typeof fehlerSchema>;

/** Ein Modell in der Wahl des Administrators (ADR 0007, Ticket 50). */
export const modellWahlSchema = z.object({ anbieter: z.string().min(1), modell: z.string().min(1) });
export type ModellWahl = z.infer<typeof modellWahlSchema>;

/** Anfrage an PUT /api/admin/modelle: das gute und das günstige Modell für den Modus "Modell von turned". */
export const modelleSpeichernSchema = z.object({ gut: modellWahlSchema, guenstig: modellWahlSchema });
export type ModelleSpeichern = z.infer<typeof modelleSpeichernSchema>;

/** Die Modelle eines Anbieters in einer Auswahlliste, mit Preis in Dollar pro Million Tokens. */
const modellEintragSchema = z.object({ id: z.string(), name: z.string(), eingabe: z.number(), ausgabe: z.number(), bilder: z.boolean() });
const anbieterAuswahlSchema = z.object({
  anbieter: anbieterSchema,
  modelle: z.array(modellEintragSchema),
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

/**
 * Ticket 261: Dienste neben den Sprachmodellen, deren Schlüssel von turned der Administrator auf der Seite "Modelle"
 * einträgt. Cohere für die Suche nach Bedeutung, Jev von TypeSafe als Entscheider, Deepgram für das Mikrofon, Tavily für
 * die Websuche (Ticket 291).
 */
export const dienstVonTurnedSchema = z.enum(["cohere", "typesafe", "deepgram", "tavily"]);
export type DienstVonTurned = z.infer<typeof dienstVonTurnedSchema>;

/** Stand eines Dienstes auf der Seite "Modelle", aufgebaut wie `anbieterschluesselSchema`. */
export const dienststandSchema = z.object({
  dienst: dienstVonTurnedSchema,
  gilt: z.enum(["umgebung", "gespeichert"]).nullable(),
  umgebung: z.object({ endung: z.string() }).nullable(),
  gespeichert: z.object({ endung: z.string(), lesbar: z.boolean() }).nullable(),
});
export type Dienststand = z.infer<typeof dienststandSchema>;

/** Anfrage an PUT /api/admin/schluessel/:anbieter und PUT /api/admin/dienste/:dienst. */
export const schluesselSpeichernSchema = z.object({ schluessel: z.string().trim().min(1).max(1000) });
export type SchluesselSpeichern = z.infer<typeof schluesselSpeichernSchema>;

/**
 * Ticket 279: `offen` zählt die Dokumente ohne Embeddings, 0 ohne geltenden Cohere-Schlüssel. `eingebettet` zählt die
 * im laufenden oder letzten Nachholen eingebetteten.
 */
export const einbettestandSchema = z.object({ offen: z.number().int(), laeuft: z.boolean(), eingebettet: z.number().int() });
export type Einbettestand = z.infer<typeof einbettestandSchema>;

export const modellseiteSchema = z.object({
  wahl: modelleSpeichernSchema,
  auswahl: z.object({ gut: z.array(anbieterAuswahlSchema), guenstig: z.array(anbieterAuswahlSchema) }),
  /**
   * Ticket 288: je Anbieter die Modelle, die als gutes und als günstiges Modell taugen, in der Reihenfolge von
   * `anbieterSchema`. Auch Anbieter ohne Schlüssel stehen hier: Die Seite zeigt ihre Modelle, wählbar sind nur die aus `auswahl`.
   */
  modelle: z.array(z.object({ anbieter: anbieterSchema, gut: z.array(modellEintragSchema), guenstig: z.array(modellEintragSchema) })),
  /** Ticket 70: je Anbieter ein Eintrag, in der Reihenfolge von `anbieterSchema`. */
  schluessel: z.array(anbieterschluesselSchema),
  /** Ticket 261: je Dienst ein Eintrag, in der Reihenfolge von `dienstVonTurnedSchema`. */
  dienste: z.array(dienststandSchema),
  /** Ticket 279: Dokumente ohne Embeddings, die der Administrator an Cohere schicken lassen kann. */
  einbetten: einbettestandSchema,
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
  // Ticket 316, entschieden am 21.12.2026 vom Gründer: mehr Kontext pro Ort.
  /** Turny-Nachricht: Turnys Nachricht davor und die Antwort der Person davor. */
  vorherTurny: z.string().optional(),
  vorherPerson: z.string().optional(),
  /** Turny-Nachricht: die Lernziele des Schritts, je Zeile "L2 Wortlaut". */
  lernziel: z.string().optional(),
  /** Turny-Nachricht und "Lösung scheint falsch": zitierte Belege, je Zeile "Dokument, S. 4". */
  belege: z.string().optional(),
  /** "Lösung scheint falsch": Antwort, Sicherheit und Ergebnis. Die Punkte mit Urteil stehen in `wortlaut`. */
  antwort: z.string().optional(),
  sicherheit: z.string().optional(),
  ergebnis: z.string().optional(),
  /** Feedback: das offene Thema oder die offene Session. */
  thema: z.string().optional(),
  session: z.string().optional(),
  /** Fehlermeldung: Uhrzeit, letzte Aktion, Fassung der App, Browser und Fensterbreite. */
  zeit: z.string().optional(),
  letzteAktion: z.string().optional(),
  appFassung: z.string().optional(),
  browser: z.string().optional(),
  fensterbreite: z.string().optional(),
  /** Ticket 333: Fehlermeldung: Herkunft und Wortlaut der Ursache und die ID im Protokoll des Servers. */
  fehlerherkunft: z.string().optional(),
  fehlerwortlaut: z.string().optional(),
  fehlerId: z.string().optional(),
  /** Ticket 357, entschieden am 22.12.2026 vom Gründer: an allen Orten, aus dem Browser gelesen, ohne Gerätemodell. */
  betriebssystem: z.string().optional(),
  geraet: z.string().optional(),
});
export type Meldekontext = z.infer<typeof meldekontextSchema>;
/** Die Felder des Kontexts in der Reihenfolge der Anzeige, auf der Administrator-Seite und in "Ansehen, was mitgeht". */
export const MELDEKONTEXT_FELDER = ["wortlaut", "vorherTurny", "vorherPerson", "lernziel", "belege", "antwort", "sicherheit", "ergebnis", "schrittArt", "modell", "promptFassung", "thema", "session", "ansicht", "fehlertext", "fehlercode", "fehlerherkunft", "fehlerwortlaut", "fehlerId", "zeit", "letzteAktion", "appFassung", "browser", "fensterbreite", "betriebssystem", "geraet"] as const satisfies (keyof Meldekontext)[];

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
  /** Ticket 316: Feedback in einem Thema oder einer Session. Der Server liest den Namen selbst und speichert die ID nicht. */
  themaId: z.uuid().optional(),
  sessionId: z.uuid().optional(),
  /** Ticket 316: nur bei einer Fehlermeldung, von der Oberfläche erhoben. */
  zeit: z.string().max(40).optional(),
  letzteAktion: z.string().max(300).optional(),
  appFassung: z.string().max(40).optional(),
  browser: z.string().max(300).optional(),
  fensterbreite: z.string().max(20).optional(),
  /** Ticket 333: nur bei einer Fehlermeldung, aus dem Grund des Fehlers. */
  fehlerherkunft: z.string().max(100).optional(),
  fehlerwortlaut: z.string().max(2000).optional(),
  fehlerId: z.string().max(40).optional(),
  /** Ticket 357: an allen Orten, von der Oberfläche erhoben. Geräteart als Wort: Handy, Tablet oder Computer. */
  betriebssystem: z.string().max(40).optional(),
  geraet: z.string().max(40).optional(),
  /** Ticket 357: nur bei einer Fehlermeldung, Anbieter und Modell der gescheiterten Anfrage aus dem Grund des Fehlers. */
  modell: z.string().max(200).optional(),
});
export type MeldungEingabe = z.input<typeof meldungEingabeSchema>;

/**
 * Ticket 663: eine Meldung an die Entwicklung von Turned, genau der Text, den die Person vor dem Senden sah. Fassung und
 * Fehlercode stehen dazu im Betreff der E-Mail.
 */
export const meldungEntwicklungSchema = z.object({
  text: z.string().trim().min(1).max(10_000),
  fassung: z.string().max(40),
  code: z.string().max(100),
});
export type MeldungEntwicklung = z.infer<typeof meldungEntwicklungSchema>;

/** Eine Meldung auf der Administrator-Seite. `tag` als JJJJ-MM-TT. `kontext` null: Das Häkchen war aus. */
export const meldungSchema = z.object({
  id: z.uuid(),
  ort: meldeortSchema,
  kategorien: z.array(meldekategorieSchema),
  freitext: z.string(),
  kontext: meldekontextSchema.nullable(),
  haekchenFassung: z.string(),
  tag: z.string(),
  /** Ticket 357: die angehängte Datei, ohne Namen. null: keine. Die Bytes liefert GET /api/admin/meldungen/:id/anhang. */
  anhang: z.object({ art: z.string(), groesse: z.number().int() }).nullable(),
});
export type Meldung = z.infer<typeof meldungSchema>;
export const meldungenSchema = z.array(meldungSchema);

/** Ticket 316: Antwort von POST /api/meldungen/vorschau, der Kontext, der mitginge. null: Der Bezug fehlt. */
export const meldungVorschauSchema = z.object({ kontext: meldekontextSchema.nullable() });
export type MeldungVorschau = z.infer<typeof meldungVorschauSchema>;
/** Ticket 316: Antwort von GET /api/meldungen/leser, die Benutzernamen aller Administratoren. */
export const meldungLeserSchema = z.object({ administratoren: z.array(z.string()) });
export type MeldungLeser = z.infer<typeof meldungLeserSchema>;

/** Wie Turny die Person erreicht (ADR 0007, 0012 und 0014, Tickets 51, 466, 584 und 634). Spalte `modus` in `tokenverbrauch`. */
export const modusSchema = z.enum(["turned", "eigenerSchluessel", "claudeCode", "chatgpt", "lokal"]);
export type Modus = z.infer<typeof modusSchema>;

/** Ticket 466: die Modelle der Claude Code CLI. Die CLI nimmt zu jedem Kurznamen die neueste Fassung. */
export const claudeCodeModellSchema = z.enum(["opus", "sonnet", "haiku", "fable"]);
export type ClaudeCodeModell = z.infer<typeof claudeCodeModellSchema>;

/**
 * Ticket 618: was die Desktop-App gerade mit Claude Code tut. `geladen` und `groesse` in Bytes. "ruht" nennt, wie der letzte
 * Vorgang endete: "netz", "platz", "signatur" und "pruefsumme" beim Holen, "start", wenn das Programm nicht läuft,
 * "anmeldung" und "zeit" beim Anmelden.
 */
export const claudeCodeVorgangSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("ruht"), ergebnis: z.enum(["fertig", "abgebrochen", "netz", "platz", "signatur", "pruefsumme", "start", "anmeldung", "zeit"]).nullable() }),
  z.object({ art: z.literal("holen"), geladen: z.number(), groesse: z.number().nullable() }),
  z.object({ art: z.literal("pruefen") }),
  /** `fenster` (Ticket 622): "moeglich", wenn Claude Code dafür ein eigenes Fenster öffnen kann, "offen", wenn es das tat. */
  z.object({ art: z.literal("anmelden"), fenster: z.enum(["moeglich", "offen"]).optional() }),
]);
export type ClaudeCodeVorgang = z.infer<typeof claudeCodeVorgangSchema>;
/** Anfrage an POST /api/modellzugang/claude-code/anmelden. `konsole`: mit einem API-Konto statt mit dem Claude-Abo. */
export const claudeCodeAnmeldenSchema = z.object({ konsole: z.boolean() });

/**
 * Ticket 466: die Claude Code CLI auf dem Rechner, auf dem turned läuft. "unklar": gefunden, aber sie nennt keine
 * Version.
 */
const claudeCodeCliSchema = z.object({
  stand: z.enum(["fehlt", "unklar", "zu_alt", "bereit"]),
  version: z.string().nullable(),
  mindestens: z.string(),
  /**
   * Ticket 618: nur in der Desktop-App, sonst null. Dann holt Turned Claude Code auf Klick und startet dessen Anmeldung.
   * `angemeldet`: ob Claude Code angemeldet ist, nicht mit welchem Konto. `mb`: ungefähre Grösse des Downloads.
   */
  desktop: z.object({ angemeldet: z.boolean(), mb: z.number(), vorgang: claudeCodeVorgangSchema }).nullable(),
});
export type ClaudeCodeCli = z.infer<typeof claudeCodeCliSchema>;

/** Anfrage an PUT /api/modellzugang/claude-code: schaltet Claude Code ein oder ändert die Modelle. */
export const claudeCodeSpeichernSchema = z.object({ gut: claudeCodeModellSchema, guenstig: claudeCodeModellSchema });
export type ClaudeCodeSpeichern = z.infer<typeof claudeCodeSpeichernSchema>;

/** Ticket 584: ein Modell aus der Liste, die OpenAI für das ChatGPT-Konto der Person liefert. */
export const chatgptModellSchema = z.object({ id: z.string(), name: z.string() });
export type ChatGptModell = z.infer<typeof chatgptModellSchema>;

/** Ticket 584: was Turned nach der Anmeldung mit kurzen Aufrufen prüft. */
export const chatgptPunktSchema = z.enum(["text", "form", "werkzeuge", "bild"]);
export type ChatGptPunkt = z.infer<typeof chatgptPunktSchema>;

/**
 * Ticket 584: das Ergebnis des Selbsttests für ein Modell und einen Punkt. "nein": OpenAI lehnt es ab, oder die Antwort
 * hält sich nicht daran. "unklar": Der Aufruf scheiterte an etwas anderem, etwa an der Nutzungsgrenze. `meldung`: der
 * Wortlaut von OpenAI ohne Token, damit eine Testperson ihn weitergeben kann.
 */
export const chatgptErgebnisSchema = z.object({
  modell: z.string(),
  punkt: chatgptPunktSchema,
  geht: z.enum(["ja", "nein", "unklar"]),
  meldung: z.string().nullable(),
});
export type ChatGptErgebnis = z.infer<typeof chatgptErgebnisSchema>;

/**
 * Ticket 584: warum die letzte Anmeldung oder Abmeldung nicht ganz gelang. `nicht_eingeloest`: OpenAI gab für den Code kein
 * Token heraus (`invalid_grant`), so auch bei einem Gratiskonto (Ticket 644).
 */
export const chatgptHinweisSchema = z.object({
  art: z.enum(["abgelehnt", "ohne_freigabe", "anderes_konto", "gescheitert", "nicht_eingeloest", "widerruf_offen", "modelle_fehlen"]),
  wortlaut: z.string().nullable(),
});
export type ChatGptHinweis = z.infer<typeof chatgptHinweisSchema>;

/**
 * Ticket 584, ADR 0014: "Sign in with ChatGPT" in den Einstellungen. Token stehen nie darin. `nutzbar` falsch: Turned
 * läuft nicht mehr lokal, die Person kann sich nur noch abmelden. `bekannt`: Turned kennt ein früheres ChatGPT-Konto.
 */
export const chatgptSchema = z.object({
  nutzbar: z.boolean(),
  stand: z.enum(["abgemeldet", "angemeldet", "abgelaufen"]),
  bekannt: z.boolean(),
  email: z.string().nullable(),
  anmeldungOffen: z.boolean(),
  modelle: z.array(chatgptModellSchema),
  test: z.object({ laeuft: z.boolean(), zeitpunkt: z.string().nullable(), ergebnisse: z.array(chatgptErgebnisSchema) }),
  hinweis: chatgptHinweisSchema.nullable(),
});
export type ChatGpt = z.infer<typeof chatgptSchema>;

/** Anfrage an POST /api/modellzugang/chatgpt/anmelden. `neu`: mit einem anderen ChatGPT-Konto als zuletzt. */
export const chatgptAnmeldenSchema = z.object({ neu: z.boolean() });
/** Antwort darauf: die Seite von OpenAI, die der Browser öffnet. */
export const chatgptAdresseSchema = z.object({ adresse: z.url() });

/** Anfrage an PUT /api/modellzugang/chatgpt/modelle. */
export const chatgptModelleSchema = z.object({ gut: z.string().min(1), guenstig: z.string().min(1) });
export type ChatGptModelle = z.infer<typeof chatgptModelleSchema>;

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
  z.object({ modus: z.literal("claudeCode"), gut: claudeCodeModellSchema, guenstig: claudeCodeModellSchema }),
  // Ticket 584: gilt, solange die Person mit ChatGPT angemeldet ist, auch wenn die Anmeldung abgelaufen ist. Leer ohne Modellliste.
  z.object({ modus: z.literal("chatgpt"), gut: z.string().nullable(), guenstig: z.string().nullable() }),
  // Ticket 634: gilt, solange eine eigene Adresse gespeichert ist. `endung` leer: ohne Schlüssel.
  z.object({ modus: z.literal("lokal"), adresse: z.string(), gut: z.string(), guenstig: z.string(), endung: z.string() }),
]);
export type ModellzugangStand = z.infer<typeof modellzugangStandSchema>;

/** Ticket 634: höchste Länge einer Adresse und einer Kennung eines Modells. */
const lokaleAngabe = z.string().trim().min(1).max(500);
const lokalerSchluesselSchema = z.string().trim().max(1000);

/** Anfrage an POST /api/modellzugang/lokal/modelle. Ohne `schluessel` gilt der gespeicherte, wenn er zur selben Adresse gehört. */
export const lokaleModelleSuchenSchema = z.object({ adresse: lokaleAngabe, schluessel: lokalerSchluesselSchema.optional() });
export type LokaleModelleSuchen = z.infer<typeof lokaleModelleSuchenSchema>;
/** Antwort darauf: die geprüfte Adresse und die Modelle, die der Server nennt. */
export const lokaleModelleSchema = z.object({ adresse: z.string(), modelle: z.array(z.string()) });
export type LokaleModelle = z.infer<typeof lokaleModelleSchema>;

/** Anfrage an PUT /api/modellzugang/lokal: prüft beide Modelle und schaltet die eigene Adresse ein. */
export const lokalSpeichernSchema = lokaleModelleSuchenSchema.extend({ gut: lokaleAngabe, guenstig: lokaleAngabe });
export type LokalSpeichern = z.infer<typeof lokalSpeichernSchema>;

/**
 * Ticket 634: die eigene Adresse in den Einstellungen. `nutzbar` falsch: Turned läuft nicht mehr nur auf diesem Rechner,
 * die Person kann sie nur noch ausschalten. `ergebnisse`: der Selbsttest beim Speichern.
 */
export const lokalSchema = z.object({ nutzbar: z.boolean(), ergebnisse: z.array(chatgptErgebnisSchema) });
export type Lokal = z.infer<typeof lokalSchema>;

/** Ticket 332: ein Modell aus der Wahl der Verwaltung. Der Anbieter ist frei, eine gespeicherte Wahl kann einen alten nennen. */
const standardModellSchema = z.object({
  anbieter: z.string(),
  modell: z.string(),
  name: z.string(),
  eingabe: z.number().nullable(),
  ausgabe: z.number().nullable(),
});
export type StandardModell = z.infer<typeof standardModellSchema>;

/** Die Modelle eines Anbieters für den eigenen Schlüssel. Ohne Preis im Katalog sind `eingabe` und `ausgabe` leer. */
const eigeneAuswahlSchema = z.object({
  anbieter: anbieterSchema,
  modelle: z.array(z.object({ id: z.string(), name: z.string(), eingabe: z.number().nullable(), ausgabe: z.number().nullable(), bilder: z.boolean() })),
});

/**
 * Antwort von GET, PUT und DELETE /api/modellzugang (Ticket 51). `verfuegbar` falsch: Auf dem Server fehlt das Geheimnis
 * zum Verschlüsseln, ein eigener Schlüssel lässt sich dann nicht speichern.
 */
export const modellzugangSchema = z.object({
  verfuegbar: z.boolean(),
  stand: modellzugangStandSchema,
  auswahl: z.object({ gut: z.array(eigeneAuswahlSchema), guenstig: z.array(eigeneAuswahlSchema) }),
  /**
   * Ticket 332: die Wahl der Verwaltung, für die Person der Standard. `name` und Preis aus dem Katalog, ohne Eintrag dort
   * die Kennung und kein Preis. `schluessel`: ob turned für den Anbieter des starken Modells einen Schlüssel hat. null:
   * Der Server kennt keine Wahl der Verwaltung.
   */
  standard: z
    .object({
      gut: standardModellSchema,
      guenstig: standardModellSchema,
      schluessel: z.boolean(),
    })
    .nullable(),
  /** Ticket 466: die CLI, für alle ohne die Rolle Administrator null. Dann bieten die Einstellungen Claude Code nicht an. */
  claudeCode: claudeCodeCliSchema.nullable(),
  /** Ticket 584: ChatGPT als Modellzugang. null: Turned läuft nicht lokal, dann bieten die Einstellungen ihn nicht an. */
  chatgpt: chatgptSchema.nullable(),
  /** Ticket 634: eine eigene Adresse. null: wie bei `chatgpt`. */
  lokal: lokalSchema.nullable(),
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
 * (Ticket 202), Deepgram für die Umschrift des Mikrofons (Ticket 203), Tavily für die Websuche (Ticket 291), Mistral OCR
 * zum Einlesen (Ticket 344) und Cohere für die Suche im Material (Ticket 332). Der Wert gleicht `anbieter` in
 * `tokenverbrauch`, ausser bei Mistral ("mistral-ocr").
 */
export const dienstSchema = z.enum(["typesafe", "deepgram", "tavily", "mistral", "cohere"]);
export type Dienst = z.infer<typeof dienstSchema>;

/**
 * Ticket 291: die Suchdienste für die Websuche, in der Reihenfolge, in der der Server sie nimmt. Der erste mit Schlüssel
 * sucht. Ein weiterer Dienst kommt hier, in `dienstSchema`, `dienstVonTurnedSchema` und `verbrauchAnbieterSchema` dazu.
 */
export const suchdienstSchema = z.enum(["tavily"]);
export type Suchdienst = z.infer<typeof suchdienstSchema>;

/** Eine Quelle aus dem Web: Titel, Adresse mit http oder https und ein Auszug des Suchdienstes. */
export const webquelleSchema = z.object({ titel: z.string(), url: z.url(), auszug: z.string() });
export type Webquelle = z.infer<typeof webquelleSchema>;

/**
 * Ticket 303: die Quellenarten unter "Welche Quellen?" im Fenster "Externe Evidenz suchen", wie im Mockup. Der Server
 * schränkt die Suche bei Arten mit eigener Website auf diese ein, die übrigen ergänzen den Suchtext, siehe websuche.ts.
 */
export const quellenartSchema = z.enum(["leitlinien", "peer_review", "fachbuecher", "google_scholar", "pubmed", "cochrane", "statista"]);
export type Quellenart = z.infer<typeof quellenartSchema>;

/**
 * Anfrage an POST /api/websuche (Tickets 291 und 303): was die Person unter "Was suchst du?" schreibt, die gewählten
 * Quellenarten und "Andere Datenbank". Der Server lässt daraus einen Suchtext aus Fachbegriffen schreiben, nur der geht an
 * den Suchdienst.
 */
export const websucheAnfrageSchema = z.object({
  frage: z.string().trim().min(1).max(2000),
  quellen: z.array(quellenartSchema).max(quellenartSchema.options.length).default([]),
  andere: z.string().trim().max(200).default(""),
  sessionId: z.uuid().optional(),
});
export type WebsucheAnfrage = z.input<typeof websucheAnfrageSchema>;

/** Antwort von POST /api/websuche: welcher Dienst mit welchem Suchtext suchte, und die Quellen, die beste zuerst. */
export const websucheSchema = z.object({ dienst: suchdienstSchema, anfrage: z.string(), quellen: z.array(webquelleSchema) });
export type Websuche = z.infer<typeof websucheSchema>;

/**
 * Anfrage an POST /api/websuche/vorschlag (Ticket 303): die Stellen eines Widerspruchs im Material und Turnys Vorschlag.
 * Daraus schreibt das günstige Modell die Frage für "Was suchst du?" und wählt Quellenarten vor.
 */
export const websucheVorschlagAnfrageSchema = z.object({
  stellen: z.array(z.string().trim().min(1).max(2000)).min(1).max(4),
  vorschlag: z.string().trim().max(2000).default(""),
  sessionId: z.uuid().optional(),
});
export type WebsucheVorschlagAnfrage = z.input<typeof websucheVorschlagAnfrageSchema>;

/** Antwort von POST /api/websuche/vorschlag: Frage für "Was suchst du?" und vorgewählte Quellenarten. */
export const websucheVorschlagSchema = z.object({ frage: z.string(), quellen: z.array(quellenartSchema) });
export type WebsucheVorschlag = z.infer<typeof websucheVorschlagSchema>;

/**
 * Body von POST /api/sessions/:id/webfunde (Ticket 303): ein Fund aus "Gefunden im Netz", den die Person mit "Als Quelle
 * hinzufügen" übernimmt. `anfrage` und `dienst`: womit gesucht wurde, sie stehen im Dokument.
 */
export const webfundSchema = webquelleSchema.extend({
  titel: z.string().trim().min(1).max(300),
  auszug: z.string().max(2000),
  anfrage: z.string().max(300),
  dienst: suchdienstSchema,
});
export type Webfund = z.infer<typeof webfundSchema>;

/**
 * Antwort von GET /api/dienstschluessel und von PUT und DELETE /api/dienstschluessel/<dienst> (Tickets 202 und 203). Pro
 * Dienst die letzten vier Zeichen des gespeicherten Schlüssels oder null ohne Schlüssel. `endung` ist leer, wenn der
 * Server den Schlüssel nicht entschlüsseln kann. `verfuegbar` pro Dienst, falsch: Auf dem Server fehlt
 * SCHLUESSEL_GEHEIMNIS, bei Jev auch der Jev-Schlüssel von turned (Umgebung oder Seite "Modelle", Ticket 261).
 */
export const dienstschluesselSchema = z.object({
  verfuegbar: z.object({ typesafe: z.boolean(), deepgram: z.boolean(), tavily: z.boolean(), mistral: z.boolean(), cohere: z.boolean() }),
  /**
   * Ticket 284: pro Dienst, ob turned einen Schlüssel hat, die Vorgabe des Administrators. Nur Ja oder Nein, nie der
   * Schlüssel oder seine Endung. Ohne eigenen Schlüssel der Person gilt die Vorgabe.
   */
  vorgabe: z.object({ typesafe: z.boolean(), deepgram: z.boolean(), tavily: z.boolean(), mistral: z.boolean(), cohere: z.boolean() }),
  /** Ticket 683: `modell` ist ein Entscheidungsmodell bei OpenRouter, dann gehört der Schlüssel dorthin. null: Jev bei TypeSafe. */
  typesafe: z.object({ endung: z.string(), modell: z.string().nullable() }).nullable(),
  deepgram: z.object({ endung: z.string() }).nullable(),
  tavily: z.object({ endung: z.string() }).nullable(),
  mistral: z.object({ endung: z.string() }).nullable(),
  cohere: z.object({ endung: z.string() }).nullable(),
});
export type DienstschluesselStand = z.infer<typeof dienstschluesselSchema>;

/**
 * Anfrage an PUT /api/dienstschluessel/<dienst>. `modell` nur beim Entscheider (Ticket 683): ein Entscheidungsmodell bei
 * OpenRouter. Mit `modell` darf `schluessel` fehlen, wenn schon einer von OpenRouter gespeichert ist, dann wechselt nur das Modell.
 */
export const dienstschluesselSpeichernSchema = z
  .object({ schluessel: z.string().trim().min(1).max(1000).optional(), modell: z.string().trim().min(1).max(200).nullable().default(null) })
  .refine((e) => e.schluessel !== undefined || e.modell !== null, { error: "Ohne Modell braucht es einen Schlüssel" });
export type DienstschluesselSpeichern = z.input<typeof dienstschluesselSpeichernSchema>;

/** Ein Entscheidungsmodell bei OpenRouter (Ticket 683). `eingabeDollar`: Preis pro Million Tokens Eingabe. `bilder`: Es liest Bilder. */
export const entscheidermodellSchema = z.object({ id: z.string(), name: z.string(), eingabeDollar: z.number(), gratis: z.boolean(), bilder: z.boolean() });
export type Entscheidermodell = z.infer<typeof entscheidermodellSchema>;
/** Antwort von GET /api/entscheidermodelle, Gratismodelle zuerst. */
export const entscheidermodelleSchema = z.object({ modelle: z.array(entscheidermodellSchema) });
export type Entscheidermodelle = z.infer<typeof entscheidermodelleSchema>;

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
const linkPdfSchema = z.object({ id: z.uuid(), dateiname: z.string(), ersteSeite: z.number().int(), originalseiten: z.array(z.number().int()).nullish(), seitenzahl: z.number().int() });
const linkMarkierungSchema = z.object({ id: z.uuid(), dokumentId: z.uuid(), seite: z.number().int(), text: z.string() });
export const linkZieleSchema = z.object({
  /** Ticket 292, ADR 0011: Ein Lernziel einer Session ohne Thema trägt `sessionId` statt `themaId` und `thema`. */
  lernziele: z.array(
    z.object({
      id: z.uuid(),
      themaId: z.uuid().nullable(),
      thema: z.string().nullable(),
      sessionId: z.uuid().nullable(),
      nr: z.number().int(),
      wortlaut: z.string(),
    }),
  ),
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
  /** Ticket 657: wie in "Neue Session". Ohne `regler` prüft jede Karte ihr Lernziel auf dessen Denkstufe. */
  schwerpunkt: z.string().trim().max(300).default(""),
  tiefe: tiefeSchema.default("standard"),
  regler: reglerSchema.optional(),
});
export type KartenErstellen = z.input<typeof kartenErstellenSchema>;

/**
 * Ticket 490: Anfrage an POST /api/themen/:id/karten/eigene. Die Person schreibt die Karte selbst und wählt ein Lernziel
 * des Themas oder trägt mit `neu` den Wortlaut eines neuen ein.
 */
export const eigeneKarteSchema = z.object({
  frage: z.string().trim().min(1).max(1000),
  antwort: z.string().trim().min(1).max(2000),
  lernziel: z.union([z.object({ id: z.uuid() }).strict(), z.object({ neu: z.string().trim().min(1).max(300) }).strict()]),
});
export type EigeneKarte = z.input<typeof eigeneKarteSchema>;

/**
 * Ticket 673: Anfrage an POST /api/themen/:id/karten/anki. `text`: der Inhalt der Datei. `name`: das Lernziel der Karten,
 * ohne Angabe der Stapel aus der Datei, sonst `dateiname`. Ohne `uebernehmen` sagt der Server nur, was käme.
 */
export const ankiImportSchema = z.object({
  text: z.string(),
  dateiname: z.string().trim().min(1).max(300),
  name: z.string().trim().min(1).max(300).optional(),
  uebernehmen: z.boolean().default(false),
});
export type AnkiImport = z.input<typeof ankiImportSchema>;

/** Antwort darauf. `anzahl`: neue Karten. Die übrigen Zahlen zählen, was wegfällt oder ohne Bild, Ton und Zusatz kommt. */
export const ankiImportAntwortSchema = z.object({
  name: z.string(),
  anzahl: z.number(),
  doppelt: z.number(),
  ohneText: z.number(),
  zuLang: z.number(),
  mitMedien: z.number(),
  weitereFelder: z.number(),
  beispiele: z.array(z.object({ frage: z.string(), antwort: z.string() })),
  karten: karteikarteListeSchema,
});
export type AnkiImportAntwort = z.infer<typeof ankiImportAntwortSchema>;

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

/**
 * Die Auswahl beim Wiederholen, neu gefasst mit Ticket 482 (entschieden am 25.12.2026 vom Gründer): ein Filter für
 * Sessions, Nacherzählungen und Karten. Regeln in 03-lernablauf.md, "Ein Filter für Karten und Sessions", und in
 * wiederhol-filter.ts.
 */
/** Welche Karten ein Durchgang nimmt. null: nicht eingeschränkt. `markiert`: nur mit "?" markierte Karten, ohne Grenze. */
export interface WiederholWahl {
  tiefe: WiederholTiefe | null;
  fokus: WiederholFokus | null;
  folge: WiederholFolge;
  markiert: boolean;
}

/** Eine Karte in der Auswahl. Sie nennt Thema und Kurznummer, aber nicht das geprüfte Lernziel (03-lernablauf.md). */
export const wiederholKarteSchema = z.object({
  id: z.uuid(),
  /** Ticket 142: für die Spalte "Wichtig", die die Priorität dieses Lernziels ändert. Die Auswahl zeigt es nicht an. */
  lernzielId: z.uuid(),
  /** Ticket 292, ADR 0011: leer bei einer Karte zu einem Lernziel einer Session ohne Thema. Die Oberfläche zeigt "Ohne Thema". */
  themaId: z.uuid().nullable(),
  thema: z.string().nullable(),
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

const kartensessionSchema = z.object({ id: z.uuid(), name: z.string() });

/** Ticket 498: eine Karte in der grossen Ansicht, mit allem, wonach sie filtert und ordnet. Antwort von GET /api/wiederholen/karten. */
export const listenkarteSchema = wiederholKarteSchema.extend({
  /** Die Session, in der die Karte entstand. null: keine, oder sie liegt im Papierkorb. */
  session: kartensessionSchema.nullable(),
  /** Zweck des Themas. null: Karte ohne Thema. */
  zweck: zweckSchema.nullable(),
  /** Tage bis zur nächsten Prüfung des Themas ab heute. null: keine Prüfung angesetzt. */
  pruefungInTagen: z.number().int().nullable(),
  /** Die letzte Wiederholung. null: nie wiederholt. */
  zuletzt: z.iso.datetime().nullable(),
  erstelltAm: z.iso.datetime(),
});
export type Listenkarte = z.infer<typeof listenkarteSchema>;

/**
 * Antwort von GET /api/wiederholen?folge=…[&tiefe=…][&fokus=…][&zeit=…][&markiert=1][&faellig=1][&themen=<id>,ohne]
 * [&sets=<id>,<id>]. Eine Gruppe, die fehlt, schränkt nicht ein. Mit `themen` (Ticket 482) nur Karten dieser Stapel,
 * siehe `stapelVon`. Mit `sets` (Ticket 142) nur die Karten dieser Sessions, Set für Set in der
 * angegebenen Reihenfolge, ohne Grenze der Uhr. `karten`: die Karten in ihrer Sortierung, höchstens `grenze`. `gesamt`:
 * so viele passen ohne Grenze. `durchgang`: dieselben Karten als IDs in der Reihenfolge des Abfragens,
 * aufeinanderfolgende aus verschiedenen Themen. Mit `faellig=1` nur fällige Karten.
 */
export const wiederholenAuswahlSchema = z.object({
  karten: z.array(wiederholKarteSchema),
  gesamt: z.number().int(),
  grenze: z.number().int().nullable(),
  durchgang: z.array(z.uuid()),
  /**
   * Ticket 142: die Sets, also jede Session mit Karten in dieser Ansicht, neueste zuerst.
   * `anzahl`: so viele Karten fragt das angekreuzte Set ab. Karten ohne Session gehören zu keinem Set.
   */
  sets: z.array(z.object({ id: z.uuid(), name: z.string(), thema: z.string().nullable(), anzahl: z.number().int() })),
});
export type WiederholenAuswahl = z.infer<typeof wiederholenAuswahlSchema>;

/**
 * Ticket 482: die fälligen Karten eines Themas für seine Zeile auf der Übersicht. Antwort von GET
 * /api/wiederholen/themen. `zuletzt`: wann zuletzt irgendeine Karte des Themas drankam, null: nie. `stapel`: die fälligen
 * Karten nach dem, wonach der Filter sie unterscheidet, leer, wenn keine fällig ist.
 */
export const kartenthemaSchema = z.object({
  /** null: Karten ohne Thema. */
  themaId: z.uuid().nullable(),
  thema: z.string().nullable(),
  /** Ticket 498: Karten ohne Thema stehen je Session in einer eigenen Zeile. null: mit Thema oder ohne Session. */
  session: kartensessionSchema.nullable(),
  zweck: zweckSchema.nullable(),
  pruefungInTagen: z.number().int().nullable(),
  zuletzt: z.iso.datetime().nullable(),
  stapel: z.array(
    z.object({
      prioritaet: prioritaetSchema,
      /** Das Lernziel wurde schon einmal beantwortet. */
      geprueft: z.boolean(),
      anzahl: z.number().int().min(1),
      /** Die Fälligkeit der am längsten fälligen Karte darin. */
      faelligSeit: z.iso.datetime(),
      /** Ticket 491: wann die neuste Karte darin entstand. */
      erstelltAm: z.iso.datetime(),
    }),
  ),
});
export type Kartenthema = z.infer<typeof kartenthemaSchema>;

/**
 * Ein Diagramm unter Inhalte, Diagramme (Ticket 152) mit Titel. `mermaid` hält den Quelltext: Mermaid oder, von Turny
 * gezeichnet, ein SVG (Ticket 602). `herkunft`: die Antwort von Turny, aus
 * der es über "Speichern" entstand (Ticket 104), mit ihrer Session. null bei "Eigenes Diagramm".
 */
export const diagrammSchema = z.object({
  id: z.uuid(),
  titel: z.string(),
  mermaid: z.string(),
  herkunft: z.object({ sessionId: z.uuid(), session: z.string(), nachrichtId: z.uuid() }).nullable(),
});
export type Diagramm = z.infer<typeof diagrammSchema>;

/** PATCH /api/diagramme/:id: Titel, Mermaid-Code oder beides. */
export const diagrammAendernSchema = z
  .object({ titel: z.string().max(200), mermaid: z.string().max(20_000).refine((m) => !istSvgDiagramm(m)) })
  .partial()
  .refine((d) => d.titel !== undefined || d.mermaid !== undefined);

/** Eine Skizze in Listen: Inhalte, Skizzen und die Auswahl im Menü "/" einer Notiz (Ticket 102). */
export const skizzeKurzSchema = skizzeSchema.pick({ id: true, titel: true });
export type SkizzeKurz = z.infer<typeof skizzeKurzSchema>;

/**
 * Eine Skizze unter Skizzen, wie GET /api/skizzen sie liefert. Ticket 105: `ort` ist bei der Skizze einer Seite der Ort
 * ihres Dokuments, in einem Thema dazu der Ordner der Skizze (Ticket 577). Alle drei leer heisst "Nicht zugeordnet". null bei jeder anderen Skizze, sie steht nur unter Skizzen.
 */
export const skizzeImBaumSchema = skizzeKurzSchema.extend({
  ort: z.object({ themaId: z.uuid().nullable(), ordnerId: z.uuid().nullable(), sessionId: z.uuid().nullable() }).nullable(),
});
export type SkizzeImBaum = z.infer<typeof skizzeImBaumSchema>;

/** Ticket 577: PATCH /api/skizzen/:id/ordner, der Ordner im Thema der Skizze. null: direkt im Thema. */
export const skizzeEinordnenSchema = z.object({ ordnerId: z.uuid().nullable() });

/** Ticket 582: Rückblick auf einen Tag oder eine Woche (GLOSSARY, "Tagebucheintrag"). */
export const tagebuchArtSchema = z.enum(["tag", "woche"]);
export type TagebuchArt = z.infer<typeof tagebuchArtSchema>;

/** Ticket 582: die fünf Stufen zu "Wie ist das Lernen heute gegangen?", von 1 "Gar nicht gut" bis 5 "Sehr gut". */
export const TAGEBUCH_STUFEN = [1, 2, 3, 4, 5] as const;
const tagebuchStufeSchema = z.literal(TAGEBUCH_STUFEN);
export type TagebuchStufe = z.infer<typeof tagebuchStufeSchema>;

const tagebuchTextSchema = z.string().max(4000);

/**
 * Ticket 582: die Antworten eines Tagebucheintrags, leer heisst nicht beantwortet. Die Fragen stehen im Wörterbuch unter
 * `tagebuch.frage.*`. `stufe`, `satz` und `prioritaeten` gehören zum Tag, die übrigen zur Woche. `vorhaben` sind die
 * Prioritäten der nächsten Woche, sie stehen dort über der Frage nach den Prioritäten.
 */
export const tagebuchAntwortenSchema = z.strictObject({
  stufe: tagebuchStufeSchema.nullable(),
  satz: z.string().max(500),
  prioritaeten: tagebuchTextSchema,
  fokus: tagebuchTextSchema,
  gelungen: tagebuchTextSchema,
  hindernis: tagebuchTextSchema,
  vorhaben: tagebuchTextSchema,
});
export type TagebuchAntworten = z.infer<typeof tagebuchAntwortenSchema>;

/** Ticket 582, PATCH /api/tagebuch/:art/:datum: nur die geänderten Antworten. Bleibt keine übrig, gibt es den Eintrag nicht. */
export const tagebuchAendernSchema = tagebuchAntwortenSchema.partial();
export type TagebuchAendern = z.infer<typeof tagebuchAendernSchema>;

/**
 * Ticket 582, GET /api/tagebuch/:art/:datum: der Eintrag und der Überblick, den der Code rechnet. `datum` ist bei einer
 * Woche ihr Montag. `prioritaeten`: was die Person sich im letzten Wochenrückblick davor vorgenommen hat, leer ohne.
 * `themen` und `tage` gibt es nur bei der Woche: Minuten je Thema, `name` null ohne Thema, und die Stufen ihrer Tage.
 */
export const tagebuchBlattSchema = z.object({
  eintrag: tagebuchAntwortenSchema.extend({ id: z.uuid() }).nullable(),
  prioritaeten: z.string(),
  ueberblick: z.object({
    minuten: z.number().int().min(0),
    sessions: z.number().int().min(0),
    karten: z.number().int().min(0),
    gefestigt: z.number().int().min(0),
  }),
  themen: z.array(z.object({ name: z.string().nullable(), minuten: z.number().int().min(1) })),
  tage: z.array(z.object({ datum: z.iso.date(), stufe: tagebuchStufeSchema.nullable() })),
});
export type TagebuchBlatt = z.infer<typeof tagebuchBlattSchema>;

/**
 * Ticket 36: die Arten unter Inhalte mit eigener Seite und Suche im Browser. Ticket 152: dazu die Diagramme. Ticket 157:
 * dazu Quellen und Sessions. Ticket 108: dazu die Todos. Ticket 582: dazu das Tagebuch.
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
  "tagebuch",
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
  /** Ticket 340: nur bei Sessions, ihr Ordner. Bei einer Session mit Thema ein Ordner des Themas (Ticket 577). */
  ordnerId: z.uuid().nullable().optional(),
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
   * Für die Karte unter Inhalte, Diagramme wie im Mockup. `quelltext` ist Mermaid oder SVG. `herkunft`: "eigen" über "Eigenes
   * Diagramm", "chat" aus einer Antwort von Turny, "mitschrift" ein Diagramm in einer Mitschrift. `gespeichert`: liegt
   * unter Diagramme, die `id` ist dann die des Diagramms. `inMitschrift`: Der Code steht in der Mitschrift der Session.
   * `nachrichtId`: die Antwort eines ungespeicherten Diagramms aus dem Chat, für "Speichern".
   */
  diagramm: z
    .object({
      quelltext: z.string(),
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
      /** Ticket 461: die eingeplante Zeit, getrennt von der Fälligkeit. */
      anfang: z.iso.date().nullable(),
      anfangUhrzeit: uhrzeitSchema.nullable(),
      ende: z.iso.date().nullable(),
      endeUhrzeit: uhrzeitSchema.nullable(),
      ordnerId: z.uuid().nullable(),
      /** Ticket 359: nur bei Tages-Todos, mit der Zahl der Zurückholungen. */
      tagesTodo: z.object({ zurueckholungen: z.number().int() }).optional(),
    })
    .optional(),
  /** Ticket 582, Seite Tagebuch, Kalender und Heatmap. `titel` ist leer, den Tag oder die Woche nennt die Oberfläche. */
  tagebuch: z
    .object({ art: tagebuchArtSchema, datum: z.iso.date(), stufe: tagebuchStufeSchema.nullable(), satz: z.string() })
    .optional(),
});
export type InhaltEintrag = z.infer<typeof inhaltEintragSchema>;

/**
 * Ticket 359, GET /api/tages-todos: die Tages-Todos von heute, auch erledigte, und die grauen von früheren Tagen, die die
 * Person zurückholen kann. Älteste zuerst.
 */
export const tagesTodosSchema = z.object({ heute: z.array(inhaltEintragSchema), grau: z.array(inhaltEintragSchema) });
export type TagesTodos = z.infer<typeof tagesTodosSchema>;

/** Ticket 359, POST /api/tages-todos/zurueckholen: eines oder "Alle zurückholen". */
export const zurueckholenSchema = z.object({ ids: z.array(z.uuid()).min(1).max(500) });

/** Ein Schritt beim Aufteilen eines Tages-Todos (Ticket 360): ein Titel wie bei jedem Todo. */
const tagesSchrittSchema = nameSchema;

/** Ticket 360, POST /api/tages-todos/:id/aufteilen: mindestens zwei kleinere Tages-Todos. */
export const aufteilenSchema = z.object({ schritte: z.array(tagesSchrittSchema).min(2).max(10) });

/** Ticket 360, POST /api/tages-todos/:id/schritte-vorschlagen: der Vorschlag von Turny, den die Person ändern kann. */
export const schritteVorschlagSchema = z.object({ schritte: z.array(tagesSchrittSchema).min(2).max(4) });
export type SchritteVorschlag = z.infer<typeof schritteVorschlagSchema>;

/** Die drei Abschnitte der Mitschrift in ihrer Reihenfolge (03-lernablauf.md, "Mitschrift", Ticket 28). */
export const mitschriftAbschnittSchema = z.enum(["faehigkeiten", "konzepte", "fakten"]);
export type MitschriftAbschnitt = z.infer<typeof mitschriftAbschnittSchema>;

/**
 * Ein Eintrag der Mitschrift, wie Turny ihn als Block mit Marke liest, Inhalt als Markdown. Seit Ticket 204 steht die
 * Mitschrift in einer Notiz, ein Eintrag umfasst dort die Blöcke `blockIds`, `id` ist die ID des ersten. `angehaengt`:
 * kam nach dem Sperren dazu.
 */
export const mitschriftBlockSchema = z.object({
  id: z.string(),
  blockIds: z.array(z.string()),
  abschnitt: mitschriftAbschnittSchema,
  inhalt: z.string(),
  angehaengt: z.boolean(),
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
  /** Ticket 263: Der Zurück-Knopf hat etwas zurückzunehmen, nämlich die jüngste Änderung, vom System oder von Hand. */
  zurueckMoeglich: z.boolean(),
  /** Ticket 263: der erste Block des Eintrags, den das System zuletzt schrieb oder änderte. null: keiner. */
  zuletztGeaendert: z.string().nullable(),
});
export type Mitschrift = z.infer<typeof mitschriftSchema>;

/**
 * Ticket 201: ein gewähltes Stück der Mitschrift. `teile`: die Nummern der Sätze in einem Absatz oder der Zellen einer
 * Tabelle, ab 0, gezählt wie in `mitschrift-auswahl.ts`. Ohne `teile` der ganze Block.
 */
export const auswahlstelleSchema = z.object({ blockId: z.string().min(1).max(200), teile: z.array(z.number().int().min(0)).min(1).max(5000).optional() });
export type Auswahlstelle = z.infer<typeof auswahlstelleSchema>;

/** Ticket 201: "Neu gruppieren" verschiebt ganze Blöcke, "Neu schreiben" formuliert den gewählten Text neu. */
export const ordnenArtSchema = z.enum(["gruppieren", "schreiben"]);
export type OrdnenArt = z.infer<typeof ordnenArtSchema>;

/** Längste Anweisung zu "Neu ordnen". Ein Satz genügt, Startwert ohne Evidenz. */
export const ORDNEN_ANWEISUNG_ZEICHEN = 500;

/**
 * Anfrage an POST /api/sessions/:id/mitschrift/neu-ordnen, Ticket 201. Ohne `auswahl` gilt die ganze Mitschrift.
 * `fassung`: der Stand, auf dem die Person gewählt hat.
 */
export const mitschriftOrdnenSchema = z.object({
  art: ordnenArtSchema,
  fassung: z.number().int(),
  auswahl: z.array(auswahlstelleSchema).min(1).max(5000).optional(),
  anweisung: z.string().trim().max(ORDNEN_ANWEISUNG_ZEICHEN).optional(),
});
export type MitschriftOrdnen = z.infer<typeof mitschriftOrdnenSchema>;

/** Antwort auf "Neu ordnen". `verschoben`: wie viele Blöcke "Neu gruppieren" verschob, 0 beim Neuschreiben. */
export const neuGeordnetSchema = z.object({ mitschrift: mitschriftSchema, verschoben: z.number().int() });
export type NeuGeordnet = z.infer<typeof neuGeordnetSchema>;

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
export const inDieMitschriftSchema = z
  .object({
    /** Fehlt sie (Ticket 263), stammt `auswahl` nicht aus einer Antwort von Turny, sondern aus `quelle`. */
    nachrichtId: z.uuid().optional(),
    weg: mitschriftWegSchema.default("umformuliert"),
    auswahl: z.string().trim().min(1).max(20_000).optional(),
    quelle: zitatQuelleSchema.optional(),
  })
  .refine((e) => e.nachrichtId !== undefined || e.auswahl !== undefined, { error: "Nachricht oder Auswahl" });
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
  /** Ticket 277: auch dann, wenn der Freund "Streak anzeigen" ausgeschaltet hat. */
  streak: z.number().int().min(0),
  xpWoche: z.number().int().min(0),
  xpTage: z.array(z.number().int().min(0)).length(14),
  /** null: Es zählt nur der Plan, und heute ist nichts geplant (Ticket 661). */
  zielErreicht: z.boolean().nullable(),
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

/** Ticket 273: XP-Ziel oder Name, je nach Art der Challenge, und letzter Tag, in den Grenzen von "Challenge erstellen". */
export const challengeAendernSchema = z.union([
  z.strictObject({ zielXp: z.number().int().min(1).max(100_000), ende: z.iso.date() }),
  z.strictObject({ name: nameSchema, ende: z.iso.date() }),
]);
export type ChallengeAendern = z.infer<typeof challengeAendernSchema>;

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
  /** Ticket 273: eigene Challenge, der noch keine andere Person beigetreten ist. */
  aenderbar: z.boolean(),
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
export const PAPIERKORB_ARTEN = ["notiz", "skizze", "diagramm", "karteikarte", "todo", "tagebuch", "planung", "dokument", "thema", "ordner", "session", "lernziel"] as const;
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
  /** Ticket 361: Text für die Suche im Papierkorb (Notiztext, Antwort, "Daran erkennst du es", Schwerpunkt), sonst leer. */
  text: z.string(),
  geloeschtAm: z.string(),
});
export type PapierkorbEintrag = z.infer<typeof papierkorbEintragSchema>;

/** Ticket 626: die Schachpartie, wie die Ansicht sie zeigt. Zeiten gelten im Moment der Antwort. */
export const schachstandSchema = z.object({
  wahl: partiewahlSchema,
  fen: z.string(),
  /** Alle Stellungen seit Beginn, die letzte ist die von jetzt. Für den Rückblick (Ticket 641). */
  stellungen: z.array(z.string()),
  letzterZug: schachzugSchema.pick({ von: true, nach: true }).nullable(),
  vorgemerkt: schachzugSchema.nullable(),
  /** Die offene Karte. `nr` zählt die gestellten Karten, eine doppelt gesendete Bewertung verbucht der Server so nur einmal. */
  karte: z.object({ nr: z.number().int(), wiederholt: z.boolean(), inhalt: wiederholKarteSchema }).nullable(),
  /** Züge ohne weitere Karte. */
  frei: z.number().int(),
  falsche: z.number().int(),
  /** Die Person verlor eben ihren Zug. */
  ausgesetzt: z.boolean(),
  /** So lange zeigt der Browser noch die Stellung vor dem letzten Zug, dem des Bots (Ticket 651). 0: Er ist zu sehen. */
  botDenktMs: z.number(),
  uhr: z.object({ restMs: z.number(), pauseMs: z.number() }).nullable(),
  ende: partieEndeSchema.nullable(),
});
export type Schachstand = z.infer<typeof schachstandSchema>;
/** null: noch keine Partie. */
export const schachAntwortSchema = z.object({ stand: schachstandSchema.nullable() });
export type SchachAntwort = z.infer<typeof schachAntwortSchema>;
export const schachkarteSchema = wiederholungSchema.extend({ nr: z.number().int() });
export type SchachkarteEingabe = z.input<typeof schachkarteSchema>;

/** Ticket 385: höchstens 8 Felder auf dem Glücksrad, mindestens 2. */
export const GLUECKSRAD_FELDER_MAX = 8;
export const GLUECKSRAD_FELDER_MIN = 2;

/** Ticket 385: ein Dreh am Glücksrad. `felder` sind die Kurznamen der Felder auf dem Rad, in ihrer Reihenfolge. */
export const gluecksradDrehSchema = z.object({
  /** Ticket 386: die Ansicht, in der das Rad stand. "inhalte" gilt für jede Seite unter Inhalte. */
  ansicht: z.enum(["heute", "wiederholen", "inhalte", "thema"]),
  felder: z.array(z.string().min(1).max(200)).min(GLUECKSRAD_FELDER_MIN).max(GLUECKSRAD_FELDER_MAX),
});
export type GluecksradDreh = z.infer<typeof gluecksradDrehSchema>;

/** Ticket 385: Der Server wählt das Feld, auf dem das Rad stehen bleibt, und zählt die Socke ab. */
export const gluecksradErgebnisSchema = z.object({
  ergebnis: z.number().int().min(0),
  sockenImBesitz: z.number().int().min(0),
});
export type GluecksradErgebnis = z.infer<typeof gluecksradErgebnisSchema>;

/**
 * Ticket 42: die Teile einer Session, die ein E-Learning mitnimmt (03-lernablauf.md, "E-Learning erstellen"). Die drei
 * Abschnitte der Mitschrift und Turnys Fragen als Karteikarten. Karten wählt der Ersteller einzeln (Ticket 489).
 */
export const eLearningTeilSchema = z.enum(["faehigkeiten", "konzepte", "fakten", "fragen"]);
export type ELearningTeil = z.infer<typeof eLearningTeilSchema>;

/** Ticket 42: Anfrage an POST /api/e-learnings. `lernziele` in der gewählten Reihenfolge. `passwort` null: ohne Passwort. */
export const eLearningErstellenSchema = z.object({
  titel: leistennameSchema,
  themaId: z.uuid(),
  lernziele: z.array(z.uuid()).min(1).max(500),
  dokumente: z.array(z.uuid()).max(200).default([]),
  notizen: z.array(z.uuid()).max(500).default([]),
  /** Ticket 483: Mitschriften aus der Suche, als Ids ihrer Sessions. Sie kommen ganz mit, aus jedem Thema der Person. */
  mitschriften: z.array(z.uuid()).max(200).default([]),
  /** Ticket 489: einzeln gewählte Karteikarten zu den gewählten Lernzielen, egal wie sie entstanden. */
  karten: z.array(z.uuid()).max(5000).default([]),
  sessions: z.array(z.object({ id: z.uuid(), teile: z.array(eLearningTeilSchema).min(1) })).max(200).default([]),
  /** Häkchen "Ich darf diese Dateien weitergeben". Nötig, sobald ein Dokument gewählt ist. */
  rechte: z.boolean().default(false),
  fokus: fokusSchema.default("verstehen"),
  tiefe: tiefeSchema.default("standard"),
  abfrageAbstand: abfrageAbstandSchema.default("schritt"),
  weglassen: freierText.default(""),
  tiefenfilter: freierText.default(""),
  passwort: z.string().min(1).max(200).nullable().default(null),
});
export type ELearningErstellen = z.input<typeof eLearningErstellenSchema>;

/**
 * Ticket 489: Antwort von GET /api/themen/:id/e-learning-auswahl. Alle Karteikarten des Themas und die Dokumente, die in
 * seinen Sessions eingeschaltet sind. `sessionId` einer Karte: die Session, in der sie oder ihr Fehler entstand.
 */
export const eLearningAuswahlSchema = z.object({
  karten: z.array(z.object({ id: z.uuid(), lernzielId: z.uuid(), frage: z.string(), sessionId: z.uuid().nullable() })),
  dokumente: z.array(z.object({ id: z.uuid(), sessionId: z.uuid(), titel: z.string() })),
});
export type ELearningAuswahl = z.infer<typeof eLearningAuswahlSchema>;

/** Ticket 155: Anfrage an PUT /api/e-learnings/:id. Link und Passwort bleiben, darum fehlt das Passwort. */
export const eLearningNeueFassungSchema = eLearningErstellenSchema.omit({ passwort: true });
export type ELearningNeueFassung = z.input<typeof eLearningNeueFassungSchema>;

/**
 * Ticket 155: Antwort von GET /api/e-learnings/:id, die gespeicherte Auswahl zum Ändern. `auswahl` null: Das E-Learning
 * entstand vor Ticket 155. `themaId` null: Das Thema gibt es nicht mehr. `fehlend`: Namen gewählter Inhalte, die der
 * Ersteller seither gelöscht hat. Sie kommen nicht in die nächste Fassung.
 */
export const eLearningVorgabeSchema = z.object({
  id: z.uuid(),
  titel: z.string(),
  themaId: z.uuid().nullable(),
  auswahl: z
    .object({
      lernziele: z.array(z.string()),
      karten: z.array(z.string()),
      sessions: z.array(z.object({ id: z.string(), teile: z.array(eLearningTeilSchema) })),
      fokus: fokusSchema,
      tiefe: tiefeSchema,
      abfrageAbstand: abfrageAbstandSchema,
      weglassen: z.string(),
      tiefenfilter: z.string(),
    })
    .nullable(),
  material: z.array(z.object({ art: z.enum(["dokument", "notiz", "mitschrift"]), id: z.string(), titel: z.string() })),
  fehlend: z.array(z.string()),
});
export type ELearningVorgabe = z.infer<typeof eLearningVorgabeSchema>;

export const eLearningInhaltArtSchema = z.enum(["lernziel", "karte", "notiz", "dokument"]);
export type ELearningInhaltArt = z.infer<typeof eLearningInhaltArtSchema>;

const eLearningInhaltSchema = z.object({ art: eLearningInhaltArtSchema, name: z.string() });
/**
 * Ticket 155: Antwort von GET /api/themen/:id/e-learning-fassung, null ohne neue Fassung. `eigene`: Die Person hat den
 * Inhalt selbst geändert, beim Übernehmen bleibt ihre Fassung.
 */
export const eLearningNeuerungSchema = z.object({
  nr: z.number().int(),
  neu: z.array(eLearningInhaltSchema),
  geaendert: z.array(eLearningInhaltSchema.extend({ eigene: z.boolean() })),
  entfernt: z.array(eLearningInhaltSchema),
});
export type ELearningNeuerung = z.infer<typeof eLearningNeuerungSchema>;

/** Ticket 155: Anfrage an POST /api/themen/:id/e-learning-fassung. `nr`: die Fassung, die die Person gesehen hat. */
export const eLearningFassungWahlSchema = z.object({ nr: z.number().int(), uebernehmen: z.boolean() });
export type ELearningFassungWahl = z.infer<typeof eLearningFassungWahlSchema>;

/** Ticket 42: Antwort von POST /api/e-learnings. Den Link baut der Browser aus seiner Adresse und `token`. */
export const eLearningErstelltSchema = z.object({ id: z.uuid(), token: z.string() });
export type ELearningErstellt = z.infer<typeof eLearningErstelltSchema>;

/** Ticket 42: eine Zeile der Liste "Deine E-Learnings". Nichts über Lernende, auch keine Zahl. */
export const eLearningEintragSchema = z.object({ id: z.uuid(), titel: z.string(), angelegtAm: z.string() });
export type ELearningEintrag = z.infer<typeof eLearningEintragSchema>;

/** Ticket 42: Anfrage an POST /api/e-learnings/oeffnen. `token` ist der Teil des Links nach "/e/". */
export const eLearningOeffnenSchema = z.object({ token: z.string().min(1).max(200), passwort: z.string().max(200).default("") });
export type ELearningOeffnen = z.input<typeof eLearningOeffnenSchema>;

/** Ticket 42: Antwort von POST /api/e-learnings/oeffnen: das neue Thema der Kopie. */
export const eLearningGeoeffnetSchema = z.object({ themaId: z.uuid() });
export type ELearningGeoeffnet = z.infer<typeof eLearningGeoeffnetSchema>;

/**
 * Ticket 42: Startwerte für Sessions eines Themas, das als Kopie eines E-Learnings entstand. Leer bei jedem anderen Thema.
 * Ob jemand mit Turny lernt, entscheidet die lernende Person, nicht der Ersteller (Ticket 487).
 */
export const themaAusELearningSchema = z.object({
  fokus: fokusSchema,
  tiefe: tiefeSchema,
  abfrageAbstand: abfrageAbstandSchema,
});
export type ThemaAusELearning = z.infer<typeof themaAusELearningSchema>;

/**
 * Ticket 505: ein Kanal für Fotos vom Handy, Antwort von POST /api/sessions/:id/handykanal. `token` und
 * `schluessel` stehen im QR-Code, das Handy verschlüsselt mit dem Schlüssel jedes Foto (Ticket 508).
 * `adresse`: unter der das Handy den Server erreicht. null: nicht eingestellt.
 */
export const handykanalSchema = z.object({ id: z.uuid(), token: z.string(), schluessel: z.string(), adresse: z.url().nullable(), ueberCloudflare: z.boolean() });
export type Handykanal = z.infer<typeof handykanalSchema>;

/** Ein Foto vom Handy, als JPEG in Base64. */
export const handyfotoSchema = z.object({ id: z.uuid(), jpeg: z.string() });
export type Handyfoto = z.infer<typeof handyfotoSchema>;

/** Eingabe von POST /api/handykanal/:id/abholen: Fotos, die der Computer schon hat. Der Server löscht sie. */
export const handyfotoAbholenSchema = z.strictObject({ erhalten: z.array(z.uuid()).max(50) });

/** Ticket 650: Stand eines langen Vorgangs, GET /api/vorgaenge?weg=… . `antwort` ist der Körper der ursprünglichen Antwort. */
export const vorgangsstandSchema = z.discriminatedUnion("art", [
  z.object({ art: z.literal("keiner") }),
  z.object({ art: z.literal("laeuft") }),
  z.object({ art: z.literal("fertig"), status: z.number(), antwort: z.unknown() }),
]);
export type Vorgangsstand = z.infer<typeof vorgangsstandSchema>;

/** Ticket 681: alle laufenden und nicht abgeholten Vorgänge der Person, GET /api/vorgaenge ohne `weg`. */
export const vorgangslisteSchema = z.array(z.object({ weg: z.string(), stand: z.enum(["laeuft", "fertig", "fehler"]) }));
export type Vorgangsliste = z.infer<typeof vorgangslisteSchema>;
