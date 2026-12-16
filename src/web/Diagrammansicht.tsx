import { useCallback, useEffect, useRef, useState } from "react";
import type { Diagramm as DiagrammDaten, VerlinktVon } from "../shared/schemas";
import { diagrammAendern, diagrammLaden, inPapierkorbLegen, verlinktVonDiagramm } from "./api";
import { Loeschen } from "./Loeschen";
import { useSprache, useT } from "./sprache";
import { Diagramm } from "./TurnyFragen";
import { Fehlermeldung } from "./Meldefenster";
import { VerlinktVonAbschnitt } from "./Verlinkt";
import { Icon } from "./Icon";

/** Wie bei der Notiz: Gespeichert wird kurz nach der letzten Änderung. */
const SPEICHERN_NACH_MS = 600;

/**
 * Ein Diagramm unter Inhalte, Diagramme (Ticket 152), wie die Mockup-Ansicht "Notiz" für eine eigene Visualisierung:
 * Art, Titel, Mermaid-Code mit Link zur Syntax und Vorschau. Speichert ohne eigenen Knopf. "Löschen" legt es wie bei
 * Notizen in den Papierkorb (Ticket 99).
 */
export function Diagrammansicht(props: {
  id: string;
  herkunftOeffnen: (sessionId: string, nachrichtId: string) => void;
  geloescht: () => void;
}) {
  const t = useT();
  const [diagramm, setDiagramm] = useState<DiagrammDaten | null>(null);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    void diagrammLaden(props.id).then((e) => {
      if (e.ok) setDiagramm(e.wert);
      else setFehler(true);
    });
  }, [props.id]);

  if (fehler) return <main className="notiz"><Fehlermeldung text={t("fehler.allgemein")} /></main>;
  if (!diagramm) return <main className="notiz" aria-busy="true" />;
  return <Editor key={diagramm.id} diagramm={diagramm} herkunftOeffnen={props.herkunftOeffnen} geloescht={props.geloescht} />;
}

function Editor(props: {
  diagramm: DiagrammDaten;
  herkunftOeffnen: (sessionId: string, nachrichtId: string) => void;
  geloescht: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const { id, herkunft } = props.diagramm;
  const [titel, setTitel] = useState(props.diagramm.titel);
  const [code, setCode] = useState(props.diagramm.mermaid);
  const [stand, setStand] = useState<"gespeichert" | "offen" | "fehler" | null>(null);
  const offen = useRef<{ titel?: string; mermaid?: string }>({});
  const uhr = useRef<number | undefined>(undefined);

  const speichern = useCallback(() => {
    window.clearTimeout(uhr.current);
    const aenderung = offen.current;
    if (aenderung.titel === undefined && aenderung.mermaid === undefined) return;
    offen.current = {};
    void diagrammAendern(id, aenderung).then((e) => {
      if (e.ok) {
        // Kam seither eine Änderung dazu, bleibt sie offen bis zum nächsten Speichern.
        setStand(Object.keys(offen.current).length > 0 ? "offen" : "gespeichert");
        return;
      }
      offen.current = { ...aenderung, ...offen.current };
      setStand("fehler");
    });
  }, [id]);

  const vormerken = (aenderung: { titel?: string; mermaid?: string }) => {
    offen.current = { ...offen.current, ...aenderung };
    setStand("offen");
    window.clearTimeout(uhr.current);
    uhr.current = window.setTimeout(speichern, SPEICHERN_NACH_MS);
  };

  // Verlässt die Person die Ansicht, geht das Offene sofort weg.
  useEffect(() => speichern, [speichern]);

  // Ticket 220: die Notizen, die das Diagramm einbetten.
  const [verlinkt, setVerlinkt] = useState<VerlinktVon | undefined>(undefined);
  useEffect(() => {
    let aktuell = true;
    void verlinktVonDiagramm(id).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setVerlinkt(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [id]);

  const art = herkunft ? t("diagrammansicht.art.chat", { session: herkunft.session }) : t("diagrammansicht.art.eigen");
  return (
    <main className="notiz diagrammansicht">
      <div className="notiz-kopf">
        <span className="notiz-art">{art.toLocaleUpperCase(sprache)}</span>
        {stand === "gespeichert" && <span className="klein leise">{t("notiz.gespeichert")}</span>}
        {stand === "fehler" && <Fehlermeldung als="span" text={t("notiz.fehler_speichern")} />}
        <Loeschen
          frage="diagramm.loeschen_frage"
          loeschen={() => {
            speichern();
            return inPapierkorbLegen("diagramm", id);
          }}
          geloescht={props.geloescht}
        />
      </div>
      {herkunft && (
        <button
          type="button"
          className="notiz-herkunft"
          onClick={() => {
            props.herkunftOeffnen(herkunft.sessionId, herkunft.nachrichtId);
          }}
        >
          <Icon name="undo" groesse={16} />
          {t("notiz.herkunft", { session: herkunft.session })}
        </button>
      )}
      <input
        className="notiz-titel"
        value={titel}
        maxLength={200}
        placeholder={t("diagrammansicht.titel")}
        aria-label={t("diagrammansicht.titel")}
        onChange={(e) => {
          setTitel(e.target.value);
          vormerken({ titel: e.target.value });
        }}
      />
      <div className="diagrammansicht-code-kopf">
        <label htmlFor={`code-${id}`}>{t("diagrammansicht.code")}</label>
        <a href="https://mermaid.js.org/syntax/flowchart.html" target="_blank" rel="noreferrer">
          {t("diagrammansicht.syntax")}
        </a>
      </div>
      <textarea
        id={`code-${id}`}
        className="diagrammansicht-code"
        value={code}
        spellCheck={false}
        rows={8}
        onChange={(e) => {
          setCode(e.target.value);
          vormerken({ mermaid: e.target.value });
        }}
      />
      <section className="diagrammansicht-vorschau" aria-labelledby={`vorschau-${id}`}>
        <h2 id={`vorschau-${id}`}>{t("diagrammansicht.vorschau")}</h2>
        <Diagramm quelltext={code} />
      </section>
      <VerlinktVonAbschnitt liste={verlinkt} />
    </main>
  );
}
