import { createContext, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { abschnittAus, DIAGRAMM_EINBETTUNG, MITSCHRIFT_EINBETTUNG, NOTIZ_EINBETTUNG, SEITEN_EINBETTUNG } from "../shared/notiz-links";
import type { Mitschrift, Notiz, NotizBlock } from "../shared/schemas";
import { diagrammLaden, dokumentDatei, mitschriftLaden, notizLaden } from "./api";
import { ImPapierkorb, imPapierkorb, NotizLinkKontext } from "./NotizLink";
import { seiteZeichnen } from "./pdfjs";
import { useT } from "./sprache";
import { Diagramm } from "./TurnyFragen";

/**
 * Was eingebettete Notizen brauchen (Ticket 106). `vorfahren`: die IDs der Notizen, in denen dieser Text steckt, die
 * offene Notiz zuerst. Steht das Ziel einer Einbettung darunter, bettet sich eine Notiz selbst ein, und die Einbettung
 * zeigt einen Hinweis statt endlos zu laden. `Lesen` zeigt Blöcke nur lesend im Editor von turned; die Notizansicht
 * reicht ihn herein, weil der Editor diese Blöcke selbst im Schema trägt.
 */
export interface Einbettungen {
  vorfahren: readonly string[];
  Lesen: (props: { bloecke: NotizBlock[] }) => ReactNode;
}

export const EinbettungKontext = createContext<Einbettungen>({ vorfahren: [], Lesen: () => null });

/**
 * Block "eingebettete Notiz" (Ticket 106): eine eigene Notiz oder ein Abschnitt darin ab einer Überschrift. Der Block
 * nennt nur das Ziel, den Inhalt lädt er beim Zeigen, darum zeigt er immer den aktuellen Stand. Bearbeitet wird am
 * Ursprung: Ein Klick öffnet die Notiz, beim Abschnitt an seiner Überschrift.
 */
export const notizEinbettungBlock = createReactBlockSpec(
  { type: NOTIZ_EINBETTUNG, propSchema: { notizId: { default: "" }, ueberschriftId: { default: "" } }, content: "none" },
  { render: (props) => <NotizEingebettet notizId={props.block.props.notizId} ueberschriftId={props.block.props.ueberschriftId} /> },
);

/** Block "eingebettete Seite" (Ticket 106): eine Seite eines PDFs als Bild, gezeichnet mit PDF.js. Ein Klick öffnet den Viewer dort. */
export const seitenEinbettungBlock = createReactBlockSpec(
  { type: SEITEN_EINBETTUNG, propSchema: { dokumentId: { default: "" }, seite: { default: 0 } }, content: "none" },
  { render: (props) => <SeiteEingebettet dokumentId={props.block.props.dokumentId} seite={props.block.props.seite} /> },
);

/**
 * Block "eingebettete Mitschrift" (Ticket 220): eine Mitschrift oder ein Abschnitt daraus, ab einer Überschrift oder
 * einem der drei festen Abschnitte. Wie die eingebettete Notiz zeigt er den aktuellen Stand, bearbeitet wird am Ursprung.
 */
export const mitschriftEinbettungBlock = createReactBlockSpec(
  { type: MITSCHRIFT_EINBETTUNG, propSchema: { mitschriftId: { default: "" }, ueberschriftId: { default: "" } }, content: "none" },
  { render: (props) => <MitschriftEingebettet mitschriftId={props.block.props.mitschriftId} ueberschriftId={props.block.props.ueberschriftId} /> },
);

/** Block "eingebettetes Diagramm" (Ticket 220): ein gespeichertes Diagramm, gezeichnet, bei Fehler als Quelltext. */
export const diagrammEinbettungBlock = createReactBlockSpec(
  { type: DIAGRAMM_EINBETTUNG, propSchema: { diagrammId: { default: "" } }, content: "none" },
  { render: (props) => <DiagrammEingebettet diagrammId={props.block.props.diagrammId} /> },
);

/** Ein Klick auf einen Link oder Knopf in der Einbettung gehört diesem, nicht dem Öffnen der ganzen Einbettung. */
function eigenerKlick(e: MouseEvent): boolean {
  return e.target instanceof Element && e.target.closest("a, button") !== null;
}

function NotizEingebettet(props: { notizId: string; ueberschriftId: string }) {
  const t = useT();
  const { vorfahren, Lesen } = useContext(EinbettungKontext);
  const { oeffnen, imPapierkorb, wiederherstellen } = useContext(NotizLinkKontext);
  const schleife = vorfahren.includes(props.notizId);
  const geloescht = imPapierkorb.get(props.notizId);
  // null: lädt. "fehlt": Die Person hat die Notiz nicht (mehr).
  const [notiz, setNotiz] = useState<Notiz | "fehlt" | null>(null);
  const innen = useMemo(() => ({ vorfahren: [...vorfahren, props.notizId], Lesen }), [vorfahren, props.notizId, Lesen]);

  useEffect(() => {
    if (schleife || geloescht !== undefined || props.notizId === "") return;
    let aktuell = true;
    void notizLaden(props.notizId).then((ergebnis) => {
      if (aktuell) setNotiz(ergebnis.ok ? ergebnis.wert : "fehlt");
    });
    return () => {
      aktuell = false;
    };
  }, [props.notizId, schleife, geloescht]);

  const ziel = props.ueberschriftId === "" ? null : props.ueberschriftId;
  if (geloescht !== undefined) {
    return (
      <div className="einbettung hinweis" contentEditable={false}>
        <span className="notiz-link im-papierkorb">
          {geloescht || t("notiz.unbenannt")} · {t("link.im_papierkorb")}{" "}
          <button
            type="button"
            className="link"
            onClick={() => {
              void wiederherstellen(props.notizId);
            }}
          >
            {t("papierkorb.wiederherstellen")}
          </button>
        </span>
      </div>
    );
  }
  if (schleife) return <div className="einbettung hinweis" contentEditable={false}>{t("einbettung.schleife")}</div>;
  if (notiz === null) return <div className="einbettung hinweis" contentEditable={false}>{t("notiz.laedt")}</div>;
  if (notiz === "fehlt") return <div className="einbettung hinweis" contentEditable={false}>{t("notiz.link.fehlt")}</div>;

  const bloecke = ziel === null ? notiz.inhalt : abschnittAus(notiz.inhalt, ziel);
  const titel = notiz.titel || t("notiz.unbenannt");
  return (
    <div
      className="einbettung"
      contentEditable={false}
      onClick={(e) => {
        if (!eigenerKlick(e)) oeffnen(props.notizId, ziel);
      }}
    >
      <button
        type="button"
        className="einbettung-titel"
        onClick={() => {
          oeffnen(props.notizId, ziel);
        }}
      >
        {titel}
      </button>
      {bloecke === null ? (
        <p className="leise">{t("einbettung.abschnitt_fehlt")}</p>
      ) : (
        <EinbettungKontext value={innen}>
          <Lesen bloecke={bloecke} />
        </EinbettungKontext>
      )}
    </div>
  );
}

/** Breite der eingebetteten Seite auf dem Schirm, höchstens. Startwert ohne Evidenz, etwa die Breite einer Skizze. */
const SEITE_BREITE = 480;

function SeiteEingebettet(props: { dokumentId: string; seite: number }) {
  const t = useT();
  const { andere, zielOeffnen } = useContext(NotizLinkKontext);
  const flaeche = useRef<HTMLCanvasElement>(null);
  const [kaputt, setKaputt] = useState(false);
  const pdf = andere?.dokumente.find((d) => d.id === props.dokumentId);
  const imPdf = pdf ? props.seite - pdf.ersteSeite + 1 : 0;
  const gibtEs = pdf !== undefined && imPdf >= 1 && imPdf <= pdf.seitenzahl;

  useEffect(() => {
    const ziel = flaeche.current;
    if (!gibtEs || !ziel) return;
    const breite = Math.min(SEITE_BREITE, ziel.parentElement?.clientWidth ?? SEITE_BREITE);
    // Ticket 398: React ruft den Effekt in der Entwicklung zweimal auf. Das Aufräumen bricht das erste Zeichnen ab, sonst
    // wirft PDF.js beim zweiten, und die Seite zeigt "Ziel nicht gefunden".
    const abbruch = new AbortController();
    seiteZeichnen(ziel, dokumentDatei(props.dokumentId), imPdf, breite, abbruch.signal).catch(() => {
      if (!abbruch.signal.aborted) setKaputt(true);
    });
    return () => {
      abbruch.abort();
    };
  }, [gibtEs, props.dokumentId, imPdf]);

  if (andere === null) return <div className="einbettung hinweis" contentEditable={false}>{t("notiz.laedt")}</div>;
  const geloescht = pdf ? undefined : imPapierkorb(andere, { art: "dokumentseite", zielId: props.dokumentId, seite: props.seite }, t);
  if (geloescht) {
    return (
      <div className="einbettung hinweis" contentEditable={false}>
        <ImPapierkorb text={geloescht.text} dokumentId={geloescht.dokumentId} />
      </div>
    );
  }
  if (!pdf || !gibtEs || kaputt) return <div className="einbettung hinweis" contentEditable={false}>{t("link.fehlt")}</div>;
  const name = t("link.dokumentseite", { datei: pdf.dateiname, n: String(props.seite) });
  return (
    <button
      type="button"
      className="einbettung einbettung-seite"
      contentEditable={false}
      aria-label={name}
      onClick={() => {
        zielOeffnen({ art: "dokumentseite", zielId: props.dokumentId, seite: props.seite });
      }}
    >
      <canvas ref={flaeche} aria-hidden="true" />
      <span className="einbettung-titel">{name}</span>
    </button>
  );
}

function Hinweis(props: { children: ReactNode }) {
  return (
    <div className="einbettung hinweis" contentEditable={false}>
      {props.children}
    </div>
  );
}

/**
 * Ticket 220: Eine Mitschrift geht nur mit ihrer Session, ihrem Thema oder Ordner in den Papierkorb. Der Knopf sagt,
 * was er zurückholt, denn mit einem Thema kommt mehr zurück als die Mitschrift.
 */
function MitschriftEingebettet(props: { mitschriftId: string; ueberschriftId: string }) {
  const t = useT();
  const { vorfahren, Lesen } = useContext(EinbettungKontext);
  const { andere, zielOeffnen, andereWiederherstellen } = useContext(NotizLinkKontext);
  const ziel = andere?.mitschriften.find((m) => m.id === props.mitschriftId);
  // null: lädt. "fehlt": Die Person hat die Mitschrift nicht (mehr).
  const [mitschrift, setMitschrift] = useState<Mitschrift | "fehlt" | null>(null);
  const sessionId = ziel?.sessionId;

  useEffect(() => {
    if (sessionId === undefined) return;
    let aktuell = true;
    void mitschriftLaden(sessionId).then((ergebnis) => {
      if (aktuell) setMitschrift(ergebnis.ok ? ergebnis.wert : "fehlt");
    });
    return () => {
      aktuell = false;
    };
  }, [sessionId]);

  const notizId = mitschrift !== null && mitschrift !== "fehlt" ? mitschrift.notizId : null;
  const innen = useMemo(() => ({ vorfahren: notizId === null ? vorfahren : [...vorfahren, notizId], Lesen }), [vorfahren, notizId, Lesen]);

  if (andere === null) return <Hinweis>{t("notiz.laedt")}</Hinweis>;
  if (!ziel) {
    const geloescht = andere.papierkorb.mitschriften.find((m) => m.id === props.mitschriftId);
    if (!geloescht) return <Hinweis>{t("link.fehlt")}</Hinweis>;
    const { wurzel } = geloescht;
    return (
      <Hinweis>
        <span className="notiz-link im-papierkorb">
          {t("link.mitschrift", { name: geloescht.name })} · {t("link.im_papierkorb")}{" "}
          {wurzel && (
            <button
              type="button"
              className="link"
              onClick={() => {
                void andereWiederherstellen(wurzel.art, wurzel.id);
              }}
            >
              {t(`einbettung.wiederherstellen.${wurzel.art}`, { name: wurzel.name })}
            </button>
          )}
        </span>
      </Hinweis>
    );
  }
  if (mitschrift === null) return <Hinweis>{t("notiz.laedt")}</Hinweis>;
  if (mitschrift === "fehlt") return <Hinweis>{t("link.fehlt")}</Hinweis>;
  if (vorfahren.includes(mitschrift.notizId)) return <Hinweis>{t("einbettung.schleife")}</Hinweis>;

  const bloecke = props.ueberschriftId === "" ? mitschrift.inhalt : abschnittAus(mitschrift.inhalt, props.ueberschriftId);
  const oeffnen = () => {
    zielOeffnen({ art: "mitschrift", zielId: props.mitschriftId, seite: 0 });
  };
  return (
    <div
      className="einbettung"
      contentEditable={false}
      onClick={(e) => {
        if (!eigenerKlick(e)) oeffnen();
      }}
    >
      <button type="button" className="einbettung-titel" onClick={oeffnen}>
        {t("link.mitschrift", { name: ziel.name })}
      </button>
      {bloecke === null ? (
        <p className="leise">{t("einbettung.abschnitt_fehlt")}</p>
      ) : (
        <EinbettungKontext value={innen}>
          <Lesen bloecke={bloecke} />
        </EinbettungKontext>
      )}
    </div>
  );
}

function DiagrammEingebettet(props: { diagrammId: string }) {
  const t = useT();
  const { andere, zielOeffnen, andereWiederherstellen } = useContext(NotizLinkKontext);
  const ziel = andere?.diagramme.find((d) => d.id === props.diagrammId);
  const [code, setCode] = useState<{ mermaid: string } | "fehlt" | null>(null);
  const gibtEs = ziel !== undefined;

  useEffect(() => {
    if (!gibtEs) return;
    let aktuell = true;
    void diagrammLaden(props.diagrammId).then((ergebnis) => {
      if (aktuell) setCode(ergebnis.ok ? { mermaid: ergebnis.wert.mermaid } : "fehlt");
    });
    return () => {
      aktuell = false;
    };
  }, [gibtEs, props.diagrammId]);

  if (andere === null) return <Hinweis>{t("notiz.laedt")}</Hinweis>;
  if (!ziel) {
    const geloescht = andere.papierkorb.diagramme.find((d) => d.id === props.diagrammId);
    if (!geloescht) return <Hinweis>{t("link.fehlt")}</Hinweis>;
    return (
      <Hinweis>
        <span className="notiz-link im-papierkorb">
          {geloescht.titel || t("diagramm.unbenannt")} · {t("link.im_papierkorb")}{" "}
          <button
            type="button"
            className="link"
            onClick={() => {
              void andereWiederherstellen("diagramm", props.diagrammId);
            }}
          >
            {t("papierkorb.wiederherstellen")}
          </button>
        </span>
      </Hinweis>
    );
  }
  if (code === null) return <Hinweis>{t("notiz.laedt")}</Hinweis>;
  if (code === "fehlt") return <Hinweis>{t("link.fehlt")}</Hinweis>;
  const oeffnen = () => {
    zielOeffnen({ art: "diagramm", zielId: props.diagrammId, seite: 0 });
  };
  return (
    <div
      className="einbettung einbettung-diagramm"
      contentEditable={false}
      onClick={(e) => {
        if (!eigenerKlick(e)) oeffnen();
      }}
    >
      <button type="button" className="einbettung-titel" onClick={oeffnen}>
        {ziel.titel || t("diagramm.unbenannt")}
      </button>
      <Diagramm quelltext={code.mermaid} />
    </div>
  );
}
