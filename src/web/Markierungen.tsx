import { usePDFPageNumber, usePdf, usePdfJump, usePdfSelection } from "@anaralabs/lector";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { markierungFarbeSchema, type Markierung, type MarkierungFarbe, type Rechteck } from "../shared/schemas";
import { markierungAendern, markierungAnlegen, markierungenLaden, markierungLoeschen } from "./api";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { originalseite } from "../shared/seitenbereich";
import { SeitenlageKontext } from "./seitenversatz";
import { Icon } from "./Icon";
import { AnstreichKontext, Anstreichknoepfe, DokumentnameKontext } from "./Anstreichen";
import { useEscape } from "./escape";

/**
 * Markierungen und Notizen im PDF (04-oberflaeche.md, PDF-Viewer). Die Person markiert Text, im kleinen Menü wählt
 * sie eine Farbe und schreibt, wenn sie will, eine Notiz. turned speichert Seite, Rechtecke und Text, das PDF selbst
 * bleibt unverändert (01-architektur.md, "Markieren und Notizen").
 */

interface MarkierungenZustand {
  liste: Markierung[];
  anlegen: (m: Omit<Markierung, "id">) => Promise<boolean>;
  notizAendern: (id: string, notiz: string) => Promise<boolean>;
  loeschen: (id: string) => Promise<boolean>;
}

const MarkierungenKontext = createContext<MarkierungenZustand>({
  liste: [],
  anlegen: () => Promise.resolve(false),
  notizAendern: () => Promise.resolve(false),
  loeschen: () => Promise.resolve(false),
});

/** Lädt die Markierungen des Dokuments und gibt sie an Flächen, Menü und Liste darunter. */
export function MarkierungenAnbieter(props: { dokumentId: string; children: ReactNode }) {
  const [liste, setListe] = useState<Markierung[]>([]);
  const { dokumentId } = props;

  useEffect(() => {
    let gueltig = true;
    void markierungenLaden(dokumentId).then((ergebnis) => {
      if (gueltig && ergebnis.ok) setListe(ergebnis.wert);
    });
    return () => {
      gueltig = false;
    };
  }, [dokumentId]);

  async function anlegen(m: Omit<Markierung, "id">): Promise<boolean> {
    const ergebnis = await markierungAnlegen(dokumentId, m);
    if (!ergebnis.ok) return false;
    // Wie der Server ordnet: nach Seite, auf einer Seite die neue zuletzt.
    setListe((alt) => [...alt, ergebnis.wert].sort((a, b) => a.seite - b.seite));
    return true;
  }

  async function notizAendern(id: string, notiz: string): Promise<boolean> {
    const ergebnis = await markierungAendern(id, { notiz });
    if (!ergebnis.ok) return false;
    setListe((alt) => alt.map((m) => (m.id === id ? ergebnis.wert : m)));
    return true;
  }

  async function loeschen(id: string): Promise<boolean> {
    const ergebnis = await markierungLoeschen(id);
    if (!ergebnis.ok) return false;
    setListe((alt) => alt.filter((m) => m.id !== id));
    return true;
  }

  return (
    <MarkierungenKontext.Provider value={{ liste, anlegen, notizAendern, loeschen }}>
      {props.children}
    </MarkierungenKontext.Provider>
  );
}

/** Die Flächen aller Markierungen einer Seite, unter den Fundstellen der Suche. `data-nr` ist die Stelle in der Liste. */
export function Markierungsflaechen() {
  const seite = usePDFPageNumber();
  const { liste } = useContext(MarkierungenKontext);
  return (
    <>
      {liste.flatMap((m, nr) =>
        m.seite !== seite
          ? []
          : m.rechtecke.map((r, i) => (
              <div
                key={`${m.id}-${String(i)}`}
                className={`markierung ${m.farbe}`}
                data-nr={nr}
                title={m.notiz || undefined}
                style={{
                  position: "absolute",
                  top: `${String(r.top)}px`,
                  left: `${String(r.left)}px`,
                  width: `${String(r.width)}px`,
                  height: `${String(r.height)}px`,
                  pointerEvents: "none",
                  zIndex: 20,
                }}
              />
            )),
      )}
    </>
  );
}

/** Was die Person gerade markiert hat, festgehalten beim Loslassen der Maus. */
interface Auswahl {
  seite: number | null;
  rechtecke: Rechteck[];
  text: string;
  /** Stelle für das Menü im Fenster, unter der Auswahl. */
  x: number;
  y: number;
}

/**
 * Das kleine Menü nach dem Markieren: Farben, Notiz. Ein Klick auf eine Farbe speichert sofort. Mit "Notiz" öffnet
 * sich ein Feld, dann wählt der Klick auf eine Farbe nur die Farbe, und "Speichern" speichert.
 */
export function Markierungsmenue() {
  const t = useT();
  const viewport = usePdf((s) => s.viewportRef);
  const { getSelectionAsync, clearSelection } = usePdfSelection();
  const { anlegen } = useContext(MarkierungenKontext);
  // Ticket 263: In einer Session stehen unter den Farben "Zitieren" und "In die Mitschrift".
  const inSession = useContext(AnstreichKontext) !== null;
  const dokumentname = useContext(DokumentnameKontext);
  const [nr, setNr] = useState(0);
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  const [notizOffen, setNotizOffen] = useState(false);
  const [notiz, setNotiz] = useState("");
  const [farbe, setFarbe] = useState<MarkierungFarbe>("gruen");
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let imPdf = false;
    const runter = (e: PointerEvent) => {
      imPdf = e.button === 0 && e.target instanceof Node && (viewport.current?.contains(e.target) ?? false);
      if (imPdf) setAuswahl(null);
    };
    const hoch = () => {
      if (!imPdf) return;
      imPdf = false;
      requestAnimationFrame(() => {
        void getSelectionAsync()
          .then((s) => {
            const bereich = document.getSelection();
            if (!s?.text.trim() || !bereich || bereich.rangeCount === 0) return;
            const ort = bereich.getRangeAt(bereich.rangeCount - 1).getBoundingClientRect();
            const seiten = new Set(s.highlights.map((h) => h.pageNumber));
            const [seite] = seiten;
            setAuswahl({
              seite: seiten.size === 1 && seite !== undefined ? seite : null,
              rechtecke: s.highlights.map((h) => ({ left: h.left, top: h.top, width: h.width, height: h.height })),
              text: s.text,
              x: ort.left,
              y: ort.bottom + 8,
            });
            setNr((n) => n + 1);
            setNotizOffen(false);
            setNotiz("");
            setFehler(false);
          })
          // Die Auswahl hat sich geändert, während Lector sie las. Die nächste zählt.
          .catch(() => undefined);
      });
    };
    document.addEventListener("pointerdown", runter, true);
    document.addEventListener("pointerup", hoch, true);
    return () => {
      document.removeEventListener("pointerdown", runter, true);
      document.removeEventListener("pointerup", hoch, true);
    };
  }, [viewport, getSelectionAsync]);

  function schliessen() {
    setAuswahl(null);
    clearSelection();
  }
  useEscape(auswahl !== null, schliessen);

  if (!auswahl) return null;
  const { seite } = auswahl;

  async function speichern(mitFarbe: MarkierungFarbe) {
    if (!auswahl || seite === null) return;
    const ok = await anlegen({ seite, rechtecke: auswahl.rechtecke, text: auswahl.text, notiz: notiz.trim(), farbe: mitFarbe });
    if (ok) schliessen();
    else setFehler(true);
  }

  const farben = seite !== null && (
    <div className="markierungsmenue-zeile">
      {markierungFarbeSchema.options.map((f) => (
        <button
          key={f}
          type="button"
          className={`farbwahl ${f}`}
          title={t(`markierung.farbe.${f}`)}
          aria-label={t(`markierung.farbe.${f}`)}
          aria-pressed={notizOffen ? f === farbe : undefined}
          onClick={() => {
            if (notizOffen) setFarbe(f);
            else void speichern(f);
          }}
        />
      ))}
      {!notizOffen && (
        <button
          type="button"
          className="neben klein-knopf"
          onClick={() => {
            setNotizOffen(true);
          }}
        >
          {t("markierung.notiz")}
        </button>
      )}
    </div>
  );

  return (
    <div
      className={inSession ? "markierungsmenue anstreichleiste" : "markierungsmenue"}
      role="toolbar"
      aria-label={t("markierung.menue")}
      style={{ left: `${String(Math.max(8, Math.min(auswahl.x, window.innerWidth - (inSession ? 358 : 0))))}px`, top: `${String(auswahl.y)}px` }}
    >
      {seite === null && <span className="klein">{t("markierung.eine_seite")}</span>}
      {notizOffen ? (
        farben
      ) : (
        <Anstreichknoepfe
          key={nr}
          text={auswahl.text.trim()}
          quelle={{ art: "dokument", ...(dokumentname === null ? {} : { name: dokumentname }), ...(seite === null ? {} : { seite }) }}
          davor={farben || undefined}
          fertig={schliessen}
        />
      )}
      {seite !== null && (
        <>
          {notizOffen && (
            <>
              <textarea
                aria-label={t("markierung.notiz")}
                value={notiz}
                autoFocus
                onChange={(e) => {
                  setNotiz(e.target.value);
                }}
              />
              <div className="markierungsmenue-zeile rechts">
                <button type="button" className="neben klein-knopf" onClick={schliessen}>
                  {t("markierung.abbrechen")}
                </button>
                <button type="button" className="haupt klein-knopf" onClick={() => void speichern(farbe)}>
                  {t("markierung.speichern")}
                </button>
              </div>
            </>
          )}
          {fehler && <Fehlermeldung als="span" klasse="klein" text={t("markierung.fehler")} />}
        </>
      )}
      {(seite === null || !notizOffen) && (
        <button
          type="button"
          className="symbol"
          title={t("markierung.schliessen")}
          aria-label={t("markierung.schliessen")}
          onClick={schliessen}
        >
          <Icon name="close" groesse={18} />
        </button>
      )}
    </div>
  );
}

/** Die Markierungen neben dem PDF, mit Seite, Text und Notiz. Ein Klick springt zur Stelle. */
export function Markierungsliste(props: { children?: ReactNode }) {
  const t = useT();
  const { liste } = useContext(MarkierungenKontext);
  return (
    <aside className="markierungen">
      <span className="markierungen-titel">{t("markierung.liste")}</span>
      {liste.length === 0 && <p className="leise klein">{t("markierung.leer")}</p>}
      <ul aria-label={t("markierung.liste")}>
        {liste.map((m) => (
          <Listeneintrag key={m.id} markierung={m} />
        ))}
      </ul>
      {props.children}
    </aside>
  );
}

/** Ein Eintrag der Liste. ✎ öffnet die Notiz zum Bearbeiten, × löscht die Markierung. */
function Listeneintrag(props: { markierung: Markierung }) {
  const t = useT();
  const m = props.markierung;
  const { notizAendern, loeschen } = useContext(MarkierungenKontext);
  const { scrollToHighlightRects } = usePdfJump();
  const lage = useContext(SeitenlageKontext);
  const [entwurf, setEntwurf] = useState<string | null>(null);
  const [fehler, setFehler] = useState(false);

  async function speichern(notiz: string) {
    const ok = await notizAendern(m.id, notiz.trim());
    setFehler(!ok);
    if (ok) setEntwurf(null);
  }

  return (
    <li>
      <div className="markierung-zeile">
        <button
          type="button"
          className="wachsen"
          onClick={() => {
            scrollToHighlightRects(
              m.rechtecke.map((r) => ({ ...r, pageNumber: m.seite })),
              "pixels",
              "center",
            );
          }}
        >
          <span className={`farbpunkt ${m.farbe}`} aria-hidden="true" />
          <span className="treffer-seite">{t("markierung.seite", { n: String(originalseite(lage, m.seite)) })}</span>
          <span className="markierung-text">{m.text}</span>
        </button>
        <button
          type="button"
          className="symbol leise-symbol"
          title={t("markierung.notiz_bearbeiten")}
          aria-label={t("markierung.notiz_bearbeiten")}
          onClick={() => {
            setEntwurf(m.notiz);
          }}
        >
          <Icon name="edit" groesse={16} />
        </button>
        <button
          type="button"
          className="symbol leise-symbol"
          title={t("markierung.loeschen")}
          aria-label={t("markierung.loeschen")}
          onClick={() => {
            void loeschen(m.id).then((ok) => {
              setFehler(!ok);
            });
          }}
        >
          <Icon name="delete" groesse={18} />
        </button>
      </div>
      {entwurf === null ? (
        m.notiz && <p className="markierung-notiz">{m.notiz}</p>
      ) : (
        <div className="markierung-bearbeiten">
          <textarea
            aria-label={t("markierung.notiz")}
            value={entwurf}
            autoFocus
            onChange={(e) => {
              setEntwurf(e.target.value);
            }}
          />
          <div className="markierungsmenue-zeile rechts">
            <button
              type="button"
              className="neben klein-knopf"
              onClick={() => {
                setEntwurf(null);
              }}
            >
              {t("markierung.abbrechen")}
            </button>
            <button type="button" className="haupt klein-knopf" onClick={() => void speichern(entwurf)}>
              {t("markierung.speichern")}
            </button>
          </div>
        </div>
      )}
      {fehler && <Fehlermeldung als="span" klasse="klein" text={t("markierung.fehler")} />}
    </li>
  );
}
