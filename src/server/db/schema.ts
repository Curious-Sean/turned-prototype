import { sql } from "drizzle-orm";
import type { GespeicherteEtappe } from "../aufgabe";
import type { WeitererBeleg } from "../versuch";
import type { Mangel } from "../fragepruefung";
import type { VerlaufsEintrag } from "../gateway";
import type { Planstand } from "../planaenderung";
import type { Partie } from "../../shared/schach-formen";
import type { ThemaFachzeichen } from "../../shared/fachzeichen";
import type { Abrufantwort, ExaktVorschlag, ELearningNeueFassung, ThemaAusELearning, Zitat } from "../../shared/schemas";
import type { ELearningFassung, KopieInhalt } from "../e-learning-fassung";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  foreignKey,
  index,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from "drizzle-orm/pg-core";
import {
  abfrageAbstandSchema,
  verteilungSchema,
  anbieterSchema,
  chatgptSchema,
  type ChatGptErgebnis,
  type ChatGptModell,
  claudeCodeModellSchema,
  dienstVonTurnedSchema,
  dienstSchema,
  verbrauchAnbieterSchema,
  zweckDesAufrufsSchema,
  bildartSchema,
  leserSchema,
  denkstufeSchema,
  mikrofonWegSchema,
  modusSchema,
  meldeortSchema,
  type Meldekategorie,
  type Meldekontext,
  dokumentartSchema,
  einlesestatusSchema,
  fokusSchema,
  frageArtSchema,
  versuchArtSchema,
  frageEigenschaftSchema,
  frageformatSchema,
  hinweisKategorieSchema,
  ueberspringGrundSchema,
  pruefergebnisSchema,
  urteilSchema,
  urteilsquelleSchema,
  verratsquelleSchema,
  ergebnisSchema,
  markierungFarbeSchema,
  type Rechteck,
  type Inhaltseintrag,
  type NotizBlock,
  type SkizzeSzene,
  type Seite,
  type Fundstellenpruefung,
  type Arbeitsschritt,
  materialtreueSchema,
  anweisungSchluesselSchema,
  type AnweisungSchluessel,
  FUER_THEMA_ALLE,
  type FuerThema,
  mitschriftAbschnittSchema,
  tagebuchArtSchema,
  type PlanungZeit,
  type TagebuchStufe,
  terminArtSchema,
  todoPrioritaetSchema,
  zielWahlSchema,
  todoZustandSchema,
  proTextfeld,
  type Regler,
  verlaufRolleSchema,
  nebenSchema,
  schrittStatusSchema,
  sessionStatusSchema,
  spracheSchema,
  standSchema,
  tiefeSchema,
  vorwissenSchema,
  zweckSchema,
  prioritaetSchema,
  zustimmungsartSchema,
  zeitstempelformatSchema,
  zeitstempelPositionSchema,
  weiterleitungSchema,
  abweichungSchema,
  abweichungStandSchema,
  lernhandlungSchema,
  lernhandlungArtSchema,
  grobgruppeSchema,
  reibungspunktSchema,
  type NacherzaehlungSchritt,
  dokumentZustandSchema,
  wiederholFokusSchema,
  wiederholFolgeSchema,
  wiederholTiefeSchema,
  type Vorlagenwerte,
} from "../../shared/schemas";

// Tabellen in TypeScript, siehe 02-datenmodell.md.
// Die Schlüssel der Objekte (etwa `emailVerified`) folgen den Feldnamen von Better Auth,
// die Spaltennamen in der Datenbank sind snake_case.
// Feste Wertelisten kommen aus den zod-Schemas in shared/schemas.ts, siehe 01-architektur.md, "Ein Schema für alle".

/** Drizzle verlangt für `enum` eine Liste mit mindestens einem Wert. */
function werteliste<T extends string>(werte: readonly T[]): [T, ...T[]] {
  const [erster, ...rest] = werte;
  if (erster === undefined) throw new Error("Leere Werteliste");
  return [erster, ...rest];
}

/** Spaltenname aus dem Feldnamen: exaktWerte wird exakt_werte. */
function snakeCase(feld: string): string {
  return feld.replace(/[A-Z]/g, (b) => `_${b.toLowerCase()}`);
}

/**
 * Eine Person. Better Auth nutzt diese Tabelle als seine Tabelle "user".
 * `email` und `name` verlangt Better Auth als Pflichtfelder. turned füllt sie nur mit
 * Ersatzwerten aus dem Benutzernamen, siehe 05-transparenz-datenschutz.md, Abschnitt Login.
 */
export const person = pgTable("person", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  sprache: text("sprache", { enum: werteliste(spracheSchema.options) }).notNull().default("de"),
  mussPasswortWechseln: boolean("muss_passwort_wechseln").notNull().default(true),
  /** "Dein Hintergrund", gilt für alle Themen der Person, etwa "Medizinstudent, 5. Semester". Leer heisst nicht gesetzt. */
  hintergrund: text("hintergrund").notNull().default(""),
  /** Ablenkungs-Hinweis vor jeder Session, siehe 03-lernablauf.md, "Session starten". Abschaltbar. */
  ablenkungsHinweis: boolean("ablenkungs_hinweis").notNull().default(true),
  /** Pausenlänge des Pomodoro in Minuten, Ticket 37 (04-oberflaeche.md, "Einstellungen"). Startwert wie im Mockup. */
  pomodoroPause: integer("pomodoro_pause").notNull().default(5),
  /** Ticket 470, entschieden am 24.12.2026 vom Gründer: Signalton, wenn eine Pause im Pomodoro beginnt oder endet. */
  pausenton: boolean("pausenton").notNull().default(true),
  /** Countdown pro Frage, standardmässig aus (04-oberflaeche.md, "Timer und Energie"), Ticket 37. */
  countdown: boolean("countdown").notNull().default(false),
  /** Dauer des Countdowns in Sekunden. Startwert wie im Mockup. */
  countdownSekunden: integer("countdown_sekunden").notNull().default(90),
  /** Ticket 28: Turny führt die Mitschrift während der Session selbst nach. Standard aus (03-lernablauf.md, "Mitschrift"). */
  mitschriftAutomatisch: boolean("mitschrift_automatisch").notNull().default(true),
  /** Ticket 40: "Zwischenfrage beim Warten" an oder aus, wie im Mockup. Standard an (03-lernablauf.md, "Zwischenfrage"). */
  zwischenfrage: boolean("zwischenfrage").notNull().default(true),
  /** Ticket 40: "Erscheint nach", Sekunden bis zur Zwischenfrage. Standard 5 (04-oberflaeche.md, "Einstellungen"). */
  zwischenfrageSekunden: integer("zwischenfrage_sekunden").notNull().default(5),
  /** Ticket 634: "Gespräch zusammenfassen ab", in Tokens der Eingabe. Startwert `ZUSAMMENFASSEN_AB_MAX`. */
  zusammenfassenAb: integer("zusammenfassen_ab").notNull().default(170_000),
  /**
   * Ticket 154: "Karteikarten aus allen Themen". An: Die Zwischenfrage nimmt fällige Karten aus allen Themen der Person,
   * auch in einer Session ohne Thema. Standard aus: nur aus dem Thema der Session (03-lernablauf.md, "Zwischenfrage").
   */
  karteikartenAlleThemen: boolean("karteikarten_alle_themen").notNull().default(false),
  /**
   * Ticket 419: "Zahlen nur im Zusammenhang abfragen". An: Es gelten `zahlenRegeln` und die Prüfung aus Ticket 437. Aus:
   * Turny darf jede Zahl für sich allein abfragen (03-lernablauf.md, Absatz zu Exakt-Werten).
   */
  zahlenImZusammenhang: boolean("zahlen_im_zusammenhang").notNull().default(true),
  /** Ticket 40: "XP anzeigen" unter "Anzeige" im Mockup. Aus blendet die XP aus, gezählt werden sie weiter. */
  xpAnzeigen: boolean("xp_anzeigen").notNull().default(true),
  /**
   * Ticket 269: "Streak anzeigen". Aus: Weder die Person noch ihre Freunde sehen den Streak. Gezählt wird er weiter aus
   * `aktivitaet`, nach dem Einschalten stimmt er darum sofort.
   */
  streakAnzeigen: boolean("streak_anzeigen").notNull().default(true),
  /**
   * Ticket 244: "Kontext getrennt bestimmen". Aus: Was im Viewer einer Session liegt, liest Turny. An: Jede Zeile im
   * Viewer trägt zusätzlich einen Schalter, der sie aus dem Kontext nimmt (03-lernablauf.md, "Kontext abwählen").
   */
  kontextGetrennt: boolean("kontext_getrennt").notNull().default(false),
  /**
   * Ticket 172: "Nachfrage bei Stille". An: Turny fragt nach einigen Minuten Stille nach, und die Session pausiert nach
   * drei Nachfragen ohne Reaktion. Aus: Die Session pausiert still (04-oberflaeche.md, "Heatmap").
   */
  nachfrageBeiStille: boolean("nachfrage_bei_stille").notNull().default(true),
  /**
   * Ticket 227: "Turny strickt" in den Einstellungen. An: Turny strickt im Pomodoro, ein Abbruch kostet ihn das Stück.
   * `strickstuecke` zählt die fertigen Stücke, gezeigt im Profil.
   */
  stricken: boolean("stricken").notNull().default(true),
  strickstuecke: integer("strickstuecke").notNull().default(0),
  /**
   * Ticket 307, entschieden am 21.12.2026 vom Gründer: "Socken anzeigen". An: Die Ansicht "Streak" zeigt die Zahl der
   * fertigen Socken, und die Heatmap schaltet zwischen aktiven Minuten und Socken pro Tag um. Standard an seit
   * Ticket 385, entschieden am 22.12.2026 vom Gründer, für neue Konten.
   */
  // Ticket 432: Neue Konten starten mit true (Migration 0156). Konten von vor 0156 behalten false aus Migration 0143, die nur den
  // Startwert änderte und keine Zeile. Dieser Wert ist nicht von einer Wahl der Person zu unterscheiden, darum bleibt er.
  // Ticket 469, entschieden am 24.12.2026 vom Gründer: ein Schalter für beides, `stricken`. Diese Spalte liest niemand mehr.
  sockenAnzeigen: boolean("socken_anzeigen").notNull().default(true),
  /**
   * Ticket 90: "Turnys Art" in den Einstellungen. Zwei Häkchen und ein eigener Text, alles aus heisst sachlich. Ändert
   * nur den Ton im Rahmen der Person, siehe `turnysArt` in src/server/turny.ts.
   */
  turnyBegeistert: boolean("turny_begeistert").notNull().default(false),
  turnyErmutigend: boolean("turny_ermutigend").notNull().default(false),
  turnyEigenerText: text("turny_eigener_text").notNull().default(""),
  /** Ticket 290: die Kästen, die die Person auf der Übersicht ausgeblendet hat. Leer: alle sichtbar. */
  uebersichtAusgeblendet: text("uebersicht_ausgeblendet").array().notNull().default(sql`'{}'::text[]`),
  /**
   * Ticket 305: die Websites für die Quellenart "Leitlinien & Behörden" der externen Evidenz, als Hostnamen. Die Person
   * trägt sie in den Einstellungen ein, turned gibt keine vor. Leer: Die Art filtert nicht.
   */
  leitlinienWebsites: text("leitlinien_websites").array().notNull().default(sql`'{}'::text[]`),
  /**
   * Ticket 345: der Satz der Person, welche Bilder für sie Lerninhalt sind. Gilt für alle ihre Dokumente, die danach
   * eingelesen werden. Jev bekommt ihn an die Beschreibung der Option "bildmodell" angehängt. Leer: kein Satz.
   */
  bildkriterium: text("bildkriterium").notNull().default(""),
  /**
   * Ticket 562, entschieden am 27.12.2026 vom Gründer: "Mistral OCR verwenden". Aus: Keine Seite geht an Mistral, weder über
   * den Schlüssel der Person noch über den von turned. Ein gespeicherter Schlüssel bleibt stehen.
   */
  mistralOcr: boolean("mistral_ocr").notNull().default(true),
  /**
   * Ticket 662: worüber das Mikrofon umschreibt. Sprache und Modell gelten nur für "rechner". Leer: die Sprache der
   * Oberfläche und das empfohlene Modell.
   */
  mikrofonWeg: text("mikrofon_weg", { enum: werteliste(mikrofonWegSchema.options) }).notNull().default("deepgram"),
  mikrofonSprache: text("mikrofon_sprache").notNull().default(""),
  mikrofonModell: text("mikrofon_modell").notNull().default(""),
  /**
   * Ticket 359, entschieden am 22.12.2026 vom Gründer: "Tag endet um", Ortszeit. Bis dahin gelten Tages-Todos, siehe
   * src/server/tages-todos.ts. Standard Mitternacht.
   */
  tagEndetUm: time("tag_endet_um").notNull().default("00:00"),
  /**
   * Ticket 431, entschieden am 23.12.2026 vom Gründer: Faktor für jede geschätzte Lernzeit des Kontos. Standard 1, die
   * Schätzung der App. Er wirkt zusammen mit `lernzeitFaktor` des Themas (Ticket 341).
   */
  zeitfaktor: real("zeitfaktor").notNull().default(1),
  /**
   * Ticket 205, entschieden am 16.12.2026 vom Gründer: was der Person guttut, etwa ein Spaziergang, und wie sie einen
   * Lernerfolg feiert. Je höchstens vier kurze Einträge (03-lernablauf.md, "Abweichung").
   */
  ressourcen: text("ressourcen").array().notNull().default(sql`'{}'::text[]`),
  feiern: text("feiern").array().notNull().default(sql`'{}'::text[]`),
  /** Ticket 41: Die Person hat Turnys Begrüssung mit "Demo ansehen" gesehen oder geschlossen. Danach erscheint sie nicht mehr. */
  begruessungGesehen: boolean("begruessung_gesehen").notNull().default(false),
  /**
   * Ticket 649, entschieden am 29.12.2026 vom Gründer: In der Desktop-App wählt die Person beim Einrichten Benutzer oder
   * Administrator. Die Wahl blendet nur das Symbol "Verwaltung" aus, die Rolle bleibt (ADR 0012).
   */
  verwaltungAnzeigen: boolean("verwaltung_anzeigen").notNull().default(true),
  /** Ticket 38: Lernzeitziel in Minuten pro Tag oder pro Woche. Startwert 20 Minuten pro Tag wie im Mockup. */
  lernzeitzielArt: text("lernzeitziel_art", { enum: ["tag", "woche"] }).notNull().default("tag"),
  lernzeitzielMinuten: integer("lernzeitziel_minuten").notNull().default(15),
  /** Ticket 661: gilt das Routineziel oder nur der Plan? Leer: noch nicht gefragt, es gilt das Routineziel. */
  zielWahl: text("ziel_wahl", { enum: werteliste(zielWahlSchema.options) }),
  /**
   * Kostenlimit in Dollar pro Woche, siehe 01-architektur.md, "Modell-Gateway". Leer heisst: Startwert aus der
   * Konfiguration (KOSTENLIMIT_DOLLAR_WOCHE). Nur der Gründer setzt es, über `kostenlimit:setzen`. turned_app darf es
   * lesen, nicht ändern.
   */
  kostenlimitDollar: numeric("kostenlimit_dollar", { mode: "number" }),
  /**
   * Rolle Administrator, ADR 0007, Ticket 50: wählt die Modelle für den Modus "Modell von turned" und verwaltet die Konten
   * (Ticket 540). Gesetzt über `konto:anlegen` oder in der Verwaltung. turned_app darf sie lesen, nicht ändern.
   */
  administrator: boolean("administrator").notNull().default(false),
  /** Ticket 540: Ein Administrator hat das Konto gesperrt. Kein Login, die Daten bleiben. turned_app ändert es nicht. */
  gesperrt: boolean("gesperrt").notNull().default(false),
  /**
   * Ticket 540: wann ein Administrator das Passwort in der Verwaltung zuletzt zurückgesetzt hat. Die Person sieht es, bis sie
   * ein eigenes wählt. Leer nach dem Befehl `passwort:zuruecksetzen`. turned_app ändert es nicht.
   */
  passwortZurueckgesetztAm: timestamp("passwort_zurueckgesetzt_am", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Eine Anmeldesitzung von Better Auth. Better Auth speichert IP-Adresse und Browser mit. */
export const sitzung = pgTable(
  "sitzung",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sitzung_person_id_idx").on(t.personId)],
);

/** Zugangsdaten von Better Auth. Hier liegt das Passwort als Hash. */
export const zugang = pgTable(
  "zugang",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    password: text("password"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("zugang_person_id_idx").on(t.personId)],
);

/** Kurzlebige Werte von Better Auth. Enthält keine Daten einer Person. */
export const verifikation = pgTable("verifikation", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Eine Zustimmung, mit Zeitpunkt und Textfassung, siehe 05-transparenz-datenschutz.md. */
export const einwilligung = pgTable(
  "einwilligung",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    art: text("art", { enum: werteliste(zustimmungsartSchema.options) }).notNull(),
    textfassung: text("textfassung").notNull(),
    wortlaut: text("wortlaut").notNull(),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
    widerrufenAm: timestamp("widerrufen_am", { withTimezone: true }),
  },
  (t) => [
    index("einwilligung_person_id_idx").on(t.personId),
    // Eine gültige Zustimmung pro Person und Textfassung. Schützt vor Doppeln bei gleichzeitigen Anfragen.
    uniqueIndex("einwilligung_fassung_eindeutig")
      .on(t.personId, t.textfassung)
      .where(sql`${t.widerrufenAm} IS NULL`),
  ],
);

/** Bytes in einer Spalte vom Typ bytea, als Uint8Array. */
const bytes = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (wert) => Buffer.from(wert),
  fromDriver: (wert) => new Uint8Array(wert),
});

/**
 * Eine Skizze, gezeichnet mit Excalidraw (Ticket 24). `szene` sind die Vektordaten, mit denen die Person sie wieder
 * bearbeitet, `vorschau` das PNG, das das Modell bekommt. Die Skizze hängt weder an Versuch noch an Session: Wer sie
 * zeigt, verweist auf sie, etwa die Nachricht, mit der die Person sie schickte, oder später eine Notiz (Ticket 102).
 * Ticket 131: Eine Skizze unter Skizzen überschreibt das Bearbeiten, jede Notiz mit ihr zeigt die neue Fassung. Die
 * Skizze einer Antwort ändert sich nie; bearbeitet die Person sie im Gespräch, entsteht eine neue.
 */
export const skizze = pgTable(
  "skizze",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    titel: text("titel").notNull().default(""),
    szene: jsonb("szene").$type<SkizzeSzene>().notNull(),
    vorschau: bytes("vorschau").notNull(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 102: Die Skizze steht unter Inhalte, Skizzen. Wahr bei Skizzen aus einer Notiz. Eine Skizze, die die
     * Person nur als Antwort schickte, steht dort erst nach "Speichern" (Ticket 36).
     */
    unterSkizzen: boolean("unter_skizzen").notNull().default(false),
    /** Ticket 131: Zeitpunkt der letzten Fassung. Eine Skizze unter Skizzen überschreibt das Bearbeiten. */
    geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 36: Die Skizze einer Antwort, von der diese Skizze die Kopie unter Skizzen ist. Höchstens eine Kopie pro
     * Antwort-Skizze, ein zweites "Speichern" findet sie wieder.
     */
    kopieVon: uuid("kopie_von"),
    /**
     * Ticket 99: Zeitpunkt, zu dem die Person die Zeile in den Papierkorb gelegt hat. Leer heisst: nicht im Papierkorb.
     * Eine Regel der Row-Level Security blendet Zeilen im Papierkorb für turned_app aus, siehe `papierkorb.ts`.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /**
     * Ticket 105: "Seite skizzieren" im Viewer. Das PDF und die Seite, gezählt wie im Viewer, deren Bild die Skizze
     * trägt. Die Skizze liegt, wo das Dokument liegt, und die Seite zeigt sie unter "Verlinkt von". Leer bei jeder
     * anderen Skizze und, wenn die Person das Dokument endgültig löscht; die Skizze bleibt dann unter Skizzen.
     */
    dokumentId: uuid("dokument_id").references(() => dokument.id, { onDelete: "set null" }),
    seite: integer("seite"),
    /**
     * Ticket 577: der Ordner im Thema des Dokuments, in den die Person die Skizze einer Seite legte. Zieht das Dokument in
     * ein anderes Thema, gilt er nicht mehr, siehe GET /api/skizzen.
     */
    ordnerId: uuid("ordner_id"),
  },
  (t) => [
    foreignKey({
      name: "skizze_ordner_fk",
      columns: [t.ordnerId, t.personId],
      foreignColumns: [ordner.id, ordner.personId],
    }),
    // Der Fremdschlüssel nennt person_id nicht mit, sonst leerte das Löschen des Dokuments auch sie. Ob das Dokument der
    // Person gehört, prüft POST /api/skizzen als die Person.
    check("skizze_seite_mit_dokument", sql`(${t.dokumentId} IS NULL OR ${t.seite} >= 1)`),
    index("skizze_dokument_id_idx").on(t.dokumentId),
    index("skizze_person_id_idx").on(t.personId, t.angelegtAm),
    unique("skizze_id_person_id_eindeutig").on(t.id, t.personId),
    unique("skizze_kopie_von_eindeutig").on(t.kopieVon),
    foreignKey({
      name: "skizze_kopie_von_fk",
      columns: [t.kopieVon, t.personId],
      foreignColumns: [t.id, t.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Eine Nachricht im Gespräch mit Turny. Die Datenbank hält das Gespräch, damit es einen Neustart
 * des Servers übersteht (S11 Nr. 3). `nr` gibt die Reihenfolge, auch bei gleichem Zeitpunkt.
 * Gehört noch zu keiner Session, die Tabelle `session` kommt später.
 */
export const nachricht = pgTable(
  "nachricht",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nr: bigint("nr", { mode: "number" }).generatedAlwaysAsIdentity(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    rolle: text("rolle", { enum: werteliste(verlaufRolleSchema.options) }).notNull(),
    text: text("text").notNull(),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
    /** Leer im allgemeinen Gespräch mit Turny. Sonst die Session, in deren Verlauf die Nachricht steht (Ticket 13). */
    sessionId: uuid("session_id"),
    /** Der Schritt, zu dem die Nachricht gehört. Leer im allgemeinen Gespräch. */
    schrittId: uuid("schritt_id"),
    /** Bei Turny die Art der Frage, mit der die Nachricht endet. Bei der Person die Art der Frage, die sie beantwortet. */
    art: text("art", { enum: werteliste(frageArtSchema.options) }),
    /** Sicherheit der Person in Prozent. Leer bei "Weiss nicht" und bei Nachrichten von Turny. */
    sicherheit: integer("sicherheit"),
    /**
     * Bei Turny das Urteil der Quellenprüfung über jede Fundstelle im Text, in der Reihenfolge von
     * `belegteAbschnitte` (Ticket 21). Leer bei der Person und bei Nachrichten ohne Fundstelle.
     */
    fundstellen: jsonb("fundstellen").$type<Fundstellenpruefung[]>().notNull().default([]),
    /** Nur bei der Person: die Skizze, die sie mit der Nachricht schickte (Ticket 24). Das Modell bekommt ihr PNG. */
    skizzeId: uuid("skizze_id"),
    /**
     * Ticket 278: die weiteren eingefügten Bilder der Nachricht nach `skizzeId`, je eine Skizze, in der Reihenfolge des
     * Einfügens. Ohne Fremdschlüssel: Wer liest, verbindet mit `skizze` und lässt gelöschte weg.
     */
    weitereSkizzen: uuid("weitere_skizzen").array().notNull().default(sql`'{}'::uuid[]`),
    /** Nur bei der Person (Ticket 263): Text, den sie angestrichen hat und mit der Nachricht schickte. */
    zitate: jsonb("zitate").$type<Zitat[]>().notNull().default([]),
    /**
     * Nur bei Turny: was er tat, während er die Nachricht schrieb, Ticket 77. Geht nie an das Modell, darum bleibt der
     * Anfang des Verlaufs für den Cache gleich.
     */
    arbeitsschritte: jsonb("arbeitsschritte").$type<Arbeitsschritt[]>().notNull().default([]),
    /**
     * Die Nachricht gehört zum Nebenkontext, zum Gespräch über den Plan oder nach einer Abweichung (Tickets 222 und 554):
     * ein grauer Block im Verlauf, den Turny beim Lernen nicht liest. Leer im Lerngespräch.
     */
    neben: text("neben", { enum: werteliste(nebenSchema.options) }),
  },
  (t) => [
    index("nachricht_person_id_idx").on(t.personId, t.nr),
    index("nachricht_session_id_idx").on(t.sessionId, t.nr),
    unique("nachricht_id_person_id_eindeutig").on(t.id, t.personId),
    foreignKey({
      name: "nachricht_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "nachricht_schritt_fk",
      columns: [t.schrittId, t.personId],
      foreignColumns: [schritt.id, schritt.personId],
      // Ticket 553: Ein unterbrochenes Stück trägt schon Gespräch. Fällt es beim Ordnen des Plans weg, bleibt das Gespräch.
      // In der Migration als SET NULL (schritt_id): person_id bleibt.
    }).onDelete("set null"),
    foreignKey({
      name: "nachricht_skizze_fk",
      columns: [t.skizzeId, t.personId],
      foreignColumns: [skizze.id, skizze.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ein Modellaufruf, siehe 02-datenmodell.md. Das Gateway schreibt nach jedem Aufruf eine Zeile.
 * `eingabe_tokens` zählt alle Eingabe-Tokens, auch die aus dem Cache gelesenen und die in den Cache geschriebenen.
 * Die API meldet diese drei getrennt, ihre Summe ist die ganze Eingabe.
 * Die Summe von `kosten_dollar` seit Wochenbeginn prüft das Kostenlimit.
 * `session_id` ist leer bei Aufrufen ausserhalb einer Session.
 */
export const tokenverbrauch = pgTable(
  "tokenverbrauch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    anbieter: text("anbieter", { enum: werteliste(verbrauchAnbieterSchema.options) }).notNull(),
    modell: text("modell").notNull(),
    zweck: text("zweck", { enum: werteliste(zweckDesAufrufsSchema.options) }).notNull(),
    // Leer heisst: Der Anbieter meldet den Wert nicht. Nicht 0, siehe Ticket 43.
    eingabeTokens: integer("eingabe_tokens"),
    cacheGelesenTokens: integer("cache_gelesen_tokens"),
    cacheGeschriebenTokens: integer("cache_geschrieben_tokens"),
    ausgabeTokens: integer("ausgabe_tokens"),
    /**
     * Dauer der Tonaufnahme in Sekunden, nur bei Deepgram (Ticket 203): Deepgram rechnet nach Dauer ab, nicht nach Tokens.
     * Die Token-Spalten bleiben dann leer. Leer bei allen übrigen Anbietern.
     */
    tonSekunden: real("ton_sekunden"),
    /**
     * Kosten des Aufrufs in Dollar, beim Aufruf aus den Tokens und dem Preis des Modells gerechnet (Ticket 05).
     * Gespeichert statt bei jedem Lesen neu gerechnet, damit spätere Preisänderungen alte Aufrufe nicht verändern.
     */
    kostenDollar: numeric("kosten_dollar", { mode: "number" }),
    /**
     * Wer den Aufruf bezahlt hat, ADR 0007, Ticket 51. Das Kostenlimit zählt nur Aufrufe im Modus "turned".
     * Leere `kosten_dollar` gibt es im Modus "eigenerSchluessel", wenn der Modellkatalog für das Modell keinen Preis
     * nennt, bei Jev (Anbieter "typesafe"), wenn seine Antwort keine Tokens meldet (Ticket 133), und in den Modi
     * "claudeCode" (Ticket 466) "chatgpt" (Ticket 584) und "lokal" (Ticket 634) immer: Niemand rechnet dort nach Tokens ab.
     */
    modus: text("modus", { enum: werteliste(modusSchema.options) }).notNull().default("turned"),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Die Session, für die der Aufruf war. Ohne Fremdschlüssel: Der Verbrauch bleibt, auch wenn die Session gelöscht
     * wird, sonst sänke das Kostenlimit der Woche.
     */
    sessionId: uuid("session_id"),
  },
  (t) => [index("tokenverbrauch_person_id_idx").on(t.personId, t.zeitpunkt)],
);

/**
 * Ein Ordner, den die Person selbst anlegt, etwa für ein Studienjahr. Ordner sind beliebig tief verschachtelt
 * (02-datenmodell.md, "Ordnung", Ticket 98); `oberordnerId` leer heisst: oberste Ebene. Dass ein Ordner nie in sich
 * selbst liegt, auch nicht über Unterordner, prüft ordner.ts beim Verschieben.
 * `reihenfolge` ordnet alle Ordner einer Person in der Seitenleiste, Geschwister in dieser Reihenfolge; ein neuer kommt ans Ende.
 *
 * Ticket 577: Mit `themaId` ist es ein Ordner innerhalb dieses Themas, für dessen Sessions, eigene Notizen und Skizzen.
 * Der Trigger `ordner_im_selben_thema` (Migration dieses Tickets) hält die Regel für alle Tabellen mit Ordner: Eine Zeile
 * liegt nur in einem Ordner desselben Themas, ohne Thema nur in einem gewöhnlichen Ordner. Die Rolle der App darf
 * `thema_id` eines Ordners nicht ändern, darum genügt die Prüfung an der Zeile, die hineinkommt.
 */
export const ordner = pgTable(
  "ordner",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    oberordnerId: uuid("oberordner_id"),
    /** Ticket 577: das Thema, in dem der Ordner liegt. Leer bei einem gewöhnlichen Ordner. */
    themaId: uuid("thema_id"),
    name: text("name").notNull(),
    reihenfolge: integer("reihenfolge").notNull(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 190: seit wann die Zeile im Papierkorb liegt, leer ausserhalb. Siehe src/server/papierkorb.ts. Die
     * Row-Level Security blendet mit ihr auch abhängige Zeilen aus, etwa Lernziele eines Themas oder das Gespräch einer Session.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /** Ticket 190: Ordner oder Thema, mit dem die Zeile in den Papierkorb ging. Leer, wenn die Person sie selbst löschte. */
    geloeschtMit: uuid("geloescht_mit"),
  },
  (t): PgTableExtraConfigValue[] => [
    index("ordner_person_id_idx").on(t.personId),
    // Ziel der Fremdschlüssel von thema, notiz, dokument und ordner: alles liegt nur in einem Ordner derselben Person.
    unique("ordner_id_person_id_eindeutig").on(t.id, t.personId),
    check("ordner_nicht_in_sich", sql`${t.oberordnerId} IS DISTINCT FROM ${t.id}`),
    foreignKey({
      name: "ordner_oberordner_fk",
      columns: [t.oberordnerId, t.personId],
      foreignColumns: [t.id, t.personId],
    }),
    index("ordner_thema_id_idx").on(t.themaId),
    foreignKey({
      name: "ordner_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ticket 251: der Platz eines Themas, einer eigenen Notiz, eines Dokuments oder einer Session unter den Geschwistern im
 * Reiter "Ordner". Eine Tabelle für vier Arten, darum ohne Fremdschlüssel auf den Eintrag: Der Platz eines gelöschten
 * Eintrags bleibt ohne Wirkung stehen und geht mit dem Konto.
 */
export const leistenplatz = pgTable(
  "leistenplatz",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    eintragId: uuid("eintrag_id").notNull(),
    platz: integer("platz").notNull(),
  },
  (t) => [primaryKey({ name: "leistenplatz_pk", columns: [t.personId, t.eintragId] })],
);

/**
 * Eine eigene Notiz, siehe 02-datenmodell.md und GLOSSARY "Eigene Notiz" (Ticket 96). `inhalt` ist BlockNote-JSON und
 * verlustfrei. `markdown` erzeugt der Server bei jedem Speichern aus `inhalt`, verlustbehaftet, für Suche und Turny.
 * Thema und Herkunft im Gespräch setzt "Speichern" unter einer Antwort von Turny (Ticket 104). Ohne Thema und Ordner
 * liegt die Notiz unter "Nicht zugeordnet".
 */
export const notiz = pgTable(
  "notiz",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    titel: text("titel").notNull().default(""),
    inhalt: jsonb("inhalt").$type<NotizBlock[]>().notNull().default([]),
    markdown: text("markdown").notNull().default(""),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
    /** Das Thema, in dem die Notiz liegt. Löscht die Person das Thema, bleibt die Notiz. */
    themaId: uuid("thema_id"),
    /**
     * Ticket 98: der Ordner, in dem die Notiz liegt. Thema und Ordner beide leer: unter "Nicht zugeordnet". Mit Thema ist
     * es ein Ordner dieses Themas (Ticket 577).
     */
    ordnerId: uuid("ordner_id"),
    /**
     * Ticket 104: die Antwort von Turny, aus der die Notiz über "Speichern" entstand. Leer bei einer Notiz, die die
     * Person selbst angelegt hat. Höchstens eine Notiz pro Antwort, ein zweites "Speichern" findet sie wieder.
     */
    herkunftNachrichtId: uuid("herkunft_nachricht_id"),
    /**
     * Ticket 99: Zeitpunkt, zu dem die Person die Zeile in den Papierkorb gelegt hat. Leer heisst: nicht im Papierkorb.
     * Eine Regel der Row-Level Security blendet Zeilen im Papierkorb für turned_app aus, siehe `papierkorb.ts`.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /** Ticket 190: Ordner oder Thema, mit dem die Zeile in den Papierkorb ging. Leer, wenn die Person sie selbst löschte. */
    geloeschtMit: uuid("geloescht_mit"),
    /**
     * Ticket 204, ADR 0009: Die Notiz ist der Inhalt dieser Mitschrift, keine eigene Notiz. Sie steht in keiner Liste der
     * eigenen Notizen, liegt nie in einem Ordner oder Thema und geht mit ihrer Mitschrift. Leer: eine eigene Notiz.
     */
    mitschriftId: uuid("mitschrift_id"),
  },
  (t) => [
    index("notiz_person_id_idx").on(t.personId, t.angelegtAm),
    unique("notiz_mitschrift_eindeutig").on(t.mitschriftId),
    check("notiz_mitschrift_ohne_ort", sql`${t.mitschriftId} IS NULL OR (${t.themaId} IS NULL AND ${t.ordnerId} IS NULL)`),
    foreignKey({
      name: "notiz_mitschrift_fk",
      columns: [t.mitschriftId, t.personId],
      foreignColumns: [mitschrift.id, mitschrift.personId],
    }).onDelete("cascade"),
    unique("notiz_id_person_id_eindeutig").on(t.id, t.personId),
    unique("notiz_herkunft_eindeutig").on(t.herkunftNachrichtId),
    foreignKey({
      name: "notiz_ordner_fk",
      columns: [t.ordnerId, t.personId],
      foreignColumns: [ordner.id, ordner.personId],
    }),
    foreignKey({
      name: "notiz_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "notiz_herkunft_fk",
      columns: [t.herkunftNachrichtId, t.personId],
      foreignColumns: [nachricht.id, nachricht.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ein Diagramm unter Inhalte, Diagramme (Ticket 152): Mermaid-Code mit Titel. Es entsteht über "Eigenes Diagramm" oder
 * über "Speichern" unter einer Antwort von Turny (Ticket 104). Dann merkt es sich die Antwort und die Stelle des
 * Diagramms darin, ab 0. Höchstens ein Diagramm pro Stelle, ein zweites "Speichern" findet es wieder.
 */
export const diagramm = pgTable(
  "diagramm",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    titel: text("titel").notNull().default(""),
    mermaid: text("mermaid").notNull(),
    herkunftNachrichtId: uuid("herkunft_nachricht_id"),
    herkunftStelle: integer("herkunft_stelle").notNull().default(0),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 99: Zeitpunkt, zu dem die Person die Zeile in den Papierkorb gelegt hat. Leer heisst: nicht im Papierkorb.
     * Eine Regel der Row-Level Security blendet Zeilen im Papierkorb für turned_app aus, siehe `papierkorb.ts`.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
  },
  (t) => [
    index("diagramm_person_id_idx").on(t.personId, t.angelegtAm),
    unique("diagramm_id_person_id_eindeutig").on(t.id, t.personId),
    unique("diagramm_herkunft_eindeutig").on(t.herkunftNachrichtId, t.herkunftStelle),
    foreignKey({
      name: "diagramm_herkunft_fk",
      columns: [t.herkunftNachrichtId, t.personId],
      foreignColumns: [nachricht.id, nachricht.personId],
    }).onDelete("set null"),
  ],
);

/** Bildarten, die eine eigene Notiz zeigt. Der Server erkennt sie am Inhalt der Datei, nicht an Endung oder Angabe. */
export const NOTIZ_BILD_ARTEN = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/**
 * Ein Bild in einer eigenen Notiz (Ticket 112). Die Datei liegt in der Ablage wie die der Dokumente, unter Person und
 * `id`. Die Notiz verweist im BlockNote-JSON über die Adresse `/api/notiz-bilder/<id>` darauf. Das Bild hängt an der
 * Notiz, in die es hochgeladen wurde; die Zeile bleibt, auch wenn die Person das Bild aus dem Text löscht.
 */
export const notizBild = pgTable(
  "notiz_bild",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    notizId: uuid("notiz_id").notNull(),
    art: text("art", { enum: NOTIZ_BILD_ARTEN }).notNull(),
    groesse: integer("groesse").notNull(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 99 (aus Ticket 112), Ticket 192: seit wann der Inhalt der Notiz das Bild nicht mehr zeigt. Leer heisst: Die
     * Notiz zeigt es. Sonst liegt das Bild als eigener Eintrag im Papierkorb, nach 30 Tagen löscht das Aufräumen Zeile
     * und Datei.
     */
    entferntAm: timestamp("entfernt_am", { withTimezone: true }),
    /** Ticket 192: der Block des Bildes, wie er im Text stand, für "Wiederherstellen". Leer bei Bildern, die nie im Text standen. */
    entferntBlock: jsonb("entfernt_block").$type<NotizBlock>(),
    /** Ticket 192: der Block, nach dem das Bild im Text stand. Leer: Es stand am Anfang seiner Liste von Blöcken. */
    entferntNach: text("entfernt_nach"),
  },
  (t) => [
    index("notiz_bild_notiz_id_idx").on(t.notizId),
    index("notiz_bild_person_id_idx").on(t.personId),
    // Mit person_id: nur zu einer Notiz derselben Person, wie bei markierung.
    foreignKey({
      name: "notiz_bild_notiz_fk",
      columns: [t.notizId, t.personId],
      foreignColumns: [notiz.id, notiz.personId],
    }).onDelete("cascade"),
  ],
);

/** Arten von Zielen eines Links, Regel "Links" in 02-datenmodell.md. Bisher setzt die Oberfläche nur Links auf Notizen. */
export const LINK_ZIEL_ARTEN = ["notiz", "mitschrift", "lernziel", "dokumentseite", "markierung", "diagramm"] as const;

/**
 * Ein Link, den die Person in eine eigene Notiz gesetzt hat (Ticket 100, Regel "Links" in 02-datenmodell.md). Der Server
 * führt die Zeilen bei jedem Speichern aus dem Inhalt der Notiz nach; die Wahrheit steht im BlockNote-JSON. `zielId`
 * hat keinen Fremdschlüssel, weil das Ziel je nach Art in einer anderen Tabelle liegt. `anker` ist bei einer Notiz die
 * Block-ID der Überschrift, leer heisst: die ganze Notiz.
 */
export const link = pgTable(
  "link",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    notizId: uuid("notiz_id").notNull(),
    zielArt: text("ziel_art", { enum: LINK_ZIEL_ARTEN }).notNull(),
    zielId: uuid("ziel_id").notNull(),
    anker: text("anker").notNull().default(""),
  },
  (t) => [
    index("link_notiz_id_idx").on(t.notizId),
    index("link_ziel_idx").on(t.zielArt, t.zielId),
    unique("link_eindeutig").on(t.notizId, t.zielArt, t.zielId, t.anker),
    foreignKey({
      name: "link_notiz_fk",
      columns: [t.notizId, t.personId],
      foreignColumns: [notiz.id, notiz.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Thema mit seinem Rahmen, siehe 02-datenmodell.md, "Rahmen eines Themas".
 * Leerer Text in einem Feld des Rahmens heisst: nicht gesetzt.
 * `kurzbeschreibung` schreibt Turny, sobald Material und Lernziele stehen (03-lernablauf.md). Leer heisst: noch keine.
 */
export const thema = pgTable(
  "thema",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** Leer heisst: ohne Ordner. */
    ordnerId: uuid("ordner_id"),
    name: text("name").notNull(),
    zweck: text("zweck", { enum: werteliste(zweckSchema.options) }).notNull(),
    // Eine Spalte pro Textfeld des Rahmens, Name in snake_case, etwa exakt_werte.
    ...proTextfeld((feld) => text(snakeCase(feld)).notNull().default("")),
    /** Startwert neuer Sessions, Ticket 87. Leer heisst: nicht gesetzt, eine neue Session startet mit "strikt". */
    materialtreue: text("materialtreue", { enum: werteliste(materialtreueSchema.options) }),
    /** Ticket 174: "Turny hält sich daran" auf der Themenseite. Aus: Turny bekommt die Textfelder des Rahmens nicht. */
    rahmenAn: boolean("rahmen_an").notNull().default(true),
    /** Ticket 420: Zahlen, die Turny zur Umschreibung unter Exakt-Werte im Material fand, siehe src/server/exakt-werte.ts. */
    exaktVorschlaege: jsonb("exakt_vorschlaege").$type<ExaktVorschlag[]>().notNull().default([]),
    /** Ticket 555: Fachzeichen, die Turned mit den Lernzielen nach dem Material vorschlug, siehe src/server/fachzeichen.ts. */
    fachzeichenVorschlag: jsonb("fachzeichen_vorschlag").$type<ThemaFachzeichen[]>().notNull().default([]),
    /** Ticket 555: die Wahl der Person in "Rahmen". Leer heisst: Der Vorschlag gilt. */
    fachzeichen: jsonb("fachzeichen").$type<ThemaFachzeichen[]>(),
    kurzbeschreibung: text("kurzbeschreibung").notNull().default(""),
    /** Ticket 42: Startwerte und ausgeblendete Knöpfe, wenn das Thema als Kopie eines E-Learnings entstand. Sonst leer. */
    eLearning: jsonb("e_learning").$type<ThemaAusELearning>(),
    /**
     * Ticket 341: Verhältnis der von der Person angepassten zur geschätzten Zeit bis alles sitzt. Leer heisst: die Schätzung
     * von Turned gilt.
     */
    lernzeitFaktor: real("lernzeit_faktor"),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 190: seit wann die Zeile im Papierkorb liegt, leer ausserhalb. Siehe src/server/papierkorb.ts. Die
     * Row-Level Security blendet mit ihr auch abhängige Zeilen aus, etwa Lernziele eines Themas oder das Gespräch einer Session.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /** Ticket 190: Ordner oder Thema, mit dem die Zeile in den Papierkorb ging. Leer, wenn die Person sie selbst löschte. */
    geloeschtMit: uuid("geloescht_mit"),
  },
  (t) => [
    index("thema_person_id_idx").on(t.personId),
    // Ziel der Fremdschlüssel von termin und dokument: Beide gehören nur zu einem Thema derselben Person.
    unique("thema_id_person_id_eindeutig").on(t.id, t.personId),
    // Mit person_id im Schlüssel: Fremdschlüssel prüft Postgres ohne Row-Level Security,
    // ein Schlüssel nur auf ordner_id liesse ein Thema in den Ordner einer anderen Person.
    foreignKey({
      name: "thema_ordner_fk",
      columns: [t.ordnerId, t.personId],
      foreignColumns: [ordner.id, ordner.personId],
    }),
  ],
);

/** Ticket 583: wann die Person lernen kann, eine Zeile je Person (`planungZeitSchema`). Gehört zu keinem Thema. */
export const planung = pgTable("planung", {
  personId: text("person_id")
    .primaryKey()
    .references(() => person.id, { onDelete: "cascade" }),
  von: date("von", { mode: "string" }),
  bis: date("bis", { mode: "string" }),
  gesperrt: jsonb("gesperrt").$type<PlanungZeit["gesperrt"]>().notNull(),
  /** Leer: keine Grenze (Ticket 594). */
  maxStunden: real("max_stunden"),
  ausnahmen: jsonb("ausnahmen").$type<PlanungZeit["ausnahmen"]>().notNull(),
  /** Reserve von 20 Prozent der Lernzeit, zu Beginn an (Ticket 598). */
  reserve: boolean("reserve").notNull().default(true),
  /** Ticket 661: ab diesem Tag zählt nicht gelernte Planzeit für "Neu verteilen". Leer: noch kein bestätigter Plan. */
  offenAb: date("offen_ab", { mode: "string" }),
});

/**
 * Ticket 583: der Teil der Planung zu einem Thema: Stunden, Ziel und Umsetzung in den Worten der Person. Je Thema
 * höchstens einer ausserhalb des Papierkorbs. Turny, die Suche und Freunde lesen diese Tabelle nie.
 */
export const planungThema = pgTable(
  "planung_thema",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    themaId: uuid("thema_id").notNull(),
    /** Schätzung der Person. Leer: noch nicht eingegeben. */
    stunden: real("stunden"),
    /** Wie sich die Lernzeit über die Tage verteilt (Ticket 670). */
    verteilung: text("verteilung", { enum: werteliste(verteilungSchema.options) }).notNull().default("anfang"),
    zielErkennbar: text("ziel_erkennbar").notNull().default(""),
    zielWichtig: text("ziel_wichtig").notNull().default(""),
    zielNutzen: text("ziel_nutzen").notNull().default(""),
    zielProblem: text("ziel_problem").notNull().default(""),
    hindernisse: text("hindernisse").notNull().default(""),
    pruefer: text("pruefer").notNull().default(""),
    ausloeser: text("ausloeser").notNull().default(""),
    vorankommen: text("vorankommen").notNull().default(""),
    naechsterSchritt: text("naechster_schritt").notNull().default(""),
    /**
     * Der Tag, an dem der Teil entstand oder aus dem Papierkorb zurückkam. Ein Termin, der davor endete, bringt ihn nicht
     * in den Papierkorb (src/server/planung.ts).
     */
    termineAb: date("termine_ab", { mode: "string" }).notNull(),
    /** Der Tag, an dem die Person einen Endtermin des Themas mit "Erledigt" abhakte (Ticket 595). Der Termin selbst ist gelöscht. */
    erledigtAm: date("erledigt_am", { mode: "string" }),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /** Papierkorb wie bei `notiz`, siehe `papierkorb.ts`. */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
  },
  (t) => [
    unique("planung_thema_id_person_id_eindeutig").on(t.id, t.personId),
    uniqueIndex("planung_thema_je_thema_idx")
      .on(t.personId, t.themaId)
      .where(sql`${t.geloeschtAm} IS NULL`),
    foreignKey({
      name: "planung_thema_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ticket 669, entschieden am 29.12.2026 vom Gründer: die geplanten Minuten eines Lerntermins der Planung, den die Person
 * mit "Erledigt" abhakte. Der Termin selbst ist gelöscht, für das Planungsziel seines Tages zählt er weiter.
 */
export const planErledigt = pgTable(
  "plan_erledigt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    planungThemaId: uuid("planung_thema_id").notNull(),
    datum: date("datum", { mode: "string" }).notNull(),
    minuten: integer("minuten").notNull(),
  },
  (t) => [
    index("plan_erledigt_person_idx").on(t.personId, t.datum),
    foreignKey({
      name: "plan_erledigt_planung_fk",
      columns: [t.planungThemaId, t.personId],
      foreignColumns: [planungThema.id, planungThema.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Termin: Prüfung, Abgabe, Lerntermin, persönlicher Meilenstein oder übriger Termin, siehe 02-datenmodell.md.
 * Ticket 389, entschieden am 22.12.2026 vom Gründer: Thema oder keines, Priorität wie beim Todo, Anfang und optional
 * Ende, je mit Datum und optional Uhrzeit, für alle Arten. Export als ICS-Datei.
 */
export const termin = pgTable(
  "termin",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** Leer: Termin ohne Thema. Er wirkt dann nicht auf "Wiederholen". */
    themaId: uuid("thema_id"),
    name: text("name").notNull(),
    art: text("art", { enum: werteliste(terminArtSchema.options) }).notNull(),
    /** Stufen der Todo-Priorität. Ordnet nur die Anzeige, wirkt nicht aufs Lernen. */
    prioritaet: text("prioritaet", { enum: werteliste(todoPrioritaetSchema.options) }).notNull().default("normal"),
    /** Anfang. Bei einer Prüfung über mehrere Tage zählt dieser Tag für "Wiederholen". */
    datum: date("datum", { mode: "string" }).notNull(),
    /** Ortszeit der Person ohne Zeitzone. */
    uhrzeit: time("uhrzeit"),
    /** Ende, leer: ein Zeitpunkt oder ein einzelner Tag. */
    endeDatum: date("ende_datum", { mode: "string" }),
    endeUhrzeit: time("ende_uhrzeit"),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /** Ticket 583: der Teil der Planung, der diesen Lerntermin eintrug. Ein neuer Vorschlag ersetzt die künftigen davon. */
    planungThemaId: uuid("planung_thema_id"),
    /** Ticket 583: mit diesem Teil der Planung liegt der Termin im Papierkorb. Leer ausserhalb. */
    geloeschtMit: uuid("geloescht_mit"),
  },
  (t) => [
    // Vergangene Lerntermine bleiben, wenn der Teil der Planung endgültig weg ist. Die Migration nennt nur diese Spalte.
    foreignKey({
      name: "termin_planung_fk",
      columns: [t.planungThemaId, t.personId],
      foreignColumns: [planungThema.id, planungThema.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "termin_geloescht_mit_fk",
      columns: [t.geloeschtMit, t.personId],
      foreignColumns: [planungThema.id, planungThema.personId],
    }).onDelete("cascade"),
    check("termin_endzeit_nur_mit_enddatum", sql`${t.endeUhrzeit} IS NULL OR ${t.endeDatum} IS NOT NULL`),
    check("termin_ende_nach_anfang", sql`${t.endeDatum} IS NULL OR ${t.endeDatum} >= ${t.datum}`),
    index("termin_person_id_idx").on(t.personId, t.datum),
    // Mit person_id im Schlüssel, wie bei thema und ordner: Postgres prüft Fremdschlüssel ohne Row-Level Security.
    // Ohne Thema prüft Postgres den Schlüssel nicht (MATCH SIMPLE).
    foreignKey({
      name: "termin_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ticket 531: der eigene Text einer Person zu einem Abschnitt von Turnys Anweisungen, höchstens einer je Abschnitt. Ohne
 * Zeile gilt das Original aus src/server/anweisungen.ts.
 */
export const anweisung = pgTable(
  "anweisung",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    schluessel: text("schluessel", { enum: werteliste(anweisungSchluesselSchema.options) }).notNull(),
    text: text("text").notNull(),
    /** Aus: Es gilt das Original, der Text bleibt gespeichert. */
    aktiv: boolean("aktiv").notNull().default(true),
    /** Fingerabdruck des Originals beim Speichern. Weicht er ab, hat ein Update das Original geändert. */
    originalFassung: text("original_fassung").notNull(),
    geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.schluessel] })],
);

/**
 * Ticket 484: Vorlagen für Filter und Reihenfolge der Übersicht. Eine Zeile je eigener Vorlage und je Lernphase von
 * Turned, die die Person geändert hat. Eine Lernphase ohne Zeile gilt wie in `LERNPHASEN` (src/shared/wiederhol-filter.ts).
 */
export const uebersichtVorlage = pgTable(
  "uebersicht_vorlage",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** Bei einer Lernphase von Turned deren Kennung, etwa "aktiv", sonst eine UUID. */
    id: text("id").notNull().default(sql`gen_random_uuid()::text`),
    /** null: Der Name der Lernphase folgt der Sprache. */
    name: text("name"),
    fokus: text("fokus", { enum: werteliste(wiederholFokusSchema.options) }),
    tiefe: text("tiefe", { enum: werteliste(wiederholTiefeSchema.options) }).notNull(),
    /** Minuten pro Durchgang. */
    zeit: integer("zeit").$type<Vorlagenwerte["zeit"]>().notNull(),
    /** Zeilen in der Übersicht, null: alle. */
    eintraege: integer("eintraege").$type<Vorlagenwerte["eintraege"]>(),
    folge: text("folge", { enum: werteliste(wiederholFolgeSchema.options) }).notNull(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.id] })],
);

/**
 * Ticket 393: ein externer Kalender, den die Person über einen iCal-Link verbunden hat. Turned liest den Link nur.
 * Der Link ist ein Geheimnis der Person: Wer ihn kennt, sieht ihren Kalender. Er steht in keiner Antwort, keiner Meldung,
 * keinem Protokoll und nicht im Datenexport. "Trennen" löscht die Zeile und mit ihr alle übernommenen Termine.
 */
export const externerKalender = pgTable(
  "externer_kalender",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    link: text("link").notNull(),
    /** X-WR-CALNAME aus der Datei, sonst "iCal". Die Quelle der Termine im Kalender. */
    name: text("name").notNull(),
    /** Beginn des letzten Abrufs. Gesetzt vor dem Abruf, so lesen zwei offene Tabs nicht zugleich. */
    abgerufenAm: timestamp("abgerufen_am", { withTimezone: true }).notNull().defaultNow(),
    /** Ticket 594: Der letzte Abruf ist gescheitert. Die Planung sagt es, der Grund steht nirgends. */
    veraltet: boolean("veraltet").notNull().default(false),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("externer_kalender_id_person_id_eindeutig").on(t.id, t.personId),
    index("externer_kalender_person_id_idx").on(t.personId),
  ],
);

/** Ticket 393: ein Termin aus einem externen Kalender. Nur Titel und Zeit, in der Ortszeit der Person ohne Zone. */
export const externerTermin = pgTable(
  "externer_termin",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    kalenderId: uuid("kalender_id").notNull(),
    name: text("name").notNull(),
    datum: date("datum", { mode: "string" }).notNull(),
    uhrzeit: time("uhrzeit"),
    endeDatum: date("ende_datum", { mode: "string" }),
    endeUhrzeit: time("ende_uhrzeit"),
  },
  (t) => [
    index("externer_termin_person_id_idx").on(t.personId, t.datum),
    // Mit person_id im Schlüssel wie bei termin: nur ein Kalender derselben Person.
    foreignKey({
      name: "externer_termin_kalender_fk",
      columns: [t.kalenderId, t.personId],
      foreignColumns: [externerKalender.id, externerKalender.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Todo der Person (Ticket 108, 02-datenmodell.md, GLOSSARY "Todo"). Mit `faellig` steht es im Kalender und in der
 * ICS-Datei, ist aber kein Termin. Ort wie eine eigene Notiz: Ordner, Thema oder keiner. Löschen legt in den Papierkorb.
 */
export const todo = pgTable(
  "todo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    titel: text("titel").notNull(),
    zustand: text("zustand", { enum: werteliste(todoZustandSchema.options) }).notNull().default("offen"),
    /** Todo-Priorität, nicht die Lernziel-Priorität. Ordnet nur die Liste der Todos; Turny liest sie nie. */
    todoPrioritaet: text("todo_prioritaet", { enum: werteliste(todoPrioritaetSchema.options) }).notNull().default("normal"),
    faellig: date("faellig", { mode: "string" }),
    /** Ortszeit der Person ohne Zeitzone, wie beim Lerntermin. Nur mit `faellig`. */
    uhrzeit: time("uhrzeit"),
    /**
     * Ticket 461, entschieden am 24.12.2026 vom Gründer: die eingeplante Zeit, getrennt von der Fälligkeit und auch ohne
     * sie. Ohne `ende` ein Zeitpunkt oder ein Tag. Die Uhrzeiten vergleicht `todoZeitFehler`, hier stehen nur die Tage.
     */
    anfang: date("anfang", { mode: "string" }),
    anfangUhrzeit: time("anfang_uhrzeit"),
    ende: date("ende", { mode: "string" }),
    endeUhrzeit: time("ende_uhrzeit"),
    /** Das Thema, in dem das Todo liegt. Löscht die Person das Thema, bleibt das Todo, wie eine Notiz. */
    themaId: uuid("thema_id"),
    ordnerId: uuid("ordner_id"),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /** Papierkorb wie bei `notiz`, siehe `papierkorb.ts`. */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /** Ticket 190: Ordner oder Thema, mit dem die Zeile in den Papierkorb ging. Leer, wenn die Person sie selbst löschte. */
    geloeschtMit: uuid("geloescht_mit"),
    /**
     * Ticket 359: Tages-Todo (GLOSSARY), gesetzt heisst es gilt für diesen Tag der Person, ohne Datum und Uhrzeit. Die
     * Regeln stehen in src/server/tages-todos.ts.
     */
    tag: date("tag", { mode: "string" }),
    /** Ticket 359: wie oft die Person das Tages-Todo zurückgeholt hat. */
    zurueckholungen: integer("zurueckholungen").notNull().default(0),
    /** Ticket 359: Tag des Öffnens, an dem das graue Tages-Todo angeboten war. Bei seinem Ende geht es in den Papierkorb. */
    angebotenAm: date("angeboten_am", { mode: "string" }),
  },
  (t) => [
    index("todo_person_id_idx").on(t.personId, t.angelegtAm),
    check("todo_tages_todo_ohne_datum", sql`${t.tag} IS NULL OR (${t.faellig} IS NULL AND ${t.anfang} IS NULL)`),
    check("todo_ein_ort", sql`${t.themaId} IS NULL OR ${t.ordnerId} IS NULL`),
    check("todo_uhrzeit_nur_mit_datum", sql`${t.uhrzeit} IS NULL OR ${t.faellig} IS NOT NULL`),
    check("todo_eingeplant_bis_faellig", sql`${t.faellig} IS NULL OR coalesce(${t.ende}, ${t.anfang}, ${t.faellig}) <= ${t.faellig}`),
    check("todo_ende_nach_anfang", sql`${t.ende} IS NULL OR (${t.anfang} IS NOT NULL AND ${t.anfang} <= ${t.ende})`),
    check("todo_endzeit_nur_mit_ende", sql`${t.endeUhrzeit} IS NULL OR ${t.ende} IS NOT NULL`),
    check("todo_anfangszeit_nur_mit_anfang", sql`${t.anfangUhrzeit} IS NULL OR ${t.anfang} IS NOT NULL`),
    foreignKey({
      name: "todo_ordner_fk",
      columns: [t.ordnerId, t.personId],
      foreignColumns: [ordner.id, ordner.personId],
    }),
    foreignKey({
      name: "todo_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ein PDF, Text oder Transkript, siehe 02-datenmodell.md, Tabelle dokument. Es gehört einem Thema oder einer Session
 * ohne Thema (Ticket 68). Ohne beides liegt es in einem Ordner (Ticket 98) oder unter "Nicht zugeordnet", hochgeladen bei
 * Thema "Keine" (Ticket 81). Wem es gehört und wo es liegt, beantwortet nur dokumente/besitz.ts.
 */
export const dokument = pgTable(
  "dokument",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** Leer bei einem Dokument ohne Thema. */
    themaId: uuid("thema_id"),
    /** Die Session ohne Thema, der das Dokument gehört. Leer, wenn es einem Thema gehört oder noch wartet. */
    sessionId: uuid("session_id"),
    /**
     * Ticket 98: der Ordner, in dem ein Dokument ohne Thema und Session liegt. Leer und ohne Besitzer: unter "Nicht
     * zugeordnet". Turny liest es erst, wenn die Person es einer Session oder einem Thema gibt; dann wird es leer.
     */
    ordnerId: uuid("ordner_id"),
    art: text("art", { enum: werteliste(dokumentartSchema.options) }).notNull(),
    zeitstempelformat: text("zeitstempelformat", { enum: werteliste(zeitstempelformatSchema.options) }),
    zeitstempelBeispiel: text("zeitstempel_beispiel"),
    zeitstempelPosition: text("zeitstempel_position", { enum: werteliste(zeitstempelPositionSchema.options) }),
    dateiname: text("dateiname").notNull(),
    /**
     * Ticket 303: die Adresse eines Funds aus "Externe Evidenz suchen". Gesetzt nur bei einem Text-Dokument, das der
     * Server aus dem Fund anlegt, sonst leer.
     */
    webadresse: text("webadresse"),
    /**
     * Ticket 493: der Auszug der Probe-PDFs (`Auszug.id` in src/shared/probe-pdfs.ts), den der Server ins Thema gelegt
     * hat, sonst leer. Daran erkennt der Code ein Thema nur mit Probe-PDFs und liefert dessen Lernziele mit.
     */
    probeAuszug: text("probe_auszug"),
    seitenzahl: integer("seitenzahl").notNull(),
    /** Ticket 66: die erste hochgeladene Seite im Original, wenn die Person nur einen Seitenbereich eines PDFs hochlud. */
    ersteSeite: integer("erste_seite").notNull().default(1),
    /** Ticket 629: die Seiten im Original, nur wenn die gewählten Seiten Lücken haben. Umrechnung in src/shared/seitenbereich.ts. */
    originalseiten: jsonb("originalseiten").$type<number[]>(),
    /**
     * Ticket 66: die Seiten mit eigenem Bild, gezählt im Original, wie der Browser sie am ganzen PDF bestimmt hat. Leer
     * bei einem ganzen PDF, dann bestimmt der Worker sie selbst.
     */
    bildseiten: jsonb("bildseiten").$type<number[]>(),
    seitenregeln: integer("seitenregeln"),
    woerter: integer("woerter"),
    nichtVertraulichAm: timestamp("nicht_vertraulich_am", { withTimezone: true }).notNull(),
    nichtVertraulichFassung: text("nicht_vertraulich_fassung").notNull(),
    status: text("status", { enum: werteliste(einlesestatusSchema.options) }).notNull().default("wird_eingelesen"),
    inhaltsverzeichnis: jsonb("inhaltsverzeichnis").$type<Inhaltseintrag[]>().notNull().default([]),
    hochgeladenAm: timestamp("hochgeladen_am", { withTimezone: true }).notNull().defaultNow(),
    /** Ticket 189: seit wann das Dokument im Papierkorb liegt, leer ausserhalb. Siehe src/server/papierkorb.ts. */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /** Ticket 190: Ordner oder Thema, mit dem die Zeile in den Papierkorb ging. Leer, wenn die Person sie selbst löschte. */
    geloeschtMit: uuid("geloescht_mit"),
  },
  (t) => [
    index("dokument_person_id_idx").on(t.personId),
    // Dieselbe Datei darf mehrmals vorkommen, jede ist ein eigenes Dokument (Ticket 74).
    unique("dokument_id_person_id_eindeutig").on(t.id, t.personId),
    check("dokument_ein_besitzer", sql`${t.themaId} IS NULL OR ${t.sessionId} IS NULL`),
    check("dokument_ordner_ohne_besitzer", sql`${t.ordnerId} IS NULL OR (${t.themaId} IS NULL AND ${t.sessionId} IS NULL)`),
    foreignKey({
      name: "dokument_ordner_fk",
      columns: [t.ordnerId, t.personId],
      foreignColumns: [ordner.id, ordner.personId],
    }),
    foreignKey({
      name: "dokument_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
    // Mit person_id: nur zu einer Session derselben Person, wie beim Thema.
    foreignKey({
      name: "dokument_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Eine Seite eines PDFs oder eine A4-Seite wie in Word eines Texts oder Transkripts, siehe `seiteSchema` in shared/schemas.ts.
 * Der Worker schreibt sie beim Einlesen.
 */
export const seite = pgTable(
  "seite",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    dokumentId: uuid("dokument_id").notNull(),
    nr: integer("nr").notNull(),
    zeitmarke: text("zeitmarke"),
    zeitmarken: jsonb("zeitmarken").$type<Seite["zeitmarken"]>().notNull().default([]),
    text: text("text").notNull(),
    zeichen: integer("zeichen").notNull(),
    bilder: integer("bilder").notNull(),
    bildlastig: boolean("bildlastig").notNull(),
    /** Warum Schritt 1 der Pipeline zum Einlesen die Seite meldet, leer heisst nicht gemeldet (Ticket 342, material.ts). */
    meldegruende: jsonb("meldegruende").$type<string[]>().notNull().default([]),
  },
  (t) => [
    primaryKey({ name: "seite_pk", columns: [t.dokumentId, t.nr] }),
    index("seite_person_id_idx").on(t.personId),
    foreignKey({
      name: "seite_dokument_fk",
      columns: [t.dokumentId, t.personId],
      foreignColumns: [dokument.id, dokument.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Lernziel eines Themas oder einer Session ohne Thema, siehe 02-datenmodell.md, "Lernziel", und ADR 0011
 * (Ticket 292): genau eines von `themaId` und `sessionId` ist gesetzt, wie bei `konzept`. `nr` ist die Kurznummer im
 * Thema oder in der Session: 3 heisst L3. Priorität neu "normal", Stand neu "open".
 */
export const lernziel = pgTable(
  "lernziel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    themaId: uuid("thema_id"),
    /** Nur ohne Thema: die Session, der das Lernziel gehört (ADR 0011). */
    sessionId: uuid("session_id"),
    nr: integer("nr").notNull(),
    wortlaut: text("wortlaut").notNull(),
    denkstufe: text("denkstufe", { enum: werteliste(denkstufeSchema.options) }).notNull(),
    /** Leer bei eigenen Lernzielen der Person, bis eine Session es präzisiert. */
    erkennbarAn: text("erkennbar_an").notNull().default(""),
    prioritaet: text("prioritaet", { enum: werteliste(prioritaetSchema.options) }).notNull().default("normal"),
    stand: text("stand", { enum: werteliste(standSchema.options) }).notNull().default("open"),
    /**
     * Ticket 35: der Stand, bevor die Person das Lernziel auf der Themenseite selbst abhakte. Nimmt sie den Haken
     * wieder weg, gilt er wieder, wie im Mockup. Leer, solange kein Haken gesetzt ist.
     */
    standVorSelbst: text("stand_vor_selbst", { enum: werteliste(standSchema.options) }),
    ausKontextEntfernt: boolean("aus_kontext_entfernt").notNull().default(false),
    /**
     * Ticket 85: Bei ja stellt Turny zu diesem Lernziel statt der Lernzielfrage eine Aufgabe in 3 bis 5 Etappen
     * (03-lernablauf.md, "Ablauf pro Schritt", Punkt 6). Die Person schaltet es in der Lernzielliste.
     */
    aufgabe: boolean("aufgabe").notNull().default(false),
    /**
     * Ticket 169: Das Lernziel ist die Kopie dieses Lernziels aus der Liste einer Lernziel-Challenge. Ändert die
     * erstellende Person dort den Wortlaut, ändert er sich hier mit. Leer bei allen übrigen Lernzielen und, wenn das
     * Lernziel aus der Liste entfernt wurde.
     */
    challengeLernzielId: uuid("challenge_lernziel_id").references((): AnyPgColumn => challengeLernziel.id, { onDelete: "set null" }),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /** Ticket 304: "Ganz löschen" legt das Lernziel in den Papierkorb, seine Karten und Plätze in Sessions verschwinden mit ihm. */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
  },
  (t) => [
    index("lernziel_challenge_lernziel_id_idx").on(t.challengeLernzielId),
    // Die Datenbank nimmt nur die Stufen aus `prioritaetSchema` an.
    check("lernziel_prioritaet", sql`${t.prioritaet} IN (${sql.raw(prioritaetSchema.options.map((p) => `'${p}'`).join(", "))})`),
    index("lernziel_person_id_idx").on(t.personId),
    // Eine Kurznummer nur einmal pro Thema oder pro Session, auch bei gleichzeitigem Speichern.
    unique("lernziel_nr_eindeutig").on(t.themaId, t.nr),
    unique("lernziel_nr_in_session_eindeutig").on(t.sessionId, t.nr),
    unique("lernziel_id_person_id_eindeutig").on(t.id, t.personId),
    check("lernziel_thema_oder_session", sql`(${t.themaId} IS NULL) <> (${t.sessionId} IS NULL)`),
    index("lernziel_session_id_idx").on(t.sessionId),
    foreignKey({
      name: "lernziel_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "lernziel_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ticket 218: der Plan der Lernziele eines Themas, ein gemeinsamer Plan von Person und Turny, eine Zeile je Thema und
 * einzige Quelle für Pfeile ("Grundlage von", 02-datenmodell.md) und Schritte. Daneben Turnys letzter eigener Vorschlag
 * für "Vorschlag von Turny". Lesen und Schreiben nur über `src/server/themenplan.ts`. Fehlt die Zeile, hat das Thema
 * keine Pfeile. Lernziel-IDs im JSON statt eigener Zeilen mit Fremdschlüssel: Ein gelöschtes Lernziel fällt beim Lesen
 * heraus. Ersetzt die frühere Tabelle `lernziel_grundlage`.
 */
export const lernzielplan = pgTable(
  "lernzielplan",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    themaId: uuid("thema_id").primaryKey(),
    /**
     * Je Lernziel-ID der Schritt ab 1, `null` heisst Zwischenablage. Die ganze Spalte ist `null`, solange niemand eine
     * Reihenfolge gesetzt hat: Dann folgt sie aus den Pfeilen.
     */
    schritte: jsonb("schritte").$type<Record<string, number | null>>(),
    /** Von der Grundlage zum Lernziel, das darauf aufbaut. */
    pfeile: jsonb("pfeile").$type<{ von: string; nach: string }[]>().notNull(),
    /** Turnys letzter eigener Vorschlag, in derselben Form. */
    vorschlagSchritte: jsonb("vorschlag_schritte").$type<Record<string, number | null>>(),
    vorschlagPfeile: jsonb("vorschlag_pfeile").$type<{ von: string; nach: string }[]>().notNull().default([]),
    /**
     * Ticket 298: die Lernzielgruppen in ihrer Reihenfolge, je mit Name und den Lernziel-IDs. Getrennt vom Platz im
     * Pfad: Der Pfad darf Gruppen mischen. Ein Lernziel steht in höchstens einer Gruppe.
     */
    gruppen: jsonb("gruppen").$type<{ id: string; name: string; lernziele: string[] }[]>().notNull().default([]),
    vorschlagGruppen: jsonb("vorschlag_gruppen").$type<{ id: string; name: string; lernziele: string[] }[]>().notNull().default([]),
    geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("lernzielplan_person_id_idx").on(t.personId),
    foreignKey({
      name: "lernzielplan_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Was das günstige Modell einmal beim Upload zu einer Seite mit eigenem Bild schrieb (Tickets 08 und 69, ADR 0004):
 * die Art seiner Antwort und bei Beschreibung und Abschrift den Text. Bei "nichts nötig" ist `text` leer.
 * Eigene Tabelle statt Spalte in `seite`: Der Text stammt vom Modell, nicht aus dem PDF. Eine Fundstelle mit
 * Zeichenbereich zeigt nur in `seite.text`, nie hierher, darum gilt die Beschreibung als ohne Fundstelle im Wortlaut.
 * Fehlt die Zeile, hat die Seite keine Beschreibung, etwa weil der Aufruf scheiterte.
 */
export const bildbeschreibung = pgTable(
  "bildbeschreibung",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    dokumentId: uuid("dokument_id").notNull(),
    nr: integer("nr").notNull(),
    /** Zeilen von vor Ticket 69 sind Beschreibungen. */
    art: text("art", { enum: werteliste(bildartSchema.options) }).notNull().default("beschreibung"),
    text: text("text"),
    erstelltAm: timestamp("erstellt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "bildbeschreibung_pk", columns: [t.dokumentId, t.nr] }),
    check("bildbeschreibung_text_nach_art", sql`(${t.art} = 'nichts_noetig') = (${t.text} IS NULL)`),
    index("bildbeschreibung_person_id_idx").on(t.personId),
    // Gehört zu einer Seite und verschwindet mit ihr, etwa wenn der Worker ein Dokument neu einliest.
    foreignKey({
      name: "bildbeschreibung_seite_fk",
      columns: [t.dokumentId, t.nr],
      foreignColumns: [seite.dokumentId, seite.nr],
    }).onDelete("cascade"),
    // Mit person_id: nur zu einem Dokument derselben Person, wie bei seite.
    foreignKey({
      name: "bildbeschreibung_dokument_fk",
      columns: [t.dokumentId, t.personId],
      foreignColumns: [dokument.id, dokument.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Welchen Leser Jev für eine gemeldete Seite wählte (Ticket 343, Schritt 2 der Pipeline zum Einlesen), mit der
 * Wahrscheinlichkeit jeder Option. `wahrscheinlichkeiten` null: Jev wurde nicht gefragt oder fiel aus, es gilt
 * "bildmodell". Eigene Tabelle wie `bildbeschreibung`: Die Rolle der App ändert Seiten nicht, und die Wahl entsteht
 * erst, nachdem die Seiten gespeichert sind. Verschwindet mit der Seite.
 */
export const leserwahl = pgTable(
  "leserwahl",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    dokumentId: uuid("dokument_id").notNull(),
    nr: integer("nr").notNull(),
    leser: text("leser", { enum: werteliste(leserSchema.options) }).notNull(),
    wahrscheinlichkeiten: jsonb("wahrscheinlichkeiten").$type<Record<string, number>>(),
    erstelltAm: timestamp("erstellt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "leserwahl_pk", columns: [t.dokumentId, t.nr] }),
    index("leserwahl_person_id_idx").on(t.personId),
    foreignKey({
      name: "leserwahl_seite_fk",
      columns: [t.dokumentId, t.nr],
      foreignColumns: [seite.dokumentId, seite.nr],
    }).onDelete("cascade"),
    foreignKey({
      name: "leserwahl_dokument_fk",
      columns: [t.dokumentId, t.personId],
      foreignColumns: [dokument.id, dokument.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Stück Text für die Suche nach Bedeutung, siehe 02-datenmodell.md, Tabelle abschnitt, und Ticket 30. Zum Start ist
 * ein Abschnitt eine ganze Seite: `von` und `bis` umfassen ihren ganzen Text. Der Text selbst steht in `seite`.
 * `embedding` ist die Zahlenreihe von Cohere, auf Länge 1 gebracht, damit das Skalarprodukt die Kosinus-Ähnlichkeit ist.
 * Leer bei einer Seite ohne Text und ohne Bildbeschreibung: Sie hat nichts zum Einbetten, gilt aber als erledigt.
 * Ein Dokument ohne Abschnitte ist noch nicht eingebettet, die Suche zeigt dann "wird vorbereitet".
 * Als real[] statt als Typ `vector` von pgvector, weil das Postgres von Tests und Entwicklung pgvector nicht hat.
 * pgvector liest real[] später direkt als `vector` ein.
 */
export const abschnitt = pgTable(
  "abschnitt",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    dokumentId: uuid("dokument_id").notNull(),
    nr: integer("nr").notNull(),
    von: integer("von").notNull(),
    bis: integer("bis").notNull(),
    embedding: real("embedding").array(),
    /** Das Embedding-Modell, etwa "embed-v5.0-fast". Wechselt es zu einem Modell mit anderem Vektorraum, sind alle Abschnitte neu einzubetten. */
    modell: text("modell").notNull(),
  },
  (t) => [
    primaryKey({ name: "abschnitt_pk", columns: [t.dokumentId, t.nr, t.von] }),
    index("abschnitt_person_id_idx").on(t.personId),
    // Gehört zu einer Seite und verschwindet mit ihr, etwa wenn ein Text nach neuen Regeln in Seiten geteilt wird.
    foreignKey({
      name: "abschnitt_seite_fk",
      columns: [t.dokumentId, t.nr],
      foreignColumns: [seite.dokumentId, seite.nr],
    }).onDelete("cascade"),
    foreignKey({
      name: "abschnitt_dokument_fk",
      columns: [t.dokumentId, t.personId],
      foreignColumns: [dokument.id, dokument.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Klick auf eine Attrappe, siehe 02-datenmodell.md, Tabelle attrappe_klick. Höchstens einer pro Person und Attrappe.
 * Ohne Zeitpunkt: Gezählt wird nur, ob jemand Interesse hat, nicht wann.
 * `attrappe` ohne Werteliste: Klicks auf frühere Attrappen wie `suche_bedeutung` (bis Ticket 124) bleiben lesbar.
 * Neue Klicks prüft `attrappeSchema` im Webserver.
 */
export const attrappeKlick = pgTable(
  "attrappe_klick",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    attrappe: text("attrappe").notNull(),
  },
  (t) => [primaryKey({ name: "attrappe_klick_pk", columns: [t.personId, t.attrappe] })],
);

/**
 * Eine Markierung der Person im PDF, siehe 02-datenmodell.md, Tabelle markierung. Das PDF selbst bleibt unverändert
 * (01-architektur.md, "Markieren und Notizen"). `rechtecke` in Punkten der Seite bei Zoom 1, so wie Lector sie liefert.
 * Kein Fremdschlüssel auf `seite`: Liest der Worker ein Dokument neu ein, löscht er dessen Seiten, die Markierungen
 * bleiben. Dass die Seite im Dokument liegt, prüft der Webserver beim Anlegen.
 */
export const markierung = pgTable(
  "markierung",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    dokumentId: uuid("dokument_id").notNull(),
    seite: integer("seite").notNull(),
    rechtecke: jsonb("rechtecke").$type<Rechteck[]>().notNull(),
    text: text("text").notNull(),
    notiz: text("notiz").notNull().default(""),
    farbe: text("farbe", { enum: werteliste(markierungFarbeSchema.options) }).notNull(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("markierung_dokument_id_idx").on(t.dokumentId, t.seite),
    index("markierung_person_id_idx").on(t.personId),
    // Mit person_id: nur zu einem Dokument derselben Person, wie bei seite.
    foreignKey({
      name: "markierung_dokument_fk",
      columns: [t.dokumentId, t.personId],
      foreignColumns: [dokument.id, dokument.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Eine Session, siehe 02-datenmodell.md, "Session". Gehört zu einem Thema oder zu keinem. Weglassen, Tiefenfilter und
 * Materialtreue starten mit den Werten des Themas; was die Person ändert, gilt nur für diese Session. `regler`: die neun Regler der Feineinstellung.
 * Der Plan steht in `schritt`: Eine eigene Tabelle `plan` hätte nur die Spalte Session und entfällt darum.
 */
/** Ein Eintrag, den die Kompaktierung gespeichert hat. Ohne Bild: Die Kompaktierung lässt Bilder weg. */
export type KompaktierterEintrag = Omit<VerlaufsEintrag, "bild" | "weitereBilder">;

export const session = pgTable(
  "session",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** Leer heisst: Session ohne Thema. */
    themaId: uuid("thema_id"),
    /**
     * Ticket 340, entschieden am 21.12.2026 vom Gründer: der Ordner einer Session ohne Thema. Leer heisst oberste Ebene.
     * Bei einer Session mit Thema ist es ein Ordner dieses Themas, leer direkt unter dem Thema (Ticket 577, entschieden
     * am 27.12.2026 vom Gründer).
     */
    ordnerId: uuid("ordner_id"),
    name: text("name").notNull(),
    /** Ticket 407: Die Person hat den Namen von Hand gesetzt. Turnys Name aus dem Plan (Ticket 404) überschreibt ihn nie. */
    nameVonHand: boolean("name_von_hand").notNull().default(false),
    /** Ticket 275: die höchste je vergebene `session_dokument.nr`. Bleibt, wenn das Dokument endgültig gelöscht ist. */
    dokumentNummern: integer("dokument_nummern").notNull().default(0),
    /** Ticket 531: die geltenden eigenen Texte zu Turnys Anweisungen beim Start der Session. Danach unveränderlich. */
    anweisungen: jsonb("anweisungen").$type<Partial<Record<AnweisungSchluessel, string>>>().notNull().default({}),
    schwerpunkt: text("schwerpunkt").notNull().default(""),
    vorwissen: text("vorwissen", { enum: werteliste(vorwissenSchema.options) }).notNull(),
    fokus: text("fokus", { enum: werteliste(fokusSchema.options) }).notNull(),
    tiefe: text("tiefe", { enum: werteliste(tiefeSchema.options) }).notNull(),
    abfrageAbstand: text("abfrage_abstand", { enum: werteliste(abfrageAbstandSchema.options) }).notNull(),
    weglassen: text("weglassen").notNull().default(""),
    tiefenfilter: text("tiefenfilter").notNull().default(""),
    materialtreue: text("materialtreue", { enum: werteliste(materialtreueSchema.options) }).notNull(),
    /**
     * Ticket 422: Exakt-Werte einer Session ohne Thema, aus "Neue Session", wie `thema.exaktWerte` und
     * `thema.exaktVorschlaege`. Mit Thema leer, dort gelten die des Themas.
     */
    exaktWerte: text("exakt_werte").notNull().default(""),
    exaktVorschlaege: jsonb("exakt_vorschlaege").$type<ExaktVorschlag[]>().notNull().default([]),
    /**
     * Ticket 87: das Häkchen "Für alle Sessions dieses Themas" je Feld. Eine Session ohne Thema gibt die Werte mit
     * Häkchen an das Thema, dem sie später zugeordnet wird.
     */
    fuerThema: jsonb("fuer_thema").$type<FuerThema>().notNull().default(FUER_THEMA_ALLE),
    regler: jsonb("regler").$type<Regler>().notNull(),
    status: text("status", { enum: werteliste(sessionStatusSchema.options) }).notNull().default("laeuft"),
    /**
     * Ticket 27: wann die Person "Abschliessen" bestätigte oder der letzte Schritt endete. Ab dann folgen Nacherzählung und
     * Reibungsfrage. Abgeschlossen ist die Session erst nach der Reibungsfrage.
     */
    abschliessenAm: timestamp("abschliessen_am", { withTimezone: true }),
    /**
     * Ticket 482: wann die Nacherzählung wieder fällig ist, und ihr Zustand nach FSRS (src/server/fsrs.ts). Beide leer,
     * solange keine Nacherzählung bewertet ist: Dann ist sie seit dem Abschluss fällig (`abschliessenAm`).
     */
    nacherzaehlungFaellig: timestamp("nacherzaehlung_faellig", { withTimezone: true }),
    nacherzaehlungFsrs: jsonb("nacherzaehlung_fsrs").$type<FsrsZustand>(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 34, Kompaktierung: Bis zu dieser Nachricht (`nachricht.nr`) liest Turny statt des Gesprächs
     * `kompaktiertDurch`. Leer: noch nie kompaktiert. Die Nachrichten selbst bleiben, das volle Protokoll bleibt.
     */
    kompaktiertBis: bigint("kompaktiert_bis", { mode: "number" }),
    /** Was die Kompaktierung an die Stelle der Nachrichten bis `kompaktiertBis` setzte: Zusammenfassung, Verweise, Wortlaut. */
    kompaktiertDurch: jsonb("kompaktiert_durch").$type<KompaktierterEintrag[]>().notNull().default([]),
    /** Ticket 174: der Schalter im Reiter "Mitschrift". Aus: Turny liest die Mitschrift nicht, geschrieben wird sie weiter. */
    mitschriftAn: boolean("mitschrift_an").notNull().default(true),
    /**
     * Ticket 180: der Schalter "Diese Session" im aufgeklappten Plan. Aus: Plan und Lernziele der Session sind ab,
     * die Person lernt frei – keine Lernzielfragen, keine Abfrage, kein Stand der Lernziele, keine XP.
     */
    planAn: boolean("plan_an").notNull().default(true),
    /**
     * Ticket 366: die Antwort, die die Person während der Planerstellung vorgemerkt hat. Leer, sobald Turny die Frage zum
     * Zusammenhang dazu gestellt hat, oder wenn es keine gibt.
     */
    abrufAntwort: jsonb("abruf_antwort").$type<Abrufantwort>(),
    /**
     * Ticket 83: Die Person bespricht den Plan mit Turny. Nur dann darf Turny den Plan ändern, und der Code nimmt keine
     * Bewertung und keinen Stand an.
     */
    planmodus: boolean("planmodus").notNull().default(false),
    /**
     * Ticket 223: zählt jede Änderung am Plan der Session, von Hand und im Planmodus. Wer mit einem älteren Stand ändert,
     * wird abgewiesen, so überschreiben Hand und Turny einander nicht.
     */
    planStand: integer("plan_stand").notNull().default(0),
    /**
     * Ticket 377: die Pfeile im Plan einer Session ohne Thema, von der Grundlage zum Lernziel. Mit Thema gilt dessen
     * Plan (`lernzielplan`), diese Spalte bleibt dann leer. Lernziel-IDs im JSON: Ein gelöschtes Lernziel fällt beim Lesen heraus.
     */
    lernzielPfeile: jsonb("lernziel_pfeile").$type<{ von: string; nach: string }[]>().notNull().default([]),
    /**
     * Ticket 190: seit wann die Zeile im Papierkorb liegt, leer ausserhalb. Siehe src/server/papierkorb.ts. Die
     * Row-Level Security blendet mit ihr auch abhängige Zeilen aus, etwa Lernziele eines Themas oder das Gespräch einer Session.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /** Ticket 190: Ordner oder Thema, mit dem die Zeile in den Papierkorb ging. Leer, wenn die Person sie selbst löschte. */
    geloeschtMit: uuid("geloescht_mit"),
    /**
     * Ticket 198: Das Aufräumen hat die Session nach 30 Tagen im Papierkorb endgültig gelöscht, bis auf diese Zeile. Sie
     * bleibt verborgen, weil Mitschrift oder Versuche, die die Person beim Löschen behielt, an ihr hängen.
     */
    geleertAm: timestamp("geleert_am", { withTimezone: true }),
  },
  (t) => [
    index("session_person_id_idx").on(t.personId),
    index("session_thema_id_idx").on(t.themaId),
    unique("session_id_person_id_eindeutig").on(t.id, t.personId),
    // Mit person_id: nur zu einem Thema derselben Person, wie bei termin.
    foreignKey({
      name: "session_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
    // Ticket 340: mit person_id, wie bei thema_ordner_fk.
    foreignKey({
      name: "session_ordner_fk",
      columns: [t.ordnerId, t.personId],
      foreignColumns: [ordner.id, ordner.personId],
    }),
    index("session_ordner_id_idx").on(t.ordnerId),
  ],
);

/** Ein Lernziel, das die Person für eine Session gewählt hat. Grundlagen im Plan stehen nicht hier. */
export const sessionLernziel = pgTable(
  "session_lernziel",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    lernzielId: uuid("lernziel_id").notNull(),
  },
  (t) => [
    primaryKey({ name: "session_lernziel_pk", columns: [t.sessionId, t.lernzielId] }),
    index("session_lernziel_person_id_idx").on(t.personId),
    index("session_lernziel_lernziel_id_idx").on(t.lernzielId),
    foreignKey({
      name: "session_lernziel_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "session_lernziel_lernziel_fk",
      columns: [t.lernzielId, t.personId],
      foreignColumns: [lernziel.id, lernziel.personId],
    }).onDelete("cascade"),
  ],
);

/** Ein Dokument des Themas, das in die Session geht (03-lernablauf.md, Feld "Material"). */
export const sessionDokument = pgTable(
  "session_dokument",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    dokumentId: uuid("dokument_id").notNull(),
    /** Ticket 174: "an" und "aus" wie der Schalter im Reiter "Dokumente". Die Zeile bleibt auch bei "entfernt", an ihr hängt das Kürzel. */
    zustand: text("zustand", { enum: werteliste(dokumentZustandSchema.options) }).notNull().default("an"),
    /** Kam während der Session über "Dokument hinzufügen" dazu und steht unter "Von dir hinzugefügt". */
    hinzugefuegt: boolean("hinzugefuegt").notNull().default(false),
    /** Reihenfolge der Aufnahme. Das Kürzel folgt seit Ticket 275 `nr`. */
    aufgenommenAm: timestamp("aufgenommen_am", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Ticket 275: die Zahl im Kürzel D1, D2. Vergeben aus `session.dokument_nummern` und nie neu: Belege in alten
     * Nachrichten nennen sie, auch wenn ein anderes Dokument der Session endgültig gelöscht ist.
     */
    nr: integer("nr").notNull(),
  },
  (t) => [
    primaryKey({ name: "session_dokument_pk", columns: [t.sessionId, t.dokumentId] }),
    unique("session_dokument_nr_eindeutig").on(t.sessionId, t.nr),
    index("session_dokument_person_id_idx").on(t.personId),
    index("session_dokument_dokument_id_idx").on(t.dokumentId),
    foreignKey({
      name: "session_dokument_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "session_dokument_dokument_fk",
      columns: [t.dokumentId, t.personId],
      foreignColumns: [dokument.id, dokument.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Eine eigene Notiz, die die Person Turny in einer Session zu lesen gibt (Ticket 174, Reiter "Dokumente"). `an`: der
 * Schalter. Der Text steht nur in `notiz`, so liest Turny immer die aktuelle Fassung.
 */
export const sessionNotiz = pgTable(
  "session_notiz",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    notizId: uuid("notiz_id").notNull(),
    an: boolean("an").notNull().default(true),
    aufgenommenAm: timestamp("aufgenommen_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "session_notiz_pk", columns: [t.sessionId, t.notizId] }),
    index("session_notiz_person_id_idx").on(t.personId),
    index("session_notiz_notiz_id_idx").on(t.notizId),
    foreignKey({
      name: "session_notiz_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "session_notiz_notiz_fk",
      columns: [t.notizId, t.personId],
      foreignColumns: [notiz.id, notiz.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Schritt des Plans einer Session, siehe 02-datenmodell.md, "Plan". `nr` zählt ab 1 und gibt die Reihenfolge.
 * `voraussetzungen`: Nummern früherer Schritte derselben Session, auf denen dieser aufbaut.
 */
export const schritt = pgTable(
  "schritt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    nr: integer("nr").notNull(),
    name: text("name").notNull(),
    voraussetzungen: integer("voraussetzungen").array().notNull().default(sql`'{}'::integer[]`),
    status: text("status", { enum: werteliste(schrittStatusSchema.options) }).notNull().default("offen"),
    /**
     * Ticket 173: Der Haken "Kann ich" hat den offenen Schritt erledigt, nicht die Session. Nur ein solcher Schritt wird
     * wieder offen, wenn die Person einen Haken entfernt.
     */
    selbst: boolean("selbst").notNull().default(false),
    /** Was die Person auf die Einstiegsfrage schreibt (Ticket 478). Setzt keinen Stand, siehe 03-lernablauf.md. */
    einschaetzung: text("einschaetzung"),
    /** Ticket 299: die ID der Lernzielgruppe im Plan des Themas, siehe `planSchrittSchema`. JSON dort, darum ohne Fremdschlüssel. */
    gruppeId: uuid("gruppe_id"),
  },
  (t) => [
    index("schritt_person_id_idx").on(t.personId),
    // Ein Plan pro Session: Jede Nummer gibt es pro Session einmal, auch wenn zwei Anfragen gleichzeitig planen.
    unique("schritt_nr_eindeutig").on(t.sessionId, t.nr),
    unique("schritt_id_person_id_eindeutig").on(t.id, t.personId),
    foreignKey({
      name: "schritt_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
  ],
);

/** Ein Lernziel, das ein Schritt trägt. Ist es kein Ziel der Session, ist es dort eine Grundlage. */
export const schrittLernziel = pgTable(
  "schritt_lernziel",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    schrittId: uuid("schritt_id").notNull(),
    lernzielId: uuid("lernziel_id").notNull(),
    /**
     * Ticket 223: Platz des Lernziels im Stück, ab 0, wie im Pfad. Bei gleichem Platz, etwa in Zeilen von vor dem Ticket,
     * entscheidet die Kurznummer.
     */
    stelle: integer("stelle").notNull().default(0),
  },
  (t) => [
    primaryKey({ name: "schritt_lernziel_pk", columns: [t.schrittId, t.lernzielId] }),
    index("schritt_lernziel_person_id_idx").on(t.personId),
    index("schritt_lernziel_lernziel_id_idx").on(t.lernzielId),
    foreignKey({
      name: "schritt_lernziel_schritt_fk",
      columns: [t.schrittId, t.personId],
      foreignColumns: [schritt.id, schritt.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "schritt_lernziel_lernziel_fk",
      columns: [t.lernzielId, t.personId],
      foreignColumns: [lernziel.id, lernziel.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Die letzte gültige Fassung des Modellkatalogs von models.dev, siehe 02-datenmodell.md, Tabelle modellkatalog,
 * und Ticket 56. Eine Zeile pro Quelle, heute nur "models.dev". `daten` enthält nur die fünf Anbieter von turned
 * und nur die Felder, die turned liest. Keine Daten über Personen, darum ohne `person_id` und ohne Row-Level Security.
 */
export const modellkatalog = pgTable("modellkatalog", {
  quelle: text("quelle").primaryKey(),
  daten: jsonb("daten").notNull(),
  geladenAm: timestamp("geladen_am", { withTimezone: true }).notNull(),
});

/**
 * Die Wahl des Administrators für den Modus "Modell von turned", siehe 02-datenmodell.md, Tabelle modellwahl, ADR 0007
 * und Ticket 50. Eine Zeile pro Modellart, "gut" oder "guenstig". Ohne Zeile gelten `TURNY_*` aus `.env`.
 * Keine Daten über Personen, darum ohne `person_id`. Row-Level Security (0038): turned_app liest jede Zeile, schreibt
 * aber nur, wenn die aktuelle Person die Rolle Administrator hat.
 */
export const modellwahl = pgTable("modellwahl", {
  art: text("art", { enum: ["gut", "guenstig"] }).primaryKey(),
  anbieter: text("anbieter", { enum: werteliste(anbieterSchema.options) }).notNull(),
  modell: text("modell").notNull(),
  geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Die API-Schlüssel von turned, die der Administrator auf der Seite "Modelle" einträgt (Ticket 70). Höchstens eine Zeile
 * pro Anbieter. `schluessel` ist mit AES-256-GCM verschlüsselt, abgeleitet aus BETTER_AUTH_SECRET, das nur in `.env` oder
 * in der Umgebung liegt. Ein Schlüssel in der Umgebung gilt vor diesem. Keine Daten über Personen, darum ohne
 * `person_id`. Row-Level Security: turned_app liest jede Zeile, schreibt und löscht nur als Administrator.
 */
export const anbieterschluessel = pgTable("anbieterschluessel", {
  // Ticket 261: auch die Schlüssel für Cohere, Jev und Deepgram, unter dem Namen des Dienstes.
  anbieter: text("anbieter", { enum: werteliste([...anbieterSchema.options, ...dienstVonTurnedSchema.options]) }).primaryKey(),
  schluessel: text("schluessel").notNull(),
  geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Der eigene API-Schlüssel einer Person, ADR 0007, Ticket 51. Höchstens eine Zeile pro Person. Solange sie besteht, gilt
 * für die Person der Modus "Eigener Schlüssel". `schluessel` ist mit AES-256-GCM verschlüsselt; das Geheimnis dazu liegt
 * in `.env` (SCHLUESSEL_GEHEIMNIS), nie in der Datenbank. Mit dem Konto verschwindet die Zeile.
 */
export const eigenerSchluessel = pgTable("eigener_schluessel", {
  personId: text("person_id")
    .primaryKey()
    .references(() => person.id, { onDelete: "cascade" }),
  anbieter: text("anbieter", { enum: werteliste(anbieterSchema.options) }).notNull(),
  modellGut: text("modell_gut").notNull(),
  /** Leer: Das gute Modell übernimmt die Hilfsaufgaben. */
  modellGuenstig: text("modell_guenstig"),
  schluessel: text("schluessel").notNull(),
  geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Ticket 466, ADR 0012: Turny läuft für diese Person über die Claude Code CLI auf dem Rechner, auf dem turned läuft.
 * Solange die Zeile besteht, gilt der Modus "Claude Code", auch vor einem eigenen Schlüssel. Sie enthält keine
 * Zugangsdaten. Die Modelle sind Kurznamen der CLI.
 */
export const claudeCodeZugang = pgTable("claude_code_zugang", {
  personId: text("person_id")
    .primaryKey()
    .references(() => person.id, { onDelete: "cascade" }),
  modellGut: text("modell_gut", { enum: werteliste(claudeCodeModellSchema.options) }).notNull(),
  modellGuenstig: text("modell_guenstig", { enum: werteliste(claudeCodeModellSchema.options) }).notNull(),
  geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Ticket 584, ADR 0014: "Sign in with ChatGPT". Höchstens eine Zeile pro Person. Bei "angemeldet" und "abgelaufen" gilt der
 * Modus "ChatGPT". Nach dem Abmelden bleibt die Zeile ohne Token, denn OpenAI verlangt bei der nächsten Anmeldung mit
 * demselben Konto dieselbe `client_id`. `geheimnis`: Token, Kennung und E-Mail-Adresse des ChatGPT-Kontos, verschlüsselt mit
 * AES-256-GCM.
 */
export const chatgptZugang = pgTable("chatgpt_zugang", {
  personId: text("person_id")
    .primaryKey()
    .references(() => person.id, { onDelete: "cascade" }),
  stand: text("stand", { enum: werteliste(chatgptSchema.shape.stand.options) }).notNull(),
  clientId: text("client_id").notNull(),
  geheimnis: text("geheimnis").notNull(),
  modelle: jsonb("modelle").$type<ChatGptModell[]>().notNull(),
  /** Leer, solange OpenAI keine Modellliste geliefert hat. */
  modellGut: text("modell_gut"),
  modellGuenstig: text("modell_guenstig"),
  /** Der Selbsttest nach der Anmeldung. Danach richtet sich, was das Gateway an OpenAI schickt. */
  ergebnisse: jsonb("ergebnisse").$type<ChatGptErgebnis[]>().notNull(),
  geprueftAm: timestamp("geprueft_am", { withTimezone: true }),
  geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Ticket 634: Turny läuft für diese Person über einen Modellserver unter ihrer eigenen Adresse. Höchstens eine Zeile pro
 * Person, solange sie besteht, gilt der Modus "lokal". `schluessel` ist mit AES-256-GCM verschlüsselt, leer ohne.
 * `ergebnisse`: der Selbsttest beim Speichern, danach richtet sich, was das Gateway schickt.
 */
export const lokalerZugang = pgTable("lokaler_zugang", {
  personId: text("person_id")
    .primaryKey()
    .references(() => person.id, { onDelete: "cascade" }),
  adresse: text("adresse").notNull(),
  schluessel: text("schluessel"),
  modellGut: text("modell_gut").notNull(),
  modellGuenstig: text("modell_guenstig").notNull(),
  ergebnisse: jsonb("ergebnisse").$type<ChatGptErgebnis[]>().notNull(),
  geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Der eigene Schlüssel einer Person für einen Dienst neben den Sprachmodellen, Ticket 202, heute nur Jev von TypeSafe.
 * Höchstens eine Zeile pro Person und Dienst, unabhängig vom Modus in `eigener_schluessel` (entschieden am 16.12.2026 vom
 * Gründer). Verschlüsselt wie dort, mit eigenem Zweck der Ableitung. Mit dem Konto verschwindet die Zeile.
 */
export const dienstschluessel = pgTable(
  "dienstschluessel",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    dienst: text("dienst", { enum: werteliste(dienstSchema.options) }).notNull(),
    schluessel: text("schluessel").notNull(),
    /** Ticket 683: nur beim Dienst "typesafe", dem Entscheider. Ein Modell bei OpenRouter, dann gilt `schluessel` dort. null: Jev. */
    modell: text("modell"),
    geaendertAm: timestamp("geaendert_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "dienstschluessel_pk", columns: [t.personId, t.dienst] })],
);

/**
 * Ein Abrufversuch, siehe 02-datenmodell.md, Tabelle versuch, Ticket 15. Der Code legt ihn an, sobald Turny die Frage
 * stellt, und hält die Antwort fest, sobald die Person antwortet. Eine Vermutung erscheint ohne Ergebnis und Stand.
 * Ergebnis, Stand und XP setzt die Bewertung (Ticket 16).
 */
export const versuch = pgTable(
  "versuch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    /** Leer bei einer Karteikarte beim Wiederholen: Sie gehört zu keiner Session (Ticket 156). */
    sessionId: uuid("session_id"),
    /** Leer erst, wenn das Aufräumen den Plan einer Session löschte und der Versuch blieb (Ticket 198), und ohne Session. */
    schrittId: uuid("schritt_id"),
    art: text("art", { enum: werteliste(versuchArtSchema.options) }).notNull(),
    frage: text("frage").notNull(),
    eigenschaften: text("eigenschaften", { enum: werteliste(frageEigenschaftSchema.options) })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Das Lernziel der Frage. Leer bei einer Vermutung oder wenn Turny kein gültiges nannte. */
    lernzielId: uuid("lernziel_id"),
    /** Denkstufe der Frage (Ticket 18). Nennt Turny keine, die des Lernziels. Leer bei einer Vermutung. */
    denkstufe: text("denkstufe", { enum: werteliste(denkstufeSchema.options) }),
    /** So oft hat der Code die Frage angefordert, höchstens zweimal (01-architektur.md). */
    anlaeufe: integer("anlaeufe").notNull().default(1),
    /** Was die Prüfung an der gezeigten Frage fand. Leer heisst bestanden. */
    maengel: jsonb("maengel").$type<Mangel[]>().notNull().default([]),
    gestelltAm: timestamp("gestellt_am", { withTimezone: true }).notNull().defaultNow(),
    antwort: text("antwort"),
    /** Sicherheit der Person in Prozent. Leer bei "Weiss nicht" und solange sie nicht geantwortet hat. */
    sicherheit: integer("sicherheit"),
    beantwortetAm: timestamp("beantwortet_am", { withTimezone: true }),
    /** Zeit von der gestellten Frage bis zur Antwort. */
    antwortzeitMs: integer("antwortzeit_ms"),
    /**
     * Der Countdown lief, als die Person antwortete, und war abgelaufen (Ticket 37, 04-oberflaeche.md, "Countdown").
     * Dann halbiert sich das XP (03-lernablauf.md, "XP").
     */
    zeitAbgelaufen: boolean("zeit_abgelaufen").notNull().default(false),
    /** Die Nachricht der Person mit der Antwort. Daran hängt im Gespräch die Karte mit dem Ergebnis. */
    antwortNachrichtId: uuid("antwort_nachricht_id"),
    /** Leer, bis Turny die Antwort bewertet hat, und bei einer Vermutung. */
    ergebnis: text("ergebnis", { enum: werteliste(ergebnisSchema.options) }),
    /** Stand des Lernziels nach dem Versuch. */
    standDanach: text("stand_danach", { enum: werteliste(standSchema.options) }),
    xp: integer("xp"),
    /** Die Person hat "Lösung scheint falsch" gemeldet. */
    loesungGemeldet: boolean("loesung_gemeldet").notNull().default(false),
    /**
     * Bei einer Free-Recall-Schleife die Lernzielfrage, zu der sie gehört (Ticket 17). Leer bei der Lernzielfrage
     * selbst. Lernzielfrage und ihre Schleifen bilden eine Kette.
     */
    ursprungId: uuid("ursprung_id"),
    /**
     * Die Kette ist zu Ende: richtig beantwortet oder zweiter Ausgang erreicht (03-lernablauf.md). Erst dann sieht die
     * Person die Bewertungspunkte.
     */
    abgeschlossen: boolean("abgeschlossen").notNull().default(false),
    /** Genau ein Format pro Frage (Ticket 23). Eine Schleife fragt immer frei. */
    format: text("format", { enum: werteliste(frageformatSchema.options) }).notNull().default("free_recall"),
    /** Nur bei Multiple Choice: die Optionen in der Reihenfolge A, B, C. */
    optionen: text("optionen").array().notNull().default(sql`'{}'::text[]`),
    /** Nur bei Multiple Choice: die richtige Option, ab 0. Die Person sieht sie erst nach dem Abschluss. */
    richtigeOption: integer("richtige_option"),
    /** Nur bei Multiple Choice: die Option, die die Person wählte, ab 0. Leer bei "Weiss nicht". Der Denkweg steht in `antwort`. */
    option: integer("option"),
    /**
     * Jevs Urteil, ob diese Schleifenantwort Fortschritt brachte (Ticket 20). Leer, wenn Jev nicht urteilte, etwa unter
     * der Schwelle oder ausserhalb der Schleife: Dann folgt der Fortschritt aus den Urteilen pro Punkt.
     */
    fortschritt: boolean("fortschritt"),
    /**
     * Ticket 121: false, wenn die Antwort kein eigener Versuch war, etwa "weiss nicht" oder die Bitte um die Lösung. Sie
     * zählt dann nicht als Turn ohne Fortschritt. Leer bei Antworten vor Ticket 121 und ohne Urteil: Sie gelten als Versuch.
     */
    eigenerVersuch: boolean("eigener_versuch"),
    /**
     * Ticket 109, nur bei einer Schleife: ob Turnys gezeigte Antwort, die diese Frage stellt, die Lösung verriet
     * (Abschreibtest, 03-lernablauf.md). Leer, wenn niemand prüfte. Verriet sie sie, zählt der Turn als "gesagt" statt
     * als Hinweis. `verratVon`: Jev über der Schwelle, sonst der Code mit "nicht verraten". `verratWahrscheinlichkeit`:
     * die Wahrscheinlichkeit von Jevs Wahl, leer bei seinem Ausfall.
     */
    verraten: boolean("verraten"),
    verratVon: text("verrat_von", { enum: werteliste(verratsquelleSchema.options) }),
    verratWahrscheinlichkeit: real("verrat_wahrscheinlichkeit"),
    /** Die Skizze, mit der die Person antwortete (Ticket 24). Leer bei einer Antwort nur in Worten. */
    skizzeId: uuid("skizze_id"),
    /** Nur bei Art karteikarte: die fällige Karteikarte, die die Person im Seitenzweig beantwortete (Ticket 26). */
    karteikarteId: uuid("karteikarte_id"),
    /**
     * Ticket 33, "Meine Fehler": nur am ersten Versuch einer falschen Frage. Wie oft die Person sie beim Üben mit der
     * Karte richtig oder falsch beantwortete, und ob die letzte dieser Antworten richtig war, der Fehler also behoben ist.
     */
    fehlerGeuebt: integer("fehler_geuebt").notNull().default(0),
    fehlerBehoben: boolean("fehler_behoben").notNull().default(false),
    /**
     * Ticket 85: Bei Art aufgabe die Aufgabe, zu der die Etappe gehört. Alle Etappen einer Aufgabe tragen dieselbe ID,
     * eine eigene Tabelle gibt es nicht. Leer bei jeder anderen Art.
     */
    aufgabeId: uuid("aufgabe_id"),
    /** Ticket 85: die Nummer der Etappe, ab 1. Leer bei jeder anderen Art. */
    etappe: integer("etappe"),
    /**
     * Ticket 85: nur an Etappe 1, alle Etappen der Aufgabe, wie Turny sie vorab festlegte und der Code sie prüfte. Daraus
     * legt der Code jede weitere Etappe an.
     */
    etappen: jsonb("etappen").$type<GespeicherteEtappe[]>(),
    /**
     * Ticket 198: seit wann der Versuch im Papierkorb liegt, mit `geloeschtMit` der Session, dem Thema oder Ordner, mit dem
     * er ging. Ein Versuch geht mit seiner Session, ausser die Person behält beim Löschen der Session "Meine Fehler".
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    geloeschtMit: uuid("geloescht_mit"),
    /**
     * Ticket 198: gesetzt, wenn die Session ohne ihre Versuche in den Papierkorb ging: ob die Antwort eine Nachricht im
     * Hauptgespräch war (Ticket 164). Das Gespräch ist dann nicht mehr sichtbar, "Meine Fehler" liest es hier.
     */
    antwortImGespraech: boolean("antwort_im_gespraech"),
  },
  (t) => [
    index("versuch_person_id_idx").on(t.personId),
    index("versuch_schritt_id_idx").on(t.schrittId, t.gestelltAm),
    unique("versuch_id_person_id_eindeutig").on(t.id, t.personId),
    foreignKey({
      name: "versuch_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "versuch_schritt_fk",
      columns: [t.schrittId, t.personId],
      foreignColumns: [schritt.id, schritt.personId],
      // In der Migration als SET NULL (schritt_id): person_id bleibt.
    }).onDelete("set null"),
    foreignKey({
      name: "versuch_lernziel_fk",
      columns: [t.lernzielId, t.personId],
      foreignColumns: [lernziel.id, lernziel.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "versuch_skizze_fk",
      columns: [t.skizzeId, t.personId],
      foreignColumns: [skizze.id, skizze.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "versuch_ursprung_fk",
      columns: [t.ursprungId, t.personId],
      foreignColumns: [t.id, t.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Teil der richtigen Antwort auf die Frage eines Versuchs, siehe 02-datenmodell.md. Turny legt ihn fest, bevor die
 * Person die Frage sieht. Die Fundstelle ist ein Dokument mit Seite oder Zeitmarke, leer heisst unbelegt.
 * `urteil`, `aussage` und `ursache` schreibt die Bewertung (Ticket 16).
 */
export const bewertungspunkt = pgTable(
  "bewertungspunkt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    versuchId: uuid("versuch_id").notNull(),
    nr: integer("nr").notNull(),
    wortlaut: text("wortlaut").notNull(),
    dokumentId: uuid("dokument_id"),
    seite: integer("seite"),
    zeitmarke: text("zeitmarke"),
    /** Ticket 400: die Marken der Fundstelle nach der ersten, die `dokumentId`, `seite` und `zeitmarke` halten. */
    weitereBelege: jsonb("weitere_belege").$type<WeitererBeleg[]>().notNull().default([]),
    pruefergebnis: text("pruefergebnis", { enum: werteliste(pruefergebnisSchema.options) }).notNull(),
    urteil: text("urteil", { enum: werteliste(urteilSchema.options) }),
    /** Bei Urteil falsch: die falsche Aussage der Person im Wortlaut. */
    aussage: text("aussage"),
    /** Bei Urteil falsch: Turnys Vermutung, woher der Fehler kommt. */
    ursache: text("ursache"),
    /** Wer das Urteil fällte (Ticket 91): Jev über der Schwelle, sonst das Lehrmodell. Leer ohne Urteil. */
    urteilVon: text("urteil_von", { enum: werteliste(urteilsquelleSchema.options) }),
    /** Bei einem Urteil von Jev die Wahrscheinlichkeit seiner Wahl, sonst leer. */
    urteilWahrscheinlichkeit: real("urteil_wahrscheinlichkeit"),
    /** Das Konzept, zu dem der Punkt gehört (Ticket 17). Leer, wenn Turny keines nannte. */
    konzeptId: uuid("konzept_id"),
  },
  (t) => [
    index("bewertungspunkt_person_id_idx").on(t.personId),
    unique("bewertungspunkt_nr_eindeutig").on(t.versuchId, t.nr),
    foreignKey({
      name: "bewertungspunkt_versuch_fk",
      columns: [t.versuchId, t.personId],
      foreignColumns: [versuch.id, versuch.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "bewertungspunkt_dokument_fk",
      columns: [t.dokumentId, t.personId],
      foreignColumns: [dokument.id, dokument.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "bewertungspunkt_konzept_fk",
      columns: [t.konzeptId, t.personId],
      foreignColumns: [konzept.id, konzept.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ein Konzept, siehe 02-datenmodell.md und GLOSSARY.md. Kommt in die Tabelle, sobald eine Frage in einer Session es
 * abfragt (Ticket 17). Es gehört zum Thema der Session, ohne Thema zur Session. Der Name ist im Thema eindeutig.
 * Die Fehlvorstellung ist die falsche Aussage einer Person mit Sicherheit über 50 %, mit dem Versuch als Beleg.
 */
export const konzept = pgTable(
  "konzept",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    themaId: uuid("thema_id"),
    /** Nur ohne Thema: die Session, in der das Konzept vorkam. */
    sessionId: uuid("session_id"),
    name: text("name").notNull(),
    stand: text("stand", { enum: werteliste(standSchema.options) }).notNull().default("open"),
    fehlvorstellungWortlaut: text("fehlvorstellung_wortlaut"),
    fehlvorstellungUrsache: text("fehlvorstellung_ursache"),
    fehlvorstellungSicherheit: integer("fehlvorstellung_sicherheit"),
    /** Der Versuch, in dem die Fehlvorstellung auftrat. */
    fehlvorstellungVersuchId: uuid("fehlvorstellung_versuch_id"),
  },
  (t) => [
    index("konzept_person_id_idx").on(t.personId),
    unique("konzept_id_person_id_eindeutig").on(t.id, t.personId),
    uniqueIndex("konzept_name_im_thema").on(t.themaId, t.name).where(sql`${t.themaId} IS NOT NULL`),
    uniqueIndex("konzept_name_in_session").on(t.sessionId, t.name).where(sql`${t.themaId} IS NULL`),
    check("konzept_thema_oder_session", sql`(${t.themaId} IS NULL) <> (${t.sessionId} IS NULL)`),
    foreignKey({
      name: "konzept_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "konzept_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "konzept_fehlvorstellung_versuch_fk",
      columns: [t.fehlvorstellungVersuchId, t.personId],
      foreignColumns: [versuch.id, versuch.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ein Hinweis zu einem Versuch, siehe 02-datenmodell.md und 03-lernablauf.md, "Hinweise" (Ticket 17). Der Versuch ist die
 * Frage, zu der die Person den Hinweis bekam: die Schleife, die mit ihm beginnt, oder die offene Frage, zu der sie ihn
 * anforderte. `nr` zählt die Hinweise der Kette ab 1.
 */
/**
 * Eine übersprungene Frage, siehe 02-datenmodell.md (Ticket 23). Sie zählt nicht als Versuch. `versuchId` nur bei
 * einer Frage mit Versuch, etwa einer Lernzielfrage. `nachrichtId`: die Nachricht der Person, die das Überspringen im
 * Verlauf festhält.
 */
export const ueberspringen = pgTable(
  "ueberspringen",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    versuchId: uuid("versuch_id"),
    nachrichtId: uuid("nachricht_id").notNull(),
    /** Die Art der übersprungenen Frage. */
    art: text("art", { enum: werteliste(frageArtSchema.options) }).notNull(),
    gruende: text("gruende", { enum: werteliste(ueberspringGrundSchema.options) })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Ein anderer Grund im Wortlaut der Person. Leer: keiner. */
    anderer: text("anderer").notNull().default(""),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ueberspringen_person_id_idx").on(t.personId),
    index("ueberspringen_session_id_idx").on(t.sessionId),
    foreignKey({
      name: "ueberspringen_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "ueberspringen_versuch_fk",
      columns: [t.versuchId, t.personId],
      foreignColumns: [versuch.id, versuch.personId],
    }).onDelete("cascade"),
  ],
);

export const hinweis = pgTable(
  "hinweis",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    versuchId: uuid("versuch_id").notNull(),
    /** Die Nachricht von Turny, in der der Hinweis steht. */
    nachrichtId: uuid("nachricht_id").notNull(),
    kategorie: text("kategorie", { enum: werteliste(hinweisKategorieSchema.options) }).notNull(),
    wortlaut: text("wortlaut").notNull(),
    nr: integer("nr").notNull(),
    /** Die Person hat ihn angefordert, statt ihn nach einer Lücke zu bekommen. */
    angefordert: boolean("angefordert").notNull().default(false),
  },
  (t) => [
    index("hinweis_person_id_idx").on(t.personId),
    index("hinweis_versuch_id_idx").on(t.versuchId),
    foreignKey({
      name: "hinweis_versuch_fk",
      columns: [t.versuchId, t.personId],
      foreignColumns: [versuch.id, versuch.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Die Einordnung einer Eingabe der Person durch den Entscheider, siehe 02-datenmodell.md, Tabelle lernhandlung, Ticket
 * 19. Eine Zeile pro Nachricht der Person in einer Session. Die Lernhandlung ist reine Messung: Die Person sieht sie nie,
 * Turny bekommt sie nicht mit. Dazu kommen Weiterleitung und Abweichung, und nach einer motivationalen Abweichung die
 * Gruppen, die die Person in der Grobfrage gewählt hat.
 */
export const lernhandlung = pgTable(
  "lernhandlung",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    /** Die Nachricht der Person mit der Eingabe. */
    nachrichtId: uuid("nachricht_id")
      .notNull()
      .references(() => nachricht.id, { onDelete: "cascade" }),
    /** Der Versuch, den die Eingabe beantwortet. Leer, wenn sie keine Antwort ist oder die Frage keinen Versuch hat. */
    versuchId: uuid("versuch_id"),
    weiterleitung: text("weiterleitung", { enum: werteliste(weiterleitungSchema.options) }).notNull(),
    abweichung: text("abweichung", { enum: werteliste(abweichungSchema.options) }).notNull(),
    lernhandlung: text("lernhandlung", { enum: werteliste(lernhandlungSchema.options) }).notNull(),
    art: text("art", { enum: werteliste(lernhandlungArtSchema.options) }).notNull(),
    /** Wer die Lernhandlung einordnete: der Code bei einer kurzen Antwort ohne Begründung, sonst der Entscheider. */
    eingeordnetVon: text("eingeordnet_von", { enum: ["code", "entscheider"] }).notNull(),
    /** Leer, wenn die Umsetzung des Entscheiders keine Konfidenz meldet. */
    konfidenz: real("konfidenz"),
    /**
     * Die gewählte Gruppe der Grobfrage als Liste mit einem Eintrag. Leer, solange die Person nicht gewählt hat oder es
     * keine Grobfrage gab. Bis Ticket 110 waren mehrere Gruppen möglich, alte Zeilen tragen sie noch.
     */
    grobfrage: text("grobfrage", { enum: werteliste(grobgruppeSchema.options) }).array(),
    /** Ticket 110: Turnys Feinfrage im Wortlaut, mit den Vermutungen in ihren Tags. Leer vor der Wahl und nach "Zurück". */
    feinfrage: text("feinfrage"),
    /** Ticket 110: wo die Abweichung nach der Wahl steht. Leer, solange die Grobfrage offen ist. */
    abweichungStand: text("abweichung_stand", { enum: werteliste(abweichungStandSchema.options) }),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("lernhandlung_person_id_idx").on(t.personId),
    index("lernhandlung_session_id_idx").on(t.sessionId),
    uniqueIndex("lernhandlung_nachricht_eindeutig").on(t.nachrichtId),
    foreignKey({
      name: "lernhandlung_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "lernhandlung_versuch_fk",
      columns: [t.versuchId, t.personId],
      foreignColumns: [versuch.id, versuch.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ticket 554: eine Planänderung von Turny an seiner Nachricht, mit dem Plan davor und danach, für "Rückgängig"
 * (planaenderung.ts, 02-datenmodell.md, "planaenderung").
 */
export const planaenderung = pgTable(
  "planaenderung",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    nachrichtId: uuid("nachricht_id").notNull(),
    vorher: jsonb("vorher").$type<Planstand>().notNull(),
    nachher: jsonb("nachher").$type<Planstand>().notNull(),
    /** Je Schritt die Einschätzung vor der Änderung, damit ein gelöschter Schritt sie beim Zurücknehmen wieder bekommt. */
    einschaetzungen: jsonb("einschaetzungen").$type<Record<string, string>>().notNull(),
    /** Grundlagen, die Turny mit der Änderung angelegt hat. "Rückgängig" legt sie in den Papierkorb. */
    neueLernziele: uuid("neue_lernziele").array().notNull(),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
    /** null: Die Änderung gilt. */
    rueckgaengigAm: timestamp("rueckgaengig_am", { withTimezone: true }),
  },
  (t) => [
    index("planaenderung_person_id_idx").on(t.personId),
    index("planaenderung_session_id_idx").on(t.sessionId),
    unique("planaenderung_nachricht_eindeutig").on(t.nachrichtId),
    foreignKey({
      name: "planaenderung_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "planaenderung_nachricht_fk",
      columns: [t.nachrichtId, t.personId],
      foreignColumns: [nachricht.id, nachricht.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Eine Nebenfrage über "Turny fragen", Ticket 120 (02-datenmodell.md, "nebenfrage"). Sie steht ausserhalb des
 * Hauptchats: Turny fragt einmal zurück, die Person nennt ihren Gedanken, dann antwortet Turny. Nie bewertet.
 */
export const nebenfrage = pgTable(
  "nebenfrage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    frage: text("frage").notNull(),
    /** Turnys Frage, was die Person selbst denkt. Leer, solange er sie nicht gestellt hat. */
    rueckfrage: text("rueckfrage"),
    /** Was die Person auf die Rückfrage sagt. */
    gedanke: text("gedanke"),
    antwort: text("antwort"),
    /** Ticket 263: die Zitate, die mit der Frage kamen, und die, die mit dem Gedanken kamen. */
    zitate: jsonb("zitate").$type<Zitat[]>().notNull().default([]),
    gedankeZitate: jsonb("gedanke_zitate").$type<Zitat[]>().notNull().default([]),
    /** Ticket 264: das eingefügte Bild zur Frage und das zum Gedanken, je eine Skizze. null: keins. */
    skizzeId: uuid("skizze_id"),
    gedankeSkizzeId: uuid("gedanke_skizze_id"),
    /** Ticket 278: die weiteren Bilder zur Frage und zum Gedanken, wie `nachricht.weitereSkizzen`. */
    weitereSkizzen: uuid("weitere_skizzen").array().notNull().default(sql`'{}'::uuid[]`),
    gedankeWeitereSkizzen: uuid("gedanke_weitere_skizzen").array().notNull().default(sql`'{}'::uuid[]`),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("nebenfrage_person_id_idx").on(t.personId),
    index("nebenfrage_session_id_idx").on(t.sessionId),
    foreignKey({
      name: "nebenfrage_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "nebenfrage_skizze_fk",
      columns: [t.skizzeId, t.personId],
      foreignColumns: [skizze.id, skizze.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "nebenfrage_gedanke_skizze_fk",
      columns: [t.gedankeSkizzeId, t.personId],
      foreignColumns: [skizze.id, skizze.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ein Rückblick der Person auf einen Tag oder eine Woche (Ticket 582, GLOSSARY "Tagebucheintrag"). Je Tag und je Woche
 * höchstens einer ausserhalb des Papierkorbs. Turny, die Suche mit freiem Text und Freunde lesen diese Tabelle nie.
 */
export const tagebuch = pgTable(
  "tagebuch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    art: text("art", { enum: werteliste(tagebuchArtSchema.options) }).notNull(),
    /** Der Tag, bei einer Woche ihr Montag. */
    datum: date("datum", { mode: "string" }).notNull(),
    /** Die Antworten wie in `tagebuchAntwortenSchema`, leer heisst nicht beantwortet. */
    stufe: integer("stufe").$type<TagebuchStufe>(),
    satz: text("satz").notNull().default(""),
    prioritaeten: text("prioritaeten").notNull().default(""),
    fokus: text("fokus").notNull().default(""),
    gelungen: text("gelungen").notNull().default(""),
    hindernis: text("hindernis").notNull().default(""),
    vorhaben: text("vorhaben").notNull().default(""),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /** Papierkorb wie bei `notiz`, siehe `papierkorb.ts`. */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("tagebuch_je_tag_idx")
      .on(t.personId, t.art, t.datum)
      .where(sql`${t.geloeschtAm} IS NULL`),
    check("tagebuch_stufe", sql`${t.stufe} BETWEEN 1 AND 5`),
    check("tagebuch_woche_ab_montag", sql`${t.art} <> 'woche' OR extract(isodow FROM ${t.datum}) = 1`),
  ],
);

/**
 * Eine aktive Minute der Person, Ticket 37 (02-datenmodell.md, Tabelle aktivitaet). Seit Ticket 172 zählt eine Minute,
 * solange eine Session oder das Wiederholen offen und nicht pausiert ist (04-oberflaeche.md, "Heatmap"); bis dahin
 * zählte sie, wenn darin getippt, geklickt oder gescrollt wurde. Die Minute setzt der Server, auf die volle Minute
 * abgeschnitten. Höchstens eine Zeile pro Person und Minute.
 */
export const aktivitaet = pgTable(
  "aktivitaet",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    minute: timestamp("minute", { withTimezone: true }).notNull(),
    /**
     * Ticket 38: Die Minute lag in einer Session oder beim Wiederholen. Nur solche Minuten zählen für die Streak
     * (04-oberflaeche.md, "Streak"). Die Heatmap zählt alle.
     */
    lernen: boolean("lernen").notNull().default(false),
    /**
     * Ticket 167: die offene Session, in der die Minute lag, leer ausserhalb. Daraus zählt die Themenseite die Minuten
     * je Session. Ohne Fremdschlüssel, damit Minuten für Heatmap und Streak bleiben, wenn die Session verschwindet.
     */
    sessionId: uuid("session_id"),
    /** Ticket 661: das Thema der Karte beim Wiederholen. In einer Session leer, dort gilt ihr Thema. Ohne Fremdschlüssel wie `sessionId`. */
    themaId: uuid("thema_id"),
  },
  (t) => [primaryKey({ name: "aktivitaet_pk", columns: [t.personId, t.minute] })],
);

/**
 * Der Zustand einer Karteikarte nach FSRS, ohne die Fälligkeit, die in einer eigenen Spalte steht. Felder wie in
 * `ts-fsrs`, siehe src/server/fsrs.ts. `letzteWiederholung` als ISO-Zeit, null vor der ersten Wiederholung.
 */
export interface FsrsZustand {
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: string | null;
}

/**
 * Eine Karteikarte, Ticket 25 (02-datenmodell.md, "karteikarte"). Turny schreibt sie auf Wunsch zu einem Lernziel,
 * die Person kann Frage und Antwort ändern. `unklar` ist die Markierung "?". `gesperrt`: Das System formuliert die
 * Frage nicht um, neue Karten sind gesperrt (Ticket 127). `booster`: Die Karte kommt früher dran. `faellig` und `fsrs` rechnet der Code nach FSRS.
 */
export const karteikarte = pgTable(
  "karteikarte",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    lernzielId: uuid("lernziel_id").notNull(),
    frage: text("frage").notNull(),
    antwort: text("antwort").notNull(),
    unklar: boolean("unklar").notNull().default(false),
    gesperrt: boolean("gesperrt").notNull().default(true),
    booster: boolean("booster").notNull().default(false),
    faellig: timestamp("faellig", { withTimezone: true }).notNull(),
    fsrs: jsonb("fsrs").$type<FsrsZustand>().notNull(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
    /** Ticket 33: Die Karte entstand unter "Meine Fehler" aus dieser falschen Frage, ihrem ersten Versuch. */
    fehlerVersuchId: uuid("fehler_versuch_id"),
    /**
     * Ticket 99: Zeitpunkt, zu dem die Person die Zeile in den Papierkorb gelegt hat. Leer heisst: nicht im Papierkorb.
     * Eine Regel der Row-Level Security blendet Zeilen im Papierkorb für turned_app aus, siehe `papierkorb.ts`.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    /**
     * Ticket 142: die Session, in der die Karte entstand. Die Karten einer Session bilden beim Wiederholen ein Set. Leer:
     * Die Karte entstand ausserhalb einer Session, etwa über "Karten erstellen" oder "Nochmal üben", oder vor Ticket 142.
     */
    sessionId: uuid("session_id"),
    /**
     * Ticket 154: Die Karte entstand über das Lesezeichen an dieser Abfragefrage (03-lernablauf.md, "Karteikarten").
     * Höchstens eine Karte pro Abfragefrage.
     */
    abfrageVersuchId: uuid("abfrage_versuch_id"),
  },
  (t) => [
    index("karteikarte_person_id_idx").on(t.personId),
    unique("karteikarte_abfrage_versuch_eindeutig").on(t.abfrageVersuchId),
    foreignKey({
      name: "karteikarte_abfrage_versuch_fk",
      columns: [t.abfrageVersuchId, t.personId],
      foreignColumns: [versuch.id, versuch.personId],
    }).onDelete("set null"),
    index("karteikarte_session_id_idx").on(t.sessionId),
    foreignKey({
      name: "karteikarte_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("set null"),
    index("karteikarte_lernziel_id_idx").on(t.lernzielId),
    unique("karteikarte_fehler_versuch_eindeutig").on(t.fehlerVersuchId),
    foreignKey({
      name: "karteikarte_fehler_versuch_fk",
      columns: [t.fehlerVersuchId, t.personId],
      foreignColumns: [versuch.id, versuch.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "karteikarte_lernziel_fk",
      columns: [t.lernzielId, t.personId],
      foreignColumns: [lernziel.id, lernziel.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Die Antwort auf die Energiefrage, Ticket 26 (02-datenmodell.md, "befinden"). Energie in fünf Stufen, verfügbare Zeit
 * in Minuten. Die Person kann eins von beiden offen lassen.
 */
export const befinden = pgTable(
  "befinden",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    energie: integer("energie"),
    zeit: integer("zeit"),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("befinden_person_id_idx").on(t.personId),
    index("befinden_session_id_idx").on(t.sessionId),
    foreignKey({
      name: "befinden_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Die Mitschrift einer Session, Ticket 28 (02-datenmodell.md, "mitschrift"). Höchstens eine pro Session. Der Code legt sie
 * an, sobald zum ersten Mal etwas hineinkommt. Gesperrt: Das System ändert nichts mehr am Bestehenden, Neues kommt unten
 * dazu (03-lernablauf.md, "Mitschrift").
 */
export const mitschrift = pgTable(
  "mitschrift",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    /** Für die Suche und den Kontext späterer Sessions. Schreibt ein späteres Ticket, bis dahin leer. */
    kurzbeschreibung: text("kurzbeschreibung").notNull().default(""),
    gesperrt: boolean("gesperrt").notNull().default(false),
    /**
     * Ticket 198: seit wann die Mitschrift im Papierkorb liegt, mit `geloeschtMit` der Session, dem Thema oder Ordner, mit
     * dem sie ging. Behält die Person sie beim Löschen der Session, bleibt sie unter Inhalte, Mitschriften.
     */
    geloeschtAm: timestamp("geloescht_am", { withTimezone: true }),
    geloeschtMit: uuid("geloescht_mit"),
    /**
     * Ticket 204: zählt jede Änderung am Inhalt, von der Person und vom System. Speichert die Person auf einer älteren
     * Fassung, hat inzwischen Turny geschrieben, und der Server lehnt ab, statt Turnys Änderung zu überschreiben.
     */
    fassung: integer("fassung").notNull().default(0),
    /** Ticket 204: IDs der Blöcke im Inhalt, die nach dem Sperren dazukamen. Die Oberfläche markiert sie grün. */
    angehaengt: jsonb("angehaengt").$type<string[]>().notNull().default([]),
    /**
     * Ticket 204: IDs der Blöcke, mit denen ein Eintrag beginnt, den das System schrieb. Ein Eintrag ist, was das Modell als
     * einen Block mit Marke wie [B2] liest. Sonst beginnt ein Eintrag nur mit einer Überschrift, und Text, den "Wörtlich"
     * unten anhängt, gehörte zum Eintrag darüber.
     */
    anfaenge: jsonb("anfaenge").$type<string[]>().notNull().default([]),
  },
  (t) => [
    index("mitschrift_person_id_idx").on(t.personId),
    unique("mitschrift_eine_pro_session").on(t.sessionId),
    unique("mitschrift_id_person_id_eindeutig").on(t.id, t.personId),
    foreignKey({
      name: "mitschrift_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ticket 200: die Mitschrift einer anderen Session, die die Person über die Suche im Vollbild zur Session geholt hat. Sie
 * steht unter "Von dir hinzugefügt" mit Schalter `an`, wie eine eigene Notiz in `session_notiz`. Auch eine Mitschrift,
 * deren Session im Papierkorb liegt, die Person aber behielt (Ticket 198). Liegt die Mitschrift selbst im Papierkorb,
 * blendet die Row-Level Security sie aus.
 */
export const sessionMitschrift = pgTable(
  "session_mitschrift",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    mitschriftId: uuid("mitschrift_id").notNull(),
    an: boolean("an").notNull().default(true),
    aufgenommenAm: timestamp("aufgenommen_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "session_mitschrift_pk", columns: [t.sessionId, t.mitschriftId] }),
    index("session_mitschrift_person_id_idx").on(t.personId),
    index("session_mitschrift_mitschrift_id_idx").on(t.mitschriftId),
    foreignKey({
      name: "session_mitschrift_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "session_mitschrift_mitschrift_fk",
      columns: [t.mitschriftId, t.personId],
      foreignColumns: [mitschrift.id, mitschrift.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Block der Mitschrift, Ticket 28 (02-datenmodell.md, "mitschrift_block"): ein Konzept, eine Fähigkeit oder ein Fakt,
 * Inhalt als Markdown. `reihenfolge` zählt innerhalb des Abschnitts. `angehaengt`: kam nach dem Sperren dazu.
 * Seit Ticket 204 steht die Mitschrift in einer Notiz (ADR 0009). Die Tabelle schreibt niemand mehr; sie bleibt als
 * Sicherung des Stands vor dem Umzug der Mitschriften in Notizen.
 */
export const mitschriftBlock = pgTable(
  "mitschrift_block",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    mitschriftId: uuid("mitschrift_id").notNull(),
    abschnitt: text("abschnitt", { enum: werteliste(mitschriftAbschnittSchema.options) }).notNull(),
    inhalt: text("inhalt").notNull(),
    reihenfolge: integer("reihenfolge").notNull(),
    angehaengt: boolean("angehaengt").notNull().default(false),
  },
  (t) => [
    index("mitschrift_block_person_id_idx").on(t.personId),
    index("mitschrift_block_mitschrift_id_idx").on(t.mitschriftId, t.abschnitt, t.reihenfolge),
    unique("mitschrift_block_id_person_id_eindeutig").on(t.id, t.personId),
    foreignKey({
      name: "mitschrift_block_mitschrift_fk",
      columns: [t.mitschriftId, t.personId],
      foreignColumns: [mitschrift.id, mitschrift.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Eine Änderung an der Mitschrift, vom System an einem Block, Ticket 28 (02-datenmodell.md, "aenderung"), oder von Hand, siehe `standVorher`. `vorher` leer: Das System hat den
 * Block neu angelegt. Wird der Block gelöscht, bleibt die Zeile mit leerem Block, damit sichtbar bleibt, woher etwas kam.
 * `nachrichtId`: die Antwort von Turny, die die Person mit "In die Mitschrift" schickte. Leer beim Nachführen.
 * Ticket 137: `stelleVorher` und `stelleNachher` gesetzt heisst, "Neu gruppieren" vor Ticket 201 hat den Block innerhalb seines Abschnitts
 * verschoben, von Stelle zu Stelle ab 1. Der Inhalt blieb dabei gleich, `vorher` und `nachher` sind derselbe Text.
 */
export const aenderung = pgTable(
  "aenderung",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    mitschriftId: uuid("mitschrift_id").notNull(),
    blockId: uuid("block_id"),
    vorher: text("vorher"),
    nachher: text("nachher").notNull(),
    nachrichtId: uuid("nachricht_id"),
    stelleVorher: integer("stelle_vorher"),
    stelleNachher: integer("stelle_nachher"),
    /**
     * Ticket 204: seit die Mitschrift eine Notiz ist (ADR 0009), die Blöcke von BlockNote vor und nach der Änderung, mit
     * ihren IDs. `bloeckeVorher` leer: Das System hat sie neu eingefügt. Bei "Neu gruppieren" ist `anker` die ID des ersten
     * Blocks des verschobenen Eintrags. `blockId` bleibt dann leer; es zeigt nur bei Änderungen von vor Ticket 204 auf
     * `mitschrift_block`.
     */
    bloeckeVorher: jsonb("bloecke_vorher").$type<NotizBlock[]>(),
    bloeckeNachher: jsonb("bloecke_nachher").$type<NotizBlock[]>(),
    anker: text("anker"),
    /**
     * Ticket 263: bei einer Änderung der Person von Hand. Die ganze Mitschrift davor, damit der Zurück-Knopf auch sie
     * zurücknimmt. `anker` und die Blöcke bleiben dann leer. `zeitpunkt` ist das letzte Speichern: Schreibt die Person ohne
     * Pause weiter, bleibt es eine Änderung.
     * Ticket 201: auch bei "Neu ordnen", ein Lauf ist eine Änderung. `anker` ist dann der erste geänderte Block.
     */
    standVorher: jsonb("stand_vorher").$type<{ inhalt: NotizBlock[]; anfaenge: string[]; angehaengt: string[] }>(),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
    rueckgaengig: boolean("rueckgaengig").notNull().default(false),
  },
  (t) => [
    index("aenderung_person_id_idx").on(t.personId),
    index("aenderung_mitschrift_id_idx").on(t.mitschriftId),
    foreignKey({
      name: "aenderung_mitschrift_fk",
      columns: [t.mitschriftId, t.personId],
      foreignColumns: [mitschrift.id, mitschrift.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "aenderung_block_fk",
      columns: [t.blockId, t.personId],
      foreignColumns: [mitschriftBlock.id, mitschriftBlock.personId],
    }).onDelete("set null"),
    foreignKey({
      name: "aenderung_nachricht_fk",
      columns: [t.nachrichtId, t.personId],
      foreignColumns: [nachricht.id, nachricht.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ticket 27: die Nacherzählung am Ende einer Session (03-lernablauf.md, "Ablauf einer Session" Punkt 7). `text` und
 * `skizzeId` null: übersprungen. Eine nachgeholte Nacherzählung ist eine weitere Zeile. `bewertung`: Turnys Rückmeldung pro Schritt, null ohne Text oder wenn die Bewertung scheiterte.
 */
export const nacherzaehlung = pgTable(
  "nacherzaehlung",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    text: text("text"),
    /** Die Skizze zur Nacherzählung. Ohne Text und ohne Skizze ist die Nacherzählung übersprungen. */
    skizzeId: uuid("skizze_id"),
    bewertung: jsonb("bewertung").$type<NacherzaehlungSchritt[]>(),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("nacherzaehlung_person_id_idx").on(t.personId),
    index("nacherzaehlung_session_id_idx").on(t.sessionId),
    foreignKey({
      name: "nacherzaehlung_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
    foreignKey({
      name: "nacherzaehlung_skizze_fk",
      columns: [t.skizzeId, t.personId],
      foreignColumns: [skizze.id, skizze.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ticket 27: die Antwort auf die Reibungsfrage (03-lernablauf.md, "Ablauf einer Session" Punkt 8). Übersprungen heisst
 * keine Punkte und kein Text, mit `uebersprungen` true.
 */
export const reibung = pgTable(
  "reibung",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    punkte: text("punkte", { enum: werteliste(reibungspunktSchema.options) })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    text: text("text").notNull().default(""),
    uebersprungen: boolean("uebersprungen").notNull().default(false),
    zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("reibung_person_id_idx").on(t.personId),
    index("reibung_session_id_idx").on(t.sessionId),
    foreignKey({
      name: "reibung_session_fk",
      columns: [t.sessionId, t.personId],
      foreignColumns: [session.id, session.personId],
    }).onDelete("cascade"),
  ],
);

/**
 * Ein Vorbild der Person, siehe 02-datenmodell.md, Tabelle vorbild, und 04-oberflaeche.md, "Vorbilder" (Ticket 38).
 * `echt` ist nur eine Markierung, ohne Benutzernamen, Einladung oder Nachrichten (00-ueberblick.md, "Echte Vorbilder").
 * Ohne Thema gilt es für alle Themen. Löscht die Person das Thema, bleibt das Vorbild und gilt für alle Themen.
 */
export const vorbild = pgTable(
  "vorbild",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    echt: boolean("echt").notNull(),
    themaId: uuid("thema_id"),
    text: text("text").notNull().default(""),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("vorbild_person_id_idx").on(t.personId),
    // Mit person_id im Schlüssel wie bei termin: nur ein Thema derselben Person.
    foreignKey({
      name: "vorbild_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("set null"),
  ],
);

/**
 * Ticket 39: eine Verbindung zweier Personen (02-datenmodell.md, "freundschaft"; 04-oberflaeche.md, "Freunde").
 * `personId` lädt ein, `freundId` hat den Link bestätigt. Solange `freundId` leer ist, ist die Zeile eine offene Einladung:
 * nur der Hash des Links steht hier, einmal verwendbar und bis `gueltigBis`. "Blockiert" gilt für beide Richtungen und
 * entsteht auch zwischen Personen, die nur in derselben Challenge sind. turned_app liest und schreibt die Tabelle nicht
 * direkt, nur über die Funktionen `freunde_*` in der Migration, siehe dort.
 */
export const freundschaft = pgTable(
  "freundschaft",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    freundId: text("freund_id").references(() => person.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["eingeladen", "bestaetigt", "blockiert"] }).notNull(),
    blockiertVon: text("blockiert_von").references(() => person.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").unique(),
    gueltigBis: timestamp("gueltig_bis", { withTimezone: true }),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("freundschaft_person_id_idx").on(t.personId),
    index("freundschaft_freund_id_idx").on(t.freundId),
    // Ein Paar hat höchstens eine Verbindung, gleich wer wen eingeladen hat.
    uniqueIndex("freundschaft_paar")
      .on(sql`least(${t.personId}, ${t.freundId})`, sql`greatest(${t.personId}, ${t.freundId})`)
      .where(sql`${t.freundId} IS NOT NULL`),
    check("freundschaft_einladung", sql`(${t.status} = 'eingeladen') = (${t.freundId} IS NULL)`),
    check("freundschaft_blockiert", sql`(${t.status} = 'blockiert') = (${t.blockiertVon} IS NOT NULL)`),
  ],
);

/**
 * Ticket 39: eine Challenge (02-datenmodell.md, "challenge"; 04-oberflaeche.md, "Challenge"). `personId` hat sie erstellt
 * und lädt als einzige ein. Tritt sie aus oder löscht ihr Konto, wird `personId` leer, die Challenge läuft ohne neue
 * Einladungen bis `ende`. Art "xp": XP von `beginn` bis `ende` gegen `zielXp`. Art "lernziele" (Ticket 169): die Liste in
 * `challenge_lernziel`, `name` heisst auch das Thema, das jede teilnehmende Person beim Beitritt bekommt.
 */
export const challenge = pgTable(
  "challenge",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id").references(() => person.id, { onDelete: "set null" }),
    art: text("art", { enum: ["xp", "lernziele"] }).notNull(),
    /** Leer bei einer Lernziel-Challenge. */
    zielXp: integer("ziel_xp"),
    /** Leer bei einer XP-Challenge. */
    name: text("name").notNull().default(""),
    beginn: date("beginn").notNull(),
    ende: date("ende").notNull(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("challenge_person_id_idx").on(t.personId),
    check("challenge_zeitraum", sql`${t.beginn} <= ${t.ende}`),
    check("challenge_ziel", sql`(${t.art} = 'xp') = (${t.zielXp} IS NOT NULL)`),
  ],
);

/**
 * Ticket 39: Teilnehmende einer Challenge. Eingeladen, bis die Person beitritt; Austreten löscht die Zeile. Ticket 169:
 * `themaId` ist das Thema, das die Person beim Beitritt in eine Lernziel-Challenge bekam. Neue Lernziele der Liste kommen
 * dorthin. Leer bei einer XP-Challenge, vor dem Beitritt und, wenn die Person das Thema gelöscht hat.
 */
export const challengeTeilnahme = pgTable(
  "challenge_teilnahme",
  {
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenge.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    beigetreten: boolean("beigetreten").notNull().default(false),
    themaId: uuid("thema_id").references(() => thema.id, { onDelete: "set null" }),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.challengeId, t.personId] }), index("challenge_teilnahme_person_id_idx").on(t.personId)],
);

/**
 * Ticket 169: ein Lernziel der Liste einer Lernziel-Challenge, getrennt von den Themen der erstellenden Person. Beim
 * Erstellen kopiert sie es aus einem eigenen Lernziel, beim Beitritt bekommt jede Person eine Kopie in ihr Thema
 * (`lernziel.challenge_lernziel_id`). Ohne Personenbezug: turned_app liest und schreibt die Tabelle nur über die
 * Funktionen `challenge_*` der Migration, wie `challenge`.
 */
export const challengeLernziel = pgTable(
  "challenge_lernziel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenge.id, { onDelete: "cascade" }),
    nr: integer("nr").notNull(),
    wortlaut: text("wortlaut").notNull(),
    denkstufe: text("denkstufe", { enum: werteliste(denkstufeSchema.options) }).notNull(),
    erkennbarAn: text("erkennbar_an").notNull().default(""),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("challenge_lernziel_nr_eindeutig").on(t.challengeId, t.nr)],
);

/**
 * Ticket 72: eine Meldung aus dem Feedback-Fenster, siehe 02-datenmodell.md, Tabelle meldung. Anonym: keine Person,
 * keine Session, keine Nachricht, keine IP und kein Browser, darum ohne Fremdschlüssel. Der Kontext ist eine Kopie, leer
 * ohne Häkchen. Ob er mitging und die Fassung des Häkchen-Wortlauts stehen hier, nicht in `einwilligung`, wo die Person
 * verknüpft ist. Der Zeitpunkt nur auf den Tag, damit er sich nicht mit Protokollen der Person abgleichen lässt.
 * Row-Level Security (Migration): jede angemeldete Person schreibt, nur der Administrator liest.
 */
export const meldung = pgTable("meldung", {
  id: uuid("id").primaryKey().defaultRandom(),
  ort: text("ort", { enum: werteliste(meldeortSchema.options) }).notNull(),
  kategorien: text("kategorien").array().$type<Meldekategorie[]>().notNull().default(sql`'{}'::text[]`),
  freitext: text("freitext").notNull().default(""),
  kontext: jsonb("kontext").$type<Meldekontext>(),
  haekchenFassung: text("haekchen_fassung").notNull(),
  tag: date("tag").notNull().default(sql`current_date`),
});

/** Ticket 357: Dateiarten eines Anhangs, erkannt am Inhalt (Bilder, PDF) oder an der Endung (Text, Markdown, Untertitel). */
export const MELDUNG_ANHANG_ARTEN = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain", "text/markdown", "text/vtt", "application/x-subrip"] as const;

/**
 * Ticket 357, entschieden am 22.12.2026 vom Gründer: ein Dokument oder Bild zur Meldung. Die Bytes liegen in der
 * Datenbank, nicht in der Ablage: Die Ablage ordnet jede Datei einer Person zu, die Meldung ist anonym. Der Fremdschlüssel
 * löscht den Anhang mit der Meldung, gleich wer sie löscht. Der Dateiname geht nicht mit, er kann Uhrzeit oder Namen
 * verraten. Row-Level Security wie bei `meldung`.
 */
export const meldungAnhang = pgTable("meldung_anhang", {
  meldungId: uuid("meldung_id")
    .primaryKey()
    .references(() => meldung.id, { onDelete: "cascade" }),
  art: text("art", { enum: MELDUNG_ANHANG_ARTEN }).notNull(),
  groesse: integer("groesse").notNull(),
  daten: bytes("daten").notNull(),
});

/**
 * Ticket 307: eine Socke, die Turny im Pomodoro fertig gestrickt hat, mit dem Zeitpunkt. Daraus zählt die Heatmap die
 * Socken pro Tag. `person.strickstuecke` zählt weiter alle Socken, auch die vor dieser Tabelle.
 */
export const socke = pgTable("socke", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: text("person_id")
    .notNull()
    .references(() => person.id, { onDelete: "cascade" }),
  fertigAm: timestamp("fertig_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Ticket 385, entschieden am 22.12.2026 vom Gründer: ein Dreh am Glücksrad, er kostet eine Socke. Socken im Besitz sind
 * `person.strickstuecke` minus die Drehs der Person. `ansicht` ist die Ansicht, in der das Rad stand, etwa "heute",
 * `ergebnis` der Kurzname des Felds, auf dem es stehen blieb.
 */
export const gluecksradDreh = pgTable("gluecksrad_dreh", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: text("person_id")
    .notNull()
    .references(() => person.id, { onDelete: "cascade" }),
  zeitpunkt: timestamp("zeitpunkt", { withTimezone: true }).notNull().defaultNow(),
  ansicht: text("ansicht").notNull(),
  ergebnis: text("ergebnis").notNull(),
});

/**
 * Ticket 626: die Schachpartie der Person gegen den Bot (03-lernablauf.md, "Schach"), höchstens eine. `partie` ist der
 * ganze Stand nach `partieSchema` in shared/schach.ts, nur die Regeln dort ändern ihn.
 */
export const schachpartie = pgTable("schachpartie", {
  id: uuid("id").primaryKey().defaultRandom(),
  personId: text("person_id")
    .notNull()
    .unique()
    .references(() => person.id, { onDelete: "cascade" }),
  partie: jsonb("partie").$type<Partie>().notNull(),
  begonnenAm: timestamp("begonnen_am", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Ticket 42: ein geteiltes E-Learning (02-datenmodell.md, "e_learning"; 03-lernablauf.md, "E-Learning erstellen").
 * `personId` hat es erstellt. `fassung` ist der eingefrorene Stand der gewählten Inhalte. Der Link trägt ein Zufallstoken,
 * hier steht nur sein SHA-256 in `tokenHash`; das Passwort steht als scrypt-Hash in `passwortHash`, leer ohne Passwort.
 * Row-Level Security (Migration): Die erstellende Person sieht, ändert (Ticket 155) und löscht ihre Zeilen. Wer den Link kennt, liest die eine
 * Zeile, deren Token der Server in `turned.e_learning` gesetzt hat, und kopiert sie in sein eigenes Konto. Es gibt keine
 * Spalte über Lernende: Die erstellende Person erfährt nicht, wer geöffnet hat.
 */
export const eLearning = pgTable(
  "e_learning",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    titel: text("titel").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    passwortHash: text("passwort_hash"),
    /** Wann die Person bestätigte, dass sie die Dateien weitergeben darf. Leer ohne Dokumente. */
    rechteBestaetigtAm: timestamp("rechte_bestaetigt_am", { withTimezone: true }),
    fassung: jsonb("fassung").$type<ELearningFassung>().notNull(),
    /** Ticket 155: zählt mit jeder neuen Fassung unter demselben Link hoch. */
    fassungNr: integer("fassung_nr").notNull().default(1),
    /** Ticket 155: die Auswahl des Erstellers, damit er sie ändern kann. Leer bei E-Learnings von vor Ticket 155. */
    auswahl: jsonb("auswahl").$type<Required<Omit<ELearningNeueFassung, "rechte">>>(),
    angelegtAm: timestamp("angelegt_am", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("e_learning_person_id_idx").on(t.personId)],
);

/**
 * Ticket 155: woher ein kopiertes Thema stammt, eine Zeile der lernenden Person. Über `tokenHash` liest der Server die
 * neuste Fassung wie beim Öffnen, ohne eigene Ausnahme bei der Row-Level Security. Der Ersteller sieht die Zeile nicht.
 */
export const eLearningKopie = pgTable(
  "e_learning_kopie",
  {
    themaId: uuid("thema_id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    /** Die Fassung, über die die Person zuletzt entschieden hat, beim Öffnen die geöffnete. */
    fassungNr: integer("fassung_nr").notNull(),
    inhalte: jsonb("inhalte").$type<KopieInhalt[]>().notNull(),
  },
  (t) => [
    index("e_learning_kopie_person_id_idx").on(t.personId),
    foreignKey({
      name: "e_learning_kopie_thema_fk",
      columns: [t.themaId, t.personId],
      foreignColumns: [thema.id, thema.personId],
    }).onDelete("cascade"),
  ],
);
