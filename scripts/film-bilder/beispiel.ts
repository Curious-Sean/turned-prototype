// Das Beispiel "Brotbacken" für die Bilder der Filme (Ticket 579): ein erfundenes Konto mit den drei Beispiel-PDFs, einer
// laufenden Session, einer abgeschlossenen, Karten, einer Notiz und einem Termin. Kein Modell wird gerufen: Lernziele und
// Plan liefert der Server zu den Beispiel-PDFs selbst, das Gespräch und die Treffer der Lernsuche stehen hier.
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { z } from "zod";
import { authErstellen } from "../../src/server/auth";
import { verbindungenAbleiten } from "../../src/server/db/rollen";
import { kontoAnlegen } from "../../src/server/konto";
import { AUSZUEGE } from "../../src/shared/probe-pdfs";
import { dokumentSchema, lernzielListeSchema, lernzielplanSchema, lernzielVorschlagListeSchema, sessionSchema, themenUebersichtSchema, type Gespraech, type LernzielVorschlag, type Lernsuche, type MeinFehler, type Session, type Sprache, type Stand, type WiederholKarte } from "../../src/shared/schemas";
import { uebersetzen } from "../../src/shared/woerterbuch";
import type { BrowserUmgebung } from "../../browser/umgebung";

const TAG = 86_400_000;
const mitId = z.object({ id: z.string() });

/** Alle erfundenen Texte, je Sprache. Fakten zum Brot stehen so in den Beispiel-PDFs. */
export const TEXTE = {
  de: {
    laufend: "Backen und lagern",
    fertig: "Sauerteig ansetzen",
    termin: "Brunch",
    frage: "Wozu gibt man am Anfang Dampf in den Ofen?",
    antwort: "Damit die Kruste knusprig wird?",
    hinweis: "Die Kruste spielt mit, aber knusprig wird sie erst später.\n\nDampf verhindert, dass sie zu früh fest wird. [D1 S. 5 Z5-6]",
    nachfrage: "Was kann der Teig länger tun, solange die Kruste weich bleibt?",
    zweiteAntwort: "Weiter aufgehen!",
    nacherzaehlung: "Dampf verzögert die Kruste, so geht der Teig länger auf. Erst danach wird sie braun und knusprig. An der Luft verdunstet das Wasser aus dem Brot, darum wird es hart.",
    kam: "Dampf verzögert die Kruste, darum geht der Teig länger auf.",
    kam2: "An der Luft verdunstet das Wasser, darum wird Brot hart.",
    nichts: "nichts",
    kartenantwort: "Die Kruste bleibt länger weich.",
    fehlte: "Wie Brot im Beutel frisch bleibt.",
    nebenfrage: "Geht das auch ohne Sauerteig, mit Hefe?",
    nebenantwort: "Ja. Auch ein Hefeteig geht im Ofen auf, und auch bei ihm hält Dampf die Kruste länger weich. Zurück zur Frage: Was kann der Teig dann länger tun?",
    notiz: "Kruste und Hitze",
    notiztext: "Die Kruste bräunt ab etwa 105 °C, sobald die Oberfläche trocken ist.",
    mitschrift: "## Konzepte\n\n**Wer im Sauerteig überlebt:** Im Mehl sitzen viele Mikroben. Es gewinnen die, welche Glukose und Maltose am besten verwerten.\n\n## Fakten\n\nDie Kruste bräunt erst ab etwa 105 °C, vorher sterben bei 60 °C die Mikroben.",
    karten: [
      [6, "Was bewirkt der Dampf am Anfang?", "Er verzögert die Kruste. So geht der Teig länger auf."],
      [4, "Was passiert mit der Kruste ab etwa 105 °C?", "Sie bräunt. Das ist die Maillard-Reaktion."],
      [7, "Warum wird Brot an der Luft hart?", "Das Wasser verdunstet aus der Krume."],
      [0, "Welche Mikroben gewinnen im Sauerteig?", "Die, welche Glukose und Maltose am besten verwerten."],
      [2, "Woran siehst du, dass ein Sauerteig bereit ist?", "An Blasen, mehr Volumen und einem Geruch nach Essig oder Joghurt."],
    ],
    wunsch: "etwas Kurzes zum Dampf im Ofen",
    stichwort: "Kruste \"105 °C\"",
    // Ablauf "Turny liegt falsch" (Ticket 580): Der Bewertungspunkt verwechselt Bräunen und Karamellisieren, siehe S. 3.
    neue: "Lagern und backen",
    hintergrund: "Ich backe ab und zu, bisher mit Hefe.",
    kruste: "Ab welcher Temperatur wird die Kruste braun?",
    krusteAntwort: "Ab etwa 105 °C, sobald sie trocken ist.",
    krustePunkte: ["Die Kruste muss zuerst trocken sein.", "Sie bräunt erst ab 170 °C."],
    krusteHinweis: "Der erste Punkt stimmt, die Temperatur nicht. [D1 S. 3]",
    steigt: "Wie lange geht das Brot im Ofen auf?",
    widerspruch: "Zu dieser Frage sagt dein Material zwei verschiedene Dinge.\n<widerspruch>\nAuch bei 75 °C dehnt sich der Teig noch, das Gel hält das Gas. [D1 S. 2]\nSind die meisten Mikroben tot, geht der Teig nicht mehr auf. Sie sterben bei 60 °C. [D1 S. 5]\n<vorschlag>Eine zweite Quelle hilft weiter.</vorschlag>\n</widerspruch>",
    fehler: [
      ["Wann nimmst du den Dampf aus dem Ofen?", "Gar nicht, er macht die Kruste knusprig.", 80, "Dampf und Kruste verwechselt: Mit Dampf bleibt die Kruste weich.", "Der Dampf muss nach der ersten Phase weg, sonst bräunt die Kruste nicht."],
      ["Welche Säure entweicht beim Backen?", "Die Milchsäure?", 40, null, "Die Essigsäure entweicht mit dem Wasserdampf, die Milchsäure bleibt."],
    ],
  },
  en: {
    laufend: "Baking and storing",
    fertig: "Making a starter",
    termin: "Brunch",
    frage: "Why do you put steam in the oven at the start?",
    antwort: "So that the crust gets crispy?",
    hinweis: "The crust plays a part, but it only gets crispy later.\n\nSteam keeps it from setting too early. [D1 S. 5 Z5-6]",
    nachfrage: "What can the dough do for longer while the crust stays soft?",
    zweiteAntwort: "Keep rising!",
    nacherzaehlung: "Steam delays the crust, so the dough rises for longer. Only then does it turn brown and crispy. In the open, water evaporates from the bread, so it goes hard.",
    kam: "Steam delays the crust, so the dough rises for longer.",
    kam2: "In the open, water evaporates, so bread goes hard.",
    nichts: "nothing",
    kartenantwort: "The crust stays soft for longer.",
    fehlte: "How bread stays fresh in a bag.",
    nebenfrage: "Does this also work without sourdough, with yeast?",
    nebenantwort: "Yes. Yeast dough also rises in the oven, and steam keeps its crust soft for longer too. Back to the question: What can the dough do for longer?",
    notiz: "Crust and heat",
    notiztext: "The crust browns from about 105 °C, as soon as the surface is dry.",
    mitschrift: "## Konzepte\n\n**Who survives in a starter:** Flour carries many microbes. The ones that use glucose and maltose best win.\n\n## Fakten\n\nThe crust only browns from about 105 °C. Before that, the microbes die at 60 °C.",
    karten: [
      [6, "What does the steam do at the start?", "It delays the crust. So the dough rises for longer."],
      [4, "What happens to the crust from about 105 °C?", "It browns. This is the Maillard reaction."],
      [7, "Why does bread go hard in the open?", "The water evaporates from the crumb."],
      [0, "Which microbes win in a starter?", "The ones that use glucose and maltose best."],
      [2, "How can you tell that a starter is ready?", "By bubbles, more volume and a smell of vinegar or yoghurt."],
    ],
    wunsch: "something short about steam in the oven",
    stichwort: "crust \"105 °C\"",
    neue: "Storing and baking",
    hintergrund: "I bake now and then, so far with yeast.",
    kruste: "From what temperature does the crust turn brown?",
    krusteAntwort: "From about 105 °C, as soon as it is dry.",
    krustePunkte: ["The crust has to be dry first.", "It only browns from 170 °C."],
    krusteHinweis: "The first point is right, the temperature is not. [D1 S. 3]",
    steigt: "How long does the bread rise in the oven?",
    widerspruch: "On this question your material says two different things.\n<widerspruch>\nEven at 75 °C the dough still stretches, the gel holds the gas. [D1 S. 2]\nOnce most microbes are dead, the dough stops rising. They die at 60 °C. [D1 S. 5]\n<vorschlag>A second source will help.</vorschlag>\n</widerspruch>",
    fehler: [
      ["When do you take the steam out of the oven?", "Never, it makes the crust crispy.", 80, "Mixed up steam and crust: With steam the crust stays soft.", "The steam has to go after the first phase, or the crust will not brown."],
      ["Which acid leaves during baking?", "The lactic acid?", 40, null, "Acetic acid leaves with the water vapour, lactic acid stays."],
    ],
  },
} as const satisfies Record<Sprache, unknown>;

/** Stand der zehn Lernziele, in der Reihenfolge von src/server/probe-pdfs/lernziele.json. */
const STAENDE: Stand[] = ["retained", "unaided", "hinted", "open", "unaided_now", "open", "hinted", "open", "open", "open"];
/** Die Lernziele der laufenden und der abgeschlossenen Session, gezählt wie oben. */
const LAUFEND = [4, 6, 7, 8];
const FERTIG = [0, 1, 2, 3];

export interface Beispiel {
  sprache: Sprache;
  cookies: { name: string; value: string; url: string }[];
  themaId: string;
  themaName: string;
  laufend: Session;
  fertig: Session;
  /** Die Antwort auf GET /gespraech der laufenden Session, je Moment. */
  gespraech: (moment: Moment) => Gespraech;
  /** Vor jedem Bild: Die laufende Session steht auf Pause, damit die Übersicht sie zum Fortfahren zeigt, der Plan des Themas
   *  ist wie am Anfang, und was ein Bild davor angelegt hat, ist weg. */
  zuruecksetzen: () => Promise<void>;
  /** Eine neue Session mit den Lernzielen der laufenden. Sie folgt dem jetzigen Plan des Themas. */
  neueSession: () => Promise<Session>;
  /** Was die Lernsuche der Übersicht zum Wunsch findet, wie Jev es ordnet. */
  lernsuche: Lernsuche;
  /** Die Lernziele, die Turny zum PDF "Brot backen" vorschlägt. */
  vorschlag: LernzielVorschlag[];
  /** Was unter "Meine Fehler" steht. */
  fehler: MeinFehler[];
  /** Die Karte, die "Nochmal üben" beim ersten Fehler öffnet. */
  fehlerkarte: WiederholKarte;
}
export type Moment = "frage" | "hinweis" | "nebenfrage" | "nacherzaehlen" | "rueckmeldung" | "bewertung" | "widerspruch";

export async function beispielAnlegen(umgebung: BrowserUmgebung, sprache: Sprache): Promise<Beispiel> {
  const { adresse } = umgebung;
  const texte = TEXTE[sprache];
  let cookie = "";
  const rufen = async (methode: string, pfad: string, inhalt?: unknown): Promise<unknown> => {
    const antwort = await fetch(adresse + pfad, {
      method: methode,
      headers: { origin: adresse, "content-type": "application/json", cookie },
      ...(inhalt === undefined ? {} : { body: JSON.stringify(inhalt) }),
    });
    const neu = antwort.headers.getSetCookie();
    if (neu.length > 0) cookie = neu.map((c) => c.split(";")[0]).join("; ");
    const text = await antwort.text();
    if (!antwort.ok) throw new Error(`${methode} ${pfad} gab ${String(antwort.status)}: ${text.slice(0, 500)}`);
    return text === "" ? null : JSON.parse(text);
  };

  const { auth, schliessen } = authErstellen(verbindungenAbleiten(umgebung.datenbank, umgebung.geheimnis).auth, { secret: umgebung.geheimnis, baseURL: adresse, vertrauteUrspruenge: [] });
  const name = sprache === "de" ? "lea" : "mia";
  const start = randomBytes(12).toString("base64url");
  await kontoAnlegen(auth, { benutzername: name, startpasswort: start });
  await schliessen();
  await rufen("POST", "/api/auth/sign-in/username", { username: name, password: start });
  await rufen("POST", "/api/erster-login", { neuesPasswort: randomBytes(12).toString("base64url"), sprache, zustimmungen: { nutzungsbedingungen: true, datenschutz: true } });
  await rufen("PATCH", "/api/ich", { begruessungGesehen: true });

  const themaName = uebersetzen(sprache, "probe.thema");
  const { id: themaId } = mitId.parse(await rufen("POST", "/api/themen", { name: themaName, zweck: "beides" }));
  const t = `/api/themen/${themaId}`;
  await rufen("POST", `${t}/probe-pdfs`, {});
  const vorschlag = lernzielVorschlagListeSchema.parse(await rufen("POST", `${t}/lernziele/vorschlag`, {}));
  const ziele = lernzielListeSchema.parse(await rufen("POST", `${t}/lernziele`, { lernziele: vorschlag }));
  const dokumente = dokumentSchema.array().parse(await rufen("GET", `${t}/dokumente`));
  const dokument = (id: string) => {
    const titel = AUSZUEGE.find((a) => a.id === id)?.titel[sprache] ?? "";
    const d = dokumente.find((x) => x.dateiname.includes(titel));
    if (!d) throw new Error(`Auszug ${id} fehlt`);
    return d;
  };
  const ziel = (n: number) => {
    const z = ziele[n];
    if (!z) throw new Error(`Lernziel ${String(n)} fehlt`);
    return z.id;
  };
  await rufen("POST", "/api/termine", { themaId, name: texte.termin, art: "meilenstein", datum: new Date(Date.now() + 6 * TAG).toISOString().slice(0, 10) });
  await rufen("POST", "/api/termine", { themaId, name: uebersetzen(sprache, "neues_thema.termin_name").replace("{name}", themaName), art: "pruefung", datum: new Date(Date.now() + 21 * TAG).toISOString().slice(0, 10) });
  // Zwei gestrickte Socken, sonst dreht sich das Glücksrad nicht.
  for (let i = 0; i < 2; i++) await rufen("POST", "/api/strickstueck");

  const session = async (sessionname: string, auszuege: string[], nummern: number[]): Promise<Session> => {
    const { id } = mitId.parse(
      await rufen("POST", "/api/sessions", {
        themaId, dokumentIds: auszuege.map((a) => dokument(a).id), lernzielIds: nummern.map(ziel), schwerpunkt: "", vorwissen: "erstes_lernen", fokus: "verstehen", tiefe: "standard",
        abfrageAbstand: "schritt", weglassen: "", tiefenfilter: "", materialtreue: "strikt", fuerThema: { weglassen: true, tiefenfilter: true, materialtreue: true },
        regler: { remember: "maximal", understand: "maximal", apply: "standard", analyse: "standard", evaluate: "standard", create: "standard", integrativ: "standard", transfer: "standard", freieAntwort: "maximal" },
      }),
    );
    await rufen("POST", `/api/sessions/${id}/plan`, {});
    await rufen("PATCH", `/api/sessions/${id}/name`, { name: sessionname });
    return sessionSchema.parse(await rufen("GET", `/api/sessions/${id}`));
  };
  const fertig = await session(texte.fertig, ["sauerteig-ansetzen"], FERTIG);
  const laufend = await session(texte.laufend, ["brot-backen", "brot-lagern"], LAUFEND);
  await rufen("PATCH", `/api/sessions/${fertig.id}/mitschrift`, { markdown: texte.mitschrift });

  const notiz = mitId.parse(await rufen("POST", "/api/notizen", {}));
  await rufen("PATCH", `/api/notizen/${notiz.id}`, { titel: texte.notiz, themaId, inhalt: [{ id: randomUUID(), type: "paragraph", props: {}, content: [{ type: "text", text: texte.notiztext, styles: {} }], children: [] }] });

  // Was sonst nur durch Lernen über Tage entsteht, setzt das Skript direkt, an der Row-Level Security vorbei.
  const db = new pg.Client({ connectionString: umgebung.datenbank });
  await db.connect();
  try {
    for (const [n, stand] of STAENDE.entries()) await db.query("UPDATE lernziel SET stand = $1 WHERE id = $2", [stand, ziel(n)]);
    await db.query("UPDATE session SET status = 'abgeschlossen', angelegt_am = now() - interval '4 days', abschliessen_am = now() - interval '4 days', nacherzaehlung_faellig = now() - interval '1 hour' WHERE id = $1", [fertig.id]);
    await db.query("UPDATE session SET angelegt_am = now() - interval '1 day' WHERE id = $1", [laufend.id]);
    await db.query("UPDATE schritt SET status = 'erledigt' WHERE session_id = $1", [fertig.id]);
    for (const [n, frage, antwort] of texte.karten) {
      const karte = mitId.parse(await rufen("POST", `${t}/karten/eigene`, { frage, antwort, lernziel: { id: ziel(n) } }));
      const fsrs = { stability: 4, difficulty: 5, scheduled_days: 4, learning_steps: 0, reps: 2, lapses: 0, state: 2, last_review: new Date(Date.now() - 4 * TAG).toISOString() };
      await db.query("UPDATE karteikarte SET faellig = now() - interval '1 hour', fsrs = $1, gesperrt = false, angelegt_am = now() - interval '9 days', session_id = $2 WHERE id = $3", [fsrs, FERTIG.includes(n) ? fertig.id : laufend.id, karte.id]);
    }
  } finally {
    await db.end();
  }

  const plan = lernzielplanSchema.parse(await rufen("GET", `${t}/lernzielplan`));
  const zuruecksetzen = async () => {
    await rufen("PUT", `${t}/lernzielplan`, plan);
    const { themen } = themenUebersichtSchema.parse(await rufen("GET", "/api/themen"));
    for (const thema of themen) if (thema.id !== themaId) await rufen("DELETE", `/api/themen/${thema.id}`);
    for (const { id } of z.array(mitId).parse(await rufen("GET", "/api/dokumente"))) await rufen("DELETE", `/api/dokumente/${id}`);
    const verbindung = new pg.Client({ connectionString: umgebung.datenbank });
    await verbindung.connect();
    const neue = z.array(mitId).parse((await verbindung.query("SELECT id FROM session WHERE thema_id = $1 AND id <> ALL($2) AND geloescht_am IS NULL", [themaId, [laufend.id, fertig.id]])).rows);
    await verbindung.query("UPDATE session SET status = 'unterbrochen', geloescht_am = NULL WHERE id = $1", [laufend.id]);
    await verbindung.end();
    for (const { id } of neue) await rufen("DELETE", `/api/sessions/${id}`);
  };
  const neueSession = async () => {
    const neu = await session(texte.neue, ["brot-backen", "brot-lagern"], LAUFEND);
    // Die nachgestellte Claude Code CLI liest die Reihenfolge des Themas nicht, das Modell bekommt sie als Vorgabe (plan.ts).
    const { schritte } = lernzielplanSchema.parse(await rufen("GET", `${t}/lernzielplan`));
    const folge = LAUFEND.map(ziel).sort((a, b) => (schritte[a] ?? 0) - (schritte[b] ?? 0));
    await rufen("PUT", `/api/sessions/${neu.id}/pfad`, { folge, stand: neu.planStand });
    // Die Übersicht zeigt nur eine Session gross. Für dieses Bild ist es die neue.
    await rufen("DELETE", `/api/sessions/${laufend.id}`);
    const verbindung = new pg.Client({ connectionString: umgebung.datenbank });
    await verbindung.connect();
    await verbindung.query("UPDATE session SET status = 'unterbrochen' WHERE id = $1", [neu.id]);
    await verbindung.end();
    return neu;
  };

  const zeit = (minuten: number) => new Date(Date.now() - (60 - minuten) * 60_000).toISOString();
  const nachricht = (minute: number, rolle: "turny" | "person", text: string) => ({ id: randomUUID(), rolle, text, sicherheit: rolle === "person" ? (50 as const) : null, zeitpunkt: zeit(minute) });
  const belege = laufend.dokumentIds.flatMap((id, i) => {
    const d = dokumente.find((x) => x.id === id);
    return d ? [{ kurz: `D${String(i + 1)}`, id, dateiname: d.dateiname, art: d.art }] : [];
  });
  /** Ticket 580: Turny bewertet falsch, oder das Material widerspricht sich. */
  const streit = (moment: "bewertung" | "widerspruch"): Gespraech => {
    const falsch = moment === "bewertung";
    const frage = nachricht(1, "turny", `<frage>${falsch ? texte.kruste : texte.steigt}</frage>`);
    const antwort = nachricht(2, "person", texte.krusteAntwort);
    const gestuetzt = { stelle: null, urteil: "gestuetzt" as const };
    const turny = { ...nachricht(3, "turny", falsch ? texte.krusteHinweis : texte.widerspruch), fundstellen: falsch ? [gestuetzt] : [gestuetzt, gestuetzt] };
    return {
      nachrichten: falsch ? [frage, antwort, turny] : [frage, turny],
      offen: falsch ? null : { art: "lernzielfrage", text: texte.steigt, eigenschaften: [], format: "free_recall" },
      dokumente: belege,
      bewertungen: falsch
        ? [{
            versuchId: randomUUID(), nachrichtId: antwort.id, ergebnis: "teilweise", stand: "hinted", xp: 5, fehlvorstellung: false, wackelig: false, loesungGemeldet: false,
            punkte: texte.krustePunkte.map((wortlaut, i) => ({ nr: i + 1, wortlaut, urteil: i === 0 ? ("vorhanden" as const) : ("fehlt" as const), beleg: { dokument: "D1", seite: 3, zeitmarke: null } })),
          }]
        : [],
      grobfragen: [], hinweise: [], nebenfragen: [], zwischenfragen: [], abschluss: null,
    };
  };
  const gespraech = (moment: Moment): Gespraech => {
    if (moment === "bewertung" || moment === "widerspruch") return streit(moment);
    const frage = nachricht(1, "turny", `<frage>${texte.frage}</frage>`);
    const antwort = nachricht(2, "person", texte.antwort);
    const hinweis = { ...nachricht(3, "turny", `${texte.hinweis}\n\n<frage>${texte.nachfrage}</frage>`), fundstellen: [{ stelle: null, urteil: "gestuetzt" as const }] };
    const zweite = nachricht(4, "person", texte.zweiteAntwort);
    const amEnde = moment === "nacherzaehlen" || moment === "rueckmeldung";
    return {
      nachrichten: moment === "frage" ? [frage] : amEnde ? [frage, antwort, hinweis, zweite] : [frage, antwort, hinweis],
      offen: amEnde ? null : { art: "lernzielfrage", text: moment === "frage" ? texte.frage : texte.nachfrage, eigenschaften: [], format: "free_recall" },
      dokumente: belege,
      bewertungen: [],
      grobfragen: [],
      hinweise: moment === "frage" ? [] : [{ nachrichtId: hinweis.id, kategorie: "eingrenzen" }],
      nebenfragen: moment === "nebenfrage" ? [{ id: randomUUID(), frage: texte.nebenfrage, rueckfrage: null, gedanke: null, antwort: texte.nebenantwort, zeitpunkt: zeit(5) }] : [],
      zwischenfragen: [],
      abschluss: amEnde
        ? {
            phase: moment === "rueckmeldung" ? "fertig" : "nacherzaehlung",
            ausgelassen: [],
            rueckmeldung: moment === "rueckmeldung" ? (laufend.plan ?? []).map((s, i) => ({ nr: s.nr, name: s.name, kam: i === 0 ? texte.kam : texte.kam2, fehlte: i === 0 ? texte.nichts : texte.fehlte })) : null,
            nacherzaehlung: moment === "rueckmeldung" ? { text: texte.nacherzaehlung, skizzeId: null } : null,
            nacherzaehlungOffen: false,
          }
        : null,
    };
  };

  return {
    sprache,
    cookies: cookie.split("; ").map((c) => ({ name: c.slice(0, c.indexOf("=")), value: decodeURIComponent(c.slice(c.indexOf("=") + 1)), url: adresse })),
    themaId, themaName, laufend, fertig, gespraech, zuruecksetzen, neueSession,
    fehlerkarte: {
      id: randomUUID(), lernzielId: ziel(6), themaId, thema: themaName, kurznummer: "L7", frage: texte.fehler[0][0], antwort: texte.fehler[0][4], stand: "hinted",
      prioritaet: "normal", unklar: false, gesperrt: false, booster: false, faellig: new Date().toISOString(),
    },
    vorschlag: [4, 5, 6].flatMap((n) => (vorschlag[n] ? [{ ...vorschlag[n], grundlagen: n === 4 ? [] : [0] }] : [])),
    fehler: texte.fehler.map(([frage, antwort, sicherheit, ursache, punkt], i) => ({
      id: randomUUID(), art: ursache === null ? ("luecke" as const) : ("fehlvorstellung" as const), status: "offen" as const, frage, antwort, sicherheit, ursache, punkte: [punkt],
      fundstelle: null, themaId, thema: themaName, session: laufend.name, sessionId: laufend.id, kurznummer: `L${String(7 - i)}`, datum: new Date(Date.now() - (i + 1) * TAG).toISOString(), versuche: 1, kannUeben: true, alsKarte: false,
    })),
    lernsuche: {
      geordnetVon: "jev",
      treffer: [
        { art: "deck", id: laufend.id, name: texte.laufend, thema: themaName, status: "laeuft", karten: 5 },
        { art: "session", id: laufend.id, name: texte.laufend, thema: themaName, status: "laeuft", karten: 0 },
      ],
    },
  };
}
