import { useEffect, useRef, useState } from "react";
import { LEISTENNAME_MAX, LERNZIELE_MAX, lernzielVorschlagListeSchema, rahmenSchema, zweckSchema, type Dokument, type DokumentHochgeladen, type DokumentMitOrt, type Ordner, type Rahmen, type Zweck, type LernzielVorschlag, type Thema } from "../shared/schemas";
import { bilderOffen, einlesestand } from "../shared/einlesestand";
import type { Schluessel } from "../shared/woerterbuch";
import {
  dokumenteLaden,
  dokumentEinordnen,
  dokumentHochladen,
  fundHinzufuegen,
  kurzbeschreibungSchreiben,
  lernzielVorschlagHolen,
  themaAendern,
  themaLaden,
  lernzieleSpeichern,
  ordnerAnlegen,
  probePdfsHinzufuegen,
  themaAnlegen,
  type Ergebnis,
} from "./api";
import { DeinHintergrund } from "./DeinHintergrund";
import { artAusName, ausschnittBilden, DateiWahl, dokumentIcon, hochgeladen, HochladenDialog, hochladenMeldungen, HochladenStand, META, NichtVertraulich } from "./Dokumente";
import { DokumentLoeschen } from "./DokumentLoeschen";
import type { Auswahl } from "./hochladeauswahl";
import { Seitenwahl } from "./Seitenwahl";
import { ProbePdfWahl } from "./ProbePdfs";
import { demoLaeuft } from "./Demo";
import { LernzielWahl, mitVorschlag, zumSpeichern, type ZielEntwurf } from "./LernzielWahl";
import { Info, Rahmenfelder } from "./Rahmenfelder";
import { FachzeichenWahl } from "./FachzeichenWahl";
import { ExaktVorschlaege } from "./ExaktVorschlaege";
import { useT } from "./sprache";
import { BereitsInTurned } from "./BereitsInTurned";
import { AusDemWeb, Dokumentreiterzeile, fundschluessel, useEvidenzSuche, type Fund } from "./ExterneEvidenz";
import { ABGEBROCHEN, useHochladen, useImHintergrund } from "./hintergrund";
import { abstandText, heuteIso, tageBis } from "../shared/termine";
import { useTermine } from "./Termine";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";
import { Zeichengrenze } from "./Zeichengrenze";

/** Schritte des Dialogs wie im Mockup: Thema, Rahmen, Material, Lernziele. */
const SCHRITTE: Schluessel[] = [
  "neues_thema.schritt.thema",
  "neues_thema.schritt.rahmen",
  "neues_thema.schritt.material",
  "neues_thema.schritt.lernziele",
];
const MATERIAL = 2;
const LERNZIELE = 3;
/** Eintrag "Neuer Ordner …" im Dropdown. Kein Ordner heisst so, Ordner tragen eine UUID. */
const NEUER_ORDNER = "neu";

/** Wie oft der Dialog nach dem Vorschlag fragt, während der Server das Material noch einliest. */
const WARTEN_MS = 2000;

/** Zustand des Vorschlags: Turny arbeitet, ist fertig, fand nichts Neues oder meldet einen Fehler. */
type Vorschlag = { art: "ruht" } | { art: "laedt" } | { art: "nichts_neues" } | { art: "fehler"; text: Schluessel };

/** Texte der drei Zwecke, auch auf der Themenseite (Ticket 236). */
export const ZWECK: Record<Zweck, Schluessel> = {
  pruefung: "neues_thema.zweck.pruefung",
  praxis: "neues_thema.zweck.praxis",
  beides: "neues_thema.zweck.beides",
};

/**
 * Ticket 760: gibt gewählte Dokumente dem neuen Thema. Eines aus einem anderen Thema gehört danach zu beiden (ADR 0018).
 * Liefert die, die jetzt im Thema stehen, wie die Liste des Themas sie zeigt.
 */
async function bereitsInsThema(themaId: string, gewaehlt: Dokument[]): Promise<Dokument[]> {
  for (const d of gewaehlt) await dokumentEinordnen(d.id, { themaId });
  const liste = await dokumenteLaden(themaId);
  return liste.ok ? liste.wert.filter((d) => gewaehlt.some((g) => g.id === d.id)) : [];
}

/**
 * "Neues Thema": Schritt 1 Name, Ordner, erster Termin und Zweck, Schritt 2 der Rahmen, Schritt 3 optional ein Dokument,
 * Schritt 4 die Lernziele. Ein Datum unter "Prüfung oder Deadline" wird mit dem Thema zum Termin "Prüfung <Name>", wie
 * im Mockup. Über dem Rahmen steht "Dein Hintergrund", vorausgefüllt aus der Person und für alle Themen gültig. Ihn
 * speichert der Dialog sofort, nicht erst mit dem Thema.
 *
 * Turny braucht für den Vorschlag das Thema und sein Material. Deshalb legt "Weiter" nach dem Material das Thema an,
 * mit Termin und Dokument. Ab dann behält Schliessen das Thema ohne Lernziele. Ticket 561, entschieden am 27.12.2026 vom
 * Gründer: "Zurück" geht in jedem Schritt. Steht das Thema schon, ändert "Weiter" dieses Thema und legt kein zweites an.
 * Ticket 681, entschieden am 29.12.2026 vom Gründer: Die Probe-PDFs zum Brotbacken, in der Oberfläche "Beispiel-PDFs",
 * stehen immer in Schritt 3, zum Ausprobieren ohne eigenes Material. Nur in der Demo sind sie vorgewählt.
 * "Thema anlegen" speichert die gewählten Lernziele, Turny schreibt danach die Kurzbeschreibung. `angelegt` bekommt
 * die Meldung des Uploads und, falls der erste Termin scheitert, einen Hinweis darauf.
 */
export function NeuesThema(props: {
  ordner: Ordner[];
  /** Ticket 309: vorgewählter Ordner, etwa vom Plus an einem Thema der Seitenleiste. */
  ordnerId?: string | null;
  /** Ticket 590: Im Dialog ist ein Ordner entstanden, die Seitenleiste lädt neu. */
  ordnerAngelegt: () => void;
  hintergrund: string;
  hintergrundSpeichern: (neu: string) => Promise<boolean>;
  schliessen: () => void;
  angelegt: (thema: Thema, meldung?: string) => void;
}) {
  const t = useT();
  const [schritt, setSchritt] = useState(0);
  const [name, setName] = useState("");
  const [ordnerId, setOrdnerId] = useState<string | null>(props.ordnerId ?? null);
  /** Ticket 590: Name des Ordners, der im Dropdown gerade entsteht. Null: keiner. */
  const [neuerOrdner, setNeuerOrdner] = useState<string | null>(null);
  /** Hier angelegte Ordner, bis die neu geladene Liste sie enthält. */
  const [eigeneOrdner, setEigeneOrdner] = useState<Ordner[]>([]);
  const ordner = [...props.ordner, ...eigeneOrdner.filter((o) => !props.ordner.some((p) => p.id === o.id))];
  /** Datum der Prüfung oder Deadline als JJJJ-MM-TT, leer heisst keine. */
  const [datum, setDatum] = useState("");
  const { termine, anlegen: terminAnlegen, aendern: terminAendern, loeschen: terminLoeschen } = useTermine();
  // Im Mockup ist "Beides" vorgewählt.
  const [zweck, setZweck] = useState<Zweck>("beides");
  const [rahmen, setRahmen] = useState<Rahmen>(() => rahmenSchema.parse({}));
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [sendet, setSendet] = useState(false);
  /** Ticket 395: eine Datei oder ein Ordner, dessen Dateien flach ins neue Thema gehen. */
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  const datei = (auswahl?.dateien.length ?? 0) > 0;
  /** Ticket 681: Seiten eines einzelnen PDFs, wie in "Dokument hinzufügen". Leer heisst das ganze PDF. */
  const [seitentext, setSeitentext] = useState("");
  const [seitenfehler, setSeitenfehler] = useState<string | null>(null);
  const einzeln = auswahl && !auswahl.ordner ? (auswahl.dateien[0]?.datei ?? null) : null;
  const pdf = einzeln !== null && artAusName(einzeln.name) === "pdf" ? einzeln : null;
  function dateiWaehlen(neu: Auswahl | null) {
    setAuswahl(neu);
    setSeitentext("");
    setSeitenfehler(null);
  }
  const [nichtVertraulich, setNichtVertraulich] = useState(false);
  /** Ticket 709: gewählte Funde aus dem Web. Das Thema gibt es noch nicht, sie kommen wie die Dateien bei "Weiter" dazu. */
  const [funde, setFunde] = useState<Fund[]>([]);
  /** Ticket 760: gewählte Dokumente aus Turned, sie kommen ebenso bei "Weiter" ins Thema. */
  const [bereits, setBereits] = useState<DokumentMitOrt[]>([]);
  const suche = useEvidenzSuche({ aktiv: schritt === MATERIAL, ort: { themaId: null } });
  const imWeb = suche.reiter === "web";
  /** Ticket 515: In der Demo sind die Probe-PDFs vorgewählt. */
  const [demo] = useState(demoLaeuft);
  const [probe, setProbe] = useState(demo);
  /** Das angelegte Thema, seit dem ersten "Weiter" nach dem Material. */
  const [thema, setThema] = useState<Thema | null>(null);
  /** Name, Ordner, Zweck und Rahmen, wie der Server sie zuletzt bekam. */
  const gesendet = useRef("");
  /** Meldungen zu Termin und Upload, vom letzten "Weiter" nach dem Material. */
  const [hinweise, setHinweise] = useState({ termin: "", upload: "" });
  const hinweis = [hinweise.termin, hinweise.upload].filter((h) => h !== "").join(" ");
  /** Die Dokumente des Themas, in der Reihenfolge des Hochladens. */
  const [dokumente, setDokumente] = useState<Dokument[]>([]);
  /** Ticket 704: Aus diesen Dokumenten schlägt Turny nichts vor. */
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string>>(new Set());
  const upload = useHochladen();
  const [probeIds, setProbeIds] = useState<string[]>([]);
  const [hochladenOffen, setHochladenOffen] = useState(false);
  const [ziele, setZiele] = useState<ZielEntwurf[]>([]);
  const zieleJetzt = useRef(ziele);
  zieleJetzt.current = ziele;
  const [eigenes, setEigenes] = useState("");
  const [vorschlag, setVorschlag] = useState<Vorschlag>({ art: "ruht" });
  const letzter = schritt === SCHRITTE.length - 1;

  // Ein Vorschlag, der nach dem Schliessen ankommt, ändert nichts mehr.
  const offen = useRef(true);
  useEffect(() => {
    offen.current = true;
    return () => {
      offen.current = false;
    };
  }, []);
  // Ticket 704: Die Warnung vor dem Vorschlag braucht den Stand des Einlesens. Läuft der Vorschlag, fragt er selbst.
  const themaId = thema?.id;
  const nachfragen = schritt === LERNZIELE && vorschlag.art !== "laedt" && dokumente.some((d) => einlesestand(d.status) === "wartet" || bilderOffen([d]) > 0);
  useEffect(() => {
    if (!nachfragen || themaId === undefined) return;
    const takt = setInterval(() => {
      void dokumenteLaden(themaId).then((liste) => {
        if (!liste.ok) return;
        const neuste = new Map(liste.wert.map((d) => [d.id, d]));
        setDokumente((alt) => alt.map((d) => neuste.get(d.id) ?? d));
      });
    }, WARTEN_MS);
    return () => {
      clearInterval(takt);
    };
  }, [nachfragen, themaId]);
  // Als Funktion, damit die Prüfung nach jedem await den aktuellen Wert liest.
  const geschlossen = () => !offen.current;
  // Ticket 650: Schliesst die Person das Fenster, schlägt Turny weiter vor. Die Lernziele stehen dann unter "+" im Thema.
  const hintergrund = useImHintergrund(null, lernzielVorschlagListeSchema, () => undefined);
  /** Zählt die Vorschläge. Kommt Material dazu oder weg, gilt nur noch der neuste. */
  const lauf = useRef(0);

  /** Legt den Ordner aus dem Dropdown an und wählt ihn. Ohne Namen bricht es ab. Falsch, wenn das Speichern scheitert. */
  async function ordnerFertig(): Promise<boolean> {
    if (neuerOrdner === null || neuerOrdner.trim() === "") {
      setNeuerOrdner(null);
      return true;
    }
    setSendet(true);
    const ergebnis = await ordnerAnlegen(neuerOrdner.trim());
    setSendet(false);
    if (!ergebnis.ok) {
      setMeldung("fehler.allgemein");
      return false;
    }
    setMeldung(null);
    setEigeneOrdner((alt) => [...alt, ergebnis.wert]);
    setOrdnerId(ergebnis.wert.id);
    setNeuerOrdner(null);
    props.ordnerAngelegt();
    return true;
  }

  async function weiter() {
    if (sendet) return;
    if (schritt === 0 && name.trim() === "") {
      setMeldung("neues_thema.name_fehlt");
      return;
    }
    // Ein getippter, noch nicht bestätigter Ordner ginge sonst still verloren.
    if (schritt === 0 && !(await ordnerFertig())) return;
    if (schritt === MATERIAL) {
      void themaSpeichern();
      return;
    }
    setMeldung(null);
    setSchritt(schritt + 1);
  }

  /**
   * Holt den Vorschlag, mit `material` aus dem Material. Liest der Server es noch ein, fragt der Dialog alle zwei
   * Sekunden erneut. Was schon in der Liste steht, bleibt stehen, Turny ergänzt nur.
   */
  async function vorschlagHolen(themaId: string, alle: Dokument[] = dokumente) {
    const material = alle.filter((d) => !abgewaehlt.has(d.id));
    const dieser = ++lauf.current;
    const veraltet = () => geschlossen() || lauf.current !== dieser;
    setVorschlag({ art: "laedt" });
    const stand = { gelesen: material };
    // Ticket 650: Auch das Warten aufs Einlesen läuft nach dem Schliessen weiter. Nur ein neuerer Lauf beendet es.
    const aufruf = async (signal: AbortSignal): Promise<Ergebnis<LernzielVorschlag[]>> => {
      let ergebnis: Ergebnis<LernzielVorschlag[]> = { ok: false, status: 0, code: null };
      const vorbei = () => lauf.current !== dieser || signal.aborted;
      for (let versuch = 0; !vorbei(); versuch++) {
        if (versuch > 0) await new Promise((fertig) => setTimeout(fertig, WARTEN_MS));
        if (material.length > 0) {
          const liste = await dokumenteLaden(themaId);
          if (vorbei()) break;
          const neuste = new Map(liste.ok ? liste.wert.map((d) => [d.id, d]) : []);
          setDokumente((alt) => alt.map((d) => neuste.get(d.id) ?? d));
          stand.gelesen = material.map((d) => neuste.get(d.id) ?? d).filter((d) => einlesestand(d.status) !== "gescheitert");
          // Ohne lesbaren Text schlüge der Server aus Name, Zweck und Rahmen vor, und hier stünde "aus dem Dokument".
          if (stand.gelesen.length === 0) break;
        }
        ergebnis = await lernzielVorschlagHolen(themaId, {
          entwuerfe: zieleJetzt.current.map((z) => z.wortlaut),
          ...(material.length > 0 ? { dokumentIds: stand.gelesen.map((d) => d.id) } : {}),
        }, signal);
        if (ergebnis.ok || ergebnis.code !== "material_wird_eingelesen") break;
      }
      return ergebnis;
    };
    const ergebnis = await hintergrund.starten(
      aufruf,
      { fertig: "hintergrund.lernziele_da", fehler: "lernziele.vorschlag_fehler", aufheben: true },
      `/themen/${themaId}/lernziele/vorschlag`,
    );
    if (!ergebnis || veraltet()) return;
    const { gelesen } = stand;
    if (ergebnis.ok) {
      const neu = ergebnis.wert.map((v) => {
        const dokumentId = v.dokument === undefined && gelesen.length > 1 ? undefined : gelesen[v.dokument ?? 0]?.id;
        return dokumentId === undefined ? v : { ...v, dokumentId };
      });
      setZiele((alt) => mitVorschlag(alt, neu));
      // Ticket 555: Mit den Lernzielen schlug Turned Fachzeichen vor, sie stehen im Thema.
      const frisch = await themaLaden(themaId);
      if (veraltet()) return;
      if (frisch.ok) setThema((alt) => (alt ? { ...alt, fachzeichen: frisch.wert.fachzeichen } : alt));
      setVorschlag({ art: neu.length === 0 ? "nichts_neues" : "ruht" });
      return;
    }
    const text =
      material.length > 0 && gelesen.length === 0
        ? "lernziele.dokument_ohne_text"
        : ergebnis.code === "kostenlimit_erreicht"
          ? "lernziele.kostenlimit"
          : ergebnis.code === "kein_schluessel"
            ? "lernziele.kein_schluessel"
            : "lernziele.vorschlag_fehler";
    setVorschlag({ art: "fehler", text });
  }

  /** Bringt den Termin "Prüfung <Name>" auf den Stand von Schritt 1. Falsch, wenn das Speichern scheitert. */
  async function terminSpeichern(fuer: Thema): Promise<boolean> {
    const bisher = termine.find((x) => x.themaId === fuer.id && x.art === "pruefung");
    if (datum === "") return bisher ? terminLoeschen(bisher.id) : true;
    const termin = { themaId: fuer.id, name: t("neues_thema.termin_name", { name: fuer.name }), art: "pruefung" as const, datum };
    if (!bisher) return terminAnlegen(termin);
    return (bisher.datum === datum && bisher.name === termin.name) || terminAendern(bisher.id, termin);
  }

  /**
   * "Weiter" nach dem Material: legt das Thema an oder ändert das schon angelegte, dazu Termin und neue Dokumente, und
   * geht zu den Lernzielen.
   */
  async function themaSpeichern() {
    // Mit Datei geht es nur mit Häkchen, wie im Dialog "Dokument hinzufügen".
    if (datei && !nichtVertraulich) {
      suche.setReiter("geraet");
      setMeldung("neues_thema.nicht_vertraulich_fehlt");
      return;
    }
    setSendet(true);
    setSeitenfehler(null);
    // Vor dem Anlegen: Mit falschen Seiten soll noch kein Thema entstehen.
    const geschnitten = pdf ? await ausschnittBilden(pdf, seitentext, t) : null;
    if (geschnitten && !geschnitten.ok) {
      setSendet(false);
      setMeldung(null);
      suche.setReiter("geraet");
      setSeitenfehler(geschnitten.text);
      return;
    }
    const eingabe = { name, ordnerId, zweck, rahmen };
    let jetzt = thema;
    if (!jetzt || gesendet.current !== JSON.stringify(eingabe)) {
      const ergebnis = await (jetzt ? themaAendern(jetzt.id, eingabe) : themaAnlegen(eingabe));
      if (!ergebnis.ok) {
        setSendet(false);
        setMeldung("fehler.allgemein");
        return;
      }
      jetzt = ergebnis.wert;
      // Sofort, damit ein Abbruch beim Hochladen kein zweites Thema nach sich zieht.
      setThema(jetzt);
      gesendet.current = JSON.stringify(eingabe);
    }
    // Scheitert nur der Termin, steht das Thema trotzdem. Die Meldung sagt es.
    const terminOk = await terminSpeichern(jetzt);
    const uploads: Ergebnis<DokumentHochgeladen>[] = [];
    if (probe) {
      const probePdfs = await probePdfsHinzufuegen(jetzt.id);
      if (probePdfs.ok) {
        uploads.push(...probePdfs.wert.map((wert) => ({ ok: true as const, wert })));
        setProbeIds(probePdfs.wert.map((d) => d.id));
        setProbe(false);
      } else uploads.push(probePdfs);
    }
    const { id } = jetzt;
    const ausTurned = bereits.length > 0 ? await bereitsInsThema(id, bereits) : [];
    const bereitsFehlt = ausTurned.length < bereits.length;
    const dateien = auswahl?.dateien ?? [];
    const laden: ((signal: AbortSignal) => Promise<Ergebnis<DokumentHochgeladen>>)[] = [
      ...(geschnitten
        ? [(signal: AbortSignal) => dokumentHochladen(id, geschnitten.datei, true, null, geschnitten.ausschnitt, signal)]
        : dateien.map((d) => (signal: AbortSignal) => dokumentHochladen(id, d.datei, true, null, null, signal))),
      ...funde.map((f) => (signal: AbortSignal) => fundHinzufuegen(id, f, signal)),
    ];
    if (laden.length > 0) uploads.push(...(await upload.starten(id, laden.length, (i, signal) => (laden[i] as (typeof laden)[number])(signal))));
    setSendet(false);
    // Ticket 707: Abgebrochen, bevor etwas oben war. Die Person bleibt beim Material, ihre Wahl steht noch da.
    if (uploads.includes(ABGEBROCHEN) && hochgeladen(uploads).length + ausTurned.length === 0) return;
    // Was hochgeladen ist, steht jetzt in der Liste. Das Häkchen gilt für den nächsten Upload neu.
    dateiWaehlen(null);
    setFunde([]);
    setBereits([]);
    setNichtVertraulich(false);
    setHinweise({ termin: terminOk ? "" : t("neues_thema.termin_fehler"), upload: [uploads.length > 0 ? hochladenMeldungen(uploads, t).text : "", bereitsFehlt ? t("bereits.nicht_alle") : ""].filter((h) => h !== "").join(" ") });
    setMeldung(null);
    setSchritt(LERNZIELE);
    materialDazu(jetzt.id, [...ausTurned, ...hochgeladen(uploads)]);
  }

  function materialDazu(themaId: string, dazu: Dokument[]) {
    // Einen Fund, den das Thema schon hat, legt der Server nicht noch einmal an.
    const neu = dazu.filter((d) => !dokumente.some((x) => x.id === d.id));
    if (neu.length === 0) return;
    const alle = [...dokumente, ...neu];
    setDokumente(alle);
    // Ticket 645, entschieden am 29.12.2026 vom Gründer: Turny sucht erst, wenn die Person drückt. In der Demo liegen
    // die Lernziele der Beispiel-PDFs fertig bei, dort stehen sie gleich da.
    if (demo) void vorschlagHolen(themaId, alle);
    else setVorschlag({ art: "ruht" });
  }

  /** Nach dem Entfernen eines Dokuments. Lernziele daraus bleiben, ein laufender Vorschlag beginnt ohne es neu. */
  function materialWeg(themaId: string, id: string) {
    const uebrig = dokumente.filter((d) => d.id !== id);
    setDokumente(uebrig);
    if (uebrig.length > 0) {
      if (vorschlag.art === "laedt") void vorschlagHolen(themaId, uebrig);
      return;
    }
    vorschlagAbbrechen();
  }

  /** Ticket 681: Turny hört auf. Was schon in der Liste steht, bleibt. */
  function vorschlagAbbrechen() {
    lauf.current++;
    hintergrund.abbrechen();
    setVorschlag({ art: "ruht" });
  }

  /** Schliesst den Dialog. Steht das Thema schon, gilt es als angelegt. */
  function fertig(angelegt: Thema) {
    props.angelegt(angelegt, hinweis === "" ? undefined : hinweis);
  }

  /** Speichert die gewählten und eigenen Lernziele. Danach schreibt Turny die Kurzbeschreibung, ohne dass der Dialog wartet. */
  async function anlegen() {
    if (!thema) return;
    const liste = zumSpeichern(ziele, eigenes);
    if (liste.length > LERNZIELE_MAX) {
      setMeldung("neues_thema.zu_viele_lernziele");
      return;
    }
    if (liste.length > 0) {
      setSendet(true);
      const ergebnis = await lernzieleSpeichern(thema.id, { lernziele: liste });
      setSendet(false);
      if (!ergebnis.ok) {
        setMeldung("fehler.allgemein");
        return;
      }
      void kurzbeschreibungSchreiben(thema.id);
    }
    fertig(thema);
  }

  /** Abstand zum gewählten Datum wie im Mockup: "in 12 Tagen", "morgen", oder ohne Datum "keine Prüfung oder Deadline". */
  function terminText(iso: string): string {
    if (iso === "") return t("neues_thema.termin_leer");
    const heute = heuteIso();
    return tageBis(iso, heute) < 0 ? t("neues_thema.termin_vorbei") : abstandText(iso, heute, t);
  }

  const probeWahl = dokumente.some((d) => probeIds.includes(d.id)) ? null : <ProbePdfWahl an={probe} aendern={setProbe} />;

  return (
    <DialogHintergrund>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="neues-thema-titel" data-schritt={schritt}>
        <div className="dialog-kopf">
          <h3 id="neues-thema-titel">{t("neues_thema.titel")}</h3>
          <button
            type="button"
            className="symbol"
            onClick={() => {
              if (thema) fertig(thema);
              else props.schliessen();
            }}
            aria-label={t("neues_thema.schliessen")}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <div className="schritte" style={{ gridTemplateColumns: `repeat(${String(SCHRITTE.length)}, minmax(0, 1fr))` }}>
          {SCHRITTE.map((s, i) => (
            <div key={s} className={i <= schritt ? "erreicht" : ""}>
              <div className="balken" />
              <span className={i === schritt ? "aktuell" : ""}>{t(s)}</span>
            </div>
          ))}
        </div>

        {schritt === 0 && (
          <>
            <label className="feld">
              <span className="feldname">{t("neues_thema.name")}</span>
              <input
                value={name}
                maxLength={LEISTENNAME_MAX}
                placeholder={t("neues_thema.name_beispiel")}
                autoFocus
                onChange={(e) => {
                  setName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void weiter();
                }}
              />
              <Zeichengrenze wert={name} max={LEISTENNAME_MAX} />
            </label>
            <div className="feld">
              <label className="feld">
                <span className="feldname">{t("neues_thema.ordner")}</span>
                <select
                  value={neuerOrdner === null ? (ordnerId ?? "") : NEUER_ORDNER}
                  onChange={(e) => {
                    const wahl = e.target.value;
                    setNeuerOrdner(wahl === NEUER_ORDNER ? "" : null);
                    if (wahl !== NEUER_ORDNER) setOrdnerId(wahl === "" ? null : wahl);
                  }}
                >
                  <option value="">{t("leiste.ohne_ordner")}</option>
                  {ordner.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                  <option value={NEUER_ORDNER}>{t("neues_thema.neuer_ordner")}</option>
                </select>
              </label>
              {neuerOrdner !== null && (
                <>
                  <div className="ordner-form">
                    <input
                      autoFocus
                      value={neuerOrdner}
                      maxLength={LEISTENNAME_MAX}
                      placeholder={t("leiste.ordnername")}
                      aria-label={t("leiste.ordnername")}
                      onChange={(e) => {
                        setNeuerOrdner(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void ordnerFertig();
                        if (e.key === "Escape") setNeuerOrdner(null);
                      }}
                    />
                    <button type="button" className="neben" disabled={sendet} onClick={() => void ordnerFertig()}>
                      {t("leiste.ordner_anlegen")}
                    </button>
                  </div>
                  <Zeichengrenze wert={neuerOrdner} max={LEISTENNAME_MAX} />
                </>
              )}
            </div>
            <div className="feld">
              <span className="feldname">{t("neues_thema.termin")}</span>
              <div className="termin-wahl">
                <input
                  type="date"
                  value={datum}
                  min={heuteIso()}
                  aria-label={t("neues_thema.termin")}
                  onChange={(e) => {
                    setDatum(e.target.value);
                  }}
                />
                <button
                  type="button"
                  className={datum === "" ? "neben an" : "neben"}
                  onClick={() => {
                    setDatum("");
                  }}
                >
                  {t("neues_thema.termin_keine")}
                </button>
                <span className="leise klein">{terminText(datum)}</span>
              </div>
            </div>
            <div className="feld">
              <span className="feldname">
                {t("neues_thema.zweck")} <Info text={t("neues_thema.zweck_hilfe")} />
              </span>
              <div className="wahl" role="radiogroup" aria-label={t("neues_thema.zweck")}>
                {zweckSchema.options.map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="radio"
                    aria-checked={zweck === w}
                    className={zweck === w ? "an" : ""}
                    onClick={() => {
                      setZweck(w);
                    }}
                  >
                    {t(ZWECK[w])}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {schritt === 1 && (
          <>
            <span className="feldname">
              {t("rahmen.titel")} <Info text={t("neues_thema.rahmen_hilfe")} />
            </span>
            <DeinHintergrund wert={props.hintergrund} speichern={props.hintergrundSpeichern} form="dialog" />
            <Rahmenfelder
              rahmen={rahmen}
              aendern={(teil) => {
                setRahmen((r) => ({ ...r, ...teil }));
              }}
            />
          </>
        )}

        {schritt === 2 && upload.zahl && <HochladenStand zahl={upload.zahl} abbrechen={upload.abbrechen} />}
        {schritt === 2 && !upload.zahl && (
          <>
            <span className="feldname">
              {t("neues_thema.schritt.material")} <Info text={t("neues_thema.material_hilfe")} />
            </span>
            {thema && dokumente.length > 0 && (
              <ul className="dokumente" aria-label={t("neues_thema.hochgeladen")}>
                {dokumente.map((d) => (
                  <li key={d.id}>
                    <div className="dokument-zeile">
                      <Icon name={dokumentIcon(d)} groesse={17} className="dokument-art" />
                      <span className="dokument-name">{d.dateiname}</span>
                      <DokumentLoeschen
                        id={d.id}
                        dateiname={d.dateiname}
                        themaId={thema.id}
                        auchIn={d.auchIn}
                        geloescht={(ok) => {
                          setMeldung(ok ? null : "fehler.allgemein");
                          if (ok) materialWeg(thema.id, d.id);
                        }}
                      />
                    </div>
                    <span className="dokument-meta">
                      {t(META[d.art], { n: String(d.seitenzahl) })}
                      {d.status === "fehlgeschlagen" && ` · ${t("dokumente.status.fehlgeschlagen")}`}
                    </span>
                    {d.status === "ohne_textschicht" && <Fehlermeldung text={t("dokumente.status.ohne_textschicht")} meldbar={false} />}
                  </li>
                ))}
              </ul>
            )}
            {funde.length > 0 && (
              <ul className="dokumente" aria-label={t("evidenz.ausgewaehlt")}>
                {funde.map((f) => (
                  <li key={fundschluessel(f)}>
                    <div className="dokument-zeile">
                      <Icon name={f.art === "quelle" ? "public" : "description"} groesse={17} className="dokument-art" />
                      <span className="dokument-name">{f.titel}</span>
                      <button
                        type="button"
                        className="symbol"
                        title={t("evidenz.entfernen")}
                        aria-label={`${t("evidenz.entfernen")}: ${f.titel}`}
                        onClick={() => {
                          setFunde((alt) => alt.filter((x) => x !== f));
                          suche.setFundstand((alt) => ({ ...alt, [fundschluessel(f)]: undefined }));
                        }}
                      >
                        <Icon name="close" groesse={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {bereits.length > 0 && (
              <ul className="dokumente" aria-label={t("bereits.ausgewaehlt")}>
                {bereits.map((d) => (
                  <li key={d.id}>
                    <div className="dokument-zeile">
                      <Icon name={dokumentIcon(d)} groesse={17} className="dokument-art" />
                      <span className="dokument-name">{d.dateiname}</span>
                      <button
                        type="button"
                        className="symbol"
                        title={t("evidenz.entfernen")}
                        aria-label={`${t("evidenz.entfernen")}: ${d.dateiname}`}
                        onClick={() => {
                          setBereits((alt) => alt.filter((x) => x.id !== d.id));
                        }}
                      >
                        <Icon name="close" groesse={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Dokumentreiterzeile reiter={suche.reiter} waehlen={suche.setReiter} bereits />
            {suche.reiter === "bereits" && <BereitsInTurned drin={dokumente.map((d) => d.id)} wahl={bereits} setWahl={setBereits} />}
            {imWeb && (
              <AusDemWeb
                suche={suche}
                drin={funde}
                hinzufuegen={(fund) => {
                  setFunde((alt) => [...alt, fund]);
                  return Promise.resolve(null);
                }}
              />
            )}
          </>
        )}
        {schritt === 2 && !upload.zahl && suche.reiter === "geraet" && (
          <>
            {demo && probeWahl && (
              <>
                {probeWahl}
                <span className="feldname">{t("probe.oder_eigenes")}</span>
              </>
            )}
            <span className="erklaerung">{t("upload.erklaerung")}</span>
            <DateiWahl auswahl={auswahl} waehlen={dateiWaehlen} text={t("neues_thema.material_datei")} />
            {pdf && <Seitenwahl datei={pdf} text={seitentext} aendern={(text) => { setSeitentext(text); setSeitenfehler(null); }} />}
            {seitenfehler && <Fehlermeldung text={seitenfehler} meldbar={false} />}
            {!demo && probeWahl}
            {/* Die Probe-PDFs kommen von Turned. Das Häkchen braucht es nur für eine eigene Datei. */}
            {(datei || (!probe && dokumente.length === 0)) && <NichtVertraulich an={nichtVertraulich} aendern={setNichtVertraulich} />}
          </>
        )}

        {schritt === LERNZIELE && thema && (
          <LernzielWahl
            themaId={thema.id}
            abgewaehlt={abgewaehlt}
            setAbgewaehlt={setAbgewaehlt}
            dokumente={dokumente}
            hinweis={hinweis}
            laedt={vorschlag.art === "laedt"}
            nichtsNeues={vorschlag.art === "nichts_neues"}
            fehler={vorschlag.art === "fehler" ? vorschlag.text : null}
            ziele={ziele}
            setZiele={setZiele}
            eigenes={eigenes}
            setEigenes={setEigenes}
            hochladen={() => {
              setHochladenOffen(true);
            }}
            vorschlagHolen={() => void vorschlagHolen(thema.id)}
            vorschlagAbbrechen={vorschlagAbbrechen}
          />
        )}
        {/* Ticket 420: Erst hier gibt es Material, darum sucht Turny die Zahlen zur Umschreibung in diesem Schritt. */}
        {schritt === LERNZIELE && thema && thema.rahmen.exaktWerte.trim() !== "" && (
          <section>
            <h3>{t("rahmen.exaktWerte")}</h3>
            {/* Ticket 797: Die Umschreibung stammt aus dem Schritt Rahmen. Hier steht sie, damit der Knopf einen Bezug hat. */}
            <p className="klein leise">{t("rahmen.exakt_angabe", { text: thema.rahmen.exaktWerte.trim() })}</p>
            <ExaktVorschlaege thema={thema} umschreibung={thema.rahmen.exaktWerte} vorher={() => Promise.resolve()} geaendert={setThema} />
          </section>
        )}
        {/* Ticket 555: Der Vorschlag kommt mit den Lernzielen, darum steht die Wahl erst hier. */}
        {schritt === LERNZIELE && thema && vorschlag.art !== "laedt" && <FachzeichenWahl thema={thema} geaendert={setThema} />}

        {meldung && (
          <Fehlermeldung text={t(meldung, { n: String(LERNZIELE_MAX) })} meldbar={meldung === "fehler.allgemein"} />
        )}
        <div className="dialog-fuss">
          <span className="leise klein">
            {t("neues_thema.schritt_von", { nr: String(schritt + 1), von: String(SCHRITTE.length) })}
          </span>
          {schritt > 0 && (
            <button
              type="button"
              className="neben"
              disabled={sendet}
              onClick={() => {
                setMeldung(null);
                setSchritt(schritt - 1);
              }}
            >
              {t("neues_thema.zurueck")}
            </button>
          )}
          {letzter ? (
            <button type="button" className="haupt" disabled={sendet} onClick={() => void anlegen()}>
              {t("neues_thema.anlegen")}
            </button>
          ) : (
            <button type="button" className="haupt" disabled={sendet} onClick={() => void weiter()}>
              {t("neues_thema.weiter")}
            </button>
          )}
        </div>
      </div>
      {hochladenOffen && thema && (
        <HochladenDialog
          themaId={thema.id}
          bereits={{
            drin: dokumente.map((d) => d.id),
            hinzufuegen: async (gewaehlt) => {
              const dazu = await bereitsInsThema(thema.id, gewaehlt);
              setHinweise((alt) => ({ ...alt, upload: dazu.length < gewaehlt.length ? t("bereits.nicht_alle") : "" }));
              materialDazu(thema.id, dazu);
            },
          }}
          schliessen={() => {
            setHochladenOffen(false);
          }}
          fertig={(ergebnisse) => {
            // Nach einem Upload schliesst der Dialog sich selbst, bei Funden aus dem Web bleibt er offen.
            if (hochgeladen(ergebnisse).length === 0) setHochladenOffen(false);
            setHinweise((alt) => ({ ...alt, upload: hochladenMeldungen(ergebnisse, t).text }));
            materialDazu(thema.id, hochgeladen(ergebnisse));
          }}
        />
      )}
    </DialogHintergrund>
  );
}
