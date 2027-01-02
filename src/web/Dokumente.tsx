import { useEffect, useRef, useState, type DragEvent } from "react";
import { zeitstempelformatSchema, zeitstempelPositionSchema, type Dokument, type Dokumentart, type DokumentHochgeladen, type DokumentMitOrt } from "../shared/schemas";
import { bilderOffen } from "../shared/einlesestand";
import type { Schluessel } from "../shared/woerterbuch";
import { useStand } from "./aenderungen";
import { ABGEBROCHEN, useHochladen, type Hochladezahl } from "./hintergrund";
import { dokumentEinordnen, dokumentHochladen, fundHinzufuegen, probePdfsHinzufuegen, dokumenteLaden, ordnerAnlegen, type Ergebnis, type TranskriptAngabe } from "./api";
import { ausGezogenem, ausOrdnerwahl, einzelneDatei, seitenzahl, type Auswahl } from "./hochladeauswahl";
import { DokumentLoeschen } from "./DokumentLoeschen";
import { useT } from "./sprache";
import { eigeneBildseiten, pdfSchneiden, pdfSeitenzahl } from "../shared/pdf-schneiden";
import { lageAus, seitenLesen } from "../shared/seitenbereich";
import { ProbePdfWahl } from "./ProbePdfs";
import { Seitenwahl } from "./Seitenwahl";
import { Fehlermeldung } from "./Meldefenster";
import { Icon, type IconName } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";
import { BereitsInTurned } from "./BereitsInTurned";
import { AusDemWeb, Dokumentreiterzeile, useEvidenzSuche, useHinzufuegenName, type EvidenzVorgabe, type Fund } from "./ExterneEvidenz";

/** Wie oft die Liste nachschaut, solange ein Dokument eingelesen wird. */
export const NACHSCHAUEN_MS = 2000;

const FEHLER: Partial<Record<string, Schluessel>> = {
  zu_viele_seiten: "upload.fehler.zu_viele_seiten",
  datei_unlesbar: "upload.fehler.datei_unlesbar",
  format_unbekannt: "upload.fehler.format_unbekannt",
  datei_zu_gross: "upload.fehler.datei_zu_gross",
};

const ART: Record<Dokumentart, Schluessel> = { pdf: "upload.art.pdf", text: "upload.art.text", transkript: "upload.art.transkript" };
/** Art und Seitenzahl eines Dokuments, etwa "PDF · 12 S.". */
export const META: Record<Dokumentart, Schluessel> = {
  pdf: "dokumente.meta.pdf",
  text: "dokumente.meta.text",
  transkript: "dokumente.meta.transkript",
};

/**
 * Die Meldung nach einem Upload. Ticket 777: Erfolg meldet nichts, das Dokument steht in der Liste, der Text ist dann
 * leer. Fand der Code in einem Transkript keine Zeitmarke, steht ein Hinweis darauf.
 */
export function hochladenMeldung(
  ergebnis: Ergebnis<DokumentHochgeladen>,
  t: (s: Schluessel, werte?: Record<string, string>) => string,
): string {
  if (ergebnis === ABGEBROCHEN) return t("upload.abgebrochen_eine");
  if (!ergebnis.ok) {
    const schluessel = ergebnis.code ? FEHLER[ergebnis.code] : undefined;
    return t(schluessel ?? "fehler.allgemein");
  }
  return ergebnis.wert.ohneZeitmarken ? t("upload.hinweis.ohne_zeitmarken") : "";
}

/**
 * Ticket 72: Ein Upload ist eine Störung, wenn er scheitert und der Grund keiner ist, den die Person mit einer anderen
 * Datei selbst behebt. Nur dann trägt die Einblendung den Knopf "Melden".
 */
export function hochladenStoerung(ergebnis: Ergebnis<DokumentHochgeladen>): boolean {
  return !ergebnis.ok && ergebnis !== ABGEBROCHEN && !(ergebnis.code && FEHLER[ergebnis.code]);
}

/**
 * Ticket 395: eine Meldung für alle Uploads eines Dialogs. Scheitert ein Teil eines Ordners, steht dort die Zahl
 * der hochgeladenen Dateien und dahinter der erste Fehler. Ist alles oben, ist der Text leer (Ticket 777).
 */
export function hochladenMeldungen(
  ergebnisse: readonly Ergebnis<DokumentHochgeladen>[],
  t: (s: Schluessel, werte?: Record<string, string>) => string,
): { text: string; stoerung: boolean } {
  const stoerung = ergebnisse.some(hochladenStoerung);
  const [erstes] = ergebnisse;
  if (ergebnisse.length === 1 && erstes) return { text: hochladenMeldung(erstes, t), stoerung };
  const fehler = ergebnisse.find((e) => !e.ok);
  if (!fehler) return { text: "", stoerung };
  const text = t("upload.ordner.fertig", { n: String(ergebnisse.filter((e) => e.ok).length), von: String(ergebnisse.length) });
  const grund = fehler === ABGEBROCHEN ? t("upload.abgebrochen") : hochladenMeldung(fehler, t);
  return { text: `${text}. ${grund}`, stoerung };
}

/** Die hochgeladenen Dokumente aus den Ergebnissen eines Dialogs. */
export function hochgeladen(ergebnisse: readonly Ergebnis<DokumentHochgeladen>[]): DokumentHochgeladen[] {
  return ergebnisse.flatMap((e) => (e.ok ? [e.wert] : []));
}

/** Art der Datei nach ihrer Endung, wie der Server sie ohne Angabe bestimmt. */
export function artAusName(name: string): Dokumentart {
  const klein = name.toLowerCase();
  if (klein.endsWith(".pdf")) return "pdf";
  return /\.(txt|md|docx|pptx|html?)$/.test(klein) ? "text" : "transkript";
}

/**
 * Das Häkchen "nicht vertraulich" mit dem ganzen Wortlaut. Der Server speichert genau diesen Text als Zustimmung,
 * deshalb zeigen Upload-Dialog und "Neues Thema" ihn gleich.
 */
export function NichtVertraulich(props: { an: boolean; aendern: (an: boolean) => void }) {
  const t = useT();
  return (
    <label className="zustimmung flaechig">
      <input
        type="checkbox"
        checked={props.an}
        onChange={(e) => {
          props.aendern(e.target.checked);
        }}
      />
      <span>{t("zustimmung.nicht_vertraulich.text")}</span>
    </label>
  );
}

/**
 * Feld "Datei wählen" mit gestricheltem Rand wie im Mockup, darunter Name und Art der gewählten Datei. Ticket 395:
 * daneben "Ordner wählen", und beide Felder nehmen eine Datei oder einen Ordner per Ziehen. Bei einem Ordner stehen
 * darunter Zahl der Dateien und Seiten und die übersprungenen Dateien.
 */
export function DateiWahl(props: { auswahl: Auswahl | null; waehlen: (auswahl: Auswahl | null) => void; text?: string }) {
  const t = useT();
  const { auswahl, waehlen } = props;
  const [ueber, setUeber] = useState(false);
  const [seiten, setSeiten] = useState<number | null>(null);
  const einzeln = auswahl && !auswahl.ordner ? auswahl.dateien[0]?.datei : undefined;

  useEffect(() => {
    setSeiten(null);
    if (!auswahl?.ordner) return;
    let aktuell = true;
    void Promise.all(auswahl.dateien.map((d) => seitenzahl(d.datei).catch(() => 0))).then((zahlen) => {
      if (aktuell) setSeiten(zahlen.reduce((a, b) => a + b, 0));
    });
    return () => {
      aktuell = false;
    };
  }, [auswahl]);

  const ziehen = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setUeber(true);
    },
    onDragLeave: () => {
      setUeber(false);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setUeber(false);
      void ausGezogenem(e.dataTransfer).then(waehlen);
    },
  };
  const klasse = ueber ? "dateiwahl darueber" : "dateiwahl";
  return (
    <>
      <div className="dateiwahl-reihe">
        <label className={klasse} {...ziehen}>
          {props.text ?? t("upload.datei_waehlen")}
          <input
            type="file"
            accept=".pdf,.txt,.vtt,.srt,.md,.docx,.pptx,.html,.htm"
            onChange={(e) => {
              const datei = e.target.files?.[0];
              waehlen(datei ? einzelneDatei(datei) : null);
            }}
          />
        </label>
        <label className={klasse} {...ziehen}>
          {t("upload.ordner_waehlen")}
          <input
            type="file"
            {...{ webkitdirectory: "" }}
            onChange={(e) => {
              waehlen(e.target.files && e.target.files.length > 0 ? ausOrdnerwahl(e.target.files) : null);
            }}
          />
        </label>
      </div>
      {einzeln && (
        <div className="datei-gewaehlt">
          <strong>{einzeln.name}</strong>
          <span className="klein leise">{t(ART[artAusName(einzeln.name)])}</span>
        </div>
      )}
      {auswahl?.ordner && (
        <div className="datei-gewaehlt">
          <strong>
            {seiten === null
              ? t("upload.ordner.zaehlt", { dateien: String(auswahl.dateien.length) })
              : t("upload.ordner.umfang", { dateien: String(auswahl.dateien.length), seiten: String(seiten) })}
          </strong>
          {auswahl.uebersprungen.length > 0 && (
            <span className="klein leise">{t("upload.ordner.uebersprungen", { namen: auswahl.uebersprungen.join(", ") })}</span>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Angabe "Transkript" für .txt und .md, direkt unter der Datei. Angekreuzt erscheint die Auswahlliste der
 * Zeitstempelformate, vorgewählt "Zeilenanfang", darunter ein Beispiel. Beim eigenen Format tippt die Person einen
 * Stempel aus ihrer Datei ab und wählt, ob er am Zeilenanfang, vorgewählt, oder irgendwo in der Zeile steht (Ticket 59).
 * Die Angabe fehlt im Mockup, siehe 00-ueberblick.md, Änderungen am 10.12.2026.
 */
function TranskriptWahl(props: { angabe: TranskriptAngabe | null; aendern: (angabe: TranskriptAngabe | null) => void }) {
  const t = useT();
  const { angabe, aendern } = props;
  return (
    <>
      <label className="zustimmung">
        <input
          type="checkbox"
          checked={angabe !== null}
          onChange={(e) => {
            aendern(
              e.target.checked ? { zeitstempelformat: "zeilenanfang", zeitstempelBeispiel: "", zeitstempelPosition: "zeilenanfang" } : null,
            );
          }}
        />
        <span>{t("upload.transkript")}</span>
      </label>
      {angabe && (
        <>
          <label className="feld">
            <span className="feldname">{t("upload.zeitstempelformat")}</span>
            <select
              value={angabe.zeitstempelformat}
              onChange={(e) => {
                const format = zeitstempelformatSchema.safeParse(e.target.value);
                if (format.success) aendern({ ...angabe, zeitstempelformat: format.data });
              }}
            >
              {zeitstempelformatSchema.options.map((f) => (
                <option key={f} value={f}>
                  {t(`upload.zeitstempelformat.${f}`)}
                </option>
              ))}
            </select>
          </label>
          <span className="klein leise">{t(`upload.zeitstempelformat.beispiel.${angabe.zeitstempelformat}`)}</span>
          {angabe.zeitstempelformat === "eigen" && (
            <label className="feld">
              <span className="feldname">{t("upload.zeitstempel_beispiel")}</span>
              <input
                type="text"
                value={angabe.zeitstempelBeispiel}
                placeholder={t("upload.zeitstempel_beispiel.platzhalter")}
                onChange={(e) => {
                  aendern({ ...angabe, zeitstempelBeispiel: e.target.value });
                }}
              />
            </label>
          )}
          {angabe.zeitstempelformat === "eigen" && (
            <label className="feld">
              <span className="feldname">{t("upload.zeitstempel_position")}</span>
              <select
                value={angabe.zeitstempelPosition}
                onChange={(e) => {
                  const position = zeitstempelPositionSchema.safeParse(e.target.value);
                  if (position.success) aendern({ ...angabe, zeitstempelPosition: position.data });
                }}
              >
                {zeitstempelPositionSchema.options.map((p) => (
                  <option key={p} value={p}>
                    {t(`upload.zeitstempel_position.${p}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
    </>
  );
}

/** Ein eigenes Format braucht ein Beispiel mit mindestens einer Ziffer, sonst lehnt der Server ab. */
function angabeVollstaendig(angabe: TranskriptAngabe | null): boolean {
  return angabe?.zeitstempelformat !== "eigen" || /\d/.test(angabe.zeitstempelBeispiel);
}

/**
 * Tickets 66 und 629: das PDF mit den Seiten aus dem Feld "Seiten", dazu ihre Lage im Original. Leer oder alle Seiten ist
 * das ganze PDF. `text` sagt, warum es nicht geht, etwa eine Seite, die es im PDF nicht gibt.
 */
export async function ausschnittBilden(
  datei: File,
  seitentext: string,
  t: ReturnType<typeof useT>,
): Promise<{ ok: true; datei: File; ausschnitt: Parameters<typeof dokumentHochladen>[4] } | { ok: false; text: string }> {
  const ganz = { ok: true as const, datei, ausschnitt: null };
  if (seitentext.trim() === "") return ganz;
  const daten = new Uint8Array(await datei.arrayBuffer());
  const seitenzahl = await pdfSeitenzahl(daten);
  if (seitenzahl === null) return { ok: false, text: t("upload.fehler.datei_unlesbar") };
  const gewaehlt = seitenLesen(seitentext, seitenzahl);
  if (gewaehlt === null) return { ok: false, text: t("upload.fehler.seiten", { n: String(seitenzahl) }) };
  if (gewaehlt.length === 0 || gewaehlt.length === seitenzahl) return ganz;
  // Nur die gewählten Seiten verlassen den Rechner. Die Seiten mit eigenem Bild bestimmt der Browser am ganzen PDF, nur
  // er sieht, ob ein Logo auch auf den übrigen Seiten wiederkehrt.
  try {
    const [geschnitten, bildseiten] = await Promise.all([pdfSchneiden(daten, gewaehlt), eigeneBildseiten(daten, gewaehlt)]);
    const neu = new File([new Uint8Array(geschnitten)], datei.name, { type: datei.type });
    return { ok: true, datei: neu, ausschnitt: { ...lageAus(gewaehlt), bildseiten } };
  } catch {
    return { ok: false, text: t("upload.fehler.datei_unlesbar") };
  }
}

/** Ticket 704: wie viele Dateien schon oben sind. Ticket 707: Abbrechen geht immer und trifft auch die laufende Datei. */
export function HochladenStand(props: { zahl: Hochladezahl; abbrechen: () => void }) {
  const t = useT();
  const { n, von } = props.zahl;
  const text = t("upload.laeuft", { n: String(n), von: String(von) });
  return (
    <div className="wartehinweis">
      <span role="status">{text}</span>
      <progress className="claudecode-fortschritt" value={n} max={von} aria-label={text} />
      <div className="wartehinweis-ende">
        <span className="leise klein">{t("upload.fenster_schliessen")}</span>
        <button type="button" className="neben klein-knopf" onClick={props.abbrechen}>
          {t("hintergrund.abbrechen")}
        </button>
      </div>
    </div>
  );
}

/**
 * Dialog "Dokument hinzufügen". "Hochladen" geht erst mit Datei und Häkchen. Lädt ins Thema `themaId` und gibt die
 * Ergebnisse an `fertig`, je hochgeladene Datei eines. Die Themenseite und "Neue Session" (Ticket 60) öffnen ihn.
 * Ticket 395: Ein Ordner geht flach ins Thema oder in die Session. Mit `ordnerstruktur` legt der Dialog die Ordner des
 * gewählten Ordners in der Seitenleiste an und die Dokumente hinein. Ticket 704: Schliessen bricht nichts ab, `fertig`
 * kommt auch danach. Nach einem Upload schliesst der Dialog sich selbst. Ticket 709: Der Reiter "Aus dem Web" gibt jeden
 * hinzugefügten Fund einzeln an `fertig`, der Dialog bleibt dabei offen.
 */
export function HochladenDialog(props: {
  /** Null: ohne Thema, aus "Neue Session" bei Thema "Keine" (Ticket 68). */
  themaId: string | null;
  /** Ohne Thema und Session: Ordner und Unterordner entstehen in der Seitenleiste. */
  ordnerstruktur?: boolean;
  /** Ticket 681: bietet auch die Beispiel-PDFs zum Brotbacken an. */
  beispiele?: boolean;
  /** Ticket 709: die laufende Session, aus der die Person sucht. Ihre Kosten zählen zu ihr. */
  sessionId?: string;
  /** Ticket 709: öffnet den Reiter "Aus dem Web", ausgefüllt. */
  vorgabe?: EvidenzVorgabe | undefined;
  /**
   * Ticket 760: zeigt den Reiter "Bereits in Turned". `drin`: was schon im Material steht. `hinzufuegen` bekommt die
   * Auswahl, danach schliesst der Dialog.
   */
  bereits?: { drin: readonly string[]; hinzufuegen: (dokumente: DokumentMitOrt[]) => void | Promise<void> };
  schliessen: () => void;
  fertig: (ergebnisse: Ergebnis<DokumentHochgeladen>[]) => void;
}) {
  const t = useT();
  const [bereitsWahl, setBereitsWahl] = useState<DokumentMitOrt[]>([]);
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  /** Die einzeln gewählte Datei. Nur bei ihr gibt es die Wahl der Seiten und Transkript. */
  const datei = auswahl && !auswahl.ordner ? (auswahl.dateien[0]?.datei ?? null) : null;
  const [transkript, setTranskript] = useState<TranskriptAngabe | null>(null);
  /** Das Feld "Seiten", etwa "1-3, 7". Leer heisst das ganze PDF. */
  const [seitentext, setSeitentext] = useState("");
  const [nichtVertraulich, setNichtVertraulich] = useState(false);
  const [sendet, setSendet] = useState(false);
  const upload = useHochladen();
  const suche = useEvidenzSuche({
    aktiv: true,
    ort: { themaId: props.themaId, ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }) },
    vorgabe: props.vorgabe,
  });
  const imWeb = suche.reiter === "web";
  const bereits = suche.reiter === "bereits" ? props.bereits : undefined;
  const vomGeraet = !imWeb && !bereits;
  const montiert = useRef(true);
  useEffect(() => {
    montiert.current = true;
    return () => {
      montiert.current = false;
    };
  }, []);
  /** Warum der Dialog den Upload vor dem Senden abgelehnt hat, etwa eine Seite, die es im PDF nicht gibt. */
  const [abgelehnt, setAbgelehnt] = useState<string | null>(null);
  /** Nur .txt und .md lassen sich als Transkript angeben. */
  const textdatei = datei !== null && /\.(txt|md)$/i.test(datei.name);
  const pdf = datei !== null && artAusName(datei.name) === "pdf";
  const [probe, setProbe] = useState(false);
  const eigene = (auswahl?.dateien.length ?? 0) > 0;
  // Die Beispiel-PDFs kommen von Turned. Das Häkchen braucht es nur für eigene Dateien.
  const bereit = (eigene ? nichtVertraulich : probe) && !sendet && angabeVollstaendig(textdatei ? transkript : null);

  /** Schliesst nach Erfolg den Dialog, aber keinen, den die Person inzwischen neu geöffnet hat. */
  function zuEnde(ergebnisse: Ergebnis<DokumentHochgeladen>[]) {
    setSendet(false);
    if (montiert.current && hochgeladen(ergebnisse).length > 0) props.schliessen();
    props.fertig(ergebnisse);
  }

  async function beispieleHinzufuegen(): Promise<Ergebnis<DokumentHochgeladen>[]> {
    if (!probe) return [];
    const e = await probePdfsHinzufuegen(props.themaId);
    return e.ok ? e.wert.map((wert) => ({ ok: true as const, wert })) : [e];
  }

  /** Ticket 395: lädt die Dateien eines Ordners nacheinander hoch. Ordner entstehen erst mit ihrem ersten Dokument. */
  async function ordnerHochladen(gewaehlt: Auswahl) {
    setSendet(true);
    const beispiele = await beispieleHinzufuegen();
    /** Angelegte Ordner nach ihrem Pfad, etwa "Skripte/Teil 2". */
    const angelegt = new Map<string, string>();
    async function ordnerFuer(pfad: string[]): Promise<string | null> {
      let oben: string | null = null;
      for (let i = 1; i <= pfad.length; i++) {
        const schluessel = pfad.slice(0, i).join("/");
        let id = angelegt.get(schluessel);
        if (!id) {
          const neu = await ordnerAnlegen(pfad[i - 1] ?? "", oben);
          if (!neu.ok) return null;
          id = neu.wert.id;
          angelegt.set(schluessel, id);
        }
        oben = id;
      }
      return oben;
    }
    const ergebnisse = await upload.starten(props.themaId, gewaehlt.dateien.length, async (i, signal) => {
      const { datei: d, ordner } = gewaehlt.dateien[i] as Auswahl["dateien"][number];
      const ergebnis = await dokumentHochladen(props.themaId, d, true, null, null, signal);
      if (ergebnis.ok && props.ordnerstruktur && ordner.length > 0) {
        // Scheitert ein Ordner, bleibt das Dokument unter "Nicht zugeordnet".
        const ordnerId = await ordnerFuer(ordner);
        if (ordnerId) await dokumentEinordnen(ergebnis.wert.id, { ordnerId });
      }
      return ergebnis;
    });
    zuEnde([...beispiele, ...ergebnisse]);
  }

  async function hochladen() {
    if (auswahl?.ordner && bereit) {
      await ordnerHochladen(auswahl);
      return;
    }
    if (!bereit) return;
    setSendet(true);
    if (!datei) {
      zuEnde(await beispieleHinzufuegen());
      return;
    }
    setAbgelehnt(null);
    const geschnitten = pdf ? await ausschnittBilden(datei, seitentext, t) : { ok: true as const, datei, ausschnitt: null };
    if (!geschnitten.ok) {
      setSendet(false);
      setAbgelehnt(geschnitten.text);
      return;
    }
    const beispiele = await beispieleHinzufuegen();
    const ergebnisse = await upload.starten(props.themaId, 1, (_, signal) =>
      dokumentHochladen(props.themaId, geschnitten.datei, true, textdatei ? transkript : null, geschnitten.ausschnitt, signal),
    );
    zuEnde([...beispiele, ...ergebnisse]);
  }

  async function bereitsHinzufuegen() {
    setSendet(true);
    await props.bereits?.hinzufuegen(bereitsWahl);
    props.schliessen();
  }

  async function ausDemWeb(fund: Fund): Promise<string | null> {
    const e = await fundHinzufuegen(props.themaId, fund);
    if (!e.ok) return hochladenMeldung(e, t);
    props.fertig([e]);
    return null;
  }

  return (
    <DialogHintergrund>
      <div className={imWeb && suche.evidenz ? "dialog" : "dialog schmal"} role="dialog" aria-modal="true" aria-labelledby="upload-titel">
        <div className="dialog-kopf">
          <h3 id="upload-titel">{t("upload.titel")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("upload.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <Dokumentreiterzeile reiter={suche.reiter} waehlen={suche.setReiter} bereits={props.bereits !== undefined} />
        {imWeb && <AusDemWeb suche={suche} hinzufuegen={ausDemWeb} />}
        {bereits && <BereitsInTurned drin={bereits.drin} wahl={bereitsWahl} setWahl={setBereitsWahl} />}
        {vomGeraet && upload.zahl && <HochladenStand zahl={upload.zahl} abbrechen={upload.abbrechen} />}
        {vomGeraet && !upload.zahl && (
          <>
            <span className="erklaerung">{t("upload.erklaerung")}</span>
            <DateiWahl
              auswahl={auswahl}
              waehlen={(neu) => {
                setAuswahl(neu);
                setSeitentext("");
                setAbgelehnt(null);
              }}
            />
            {pdf && <Seitenwahl datei={datei} text={seitentext} aendern={setSeitentext} />}
            {textdatei && <TranskriptWahl angabe={transkript} aendern={setTranskript} />}
            {(eigene || !probe) && <NichtVertraulich an={nichtVertraulich} aendern={setNichtVertraulich} />}
            {props.beispiele && <ProbePdfWahl an={probe} aendern={setProbe} />}
            {abgelehnt && (
              <p className="fehler" role="alert">
                {abgelehnt}
              </p>
            )}
          </>
        )}
        {imWeb ? (
          <div className="dialog-fuss rechts">
            <button type="button" className="haupt" onClick={props.schliessen}>
              {t("evidenz.fertig")}
            </button>
          </div>
        ) : (
          <div className="dialog-fuss rechts">
            <button type="button" className="neben" onClick={props.schliessen}>
              {t(upload.zahl ? "upload.schliessen" : "upload.abbrechen")}
            </button>
            {bereits ? (
              <button type="button" className="haupt" disabled={bereitsWahl.length === 0 || sendet} onClick={() => void bereitsHinzufuegen()}>
                {t("bereits.hinzufuegen")}
              </button>
            ) : (
              <button type="button" className="haupt" disabled={!bereit} onClick={() => void hochladen()}>
                {t("upload.hochladen")}
              </button>
            )}
          </div>
        )}
      </div>
    </DialogHintergrund>
  );
}

export function dokumentIcon(d: Dokument): IconName {
  if (d.webadresse) return "public";
  return d.art === "pdf" ? "picture_as_pdf" : d.art === "transkript" ? "subtitles" : "description";
}

/** Öffnen lässt sich ein Dokument, sobald es eingelesen ist. Ein gescanntes PDF zeigt der Viewer trotzdem an. */
export function lesbar(d: Dokument): boolean {
  return d.status === "bereit" || (d.status === "ohne_textschicht" && d.art === "pdf");
}

/** Die Dokumente eines Themas, null bis zum ersten Laden. Fragt alle 2 s nach, solange eines eingelesen wird oder Bilder offen sind. */
export function useThemaDokumente(themaId: string): { liste: Dokument[] | null; neuLaden: () => void } {
  const [liste, setListe] = useState<Dokument[] | null>(null);
  const [stand, setStand] = useState(0);
  /** Etwa ein Dokument, das die Person in der Seitenleiste diesem Thema zuordnet. */
  const quellenstand = useStand("quellen");
  const liestEin = liste?.some((d) => d.status === "wird_eingelesen" || bilderOffen([d]) > 0) ?? false;

  useEffect(() => {
    let aktuell = true;
    void dokumenteLaden(themaId).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setListe(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [themaId, stand, quellenstand]);

  useEffect(() => {
    if (!liestEin) return;
    const zeit = setTimeout(() => {
      setStand((s) => s + 1);
    }, NACHSCHAUEN_MS);
    return () => {
      clearTimeout(zeit);
    };
  }, [liestEin, liste]);

  return {
    liste,
    neuLaden: () => {
      setStand((s) => s + 1);
    },
  };
}

/**
 * Abschnitt "Dokumente" der Themenseite: Liste mit Art, Seitenzahl und Stand des Einlesens, dazu das Plus zum Hochladen (Ticket 570).
 * Klick auf den Namen öffnet das Dokument.
 */
export function Dokumente(props: { themaId: string; melden: (text: string, stoerung?: boolean) => void; oeffnen: (d: Dokument) => void }) {
  const t = useT();
  const { liste, neuLaden } = useThemaDokumente(props.themaId);
  const [dialogOffen, setDialogOffen] = useState(false);
  const hinzufuegenName = t(useHinzufuegenName("start.erstellen.dokument"));

  return (
    <section className="flaeche" aria-labelledby="dokumente-titel">
      <div className="flaeche-titel">
        <h2 id="dokumente-titel" className="wachsen">
          {t("dokumente.titel")}
        </h2>
        <button
          type="button"
          className="kasten-plus"
          title={hinzufuegenName}
          aria-label={hinzufuegenName}
          onClick={() => {
            setDialogOffen(true);
          }}
        >
          <Icon name="add" groesse={20} />
        </button>
      </div>
      {liste?.length === 0 && <span className="leise klein">{t("dokumente.keine")}</span>}
      <ul className="dokumente loeschen-bei-maus">
        {(liste ?? []).map((d) => (
          <li key={d.id}>
            <div className="dokument-zeile">
              <Icon
                name={dokumentIcon(d)}
                groesse={17}
                className="dokument-art"
              />
              {lesbar(d) ? (
                <button
                  type="button"
                  className="dokument-name"
                  onClick={() => {
                    props.oeffnen(d);
                  }}
                >
                  {d.dateiname}
                </button>
              ) : (
                <span className="dokument-name">{d.dateiname}</span>
              )}
              <DokumentLoeschen
                id={d.id}
                dateiname={d.dateiname}
                themaId={props.themaId}
                auchIn={d.auchIn}
                geloescht={(ok) => {
                  props.melden(ok ? t(d.auchIn?.length ? "dokumente.aus_thema" : "leiste.nicht_zugeordnet.geloescht", { name: d.dateiname }) : t("fehler.allgemein"), !ok);
                  neuLaden();
                }}
              />
            </div>
            <span className="dokument-meta">
              {t(META[d.art], { n: String(d.seitenzahl) })}
              {d.status === "wird_eingelesen" && ` · ${t("dokumente.status.wird_eingelesen")}`}
              {d.bilder &&
                d.bilder.gelesen < d.bilder.seiten &&
                ` · ${
                  d.bilder.fertig
                    ? t("dokumente.bilder_ungelesen", { n: String(d.bilder.seiten - d.bilder.gelesen) })
                    : t("dokumente.bilder_laufen", { n: String(d.bilder.gelesen), von: String(d.bilder.seiten) })
                }`}
            </span>
            {(d.status === "ohne_textschicht" || d.status === "fehlgeschlagen") && (
              <Fehlermeldung
                text={t(d.status === "ohne_textschicht" ? "dokumente.status.ohne_textschicht" : "dokumente.status.fehlgeschlagen")}
                meldbar={d.status === "fehlgeschlagen"}
              />
            )}
          </li>
        ))}
      </ul>
      {dialogOffen && (
        <HochladenDialog
          themaId={props.themaId}
          schliessen={() => {
            setDialogOffen(false);
          }}
          fertig={(ergebnisse) => {
            const meldung = hochladenMeldungen(ergebnisse, t);
            props.melden(meldung.text, meldung.stoerung);
            if (hochgeladen(ergebnisse).length > 0) neuLaden();
          }}
        />
      )}
    </section>
  );
}
