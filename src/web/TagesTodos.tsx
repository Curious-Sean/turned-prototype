import { useCallback, useEffect, useState } from "react";
import type { InhaltEintrag, Ordner, TagesTodos as Stand, ThemaKurz } from "../shared/schemas";
import { stufeBeimZurueckholen, todosOrdnen } from "../shared/todos";
import {
  geoeffnetMelden,
  tagesSchritteVorschlagen,
  tagesTodoAufteilen,
  tagesTodosLaden,
  tagesTodosZurueckholen,
  todoAendern,
  type Ergebnis,
} from "./api";
import { useEinstellungen } from "./Einstellungen";
import { Icon } from "./Icon";
import { Fehlermeldung } from "./Meldefenster";
import { useT } from "./sprache";
import { Todoliste, usePrioritaetRand, ZustandKnopf, ZustandRing } from "./Todos";
import { DialogHintergrund } from "./DialogHintergrund";

/** So lange muss Turned offen sein, damit es als Öffnen zählt (04-oberflaeche.md, "Tages-Todos", "Zurückholen"). */
export const OEFFNEN_MS = 60_000;

/**
 * Ticket 359: Ist Turned seit einer Minute offen, meldet die Seite das dem Server, einmal pro Laden der Seite. Erst dann
 * gehen graue Tages-Todos, die die Person liegen lässt, bei Tagesende in den Papierkorb. Wer kürzer öffnet, zählt nicht.
 */
export function useGeoeffnet(): void {
  useEffect(() => {
    const zeit = window.setTimeout(() => void geoeffnetMelden(), OEFFNEN_MS);
    return () => {
      window.clearTimeout(zeit);
    };
  }, []);
}

/** Ticket 360: eine Rückfrage nach dem Zurückholen, siehe `stufeBeimZurueckholen`. */
type Rueckfrage = { art: "anpassen" | "aufteilen_frage" | "aufteilen_pflicht"; todo: InhaltEintrag };

function zurueckholungen(x: InhaltEintrag): number {
  return x.todo?.tagesTodo?.zurueckholungen ?? 0;
}

/** Lädt die Tages-Todos neu, sobald sich `neu` oder "Tag endet um" ändert. */
function useTagesTodos(neu: number) {
  const { tagEndetUm } = useEinstellungen();
  const [stand, setStand] = useState<Stand | null>(null);
  const [fehler, setFehler] = useState(false);
  const [fragen, setFragen] = useState<Rueckfrage[]>([]);
  const uebernehmen = useCallback((e: Ergebnis<Stand>) => {
    setFehler(!e.ok);
    if (e.ok) setStand(e.wert);
  }, []);
  const laden = useCallback(() => {
    void tagesTodosLaden().then(uebernehmen);
  }, [uebernehmen]);
  useEffect(laden, [laden, neu, tagEndetUm]);
  /**
   * Ticket 360: Was beim sechsten Mal zurückkäme, holt der Server nicht zurück; dafür öffnet sich das Aufteilen. Nach dem
   * vierten und fünften Mal folgt eine Rückfrage. Mehrere stehen nacheinander an, etwa nach "Alle zurückholen".
   */
  const zurueckholen = (eintraege: InhaltEintrag[]) => {
    const pflicht = eintraege.filter((x) => stufeBeimZurueckholen(zurueckholungen(x) + 1) === "aufteilen_pflicht");
    const frei = eintraege.filter((x) => !pflicht.includes(x));
    const spaeter: Rueckfrage[] = pflicht.map((todo) => ({ art: "aufteilen_pflicht", todo }));
    if (frei.length === 0) {
      setFragen((f) => [...f, ...spaeter]);
      return;
    }
    const ids = new Set(frei.map((x) => x.id));
    void tagesTodosZurueckholen([...ids]).then((e) => {
      uebernehmen(e);
      const geholt: Rueckfrage[] = e.ok
        ? e.wert.heute.flatMap((todo) => {
            const art = stufeBeimZurueckholen(zurueckholungen(todo));
            return ids.has(todo.id) && (art === "anpassen" || art === "aufteilen_frage") ? [{ art, todo }] : [];
          })
        : [];
      setFragen((f) => [...f, ...geholt, ...spaeter]);
    });
  };
  const ersetzen = (todo: InhaltEintrag) => {
    setStand((s) => s && { ...s, heute: s.heute.map((x) => (x.id === todo.id ? todo : x)) });
  };
  const rueckfrage = fragen[0] && (
    <RueckfrageFenster
      key={`${fragen[0].art}:${fragen[0].todo.id}`}
      frage={fragen[0]}
      fertig={(e) => {
        if (e) uebernehmen(e);
        setFragen((f) => f.slice(1));
      }}
      geaendert={laden}
    />
  );
  return { stand, fehler, setFehler, laden, zurueckholen, ersetzen, rueckfrage };
}

/** Die grauen Tages-Todos früherer Tage, je mit "Zurückholen", dazu "Alle zurückholen". */
function Graue(props: { grau: InhaltEintrag[]; zurueckholen: (eintraege: InhaltEintrag[]) => void }) {
  const t = useT();
  if (props.grau.length === 0) return null;
  return (
    <div className="tages-todos-grau">
      <ul aria-label={t("tages_todo.grau")}>
        {props.grau.map((x) => (
          <li key={x.id} className="todo-zeile grau">
            <ZustandRing zustand="offen" fluechtig="grau" />
            <span className="inhalte-liste-titel">{x.titel}</span>
            <button
              type="button"
              className="zug-weiter zurueckholen"
              title={t("tages_todo.zurueckholen")}
              aria-label={t("tages_todo.zurueckholen_name", { titel: x.titel })}
              onClick={() => {
                props.zurueckholen([x]);
              }}
            >
              <Icon name="skip_next" groesse={20} />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="link"
        onClick={() => {
          props.zurueckholen(props.grau);
        }}
      >
        {t("tages_todo.alle_zurueckholen")}
      </button>
    </div>
  );
}

/**
 * Ticket 359, entschieden am 22.12.2026 vom Gründer: die Lasche unten am Kasten "Todos" auf "Heute", wie "Session
 * anpassen" unten am Eingabefeld. Sie trägt das Symbol `today` und die Zahl der offenen Tages-Todos und klappt ihre Liste
 * unter dem Kasten auf. Gibt es graue Tages-Todos, steht sie offen: Sie verfallen sonst ungesehen (Rückfrage bei Fable).
 */
export function TagesTodosLasche(props: { neu: number }) {
  const t = useT();
  const { stand, fehler, setFehler, zurueckholen, ersetzen, rueckfrage } = useTagesTodos(props.neu);
  const [offen, setOffen] = useState<boolean | null>(null);
  const rand = usePrioritaetRand();
  const grau = stand?.grau ?? [];
  const heute = todosOrdnen(stand?.heute ?? []);
  const sichtbar = offen ?? grau.length > 0;
  const zahl = heute.filter((x) => x.todo?.zustand !== "erledigt").length;
  // Die Zahl steht dunkelgrün wie bei "Im Kontext der Session": Der Text wird an der Zahl geteilt.
  const [vor, nach] = t("tages_todo.lasche", { zahl: "\u0001" }).split("\u0001");
  return (
    <div className={sichtbar ? "tages-todos-lasche offen" : "tages-todos-lasche"}>
      <button
        type="button"
        className="lasche"
        aria-expanded={sichtbar}
        onClick={() => {
          setOffen(!sichtbar);
        }}
      >
        <span>{vor}</span>
        <span className="lasche-zahl">{zahl}</span>
        {nach && <span>{nach}</span>}
        <Icon name="expand_less" groesse={18} className="lasche-pfeil" />
      </button>
      {sichtbar && stand && (
        <div className="tages-todos-liste">
          {fehler && <Fehlermeldung text={t("fehler.allgemein")} meldbar />}
          {heute.length === 0 && grau.length === 0 && <span className="leise klein">{t("tages_todo.leer")}</span>}
          {heute.length > 0 && (
            <ul aria-label={t("tages_todo.liste")}>
              {heute.map((x) => (
                <li key={x.id} className={`todo-zeile todo-kopf todo-rand ${x.todo?.zustand ?? "offen"}`} {...rand(x.todo?.todoPrioritaet)}>
                  <ZustandKnopf
                    todo={x}
                    geaendert={ersetzen}
                    fehler={() => {
                      setFehler(true);
                    }}
                  />
                  <span className="inhalte-liste-titel">{x.titel}</span>
                </li>
              ))}
            </ul>
          )}
          <Graue grau={grau} zurueckholen={zurueckholen} />
        </div>
      )}
      {rueckfrage}
    </div>
  );
}

/** Ticket 359: der Abschnitt "Heute" über den übrigen Todos auf der Seite "Todos", mit demselben Symbol. */
export function TagesTodosAbschnitt(props: { neu: number; themen: ThemaKurz[]; ordner: Ordner[] }) {
  const t = useT();
  const { stand, fehler, laden, zurueckholen, rueckfrage } = useTagesTodos(props.neu);
  if (!stand || (stand.heute.length === 0 && stand.grau.length === 0)) return rueckfrage ?? null;
  return (
    <section className="tages-todos-abschnitt" aria-label={t("tages_todo.liste")}>
      <h3>
        <Icon name="today" groesse={18} />
        {t("tages_todo.name")}
      </h3>
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} meldbar />}
      {stand.heute.length > 0 && (
        <Todoliste name={t("tages_todo.liste")} todos={todosOrdnen(stand.heute)} themen={props.themen} ordner={props.ordner} geaendert={laden} />
      )}
      <Graue grau={stand.grau} zurueckholen={zurueckholen} />
      {rueckfrage}
    </section>
  );
}

/**
 * Ticket 360 (04-oberflaeche.md, "Tages-Todos", "Nach dem vierten Zurückholen"): die Rückfrage nach dem vierten und
 * fünften Zurückholen und das Aufteilen beim sechsten. `fertig` bekommt den neuen Stand, wenn sich die Tages-Todos
 * geändert haben; `geaendert` lädt nach einer Änderung des Titels neu.
 */
function RueckfrageFenster(props: { frage: Rueckfrage; fertig: (e?: Ergebnis<Stand>) => void; geaendert: () => void }) {
  const t = useT();
  const { todo } = props.frage;
  const [aufteilen, setAufteilen] = useState(props.frage.art === "aufteilen_pflicht");
  const titelId = `rueckfrage-${todo.id}`;
  return (
    <DialogHintergrund>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby={titelId}>
        <div className="dialog-kopf">
          <h3 id={titelId}>
            <Icon name="today" groesse={18} />
            {t(props.frage.art === "anpassen" ? "tages_todo.anpassen_titel" : "tages_todo.aufteilen_titel")}
          </h3>
        </div>
        {props.frage.art === "anpassen" ? (
          <Anpassen todo={todo} fertig={props.fertig} geaendert={props.geaendert} />
        ) : aufteilen ? (
          <Aufteilen todo={todo} pflicht={props.frage.art === "aufteilen_pflicht"} fertig={props.fertig} />
        ) : (
          <>
            <p>{t("tages_todo.aufteilen_frage", { titel: todo.titel })}</p>
            <div className="todo-knoepfe">
              <button
                type="button"
                className="inhalte-knopf dunkel"
                onClick={() => {
                  setAufteilen(true);
                }}
              >
                {t("tages_todo.aufteilen")}
              </button>
              <button
                type="button"
                className="inhalte-knopf"
                onClick={() => {
                  props.fertig();
                }}
              >
                {t("tages_todo.nicht_jetzt")}
              </button>
            </div>
          </>
        )}
      </div>
    </DialogHintergrund>
  );
}

/** Nach dem vierten Zurückholen: Titel ändern oder so lassen. Der Zähler bleibt. */
function Anpassen(props: { todo: InhaltEintrag; fertig: () => void; geaendert: () => void }) {
  const t = useT();
  const [titel, setTitel] = useState(props.todo.titel);
  const [fehler, setFehler] = useState(false);
  const speichern = async () => {
    const neu = titel.trim();
    if (neu === "" || neu === props.todo.titel) {
      props.fertig();
      return;
    }
    const e = await todoAendern(props.todo.id, { titel: neu });
    setFehler(!e.ok);
    if (!e.ok) return;
    props.geaendert();
    props.fertig();
  };
  return (
    <div className="termin-form todo-form">
      <p>{t("tages_todo.anpassen_frage", { titel: props.todo.titel })}</p>
      <input
        value={titel}
        maxLength={120}
        aria-label={t("tages_todo.anpassen_feld")}
        onChange={(e) => {
          setTitel(e.target.value);
        }}
      />
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} meldbar />}
      <div className="todo-knoepfe">
        <button type="button" className="inhalte-knopf dunkel" onClick={() => void speichern()}>
          {t("tages_todo.speichern")}
        </button>
        <button
          type="button"
          className="inhalte-knopf"
          onClick={() => {
            props.fertig();
          }}
        >
          {t("tages_todo.so_lassen")}
        </button>
      </div>
    </div>
  );
}

/**
 * Aufteilen in mindestens zwei Schritte, jeder ein neues Tages-Todo für heute. Die Person schreibt sie selbst; "Turny
 * schlägt Schritte vor" füllt die Felder mit dem Vorschlag des günstigen Modells. Abbrechen lässt das Tages-Todo, wie es ist.
 */
function Aufteilen(props: { todo: InhaltEintrag; pflicht: boolean; fertig: (e?: Ergebnis<Stand>) => void }) {
  const t = useT();
  const [schritte, setSchritte] = useState(["", ""]);
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState<Extract<Ergebnis<unknown>, { ok: false }> | null>(null);
  const [vorschlagFehler, setVorschlagFehler] = useState<Extract<Ergebnis<unknown>, { ok: false }> | null>(null);
  const gefuellt = schritte.map((x) => x.trim()).filter((x) => x !== "");
  const vorschlagen = async () => {
    setSendet(true);
    const e = await tagesSchritteVorschlagen(props.todo.id);
    setSendet(false);
    setVorschlagFehler(e.ok ? null : e);
    if (e.ok) setSchritte(e.wert.schritte);
  };
  const aufteilen = async () => {
    setSendet(true);
    const e = await tagesTodoAufteilen(props.todo.id, gefuellt);
    setSendet(false);
    setFehler(e.ok ? null : e);
    if (e.ok) props.fertig(e);
  };
  return (
    <div className="termin-form todo-form">
      <p>{t(props.pflicht ? "tages_todo.aufteilen_pflicht" : "tages_todo.aufteilen_frage", { titel: props.todo.titel })}</p>
      <p className="leise klein">{t("tages_todo.aufteilen_hinweis", { titel: props.todo.titel })}</p>
      {schritte.map((schritt, i) => (
        <input
          key={i}
          value={schritt}
          maxLength={120}
          aria-label={t("tages_todo.schritt", { nummer: String(i + 1) })}
          placeholder={t("tages_todo.schritt", { nummer: String(i + 1) })}
          onChange={(e) => {
            setSchritte(schritte.map((x, j) => (j === i ? e.target.value : x)));
          }}
        />
      ))}
      <div className="todo-knoepfe">
        {schritte.length < 10 && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setSchritte([...schritte, ""]);
            }}
          >
            {t("tages_todo.schritt_hinzufuegen")}
          </button>
        )}
        <button type="button" className="link" disabled={sendet} onClick={() => void vorschlagen()}>
          {t("tages_todo.schritte_vorschlagen")}
        </button>
      </div>
      {vorschlagFehler && <Fehlermeldung text={t("tages_todo.vorschlag_fehler")} grund={vorschlagFehler.grund} meldbar />}
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} grund={fehler.grund} meldbar />}
      <div className="todo-knoepfe">
        <button type="button" className="inhalte-knopf dunkel" disabled={sendet || gefuellt.length < 2} onClick={() => void aufteilen()}>
          {t("tages_todo.aufteilen")}
        </button>
        <button
          type="button"
          className="inhalte-knopf"
          onClick={() => {
            props.fertig();
          }}
        >
          {t("tages_todo.abbrechen")}
        </button>
      </div>
    </div>
  );
}
