import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ABFRAGE_STANDARD,
  MATERIALTREUE_STANDARD,
  FUER_THEMA_ALLE,
  startregler,
  vorwissenSchema,
  type AbfrageAbstand,
  type Dokument,
  type ExaktVorschlag,
  type Fokus,
  type Lernziel,
  type Lernzielgruppe,
  type LernzieleSpeichern,
  type Ordner,
  type Regler,
  type SessionStarten,
  sitzt,
  type Thema,
  type Tiefe,
  type Vorwissen,
  lernzielVorschlagListeSchema,
  type LernzielVorschlag,
} from "../shared/schemas";
import { bilderOffen, einlesestand, startlage } from "../shared/einlesestand";
import type { Schluessel } from "../shared/woerterbuch";
import {
  dokumenteLaden,
  exaktWerteVorschlagenOhneThema,
  lernzieleLaden,
  lernzielplanLaden,
  lernzielVorschlagOhneThema,
  ordnerDokumenteLaden,
  themaLaden,
  themenLaden,
  uploadAbbrechen,
} from "./api";
import { dokumentIcon, hochgeladen, HochladenDialog, hochladenMeldungen, NACHSCHAUEN_MS } from "./Dokumente";
import { vorschlagNachEinlesen } from "./LernzieleErgaenzen";
import { eigenesZiel, zumSpeichern, type ZielEntwurf } from "./LernzielWahl";
import { Info } from "./Rahmenfelder";
import { MaterialtreueFeld, WeglassenUndFilter, type Sessionwerte } from "./Sessionwerte";
import { Fragearten } from "./Fragearten";
import { ExaktListe } from "./ExaktVorschlaege";
import { Steuerwahl, Wahl } from "./Steuerfelder";
import { useT } from "./sprache";
import { useImHintergrund } from "./hintergrund";
import { AUSZUEGE, auszugDateiname } from "../shared/probe-pdfs";
import type { Ergebnis } from "./api";
import { useEinstellungen } from "./Einstellungen";
import { demoLaeuft, demoVorwahl } from "./Demo";
import { angepassteMinuten } from "./themenstand";
import { Fehlermeldung } from "./Meldefenster";
import { gruppenStil } from "./gruppenstil";
import { Icon } from "./Icon";
import { LernzielFelder, NAECHSTE } from "./Lernziele";
import { DialogHintergrund } from "./DialogHintergrund";
import { Atemuebung, Wartehinweis } from "./Atemuebung";

/** Minuten pro Lernziel für die Schätzung unter der Liste, wie im Mockup. */
const MINUTEN_PRO_ZIEL = 12;

/** Wert der Auswahl "+ Neues Thema" im Feld Thema. Eine UUID kann nie so lauten. */
const NEUES_THEMA = "neu";

/** Werte ohne Thema und für ein Thema ohne Startwerte: leer, Materialtreue im Standard, alle Häkchen gesetzt (Ticket 87). */
const OHNE_STARTWERTE: Sessionwerte = { weglassen: "", tiefenfilter: "", materialtreue: MATERIALTREUE_STANDARD, fuerThema: FUER_THEMA_ALLE };

/**
 * Was der Dialog zum gewählten Thema geladen hat. Bei Thema "Keine" ist `themaId` null, `thema` fehlt, und `dokumente`
 * sind die unter "Nicht zugeordnet" (Tickets 68 und 81) und die direkt in einem Ordner (Ticket 191), `ordner` alle
 * Ordner der Person. Mit Thema ist `ordner` leer.
 */
interface ThemaDaten {
  themaId: string | null;
  thema: Thema | null;
  dokumente: Dokument[];
  ordner: Ordner[];
  lernziele: Lernziel[];
  /** Ticket 758: die Lernzielgruppen im Plan des Themas. Leer ohne Thema. */
  gruppen: Lernzielgruppe[];
}

/** Ohne Thema und Session: unter "Nicht zugeordnet" oder in einem Ordner. */
const istLose = (d: Dokument) => d.themaId === null && d.sessionId === null;

/** Ticket 191: Bei Thema "Keine" die Dokumente unter "Nicht zugeordnet" und die in Ordnern, sonst die des Themas. */
async function materialLaden(themaId: string | null): Promise<Dokument[] | null> {
  if (themaId !== null) {
    const d = await dokumenteLaden(themaId);
    return d.ok ? d.wert : null;
  }
  const [lose, imOrdner] = await Promise.all([dokumenteLaden(null), ordnerDokumenteLaden()]);
  return lose.ok && imOrdner.ok ? [...lose.wert, ...imOrdner.wert] : null;
}

/**
 * "Neue Session" in zwei Schritten wie im Mockup. Schritt 1: Thema oder "Keine", Material, Lernziele, Schwerpunkt,
 * Vorwissen. Schritt 2: Ziel (Fokus), Tiefe, Abfrage-Abstand, aufklappbar Weglassen und Filter sowie die Regler.
 * Vorausgewählt sind die Lernziele, die noch nicht sitzen, und die Dokumente, siehe `dokumenteZuZielen`. Weglassen, Tiefenfilter und Materialtreue
 * starten mit den Startwerten des Themas, je mit Häkchen "Für alle Sessions dieses Themas", auch ohne Thema (Ticket 87).
 * Ticket 294, ADR 0011: Ohne Thema schreibt die Person eigene Lernziele oder lässt Turny aus dem gewählten Material und dem
 * Schwerpunkt welche vorschlagen. Sie gehen mit der Eingabe an den Server und gehören danach der Session.
 * Ticket 310, entschieden am 21.12.2026 vom Gründer: Ohne Lernziel geht es nicht weiter, auch ohne Thema. Den Vorschlag
 * gibt es erst, wenn Material gewählt ist. Die Meldung sagt, was fehlt und was die Person tun kann.
 * "Hochladen" öffnet den Dialog "Dokument hinzufügen" der Themenseite. Das neue Dokument steht danach im Material und
 * ist ausgewählt, auch solange es noch eingelesen wird (Ticket 60). Die Meldung geht an `melden`. Bei Thema "Keine"
 * gehört es ohne Thema der Session, wie im Mockup (Ticket 68). Bis zum Start liegt es unter "Nicht zugeordnet" und steht beim
 * nächsten Öffnen mit "Keine" wieder im Material.
 * Schliessen fragt nach, solange ein hier ohne Thema hochgeladenes Dokument eingelesen wird; bestätigt die Person, ist
 * es gelöscht. Ist es fertig, sagt eine kurze Meldung, dass es unter "Nicht zugeordnet" liegt (Ticket 81). Die Rückfrage
 * steht wie "Konto löschen" im Mockup als Satz mit zwei Knöpfen im Dialog.
 * Solange ein gewähltes Dokument eingelesen wird oder sein Einlesen gescheitert ist, bleibt "Plan erstellen" gesperrt,
 * und ein Satz darüber nennt das Dokument (Ticket 67). Der Dialog fragt dann alle 2 s nach dem Stand.
 * Hat das gewählte Material zusammen über 200 Seiten, nennt ein Satz in beiden Schritten die Summe, und "Plan erstellen"
 * bleibt gesperrt (Ticket 74).
 * Ticket 191: Bei "Keine" stehen unter dem Material die Ordner, die direkt oder in einem Unterordner ein Dokument
 * enthalten, als zugeklappter Baum wie im Reiter "Ordner". Ihre Dokumente sind nicht vorausgewählt: Ein gewähltes
 * gehört nach dem Start der Session und liegt in keinem Ordner mehr, wie nach "Hinzufügen zu".
 * Ticket 237: Unter den Lernzielen des Themas trägt die Person eigene ein, wie in "Neues Thema". Sie bleiben bis zum
 * Start im Dialog, Abbrechen lässt also nichts im Thema zurück. Ein Text, der noch im Feld steht, zählt mit.
 * Ticket 326: Ohne Thema hat jedes neue Lernziel dieselben Felder wie eines im Thema, siehe `ZielOhneThema`.
 * Ticket 422, entschieden am 23.12.2026 vom Gründer: Ohne Thema steht unter "Weglassen & Filter" das Feld Exakt-Werte mit
 * Turnys Vorschlag aus dem gewählten Material wie auf der Themenseite. Liste und Eingabe bleiben bis zum Start im Dialog.
 * "Plan erstellen" gibt die Felder an `fertig`, dazu die neuen Lernziele, die der Aufrufer vor dem Start speichert. Den Ablenkungs-Hinweis und das Starten übernimmt der Aufrufer.
 */
export function NeueSession(props: {
  themen: { id: string; name: string }[];
  themaId: string | null;
  /** Ticket 570: Der Startkasten und das Glücksrad der Themenseite beginnen mit diesem Lernziel, weitere wählt die Person dazu. */
  lernzielId?: string | undefined;
  neuesThema: () => void;
  schliessen: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  fertig: (eingabe: SessionStarten, neueLernziele: LernzieleSpeichern["lernziele"]) => void;
}) {
  const t = useT();
  // Ticket 431: der Faktor des Kontos wirkt auch auf die Schätzung unter der Liste.
  const { zeitfaktor } = useEinstellungen();
  const [schritt, setSchritt] = useState(0);
  const [themaId, setThemaId] = useState<string | null>(props.themaId);
  const [daten, setDaten] = useState<ThemaDaten | null>(null);
  /** Die Dokumente, die die Person selbst gewählt hat. Null: Es gilt die Vorwahl. */
  const [eigeneWahl, setEigeneWahl] = useState<string[] | null>(null);
  const [lernzielIds, setLernzielIds] = useState<string[]>([]);
  const [neueZiele, setNeueZiele] = useState<ZielEntwurf[]>([]);
  const [eigenes, setEigenes] = useState("");
  /** Ticket 326: die Stelle des neuen Lernziels, dessen Felder ohne Thema gerade offen sind. */
  const [bearbeitet, setBearbeitet] = useState<number | null>(null);
  const [schwerpunkt, setSchwerpunkt] = useState("");
  const [vorwissen, setVorwissen] = useState<Vorwissen>("erstes_lernen");
  const [fokus, setFokus] = useState<Fokus>("verstehen");
  const [tiefe, setTiefe] = useState<Tiefe>("standard");
  const [abfrageAbstand, setAbfrageAbstand] = useState<AbfrageAbstand>(ABFRAGE_STANDARD);
  const [werte, setWerte] = useState<Sessionwerte>(OHNE_STARTWERTE);
  /** Ticket 422: Exakt-Werte ohne Thema, die Eingabe und Turnys Vorschläge. Mit Thema gelten die des Themas. */
  const [exaktWerte, setExaktWerte] = useState("");
  const [exaktListe, setExaktListe] = useState<ExaktVorschlag[]>([]);
  const [regler, setRegler] = useState<Regler>(() => startregler("verstehen"));
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [hochladenOffen, setHochladenOffen] = useState(false);
  /** Ticket 399: zählt hoch, wenn ein Upload unter "Nicht zugeordnet" landet, damit die Zeile aufklappt. */
  const [loseOeffnen, setLoseOeffnen] = useState(0);
  /** Die Dokumente, die die Person in diesem Dialog ohne Thema hochgeladen hat. Ohne Start liegen sie unter "Nicht zugeordnet". */
  const [nichtZugeordnetHochgeladen, setNichtZugeordnetHochgeladen] = useState<string[]>([]);
  /** Beim Schliessen: noch im Einlesen und schon fertig. Gesetzt, solange die Rückfrage steht. */
  const [verwerfen, setVerwerfen] = useState<{ laufen: Dokument[]; fertig: Dokument[] } | null>(null);
  /** Ticket 294: Turnys Vorschlag ohne Thema. `text` ist eine Meldung unter dem Knopf. */
  const [vorschlag, setVorschlag] = useState<{ laedt: boolean; text: Schluessel | null }>({ laedt: false, text: null });
  /** Ticket 474: Die Atemübung liegt über dem Dialog. Sie bleibt offen, wenn die Suche endet. */
  const [atmen, setAtmen] = useState(false);
  /** Das Thema, zu dem ein Vorschlag gilt. Kommt er nach einem Wechsel an, zählt er nicht mehr. */
  const aktuellesThema = useRef(themaId);
  aktuellesThema.current = themaId;
  // Ticket 650: Vorschläge, die nach dem Schliessen ankommen, stehen beim nächsten Öffnen da.
  const hintergrund = useImHintergrund(themaId === null ? "/lernziele/vorschlag" : null, lernzielVorschlagListeSchema, (e) => {
    vorschlagAngekommen(e, null);
  });
  const vorschlagLaedt = vorschlag.laedt || hintergrund.laeuft;

  // Lädt Thema, Dokumente und Lernziele und setzt die Vorauswahl. Eine Antwort zu einem anderen Thema zählt nicht mehr.
  // Bei "Keine" nur die Dokumente ohne Thema.
  useEffect(() => {
    setDaten(null);
    setEigeneWahl(null);
    setNeueZiele([]);
    setEigenes("");
    setBearbeitet(null);
    setVorschlag({ laedt: false, text: null });
    setExaktWerte("");
    setExaktListe([]);
    let gilt = true;
    const laden: Promise<ThemaDaten | null> =
      themaId === null
        ? Promise.all([materialLaden(null), themenLaden()]).then(([d, u]) =>
            d && u.ok ? { themaId, thema: null, dokumente: d, ordner: u.wert.ordner, lernziele: [], gruppen: [] } : null,
          )
        : Promise.all([themaLaden(themaId), materialLaden(themaId), lernzieleLaden(themaId), lernzielplanLaden(themaId)]).then(([th, d, l, p]) =>
            th.ok && d && l.ok ? { themaId, thema: th.wert, dokumente: d, ordner: [], lernziele: l.wert, gruppen: p.ok ? p.wert.gruppen : [] } : null,
          );
    void laden.then((geladen) => {
      if (!gilt || !geladen) return;
      // Gescheiterte Dokumente werden nie mehr eingelesen und stehen nicht zur Wahl, solche im Einlesen schon.
      const dokumente = geladen.dokumente.filter((x) => einlesestand(x.status) !== "gescheitert");
      setDaten({ ...geladen, dokumente });
      const offene = geladen.lernziele.filter((x) => !sitzt(x.stand)).map((x) => x.id);
      const vorgewaehlt = offene.filter((id) => id === props.lernzielId);
      setLernzielIds(vorgewaehlt.length > 0 ? vorgewaehlt : offene);
      if (themaId !== null && demoLaeuft())
        void demoVorwahl(themaId, dokumente).then((wahl) => {
          if (!gilt || !wahl) return;
          setEigeneWahl(wahl.dokumentIds);
          setLernzielIds(wahl.lernzielIds);
        });
      const { rahmen } = geladen.thema ?? { rahmen: null };
      setWerte(
        rahmen
          ? { ...OHNE_STARTWERTE, weglassen: rahmen.weglassen, tiefenfilter: rahmen.tiefenfilter, materialtreue: rahmen.materialtreue ?? MATERIALTREUE_STANDARD }
          : OHNE_STARTWERTE,
      );
      // Ticket 42: Ein Thema aus einem E-Learning bringt Fokus, Tiefe und "Abfragen nach" als Startwerte mit.
      const start = geladen.thema?.eLearning;
      if (start) {
        setFokus(start.fokus);
        setTiefe(start.tiefe);
        setAbfrageAbstand(start.abfrageAbstand);
        setRegler(startregler(start.fokus));
      }
    });
    return () => {
      gilt = false;
    };
  }, [themaId]);

  const wartet = daten?.dokumente.some((d) => einlesestand(d.status) === "wartet" || bilderOffen([d]) > 0) ?? false;
  // Ticket 758: die Lernziele unter ihrer Lernzielgruppe, in der Reihenfolge und Farbe des Plans. Ohne Gruppe stehen sie am Ende.
  const gruppen = (daten?.gruppen ?? [])
    .map((g, i) => ({ id: g.id, name: g.name, stil: gruppenStil(i), lernziele: g.lernziele.flatMap((id) => daten?.lernziele.find((l) => l.id === id) ?? []) }))
    .filter((g) => g.lernziele.length > 0);
  const ohneGruppe = (daten?.lernziele ?? []).filter((l) => !gruppen.some((g) => g.lernziele.includes(l)));
  if (gruppen.length > 0 && ohneGruppe.length > 0) gruppen.push({ id: "ohne", name: t("neue_session.ohne_gruppe"), stil: {}, lernziele: ohneGruppe });
  const zielZeile = (l: Lernziel) => (
    <li key={l.id} className={gruppen.length > 0 ? "ziel-in-gruppe" : undefined}>
      <label>
        <input
          type="checkbox"
          checked={lernzielIds.includes(l.id)}
          onChange={() => {
            setLernzielIds((ids) => umschalten(ids, l.id));
          }}
        />
        <span className="kennung">{l.kurznummer}</span>
        <span className="ziel-text">{l.wortlaut}</span>
        <span className={`stand stand-${l.stand}`}>{t(`stand.${l.stand}`)}</span>
      </label>
    </li>
  );
  // Ticket 705: Nur Lernziele, die gewählt sind, bestimmen die Vorwahl und die Seiten am Dokument.
  const gewaehlteZiele = [...(daten?.lernziele ?? []).filter((l) => lernzielIds.includes(l.id)), ...neueZiele.filter((z) => z.an)];
  const zuZielen = themaId === null ? null : dokumenteZuZielen(gewaehlteZiele, daten?.dokumente ?? []);
  const dokumentIds = eigeneWahl ?? (themaId === null ? [] : (zuZielen?.ids ?? (daten?.dokumente ?? []).map((d) => d.id)));
  const lage = startlage((daten?.dokumente ?? []).filter((d) => dokumentIds.includes(d.id)));

  const ohneBilder = bilderOffen((daten?.dokumente ?? []).filter((d) => dokumentIds.includes(d.id)));

  // Solange ein Dokument eingelesen wird oder Bilder offen sind, holt der Dialog alle 2 s den Stand. Die Auswahl bleibt dabei.
  useEffect(() => {
    if (!wartet) return;
    let gilt = true;
    const zeit = setTimeout(() => {
      void materialLaden(themaId).then((ergebnis) => {
        if (!gilt || !ergebnis) return;
        const stand = new Map(ergebnis.map((x) => [x.id, x]));
        setDaten((alt) =>
          alt?.themaId === themaId
            ? { ...alt, dokumente: alt.dokumente.map((x) => ({ ...x, status: stand.get(x.id)?.status ?? x.status, bilder: stand.get(x.id)?.bilder ?? x.bilder })) }
            : alt,
        );
      });
    }, NACHSCHAUEN_MS);
    return () => {
      gilt = false;
      clearTimeout(zeit);
    };
  }, [wartet, themaId, daten]);

  /** Schliesst den Dialog. Hier ohne Thema hochgeladene Dokumente bleiben unter "Nicht zugeordnet", die Meldung sagt es. */
  function schliessenMitHinweis(fertig: Dokument[]) {
    if (fertig.length > 0) {
      props.melden(t("neue_session.liegt_nicht_zugeordnet", { namen: fertig.map((d) => d.dateiname).join(", ") }));
    }
    props.schliessen();
  }

  // Fragt den Stand der hier ohne Thema hochgeladenen Dokumente frisch ab: Die Liste im Dialog zeigt nur das gewählte Thema.
  async function schliessen() {
    if (nichtZugeordnetHochgeladen.length === 0) {
      props.schliessen();
      return;
    }
    const ergebnis = await dokumenteLaden(null);
    const liegen = ergebnis.ok ? ergebnis.wert.filter((d) => nichtZugeordnetHochgeladen.includes(d.id)) : [];
    const laufen = liegen.filter((d) => einlesestand(d.status) === "wartet");
    const fertig = liegen.filter((d) => einlesestand(d.status) !== "wartet");
    if (laufen.length > 0) setVerwerfen({ laufen, fertig });
    else schliessenMitHinweis(fertig);
  }

  async function verwerfenUndSchliessen(v: { laufen: Dokument[]; fertig: Dokument[] }) {
    const ergebnisse = await Promise.all(v.laufen.map((d) => uploadAbbrechen(d.id)));
    if (ergebnisse.every((e) => e.ok)) {
      schliessenMitHinweis(v.fertig);
      return;
    }
    // Ein Dokument blieb: Der Dialog bleibt offen, die Person kann es noch einmal versuchen.
    setVerwerfen(null);
    props.melden(t("fehler.allgemein"), true);
  }

  function umschalten(liste: string[], id: string): string[] {
    return liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id];
  }

  const neueLernziele = zumSpeichern(neueZiele, eigenes);
  const anzahlZiele = lernzielIds.length + neueLernziele.length;

  function eigenesAnfuegen() {
    if (eigenes.trim() === "") return;
    setNeueZiele((alt) => [...alt, eigenesZiel(eigenes)]);
    setEigenes("");
  }

  function weiter() {
    eigenesAnfuegen();
    // Das Feld für eigene Lernziele hängt sein Lernziel erst hier an, darum zählt es mit.
    if (anzahlZiele === 0 && eigenes.trim() === "") {
      setMeldung(
        themaId !== null
          ? "neue_session.lernziel_fehlt"
          : gewaehlteDokumente.length > 0
            ? "neue_session.lernziel_fehlt_mit_material"
            : "neue_session.lernziel_fehlt_ohne_material",
      );
      return;
    }
    setMeldung(null);
    setSchritt(1);
  }

  function materialKnopf(d: Dokument) {
    const gewaehlt = dokumentIds.includes(d.id);
    const nebensache = !gewaehlt && zuZielen?.vollstaendig === true && !zuZielen.ids.includes(d.id);
    const stellen = stellenIm(d.id, gewaehlteZiele);
    return (
      <button
        key={d.id}
        type="button"
        aria-pressed={gewaehlt}
        className={gewaehlt ? "an" : nebensache ? "nebensache" : ""}
        title={nebensache ? t("neue_session.material_nebensache") : stellen === "" ? undefined : t("neue_session.material_stellen", { stellen })}
        onClick={() => {
          setEigeneWahl(umschalten(dokumentIds, d.id));
        }}
      >
        <Icon name={dokumentIcon(d)} groesse={15} className="leise-symbol" />
        <span className="material-name">{d.dateiname}</span> <span className="leise klein">{t("neue_session.material_seiten", { n: String(d.seitenzahl) })}</span>
        {stellen !== "" && <span className="material-stellen">{stellen}</span>}
        {einlesestand(d.status) === "wartet" && <span className="leise klein"> · {t("dokumente.status.wird_eingelesen")}</span>}
        {einlesestand(d.status) === "gescheitert" && (
          <span className="warnung klein"> · {t("neue_session.material_gescheitert")}</span>
        )}
      </button>
    );
  }

  const gewaehlteDokumente = (daten?.dokumente ?? []).filter((d) => dokumentIds.includes(d.id)).map((d) => d.id);

  /**
   * Ticket 294: Ein neuer Vorschlag ersetzt den alten, eigene Lernziele bleiben darunter stehen. Ticket 705: Mit Thema
   * schlägt Turny vor, was dem Thema fehlt. Schliesst die Person das Fenster, steht das Ergebnis unter "+" bei den
   * Lernzielen des Themas.
   */
  async function vorschlagen() {
    setVorschlag({ laedt: true, text: null });
    const ergebnis = await hintergrund.starten(
      (signal) =>
        themaId === null
          ? lernzielVorschlagOhneThema({ dokumentIds: gewaehlteDokumente, schwerpunkt: schwerpunkt.trim() }, signal)
          : vorschlagNachEinlesen(themaId, gewaehlteDokumente, signal),
      { fertig: "hintergrund.lernziele_da", fehler: "lernziele.weitere_fehler", aufheben: true },
      themaId === null ? undefined : `/themen/${themaId}/lernziele/vorschlag`,
    );
    if (ergebnis) vorschlagAngekommen(ergebnis, themaId);
    else if (aktuellesThema.current === themaId) setVorschlag({ laedt: false, text: null });
  }

  function vorschlagAngekommen(ergebnis: Ergebnis<LernzielVorschlag[]>, fuer: string | null) {
    if (aktuellesThema.current !== fuer) return;
    if (ergebnis.ok) {
      const neu = ergebnis.wert.map((v) => ({ ...v, an: true, eigen: false }));
      setNeueZiele((alt) => [...neu, ...alt.filter((z) => z.eigen)]);
      // Die Stellen verschieben sich, offene Felder schliessen darum.
      setBearbeitet(null);
      setVorschlag({ laedt: false, text: neu.length === 0 ? "lernziele.weitere_keine" : null });
      return;
    }
    const text: Schluessel =
      ergebnis.code === "kostenlimit_erreicht"
        ? "lernziele.kostenlimit"
        : ergebnis.code === "kein_schluessel"
          ? "lernziele.kein_schluessel"
          : ergebnis.code === "material_wird_eingelesen"
            ? "lernziele.weitere_wird_eingelesen"
            : ergebnis.code === "datei_unlesbar"
              ? "lernziele.auswahl_ohne_text"
            : "lernziele.weitere_fehler";
    setVorschlag({ laedt: false, text });
  }

  function planErstellen() {
    const { weglassen, tiefenfilter, materialtreue, fuerThema } = werte;
    props.fertig({
      themaId,
      dokumentIds: gewaehlteDokumente,
      lernzielIds: themaId === null ? [] : lernzielIds,
      // Ohne Thema legt der Server die neuen Lernziele mit der Session an, mit Thema speichert sie der Aufrufer vorher.
      ...(themaId === null ? { neueLernziele, exaktWerte: exaktWerte.trim(), exaktVorschlaege: exaktListe } : {}),
      schwerpunkt: schwerpunkt.trim(),
      vorwissen,
      fokus,
      tiefe,
      abfrageAbstand,
      weglassen,
      tiefenfilter,
      // Ohne Material ist die Materialtreue flexibel, die Person wählt sie nicht.
      ...(gewaehlteDokumente.length > 0 ? { materialtreue } : {}),
      fuerThema,
      regler,
    }, themaId === null ? [] : neueLernziele);
  }

  return (
    <DialogHintergrund>
      {atmen && (
        <Atemuebung
          meldung={vorschlagLaedt ? null : t(vorschlag.text ?? "atem.fertig")}
          schliessen={() => {
            setAtmen(false);
          }}
        />
      )}
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="neue-session-titel" data-schritt={schritt}>
        <div className="dialog-kopf">
          <div className="wachsen">
            <span className="dialog-schritt">{t("neue_session.schritt_von", { nr: String(schritt + 1), von: "2" })}</span>
            <h3 id="neue-session-titel">{t("neue_session.titel")}</h3>
          </div>
          <button type="button" className="symbol" onClick={() => void schliessen()} aria-label={t("neue_session.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>

        {schritt === 0 && (
          <>
            <label className="thema-zeile">
              <span className="feldname">{t("neue_session.thema")}</span>
              <select
                value={themaId ?? ""}
                onChange={(e) => {
                  // Ein Vorschlag zum bisherigen Thema käme hier nicht mehr an.
                  if (themaId !== null && vorschlagLaedt) hintergrund.abbrechen();
                  if (e.target.value === NEUES_THEMA) props.neuesThema();
                  else setThemaId(e.target.value === "" ? null : e.target.value);
                }}
              >
                <option value="">{t("neue_session.thema_keine")}</option>
                {props.themen.map((th) => (
                  <option key={th.id} value={th.id}>
                    {th.name}
                  </option>
                ))}
                <option value={NEUES_THEMA}>{t("neue_session.thema_neu")}</option>
              </select>
            </label>

            {daten && (
              <>
                <div className="feld">
                  <span className="feldname">{t("neue_session.material")}</span>
                  {daten.dokumente.length === 0 && (
                    <span className="leise klein">
                      {t(themaId === null ? "neue_session.material_keins_ohne_thema" : "neue_session.material_keins")}
                    </span>
                  )}
                  <div className="wahl material-wahl">
                    {/* Ticket 760: Ohne Thema stehen hier die aus einem Thema oder einer anderen Session, der Rest im Baum darunter. */}
                    {daten.dokumente.filter((d) => themaId !== null || !istLose(d)).map(materialKnopf)}
                    <button
                      type="button"
                      className="hochladen-knopf"
                      onClick={() => {
                        setHochladenOffen(true);
                      }}
                    >
                      <Icon name="add" groesse={15} />
                      {t("upload.titel")}
                    </button>
                  </div>
                  {themaId === null && daten.dokumente.some(istLose) && (
                    <OrdnerWahl
                      ordner={daten.ordner}
                      dokumente={daten.dokumente.filter(istLose)}
                      dokumentKnopf={materialKnopf}
                      loseOeffnen={loseOeffnen}
                    />
                  )}
                </div>

                <div className="feld">
                  <span className="feldname">
                    {t("neue_session.lernziele")}{" "}
                    <Info text={t(themaId === null ? "neue_session.lernziele_hilfe_ohne_thema" : "neue_session.lernziele_hilfe")} />
                    {gewaehlteZiele.length > 0 && (
                      <button
                        type="button"
                        className="link ziele-abwaehlen"
                        onClick={() => {
                          setLernzielIds([]);
                          setNeueZiele((alt) => alt.map((z) => ({ ...z, an: false })));
                        }}
                      >
                        {t("neue_session.alle_abwaehlen")}
                      </button>
                    )}
                  </span>
                  {daten.lernziele.length + neueZiele.length === 0 ? (
                    <span className="leise klein">
                      {t(themaId === null ? "neue_session.lernziele_keine_ohne_thema" : "neue_session.lernziele_keine")}
                    </span>
                  ) : (
                    <ul className="ziel-wahl">
                      {gruppen.map((g) => (
                        <Fragment key={g.id}>
                          <li className="ziel-gruppe" style={g.stil}>
                            <label>
                              <input
                                type="checkbox"
                                checked={g.lernziele.every((l) => lernzielIds.includes(l.id))}
                                ref={(kasten) => {
                                  if (kasten) kasten.indeterminate = !kasten.checked && g.lernziele.some((l) => lernzielIds.includes(l.id));
                                }}
                                onChange={(e) => {
                                  const ids = g.lernziele.map((l) => l.id);
                                  const an = e.target.checked;
                                  setLernzielIds((alt) => [...alt.filter((id) => !ids.includes(id)), ...(an ? ids : [])]);
                                }}
                              />
                              <span className="ziel-text">{g.name}</span>
                            </label>
                          </li>
                          {g.lernziele.map(zielZeile)}
                        </Fragment>
                      ))}
                      {gruppen.length === 0 && ohneGruppe.map(zielZeile)}
                      {neueZiele.map((z, stelle) =>
                        themaId === null ? (
                          <ZielOhneThema
                            key={`neu-${String(stelle)}`}
                            ziel={z}
                            bearbeitet={bearbeitet === stelle}
                            bearbeiten={(an) => {
                              setBearbeitet(an ? stelle : null);
                            }}
                            aendern={(neu) => {
                              setNeueZiele((alt) => alt.map((x, i) => (i === stelle ? { ...x, ...neu } : x)));
                            }}
                          />
                        ) : (
                          <li key={`neu-${String(stelle)}`}>
                            <label>
                              <input
                                type="checkbox"
                                checked={z.an}
                                onChange={() => {
                                  setNeueZiele((alt) => alt.map((x, i) => (i === stelle ? { ...x, an: !x.an } : x)));
                                }}
                              />
                              <span className="ziel-text">{z.wortlaut}</span>
                              {z.eigen && <span className="lernziel-marke eigenes">{t("lernziele.eigenes")}</span>}
                            </label>
                          </li>
                        ),
                      )}
                    </ul>
                  )}
                  <span className="eigenes-ziel">
                    <Icon name="add" groesse={18} />
                    <input
                      value={eigenes}
                      maxLength={300}
                      placeholder={t("lernziele.eigenes_platzhalter")}
                      aria-label={t("lernziele.eigenes_platzhalter")}
                      onChange={(e) => {
                        setEigenes(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") eigenesAnfuegen();
                      }}
                    />
                  </span>
                  <span className="leise ziel-anzahl">
                    {t("neue_session.gewaehlt", {
                      n: String(anzahlZiele),
                      min: String(angepassteMinuten(anzahlZiele * MINUTEN_PRO_ZIEL, null, zeitfaktor)),
                    })}
                  </span>
                  {(gewaehlteDokumente.length > 0 || vorschlagLaedt) && (
                    <>
                      <div>
                        <button
                          type="button"
                          className="neben klein-knopf"
                          disabled={vorschlagLaedt}
                          onClick={() => void vorschlagen()}
                        >
                          {t("neue_session.vorschlagen")}
                        </button>
                      </div>
                      {vorschlagLaedt && (
                          <Wartehinweis
                            abbrechen={() => {
                              hintergrund.abbrechen();
                              setVorschlag({ laedt: false, text: null });
                            }}
                            satz={t(themaId !== null && lage.wartet.length > 0 ? "lernziele.wartet_auf_einlesen" : "neue_session.vorschlag_laedt")}
                            atmen={() => {
                              setAtmen(true);
                            }}
                          />
                      )}
                      {vorschlag.text === "lernziele.weitere_keine" && (
                        <span className="leise klein" role="status">
                          {t(vorschlag.text)}
                        </span>
                      )}
                      {vorschlag.text !== null && vorschlag.text !== "lernziele.weitere_keine" && (
                        <Fehlermeldung text={t(vorschlag.text)} meldbar={vorschlag.text === "lernziele.weitere_fehler"} />
                      )}
                    </>
                  )}
                </div>
              </>
            )}

            <label className="feld">
              <span className="feldname">{t("neue_session.schwerpunkt")}</span>
              <input
                value={schwerpunkt}
                placeholder={t("neue_session.schwerpunkt_beispiel")}
                maxLength={300}
                onChange={(e) => {
                  setSchwerpunkt(e.target.value);
                }}
              />
            </label>

            <div className="feld">
              <span className="feldname">
                {t("neue_session.vorwissen")} <Info text={t("neue_session.vorwissen_hilfe")} />
              </span>
              <Wahl
                name={t("neue_session.vorwissen")}
                werte={vorwissenSchema.options}
                wert={vorwissen}
                text={(w) => t(`neue_session.vorwissen.${w}`)}
                breit
                waehlen={setVorwissen}
              />
            </div>
          </>
        )}

        {schritt === 1 && (
          <>
            <Steuerwahl
              werte={{ fokus, tiefe, abfrageAbstand, regler }}
              aendern={(neu) => {
                setFokus(neu.fokus);
                setTiefe(neu.tiefe);
                setAbfrageAbstand(neu.abfrageAbstand);
                setRegler(neu.regler);
              }}
            />

            <details className="aufklapp">
              <summary>
                <Icon name="expand_more" />
                {t("neue_session.weglassen_filter")} <Info text={t("neue_session.weglassen_filter_hilfe")} />
              </summary>
              <WeglassenUndFilter werte={werte} aendern={setWerte} />
              {themaId === null && (
                <div className="feld">
                  <label className="feld">
                    <span className="feldname">
                      {t("rahmen.exaktWerte")} <Info text={t("rahmen.exaktWerte_hilfe")} />
                    </span>
                    <textarea
                      rows={2}
                      value={exaktWerte}
                      maxLength={2000}
                      placeholder={t("rahmen.exaktWerte_beispiel")}
                      onChange={(e) => {
                        setExaktWerte(e.target.value);
                      }}
                    />
                  </label>
                  <ExaktListe
                    liste={exaktListe}
                    umschreibung={exaktWerte}
                    suchen={async () => {
                      const ergebnis = await exaktWerteVorschlagenOhneThema({
                        dokumentIds: gewaehlteDokumente,
                        umschreibung: exaktWerte.trim(),
                        bisher: exaktListe,
                      });
                      if (ergebnis.ok) setExaktListe(ergebnis.wert);
                      return ergebnis;
                    }}
                    streichen={(wert, gestrichen) => {
                      const neu = exaktListe.map((v) => (v.wert === wert ? { ...v, gestrichen } : v));
                      setExaktListe(neu);
                      return Promise.resolve({ ok: true, wert: neu });
                    }}
                  />
                </div>
              )}
              {gewaehlteDokumente.length > 0 && <MaterialtreueFeld werte={werte} aendern={setWerte} />}
            </details>

            <Fragearten
              fokus={fokus}
              regler={regler}
              aendern={(neu) => {
                setFokus(neu.fokus);
                setRegler(neu.regler);
              }}
            />
          </>
        )}

        {ohneBilder > 0 && <p className="leise klein">{t("dokumente.bilder_offen", { n: String(ohneBilder) })}</p>}
        {schritt === 1 && lage.wartet.length > 0 && (
          <p className="leise klein">{t("neue_session.wartet", { namen: lage.wartet.map((d) => d.dateiname).join(", ") })}</p>
        )}
        {schritt === 1 && lage.gescheitert.length > 0 && (
          <Fehlermeldung klasse="klein" text={t("neue_session.gescheitert", { namen: lage.gescheitert.map((d) => d.dateiname).join(", ") })} />
        )}
        {lage.zuVieleSeiten && (
          <Fehlermeldung klasse="klein" text={t("neue_session.zu_viele_seiten", { seiten: String(lage.seiten) })} meldbar={false} />
        )}
        {meldung && (
          <Fehlermeldung text={t(meldung)} meldbar={false} />
        )}
        {verwerfen && (
          <div className="rueckfrage" role="alert">
            <span className="klein">
              {t("neue_session.verwerfen_frage", { namen: verwerfen.laufen.map((d) => d.dateiname).join(", ") })}
            </span>
            <div className="rueckfrage-knoepfe">
              <button
                type="button"
                className="neben"
                onClick={() => {
                  setVerwerfen(null);
                }}
              >
                {t("neue_session.verwerfen_nein")}
              </button>
              <button type="button" className="loeschen" onClick={() => void verwerfenUndSchliessen(verwerfen)}>
                {t("neue_session.verwerfen_ja")}
              </button>
            </div>
          </div>
        )}
        <div className="dialog-fuss rechts">
          {schritt === 0 ? (
            <>
              <button type="button" className="neben" onClick={() => void schliessen()}>
                {t(vorschlagLaedt ? "karten.schliessen" : "neue_session.abbrechen")}
              </button>
              <button type="button" className="haupt" disabled={daten === null} onClick={weiter}>
                {t("neue_session.weiter")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="neben"
                onClick={() => {
                  setSchritt(0);
                }}
              >
                {t("neue_session.zurueck")}
              </button>
              <button type="button" className="haupt" disabled={!lage.startklar} onClick={planErstellen}>
                {t("neue_session.plan_erstellen")}
              </button>
            </>
          )}
        </div>
      </div>
      {hochladenOffen && (
        <HochladenDialog
          themaId={themaId}
          bereits={{
            drin: dokumentIds,
            hinzufuegen: (gewaehlt) => {
              setDaten((alt) => alt && { ...alt, dokumente: [...alt.dokumente, ...gewaehlt.filter((d) => !alt.dokumente.some((x) => x.id === d.id))] });
              setEigeneWahl([...dokumentIds, ...gewaehlt.map((d) => d.id)]);
              if (themaId === null && gewaehlt.some((d) => istLose(d) && d.ordnerId === null)) setLoseOeffnen((n) => n + 1);
            },
          }}
          // Ticket 681: Liegen die Beispiel-PDFs schon da, wählt die Person sie im Material.
          beispiele={!(daten?.dokumente ?? []).some((d) => AUSZUEGE.some((a) => auszugDateiname(a, "de") === d.dateiname || auszugDateiname(a, "en") === d.dateiname))}
          schliessen={() => {
            setHochladenOffen(false);
          }}
          fertig={(ergebnisse) => {
            const meldung = hochladenMeldungen(ergebnisse, t);
            props.melden(meldung.text, meldung.stoerung);
            const liste = hochgeladen(ergebnisse);
            if (liste.length === 0) return;
            // Ticket 395: Ein Ordner kommt flach in die Session, jedes Dokument wie ein einzeln hochgeladenes.
            const lose = liste.filter((neu) => neu.themaId === null && neu.sessionId === null).map((neu) => neu.id);
            setNichtZugeordnetHochgeladen((ids) => [...ids, ...lose]);
            setDaten((alt) => (alt ? { ...alt, dokumente: [...alt.dokumente, ...liste.filter((neu) => neu.themaId === alt.themaId)] } : alt));
            setEigeneWahl([...dokumentIds, ...liste.map((neu) => neu.id)]);
            if (liste.some((neu) => neu.themaId === null && neu.ordnerId === null)) setLoseOeffnen((n) => n + 1);
          }}
        />
      )}
    </DialogHintergrund>
  );
}

type MitHerkunft = { dokumentId?: string | undefined; fundstelle?: string | null | undefined };

/**
 * Tickets 705 und 707, entschieden am 30.12.2026 vom Gründer: die Dokumente, aus denen die gewählten Lernziele stammen.
 * Ein Lernziel ohne Dokument, etwa ein eigenes, wählt keines vor. Dann ist die Liste nicht `vollstaendig`, und kein
 * Dokument gilt als unnötig. Null, wenn kein Lernziel gewählt ist: Dann sind alle Dokumente vorgewählt.
 */
function dokumenteZuZielen(ziele: MitHerkunft[], dokumente: Dokument[]): { ids: string[]; vollstaendig: boolean } | null {
  if (ziele.length === 0) return null;
  const da = new Set(dokumente.map((d) => d.id));
  const ids = ziele.flatMap((z) => (z.dokumentId && da.has(z.dokumentId) ? [z.dokumentId] : []));
  return { ids: [...new Set(ids)], vollstaendig: ids.length === ziele.length };
}

/** Ticket 705: die Stellen der gewählten Lernziele im Dokument als ein Text, etwa "S. 3, 12". Leer ohne Stelle. */
function stellenIm(dokumentId: string, ziele: MitHerkunft[]): string {
  const stellen = new Set(ziele.flatMap((z) => (z.dokumentId === dokumentId && z.fundstelle ? [z.fundstelle] : [])));
  const seiten = [...stellen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return seiten.map((s, i) => (i > 0 && s.startsWith("S. ") && seiten[0]?.startsWith("S. ") ? s.slice(3) : s)).join(", ");
}

const LOSE = "__lose__";

/**
 * Ticket 191 und 399: der Baum unter dem Material von "Neue Session" bei Thema "Keine", wie im Reiter "Ordner". Zuerst
 * steht "Nicht zugeordnet" als Zeile wie ein Ordner, dann jeder Ordner, der direkt oder in einem Unterordner ein
 * Dokument enthält. Alle Zeilen sind zu Beginn zugeklappt, kein Dokument ist vorausgewählt. Das Suchfeld darüber
 * filtert alle Dokumente nach Namen, Treffer erscheinen aufgeklappt.
 */
function OrdnerWahl(props: { ordner: Ordner[]; dokumente: Dokument[]; dokumentKnopf: (d: Dokument) => ReactNode; loseOeffnen: number }) {
  const t = useT();
  const [offen, setOffen] = useState<ReadonlySet<string>>(new Set());
  const [suche, setSuche] = useState("");
  const { ordner } = props;
  const frage = suche.trim().toLowerCase();
  const dokumente = frage === "" ? props.dokumente : props.dokumente.filter((d) => d.dateiname.toLowerCase().includes(frage));
  const unter = (id: string | null) => ordner.filter((o) => o.oberordnerId === id);

  useEffect(() => {
    if (props.loseOeffnen > 0) setOffen((alt) => new Set([...alt, LOSE]));
  }, [props.loseOeffnen]);

  /** Ob im Ordner oder darunter ein Dokument liegt. `gesehen` schützt vor einem Kreis, den der Server nie anlegt. */
  function mitDokument(id: string, gesehen: ReadonlySet<string> = new Set()): boolean {
    if (gesehen.has(id)) return false;
    const weiter = new Set([...gesehen, id]);
    return dokumente.some((d) => d.ordnerId === id) || unter(id).some((o) => mitDokument(o.id, weiter));
  }

  const istOffen = (id: string) => frage !== "" || offen.has(id);
  const umschalten = (id: string) => {
    setOffen((alt) => {
      const neu = new Set(alt);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });
  };

  function zeile(id: string, name: string, symbol: "folder" | "folder_open" | "folder_off", anzahl: number, inhalt: ReactNode) {
    const aufgeklappt = istOffen(id);
    return (
      <div key={id} className="ordner-wahl-knoten">
        <button type="button" className="ordner-wahl-name" aria-expanded={aufgeklappt} onClick={() => { umschalten(id); }}>
          <Icon name={symbol} groesse={17} className="leise-symbol" />
          <span className="text">{name}</span>
          <span className="anzahl">{String(anzahl)}</span>
        </button>
        {aufgeklappt && <div className="ordner-wahl-inhalt">{inhalt}</div>}
      </div>
    );
  }

  function knoten(o: Ordner): ReactNode {
    const unterordner = unter(o.id).filter((u) => mitDokument(u.id));
    const darin = dokumente.filter((d) => d.ordnerId === o.id);
    return zeile(
      o.id,
      o.name,
      istOffen(o.id) ? "folder_open" : "folder",
      unterordner.length + darin.length,
      <>
        {unterordner.map(knoten)}
        {darin.length > 0 && <div className="wahl material-wahl">{darin.map(props.dokumentKnopf)}</div>}
      </>,
    );
  }

  const lose = dokumente.filter((d) => d.ordnerId === null);
  const oben = unter(null).filter((o) => mitDokument(o.id));
  return (
    <div className="ordner-wahl">
      <input
        type="search"
        className="material-suche"
        value={suche}
        placeholder={t("neue_session.material_suche")}
        aria-label={t("neue_session.material_suche")}
        onChange={(e) => {
          setSuche(e.target.value);
        }}
      />
      {lose.length > 0 &&
        zeile(LOSE, t("leiste.nicht_zugeordnet"), "folder_off", lose.length, <div className="wahl material-wahl">{lose.map(props.dokumentKnopf)}</div>)}
      {oben.map(knoten)}
    </div>
  );
}

/**
 * Ticket 326: ein neues Lernziel in "Neue Session" ohne Thema, wie eine Zeile der Lernziele eines Themas: Wortlaut mit
 * Denkstufe, Aufgaben-Icon und "Daran erkennst du es", dazu die Priorität zum Durchklicken und der Stift zu Wortlaut,
 * "Daran erkennst du es" und Aufgabe. Ohne Thema gibt es danach keine Themenseite, auf der die Person das nachholt.
 */
function ZielOhneThema(props: {
  ziel: ZielEntwurf;
  bearbeitet: boolean;
  bearbeiten: (an: boolean) => void;
  aendern: (neu: Partial<ZielEntwurf>) => void;
}) {
  const t = useT();
  const z = props.ziel;
  const prioritaet = z.prioritaet ?? "normal";
  const aufgabe = z.aufgabe ?? false;
  if (props.bearbeitet) {
    return (
      <li className="ziel-bearbeiten">
        <LernzielFelder
          werte={{ wortlaut: z.wortlaut, erkennbarAn: z.erkennbarAn, aufgabe }}
          speichern={(werte) => {
            props.aendern({ wortlaut: werte.wortlaut.trim(), erkennbarAn: werte.erkennbarAn.trim(), aufgabe: werte.aufgabe });
            props.bearbeiten(false);
          }}
          abbrechen={() => {
            props.bearbeiten(false);
          }}
        />
      </li>
    );
  }
  return (
    <li className="ziel-voll">
      <label>
        <input
          type="checkbox"
          checked={z.an}
          onChange={() => {
            props.aendern({ an: !z.an });
          }}
        />
        <span className="ziel-text">
          {z.wortlaut}
          <span className="lernziel-marke">{t(`lernziele.denkstufe.${z.denkstufe}`)}</span>
          {z.eigen && <span className="lernziel-marke eigenes">{t("lernziele.eigenes")}</span>}
          {aufgabe && (
            <span className="lernziel-aufgabe" role="img" title={t("lernziele.aufgabe_an")} aria-label={t("lernziele.aufgabe_an")}>
              <Icon name="edit_note" groesse={15} />
            </span>
          )}
          <span className="lernziel-erkennbar">
            {t("lernziele.erkennbar", { text: z.erkennbarAn === "" ? t("lernziele.erkennbar_offen") : z.erkennbarAn })}
          </span>
        </span>
      </label>
      <button
        type="button"
        className={`prioritaet prioritaet-${prioritaet}`}
        title={t("lernziele.wichtig_knopf", { stufe: t(`prioritaet.${prioritaet}`) })}
        aria-label={`${t("lernziele.wichtig")}: ${t(`prioritaet.${prioritaet}`)}`}
        onClick={() => {
          props.aendern({ prioritaet: NAECHSTE[prioritaet] });
        }}
      >
        {t(`prioritaet.${prioritaet}`)}
      </button>
      <button
        type="button"
        className="lernziel-bearbeiten"
        title={t("lernziele.bearbeiten")}
        aria-label={t("lernziele.bearbeiten")}
        onClick={() => {
          props.bearbeiten(true);
        }}
      >
        <Icon name="edit" groesse={14} />
      </button>
    </li>
  );
}
