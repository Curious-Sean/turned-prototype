import { useState, type SyntheticEvent } from "react";
import { ohneZitate } from "../shared/antwort";
import { diagrammArtSchema, type DiagrammArt, type DiagrammEingabe, type Nebenfrage, type TurnyEreignis } from "../shared/schemas";
import { nebenfrageSenden } from "./api";
import { mermaidZeichnen } from "./diagramm";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon, type IconName } from "./Icon";

// Ticket 120: "Turny fragen" wie im Mockup. Der Knopf öffnet "Turny soll …" mit zwei Wegen: als Diagramm erklären und
// eine Nebenfrage beantworten. Siehe 03-lernablauf.md, "Nebenfrage und Visualisieren".

/** Die zwei Wege hinter "Turny fragen". */
export type TurnyFragenWeg = "diagramm" | "nebenfrage";

/** Das Menü "Turny soll …" unter dem Knopf "Turny fragen". */
export function TurnyFragenMenue(props: { waehlen: (weg: TurnyFragenWeg) => void }) {
  const t = useT();
  return (
    <div className="menue turny-menue" role="menu" aria-label={t("turny_fragen.soll")}>
      <span className="turny-menue-titel">{t("turny_fragen.soll")}</span>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          props.waehlen("diagramm");
        }}
      >
        <Icon name="schema" groesse={18} className="menue-symbol" />
        {t("turny_fragen.diagramm")}
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          props.waehlen("nebenfrage");
        }}
      >
        <Icon name="contact_support" groesse={18} className="menue-symbol" />
        {t("turny_fragen.nebenfrage")}
      </button>
    </div>
  );
}

/**
 * Eine Zeile im Feld der Nebenfrage: von der Person rechts, von Turny links und grün, wie im Mockup. Turnys Marken
 * stehen hier als Text, ohne ihr Zitat (Ticket 130).
 */
interface Zeile {
  wer: "du" | "turny";
  text: string;
}

function zeilen(nebenfragen: Nebenfrage[]): Zeile[] {
  return nebenfragen.flatMap((n) => [
    { wer: "du" as const, text: n.frage },
    ...(n.rueckfrage === null ? [] : [{ wer: "turny" as const, text: ohneZitate(n.rueckfrage) }]),
    ...(n.gedanke === null ? [] : [{ wer: "du" as const, text: n.gedanke }]),
    ...(n.antwort === null ? [] : [{ wer: "turny" as const, text: ohneZitate(n.antwort) }]),
  ]);
}

/**
 * Das Feld der Nebenfrage, ausserhalb des Hauptchats. Turny fragt einmal zurück, was die Person selbst denkt, dann
 * antwortet er. `text`: vorausgefüllt, etwa aus "Turny fragen" von aussen. `geschickt`: lädt das Gespräch neu.
 */
export function Nebenfragefeld(props: {
  sessionId: string;
  nebenfragen: Nebenfrage[];
  text: string;
  schliessen: () => void;
  geschickt: () => Promise<void>;
}) {
  const t = useT();
  const [eingabe, setEingabe] = useState(props.text);
  const [laufend, setLaufend] = useState<{ eigene: string; turny: string } | null>(null);
  const [fehler, setFehler] = useState<boolean | "kein_schluessel">(false);

  async function senden(e: SyntheticEvent) {
    e.preventDefault();
    const text = eingabe.trim();
    if (text === "" || laufend) return;
    setFehler(false);
    setLaufend({ eigene: text, turny: "" });
    await nebenfrageSenden(props.sessionId, { text }, (ereignis: TurnyEreignis) => {
      if (ereignis.art === "stueck") setLaufend((l) => l && { ...l, turny: l.turny + ereignis.text });
      else if (ereignis.art === "fertig") setEingabe("");
      else if (ereignis.art === "fehler") setFehler(ereignis.code === "kein_schluessel" ? ereignis.code : true);
      else if (ereignis.art === "pausiert") setFehler(true);
    }).catch(() => {
      setFehler(true);
    });
    await props.geschickt();
    setLaufend(null);
  }

  const alle = [...zeilen(props.nebenfragen), ...(laufend ? [{ wer: "du" as const, text: laufend.eigene }] : [])];
  return (
    <section className="nebenfrage" aria-label={t("nebenfrage.titel")}>
      <div className="nebenfrage-kopf">
        <span className="nebenfrage-titel">{t("nebenfrage.titel")}</span>
        <span className="wachsen klein leise">{t("nebenfrage.ausserhalb")}</span>
        <button type="button" className="zug-rund" title={t("nebenfrage.schliessen")} aria-label={t("nebenfrage.schliessen")} onClick={props.schliessen}>
          <Icon name="close" groesse={18} />
        </button>
      </div>
      {alle.map((z, i) => (
        <div key={i} className={`nebenfrage-zeile nebenfrage-${z.wer}`}>
          {z.text}
        </div>
      ))}
      {laufend && <div className="nebenfrage-zeile nebenfrage-turny">{ohneZitate(laufend.turny) || t("schritt.schreibt")}</div>}
      <form className="nebenfrage-form" onSubmit={(e) => void senden(e)}>
        <input
          aria-label={t("nebenfrage.eingabe")}
          placeholder={t("nebenfrage.eingabe")}
          value={eingabe}
          onChange={(e) => {
            setEingabe(e.target.value);
          }}
        />
        <button className="haupt" type="submit" disabled={eingabe.trim() === "" || laufend !== null}>
          {t("nebenfrage.fragen")}
        </button>
      </form>
      {fehler && (
        <Fehlermeldung
          text={t(fehler === "kein_schluessel" ? "turny.kein_schluessel" : "turny.fehler")}
          meldbar={fehler !== "kein_schluessel"}
        />
      )}
    </section>
  );
}

/** Das Icon je Art wie im Mockup. */
const ART_SYMBOL: Record<DiagrammArt, IconName> = {
  ablauf: "account_tree",
  mindmap: "hub",
  sequenz: "swap_horiz",
  einordnen: "grid_view",
  zeitstrahl: "timeline",
  zustaende: "cycle",
};

/**
 * "Visualisieren als …" wie im Mockup: sechs Arten, das Feld "Worüber?" und "Erzeugen". `text`: vorausgefüllt, etwa von
 * aussen. `schritt`: der Name des laufenden Schritts, er gilt, wenn "Worüber?" leer bleibt.
 */
export function Visualisierungsauswahl(props: {
  text: string;
  schritt: string | null;
  erzeugen: (eingabe: DiagrammEingabe) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const [art, setArt] = useState<DiagrammArt>("ablauf");
  const [worueber, setWorueber] = useState(props.text);
  return (
    <section className="visualisieren" aria-label={t("diagramm.titel")}>
      <div className="nebenfrage-kopf">
        <span className="nebenfrage-titel wachsen">{t("diagramm.titel")}</span>
        <button type="button" className="zug-rund" title={t("nebenfrage.schliessen")} aria-label={t("nebenfrage.schliessen")} onClick={props.schliessen}>
          <Icon name="close" groesse={18} />
        </button>
      </div>
      <div className="visualisieren-arten">
        {diagrammArtSchema.options.map((a) => (
          <button
            key={a}
            type="button"
            className="visualisieren-art"
            aria-pressed={art === a}
            aria-label={t(`diagramm.art.${a}`)}
            onClick={() => {
              setArt(a);
            }}
          >
            <Icon name={ART_SYMBOL[a]} groesse={18} className="menue-symbol" />
            <span>
              <span className="visualisieren-name">{t(`diagramm.art.${a}`)}</span>
              <span className="klein leise">{t(`diagramm.art.${a}_hilfe`)}</span>
            </span>
          </button>
        ))}
      </div>
      <form
        className="nebenfrage-form"
        onSubmit={(e) => {
          e.preventDefault();
          props.erzeugen({ art, worueber: worueber.trim() });
        }}
      >
        <input
          aria-label={t("diagramm.worueber", { schritt: props.schritt ?? "" })}
          placeholder={t("diagramm.worueber", { schritt: props.schritt ?? "" })}
          value={worueber}
          onChange={(e) => {
            setWorueber(e.target.value);
          }}
        />
        <button className="haupt" type="submit">
          {t("diagramm.erzeugen")}
        </button>
      </form>
      <span className="klein leise">{t("diagramm.hinweis")}</span>
    </section>
  );
}

/** Ein Diagramm von Turny im Gespräch. Rendert Pele nicht, steht der Mermaid-Text da (04-oberflaeche.md). */
export function Diagramm(props: { quelltext: string }) {
  const t = useT();
  const zeichnung = mermaidZeichnen(props.quelltext);
  if (zeichnung.art === "quelltext") return <pre className="diagramm-quelltext">{zeichnung.quelltext}</pre>;
  // Pele maskiert jeden Text im SVG, das Diagramm enthält also kein HTML aus Turnys Antwort.
  return <div className="diagramm" role="img" aria-label={t("diagramm.bild")} dangerouslySetInnerHTML={{ __html: zeichnung.svg }} />;
}
