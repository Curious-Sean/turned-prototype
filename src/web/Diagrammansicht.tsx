import { useEffect, useState } from "react";
import type { Diagramm as DiagrammDaten, VerlinktVon } from "../shared/schemas";
import { diagrammAendern, diagrammLaden, inPapierkorbLegen, verlinktVonDiagramm } from "./api";
import { Loeschen } from "./Loeschen";
import { istSvgDiagramm } from "../shared/svg-diagramm";
import { useT } from "./sprache";
import { Diagramm } from "./TurnyFragen";
import { Fehlermeldung } from "./Meldefenster";
import { VerlinktVonAbschnitt } from "./Verlinkt";
import { Icon } from "./Icon";
import { useSelbstspeicher } from "./selbstspeicher";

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
  const { id, herkunft } = props.diagramm;
  const [titel, setTitel] = useState(props.diagramm.titel);
  const [code, setCode] = useState(props.diagramm.mermaid);
  const [stand, setStand] = useState<"gespeichert" | "offen" | "fehler" | null>(null);
  const speicher = useSelbstspeicher<{ titel?: string; mermaid?: string }>(async (aenderung, verlassen) => {
    const e = await diagrammAendern(id, aenderung, verlassen);
    // Kam seither eine Änderung dazu, bleibt sie offen bis zum nächsten Speichern.
    setStand(!e.ok ? "fehler" : speicher.istOffen() ? "offen" : "gespeichert");
    return e.ok;
  });
  const vormerken = (aenderung: { titel?: string; mermaid?: string }) => {
    setStand("offen");
    speicher.vormerken(aenderung);
  };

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
        <span className="notiz-art">{art}</span>
        {stand === "gespeichert" && <span className="klein leise">{t("notiz.gespeichert")}</span>}
        {stand === "fehler" && <Fehlermeldung als="span" text={t("notiz.fehler_speichern")} />}
        <Loeschen
          frage="diagramm.loeschen_frage"
          loeschen={async () => {
            await speicher.speichern();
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
      {/* Ticket 602: Ein SVG von Turny hat keinen Code-Editor. Geändert wird es mit einer neuen Bitte. */}
      {!istSvgDiagramm(code) && (
        <>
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
        </>
      )}
      <section className="diagrammansicht-vorschau" aria-labelledby={`vorschau-${id}`}>
        <h2 id={`vorschau-${id}`}>{t("diagrammansicht.vorschau")}</h2>
        <Diagramm quelltext={code} />
      </section>
      <VerlinktVonAbschnitt liste={verlinkt} />
    </main>
  );
}
