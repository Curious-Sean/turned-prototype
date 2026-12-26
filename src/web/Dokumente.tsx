import { useEffect, useState, type DragEvent } from "react";
import { zeitstempelformatSchema, zeitstempelPositionSchema, type Dokument, type Dokumentart, type DokumentHochgeladen } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { dokumentEinordnen, dokumentHochladen, dokumenteLaden, ordnerAnlegen, type Ergebnis, type TranskriptAngabe } from "./api";
import { ausGezogenem, ausOrdnerwahl, einzelneDatei, seitenzahl, type Auswahl } from "./hochladeauswahl";
import { DokumentLoeschen } from "./DokumentLoeschen";
import { useT } from "./sprache";
import { eigeneBildseiten, pdfSchneiden, pdfSeitenzahl } from "../shared/pdf-schneiden";
import { bereichPruefen } from "../shared/seitenbereich";
import { Fehlermeldung } from "./Meldefenster";
import { Icon, type IconName } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/** Bis zu so vielen Seiten geht ein Dokument ganz in den Kontext, darüber sucht Turny darin (01-architektur.md). */
const GANZ_IM_KONTEXT = 30;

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
 * Die Meldung nach einem Upload, wie im Mockup: Art, Seitenzahl und ob das Dokument ganz in den Kontext geht. Fand der
 * Code in einem Transkript keine Zeitmarke, steht ein Hinweis dahinter.
 */
export function hochladenMeldung(
  ergebnis: Ergebnis<DokumentHochgeladen>,
  t: (s: Schluessel, werte?: Record<string, string>) => string,
): string {
  if (!ergebnis.ok) {
    const schluessel = ergebnis.code ? FEHLER[ergebnis.code] : undefined;
    return t(schluessel ?? "fehler.allgemein");
  }
  const d = ergebnis.wert;
  const werte = { art: t(ART[d.art]), n: String(d.seitenzahl) };
  const meldung = t(d.seitenzahl > GANZ_IM_KONTEXT ? "upload.ok.gross" : "upload.ok.kontext", werte);
  return d.ohneZeitmarken ? `${meldung}. ${t("upload.hinweis.ohne_zeitmarken")}` : meldung;
}

/**
 * Ticket 72: Ein Upload ist eine Störung, wenn er scheitert und der Grund keiner ist, den die Person mit einer anderen
 * Datei selbst behebt. Nur dann trägt die Einblendung den Knopf "Melden".
 */
export function hochladenStoerung(ergebnis: Ergebnis<DokumentHochgeladen>): boolean {
  return !ergebnis.ok && !(ergebnis.code && FEHLER[ergebnis.code]);
}

/**
 * Ticket 395: eine Meldung für alle Uploads eines Dialogs. Eine einzelne Datei meldet wie bisher, ein Ordner die Zahl
 * der hochgeladenen Dateien und dahinter den ersten Fehler.
 */
export function hochladenMeldungen(
  ergebnisse: readonly Ergebnis<DokumentHochgeladen>[],
  t: (s: Schluessel, werte?: Record<string, string>) => string,
): { text: string; stoerung: boolean } {
  const stoerung = ergebnisse.some(hochladenStoerung);
  const [erstes] = ergebnisse;
  if (ergebnisse.length === 1 && erstes) return { text: hochladenMeldung(erstes, t), stoerung };
  const fehler = ergebnisse.find((e) => !e.ok);
  const text = t("upload.ordner.fertig", { n: String(ergebnisse.filter((e) => e.ok).length), von: String(ergebnisse.length) });
  return { text: fehler ? `${text}. ${hochladenMeldung(fehler, t)}` : text, stoerung };
}

/** Die hochgeladenen Dokumente aus den Ergebnissen eines Dialogs. */
export function hochgeladen(ergebnisse: readonly Ergebnis<DokumentHochgeladen>[]): DokumentHochgeladen[] {
  return ergebnisse.flatMap((e) => (e.ok ? [e.wert] : []));
}

/** Art der Datei nach ihrer Endung, wie der Server sie ohne Angabe bestimmt. */
function artAusName(name: string): Dokumentart {
  const klein = name.toLowerCase();
  if (klein.endsWith(".pdf")) return "pdf";
  return klein.endsWith(".txt") || klein.endsWith(".md") ? "text" : "transkript";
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
            accept=".pdf,.txt,.vtt,.srt,.md"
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

/** Was die Person in "von Seite" und "bis Seite" tippt. Leer heisst: vom Anfang oder bis zum Ende des PDFs. */
export interface BereichEingabe {
  von: string;
  bis: string;
}

/**
 * Zwei schlichte Zahlenfelder "von Seite" und "bis Seite" unter der Dateiwahl, nur bei einem PDF (Ticket 66). Beide leer
 * heisst: das ganze PDF. Das Mockup hat sie nicht, siehe Ticket.
 */
function SeitenbereichWahl(props: { bereich: BereichEingabe; aendern: (bereich: BereichEingabe) => void }) {
  const t = useT();
  const { bereich, aendern } = props;
  return (
    <div className="seitenbereich">
      <label className="feld">
        <span className="feldname">{t("upload.von_seite")}</span>
        <input
          type="number"
          min={1}
          step={1}
          value={bereich.von}
          onChange={(e) => {
            aendern({ ...bereich, von: e.target.value });
          }}
        />
      </label>
      <label className="feld">
        <span className="feldname">{t("upload.bis_seite")}</span>
        <input
          type="number"
          min={1}
          step={1}
          value={bereich.bis}
          onChange={(e) => {
            aendern({ ...bereich, bis: e.target.value });
          }}
        />
      </label>
    </div>
  );
}

/** Ein eigenes Format braucht ein Beispiel mit mindestens einer Ziffer, sonst lehnt der Server ab. */
function angabeVollstaendig(angabe: TranskriptAngabe | null): boolean {
  return angabe?.zeitstempelformat !== "eigen" || /\d/.test(angabe.zeitstempelBeispiel);
}

/**
 * Dialog "Dokument hinzufügen". "Hochladen" geht erst mit Datei und Häkchen. Lädt ins Thema `themaId` und gibt die
 * Ergebnisse an `fertig`, je hochgeladene Datei eines. Die Themenseite und "Neue Session" (Ticket 60) öffnen ihn.
 * Ticket 395: Ein Ordner geht flach ins Thema oder in die Session. Mit `ordnerstruktur` legt der Dialog die Ordner des
 * gewählten Ordners in der Seitenleiste an und die Dokumente hinein.
 */
export function HochladenDialog(props: {
  /** Null: ohne Thema, aus "Neue Session" bei Thema "Keine" (Ticket 68). */
  themaId: string | null;
  /** Ohne Thema und Session: Ordner und Unterordner entstehen in der Seitenleiste. */
  ordnerstruktur?: boolean;
  schliessen: () => void;
  fertig: (ergebnisse: Ergebnis<DokumentHochgeladen>[]) => void;
}) {
  const t = useT();
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  /** Die einzeln gewählte Datei. Nur bei ihr gibt es Seitenbereich und Transkript. */
  const datei = auswahl && !auswahl.ordner ? (auswahl.dateien[0]?.datei ?? null) : null;
  const [transkript, setTranskript] = useState<TranskriptAngabe | null>(null);
  const [bereich, setBereich] = useState<BereichEingabe>({ von: "", bis: "" });
  const [nichtVertraulich, setNichtVertraulich] = useState(false);
  const [sendet, setSendet] = useState(false);
  /** Warum der Dialog den Upload vor dem Senden abgelehnt hat, etwa ein Seitenbereich ausserhalb des PDFs. */
  const [abgelehnt, setAbgelehnt] = useState<string | null>(null);
  /** Nur .txt und .md lassen sich als Transkript angeben. */
  const textdatei = datei !== null && artAusName(datei.name) === "text";
  const pdf = datei !== null && artAusName(datei.name) === "pdf";
  const bereit =
    (auswahl?.dateien.length ?? 0) > 0 && nichtVertraulich && !sendet && angabeVollstaendig(textdatei ? transkript : null);

  /** Ticket 395: lädt die Dateien eines Ordners nacheinander hoch. Ordner entstehen erst mit ihrem ersten Dokument. */
  async function ordnerHochladen(gewaehlt: Auswahl) {
    setSendet(true);
    const ergebnisse: Ergebnis<DokumentHochgeladen>[] = [];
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
    for (const { datei: d, ordner } of gewaehlt.dateien) {
      const ergebnis = await dokumentHochladen(props.themaId, d, true);
      ergebnisse.push(ergebnis);
      if (ergebnis.ok && props.ordnerstruktur && ordner.length > 0) {
        // Scheitert ein Ordner, bleibt das Dokument unter "Nicht zugeordnet".
        const ordnerId = await ordnerFuer(ordner);
        if (ordnerId) await dokumentEinordnen(ergebnis.wert.id, { ordnerId });
      }
    }
    setSendet(false);
    props.fertig(ergebnisse);
  }

  async function hochladen() {
    if (auswahl?.ordner && bereit) {
      await ordnerHochladen(auswahl);
      return;
    }
    if (!datei || !bereit) return;
    setSendet(true);
    setAbgelehnt(null);
    let senden: File = datei;
    let ausschnitt: { ersteSeite: number; bildseiten: number[] } | null = null;
    if (pdf && (bereich.von.trim() !== "" || bereich.bis.trim() !== "")) {
      const daten = new Uint8Array(await datei.arrayBuffer());
      const seitenzahl = await pdfSeitenzahl(daten);
      if (seitenzahl === null) {
        setSendet(false);
        setAbgelehnt(t("upload.fehler.datei_unlesbar"));
        return;
      }
      const geprueft = bereichPruefen(bereich, seitenzahl);
      if (!geprueft.ok) {
        setSendet(false);
        setAbgelehnt(
          geprueft.grund === "ausserhalb"
            ? t("upload.fehler.seitenbereich_ausserhalb", { n: String(seitenzahl) })
            : t("upload.fehler.seitenbereich_verkehrt"),
        );
        return;
      }
      // Nur der Bereich verlässt den Rechner. Die Seiten mit eigenem Bild bestimmt der Browser am ganzen PDF, nur er
      // sieht, ob ein Logo auch ausserhalb des Bereichs wiederkehrt. Ein Bereich über das ganze PDF ist das ganze PDF.
      const gewaehlt = geprueft.bereich;
      if (gewaehlt && (gewaehlt.von > 1 || gewaehlt.bis < seitenzahl)) {
        try {
          const [geschnitten, bildseiten] = await Promise.all([pdfSchneiden(daten, gewaehlt), eigeneBildseiten(daten, gewaehlt)]);
          senden = new File([new Uint8Array(geschnitten)], datei.name, { type: datei.type });
          ausschnitt = { ersteSeite: gewaehlt.von, bildseiten };
        } catch {
          setSendet(false);
          setAbgelehnt(t("upload.fehler.datei_unlesbar"));
          return;
        }
      }
    }
    const ergebnis = await dokumentHochladen(props.themaId, senden, true, textdatei ? transkript : null, ausschnitt);
    setSendet(false);
    props.fertig([ergebnis]);
  }

  return (
    <DialogHintergrund>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="upload-titel">
        <div className="dialog-kopf">
          <h3 id="upload-titel">{t("upload.titel")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("upload.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <span className="erklaerung">{t("upload.erklaerung")}</span>
        <DateiWahl auswahl={auswahl} waehlen={setAuswahl} />
        {pdf && <SeitenbereichWahl bereich={bereich} aendern={setBereich} />}
        {textdatei && <TranskriptWahl angabe={transkript} aendern={setTranskript} />}
        <NichtVertraulich an={nichtVertraulich} aendern={setNichtVertraulich} />
        {abgelehnt && (
          <p className="fehler" role="alert">
            {abgelehnt}
          </p>
        )}
        <div className="dialog-fuss rechts">
          <button type="button" className="neben" onClick={props.schliessen}>
            {t("upload.abbrechen")}
          </button>
          <button
            type="button"
            className="haupt"
            disabled={!bereit}
            onClick={() => void hochladen()}
          >
            {t("upload.hochladen")}
          </button>
        </div>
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

/**
 * Abschnitt "Dokumente" der Themenseite: Liste mit Art, Seitenzahl und Stand des Einlesens, dazu "PDF / Transkript".
 * Klick auf den Namen öffnet das Dokument. Die Abdeckung bleibt bei 0 %, bis Sessions Seiten bearbeiten.
 */
export function Dokumente(props: { themaId: string; melden: (text: string, stoerung?: boolean) => void; oeffnen: (d: Dokument) => void }) {
  const t = useT();
  const [liste, setListe] = useState<Dokument[] | null>(null);
  const [dialogOffen, setDialogOffen] = useState(false);
  const [stand, setStand] = useState(0);
  const liestEin = liste?.some((d) => d.status === "wird_eingelesen") ?? false;

  useEffect(() => {
    let aktuell = true;
    void dokumenteLaden(props.themaId).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setListe(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId, stand]);

  // Solange ein Dokument eingelesen wird, fragt die Liste alle 2 s nach.
  useEffect(() => {
    if (!liestEin) return;
    const zeit = setTimeout(() => {
      setStand((s) => s + 1);
    }, NACHSCHAUEN_MS);
    return () => {
      clearTimeout(zeit);
    };
  }, [liestEin, liste]);

  return (
    <section className="flaeche" aria-labelledby="dokumente-titel">
      <div className="flaeche-titel">
        <h2 id="dokumente-titel" className="wachsen">
          {t("dokumente.titel")}
        </h2>
        <button
          type="button"
          className="neben klein-knopf"
          onClick={() => {
            setDialogOffen(true);
          }}
        >
          <Icon name="upload" groesse={16} />
          {t("dokumente.hochladen")}
        </button>
      </div>
      <span className="klein leise">{t("dokumente.abdeckung")}</span>
      <ul className="dokumente">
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
              <span className="dokument-anteil">{t("dokumente.anteil", { n: "0" })}</span>
              <DokumentLoeschen
                id={d.id}
                dateiname={d.dateiname}
                geloescht={(ok) => {
                  props.melden(ok ? t("leiste.nicht_zugeordnet.geloescht", { name: d.dateiname }) : t("fehler.allgemein"), !ok);
                  setStand((s) => s + 1);
                }}
              />
            </div>
            <div className="abdeckung">
              <div style={{ width: "0%" }} />
            </div>
            <span className="dokument-meta">
              {t(META[d.art], { n: String(d.seitenzahl) })}
              {d.status === "wird_eingelesen" && ` · ${t("dokumente.status.wird_eingelesen")}`}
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
            if (hochgeladen(ergebnisse).length === 0) return;
            setDialogOffen(false);
            setStand((s) => s + 1);
          }}
        />
      )}
    </section>
  );
}
