import { useState } from "react";
import type { InhaltEintrag, Ordner, ThemaKurz, TodoAendern, TodoPrioritaet, TodoZustand } from "../shared/schemas";
import { naechsterZustand, PRIORITAET_FARBE, PRIORITAET_TEXT, TODO_PRIORITAETEN, ZUSTAND_FARBE, ZUSTAND_TEXT } from "../shared/todos";
import type { Schluessel } from "../shared/woerterbuch";
import { inPapierkorbLegen, todoAendern, todoAnlegen, type Ergebnis } from "./api";
import { Loeschen } from "./Loeschen";
import { Fehlermeldung } from "./Meldefenster";
import { useSprache, useT } from "./sprache";

/*
 * Ring und Punkt nach TaskNotes von Callum Alpass, `src/ui/kit/glyphs.ts`, Version 5.2.0, Commit 976e428, MIT-Lizenz
 * (github.com/callumalpass/tasknotes). Übernommen: Masse und Formen der Zeichnung im Feld 16 x 16.
 */
const RING = 6.25;
const KUCHEN = 2;
const KUCHEN_UMFANG = 2 * Math.PI * KUCHEN;

/** Zustand als Ring wie bei TaskNotes: offen leer, in Bearbeitung halb gefüllt, erledigt gefüllt mit Häkchen. */
export function ZustandRing(props: { zustand: TodoZustand }) {
  const { zustand } = props;
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" style={{ color: ZUSTAND_FARBE[zustand] }}>
      {zustand === "erledigt" ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M4.9 8.2l2.1 2.1 4.1-4.5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r={RING} stroke="currentColor" strokeWidth="1.5" />
          {zustand === "in_bearbeitung" && (
            // Rang 1 unter den zwei offenen Zuständen: halb gefüllt.
            <circle
              cx="8"
              cy="8"
              r={KUCHEN}
              stroke="currentColor"
              strokeWidth={KUCHEN * 2}
              strokeDasharray={`${String(KUCHEN_UMFANG / 2)} ${String(KUCHEN_UMFANG)}`}
              transform="rotate(-90 8 8)"
            />
          )}
        </>
      )}
    </svg>
  );
}

/** Todo-Priorität als Punkt wie bei TaskNotes: keine leerer Ring, niedrig kleiner Punkt, normal Punkt, hoch Punkt mit Ring. */
export function PrioritaetPunkt(props: { prioritaet: TodoPrioritaet }) {
  const { prioritaet } = props;
  const radius = { keine: 0, niedrig: 2.75, normal: 4, hoch: 3.25 }[prioritaet];
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" style={{ color: PRIORITAET_FARBE[prioritaet] }}>
      {prioritaet === "keine" ? (
        <circle cx="8" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.25" />
      ) : (
        <circle cx="8" cy="8" r={radius} fill="currentColor" />
      )}
      {prioritaet === "hoch" && <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.25" />}
    </svg>
  );
}

/** Der Ring als Knopf: Ein Klick schaltet zum nächsten Zustand und meldet das neue Todo an `geaendert`. */
export function ZustandKnopf(props: { todo: InhaltEintrag; geaendert: (neu: InhaltEintrag) => void; fehler: () => void }) {
  const t = useT();
  const zustand = props.todo.todo?.zustand ?? "offen";
  const [laeuft, setLaeuft] = useState(false);
  return (
    <button
      type="button"
      className="todo-ring"
      disabled={laeuft}
      title={t("todo.zustand_weiter", { zustand: t(ZUSTAND_TEXT[zustand]) })}
      aria-label={t("todo.zustand_weiter", { zustand: t(ZUSTAND_TEXT[zustand]) })}
      onClick={() => {
        setLaeuft(true);
        void todoAendern(props.todo.id, { zustand: naechsterZustand(zustand) }).then((e) => {
          setLaeuft(false);
          if (e.ok) props.geaendert(e.wert);
          else props.fehler();
        });
      }}
    >
      <ZustandRing zustand={zustand} />
    </button>
  );
}

/** Fälligkeit wie "Mo 15.2." oder "Mo 15.2., 14:30", in der Sprache der Person. */
export function faelligText(faellig: string, uhrzeit: string | null, sprache: string): string {
  const tag = new Intl.DateTimeFormat(sprache, { weekday: "short", day: "numeric", month: "numeric" }).format(new Date(`${faellig}T00:00:00`));
  return uhrzeit ? `${tag}, ${uhrzeit}` : tag;
}

/**
 * Seite Todos unter Inhalte (Ticket 108): eine Zeile pro Todo mit Ring, Punkt der Todo-Priorität, Titel und darunter
 * Ort und Fälligkeit. Ein Klick auf den Titel öffnet das Formular zum Ändern, mit "Löschen".
 */
export function Todoliste(props: {
  name: string;
  todos: InhaltEintrag[];
  themen: ThemaKurz[];
  ordner: Ordner[];
  geaendert: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const [offen, setOffen] = useState<string | null>(null);
  const [fehler, setFehler] = useState(false);
  return (
    <>
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} meldbar />}
      <ul className="todo-liste" aria-label={props.name}>
        {props.todos.map((e) => {
          const todo = e.todo;
          if (!todo) return null;
          const unterzeile = [e.ort, todo.faellig ? faelligText(todo.faellig, todo.uhrzeit, sprache) : ""].filter(Boolean).join(" · ");
          return (
            <li key={e.id} className={`todo-zeile ${todo.zustand}`}>
              <div className="todo-kopf">
                <ZustandKnopf todo={e} geaendert={props.geaendert} fehler={() => { setFehler(true); }} />
                <span
                  className="todo-punkt"
                  role="img"
                  title={t("todo.prioritaet_ist", { prioritaet: t(PRIORITAET_TEXT[todo.todoPrioritaet]) })}
                  aria-label={t("todo.prioritaet_ist", { prioritaet: t(PRIORITAET_TEXT[todo.todoPrioritaet]) })}
                >
                  <PrioritaetPunkt prioritaet={todo.todoPrioritaet} />
                </span>
                <button
                  type="button"
                  className="todo-titel"
                  aria-expanded={offen === e.id}
                  onClick={() => {
                    setOffen(offen === e.id ? null : e.id);
                  }}
                >
                  <span className="inhalte-liste-titel">{e.titel}</span>
                  {unterzeile !== "" && <span className="inhalte-liste-ort">{unterzeile}</span>}
                </button>
              </div>
              {offen === e.id && (
                <TodoFormular
                  todo={e}
                  themen={props.themen}
                  ordner={props.ordner}
                  fertig={() => {
                    setOffen(null);
                    props.geaendert();
                  }}
                  abbrechen={() => {
                    setOffen(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Wert des Ortsfelds: "" für keinen Ort, sonst "thema:<id>" oder "ordner:<id>". */
function ortWert(todo: InhaltEintrag | undefined): string {
  if (todo?.themaId) return `thema:${todo.themaId}`;
  if (todo?.todo?.ordnerId) return `ordner:${todo.todo.ordnerId}`;
  return "";
}

/**
 * Neues Todo oder ein bestehendes ändern: Titel, Todo-Priorität, fällig mit optionaler Uhrzeit und Ort wie bei einer
 * eigenen Notiz. Ohne `todo` legt es an, mit Todo-Priorität normal vorgewählt wie bei TaskNotes.
 */
export function TodoFormular(props: {
  todo?: InhaltEintrag;
  themen: ThemaKurz[];
  ordner: Ordner[];
  fertig: () => void;
  abbrechen: () => void;
}) {
  const t = useT();
  const alt = props.todo?.todo;
  const [titel, setTitel] = useState(props.todo?.titel ?? "");
  const [prioritaet, setPrioritaet] = useState<TodoPrioritaet>(alt?.todoPrioritaet ?? "normal");
  const [faellig, setFaellig] = useState(alt?.faellig ?? "");
  const [uhrzeit, setUhrzeit] = useState(alt?.uhrzeit ?? "");
  const [ort, setOrt] = useState(ortWert(props.todo));
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [sendet, setSendet] = useState(false);

  async function senden() {
    if (titel.trim() === "") {
      setMeldung("todo.titel_fehlt");
      return;
    }
    const [art, id] = ort.split(":");
    const eingabe: TodoAendern = {
      titel,
      todoPrioritaet: prioritaet,
      faellig: faellig === "" ? null : faellig,
      uhrzeit: faellig === "" || uhrzeit === "" ? null : uhrzeit,
      themaId: art === "thema" && id ? id : null,
      ordnerId: art === "ordner" && id ? id : null,
    };
    setSendet(true);
    const ergebnis: Ergebnis<InhaltEintrag> = props.todo
      ? await todoAendern(props.todo.id, eingabe)
      : await todoAnlegen({ ...eingabe, titel });
    setSendet(false);
    if (ergebnis.ok) props.fertig();
    else setMeldung("fehler.allgemein");
  }

  return (
    <div className="termin-form todo-form">
      <input
        value={titel}
        placeholder={t("todo.titel_beispiel")}
        aria-label={t("todo.titel")}
        autoFocus
        onChange={(e) => {
          setTitel(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") void senden();
          if (e.key === "Escape") props.abbrechen();
        }}
      />
      <div className="termin-arten" role="radiogroup" aria-label={t("todo.prioritaet")}>
        {TODO_PRIORITAETEN.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={prioritaet === p}
            className={prioritaet === p ? "an" : ""}
            onClick={() => {
              setPrioritaet(p);
            }}
          >
            <PrioritaetPunkt prioritaet={p} />
            {t(PRIORITAET_TEXT[p])}
          </button>
        ))}
      </div>
      <div className="termin-datum">
        <input
          type="date"
          value={faellig}
          aria-label={t("todo.faellig")}
          title={t("todo.faellig")}
          onChange={(e) => {
            setFaellig(e.target.value);
          }}
        />
        <input
          type="time"
          value={uhrzeit}
          disabled={faellig === ""}
          aria-label={t("todo.uhrzeit")}
          title={t("todo.uhrzeit")}
          onChange={(e) => {
            setUhrzeit(e.target.value);
          }}
        />
      </div>
      <select
        value={ort}
        aria-label={t("todo.ort")}
        onChange={(e) => {
          setOrt(e.target.value);
        }}
      >
        <option value="">{t("todo.ort_keiner")}</option>
        {props.themen.length > 0 && (
          <optgroup label={t("todo.ort_themen")}>
            {props.themen.map((th) => (
              <option key={th.id} value={`thema:${th.id}`}>
                {th.name}
              </option>
            ))}
          </optgroup>
        )}
        {props.ordner.length > 0 && (
          <optgroup label={t("todo.ort_ordner")}>
            {props.ordner.map((o) => (
              <option key={o.id} value={`ordner:${o.id}`}>
                {o.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <div className="todo-knoepfe">
        <button type="button" className="inhalte-knopf dunkel" disabled={sendet} onClick={() => void senden()}>
          {t("todo.speichern")}
        </button>
        <button type="button" className="inhalte-knopf" onClick={props.abbrechen}>
          {t("todo.abbrechen")}
        </button>
        {props.todo && (
          <Loeschen
            frage="todo.loeschen_frage"
            loeschen={() => inPapierkorbLegen("todo", props.todo?.id ?? "")}
            geloescht={props.fertig}
          />
        )}
      </div>
      {meldung && <Fehlermeldung text={t(meldung)} meldbar={meldung === "fehler.allgemein"} />}
    </div>
  );
}
