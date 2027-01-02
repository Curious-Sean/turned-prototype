import { useState } from "react";
import { todoZeitFehler, type InhaltEintrag, type Ordner, type ThemaKurz, type TodoAendern, type TodoPrioritaet, type TodoZustand } from "../shared/schemas";
import { naechsterZustand, PRIORITAET_FARBE, PRIORITAET_TEXT, TODO_PRIORITAETEN, ZUSTAND_FARBE, ZUSTAND_TEXT } from "../shared/todos";
import type { Schluessel } from "../shared/woerterbuch";
import { inPapierkorbLegen, todoAendern, todoAnlegen, type Ergebnis } from "./api";
import { Loeschen } from "./Loeschen";
import { Kaestchen } from "./Mehrfachauswahl";
import { Fehlermeldung } from "./Meldefenster";
import { useSprache, useT } from "./sprache";
import { Icon } from "./Icon";

/*
 * Ring und Punkt nach TaskNotes von Callum Alpass, `src/ui/kit/glyphs.ts`, Version 5.2.0, Commit 976e428, MIT-Lizenz
 * (github.com/callumalpass/tasknotes). Übernommen: Masse und Formen der Zeichnung im Feld 16 x 16.
 */
const RING = 6.25;
const KUCHEN = 2;
const KUCHEN_UMFANG = 2 * Math.PI * KUCHEN;

/** Zustand als Ring wie bei TaskNotes: offen leer, in Bearbeitung halb gefüllt, erledigt gefüllt mit Häkchen. */
export function ZustandRing(props: { zustand: TodoZustand; fluechtig?: "orange" | "grau" }) {
  const { zustand, fluechtig } = props;
  // Ticket 373: Ein flüchtiges Todo hat einen gestrichelten orangen Ring, ein graues einen gestrichelten grauen.
  const farbe = fluechtig === "orange" ? "var(--orange)" : fluechtig === "grau" ? "var(--tinte-blass)" : ZUSTAND_FARBE[zustand];
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true" style={{ color: farbe }}>
      {zustand === "erledigt" ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M4.9 8.2l2.1 2.1 4.1-4.5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r={RING} stroke="currentColor" strokeWidth="1.5" strokeDasharray={fluechtig ? "3 2.4" : undefined} />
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

/**
 * Ticket 286: Der linke Rand einer Todo-Zeile trägt die Farbe der Todo-Priorität, die Zeile selbst bleibt ungefüllt.
 * Der Titel nennt die Priorität beim Überfahren, weil Farbe allein nicht reicht. Für jede Zeile, die ein Todo zeigt.
 */
export function usePrioritaetRand(): (prioritaet: TodoPrioritaet | undefined) => { title: string; style: { borderLeftColor: string } } {
  const t = useT();
  return (prioritaet = "keine") => ({
    title: t("todo.prioritaet_ist", { prioritaet: t(PRIORITAET_TEXT[prioritaet]) }),
    style: { borderLeftColor: PRIORITAET_FARBE[prioritaet] },
  });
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
      <ZustandRing zustand={zustand} fluechtig={props.todo.todo?.tagesTodo !== undefined ? "orange" : undefined} />
    </button>
  );
}

/** Fälligkeit wie "Mo 15.2." oder "Mo 15.2., 14:30", in der Sprache der Person. */
export function faelligText(faellig: string, uhrzeit: string | null, sprache: string): string {
  const tag = new Intl.DateTimeFormat(sprache, { weekday: "short", day: "numeric", month: "numeric" }).format(new Date(`${faellig}T00:00:00`));
  return uhrzeit ? `${tag}, ${uhrzeit}` : tag;
}

type Todozeiten = NonNullable<InhaltEintrag["todo"]>;

/** Ticket 461: die eingeplante Zeit wie "Mo 15.2., 15:00–16:00", über mehrere Tage mit beiden Tagen. */
function eingeplantText(todo: Todozeiten, sprache: string): string {
  if (!todo.anfang) return "";
  if (todo.ende && todo.ende !== todo.anfang) {
    return `${faelligText(todo.anfang, todo.anfangUhrzeit, sprache)} – ${faelligText(todo.ende, todo.endeUhrzeit, sprache)}`;
  }
  return faelligText(todo.anfang, uhrzeiten(todo.anfangUhrzeit, todo.endeUhrzeit), sprache);
}

/** "15:00–16:00" oder "15:00". Ohne Anfangszeit beginnt die Spanne mit dem Tag, wie in der ICS-Datei. */
export function uhrzeiten(von: string | null, bis: string | null): string | null {
  return bis ? `${von ?? "00:00"}–${bis}` : von;
}

/**
 * Ticket 461: eingeplante Zeit und Fälligkeit, je mit ihrem Namen, was davon gesetzt ist. Leer bei einem flüchtigen Todo
 * (Ticket 373).
 */
export function todoZeitText(todo: Todozeiten, t: ReturnType<typeof useT>, sprache: string): string {
  if (todo.tagesTodo !== undefined) return "";
  return [
    todo.anfang ? t("todo.eingeplant_am", { wann: eingeplantText(todo, sprache) }) : "",
    todo.faellig ? t("todo.faellig_am", { wann: faelligText(todo.faellig, todo.uhrzeit, sprache) }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Seite Todos unter Inhalte (Ticket 108): eine Zeile pro Todo mit Ring, Punkt der Todo-Priorität, Titel und darunter
 * Ort, eingeplante Zeit und Fälligkeit. Ein Klick auf den Titel öffnet das Formular zum Ändern, mit "Löschen".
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
  const rand = usePrioritaetRand();
  return (
    <>
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} meldbar />}
      <ul className="todo-liste" aria-label={props.name}>
        {props.todos.map((e) => {
          const todo = e.todo;
          if (!todo) return null;
          const unterzeile = [e.ort, todoZeitText(todo, t, sprache)].filter(Boolean).join(" · ");
          return (
            <li key={e.id} className={`todo-zeile todo-rand ${todo.zustand}`} {...rand(todo.todoPrioritaet)}>
              <div className="todo-kopf">
                <Kaestchen id={e.id} name={e.titel} />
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
 * eigenen Notiz. Ticket 461: davor getrennt die eingeplante Zeit; "bis" ohne Tag gilt am selben Tag. Ohne `todo` legt es an, mit Todo-Priorität normal vorgewählt wie bei TaskNotes.
 * Ticket 359, entschieden am 22.12.2026 vom Gründer: Ein neues Todo schaltet zwischen "Mit Datum" und "Flüchtiges Todo" um,
 * voreingestellt "Mit Datum". "Flüchtiges Todo" legt ein Tages-Todo an und blendet Datum und Uhrzeit aus, wie beim Ändern
 * eines Tages-Todos.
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
  const [anfang, setAnfang] = useState(alt?.anfang ?? "");
  const [anfangUhrzeit, setAnfangUhrzeit] = useState(alt?.anfangUhrzeit ?? "");
  // Der Tag des Endes bleibt leer, wenn er der des Anfangs ist: So wandert er mit, wenn die Person den Anfang verschiebt.
  const [ende, setEnde] = useState(alt?.ende && alt.ende !== alt.anfang ? alt.ende : "");
  const [endeUhrzeit, setEndeUhrzeit] = useState(alt?.endeUhrzeit ?? "");
  const [ort, setOrt] = useState(ortWert(props.todo));
  const [nurHeute, setNurHeute] = useState(alt?.tagesTodo !== undefined);
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [sendet, setSendet] = useState(false);

  async function senden() {
    if (titel.trim() === "") {
      setMeldung("todo.titel_fehlt");
      return;
    }
    const zeiten = {
      faellig: faellig || null,
      uhrzeit: (faellig && uhrzeit) || null,
      anfang: anfang || null,
      anfangUhrzeit: (anfang && anfangUhrzeit) || null,
      ende: (anfang && (ende || (endeUhrzeit && anfang))) || null,
      endeUhrzeit: (anfang && endeUhrzeit) || null,
    };
    const zeitFehler = nurHeute ? null : todoZeitFehler(zeiten);
    if (zeitFehler) {
      setMeldung(`todo.${zeitFehler}`);
      return;
    }
    const [art, id] = ort.split(":");
    const eingabe: TodoAendern = {
      titel,
      todoPrioritaet: prioritaet,
      ...(nurHeute ? {} : zeiten),
      themaId: art === "thema" && id ? id : null,
      ordnerId: art === "ordner" && id ? id : null,
    };
    setSendet(true);
    const ergebnis: Ergebnis<InhaltEintrag> = props.todo
      ? await todoAendern(props.todo.id, eingabe)
      : await todoAnlegen({ ...eingabe, titel, nurHeute });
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
          if (e.key !== "Escape") return;
          e.stopPropagation();
          props.abbrechen();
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
      {!props.todo && (
        <div className="termin-arten" role="radiogroup" aria-label={t("todo.art_wahl")}>
          {([false, true] as const).map((heute) => (
            <button
              key={String(heute)}
              type="button"
              role="radio"
              aria-checked={nurHeute === heute}
              className={nurHeute === heute ? "an" : ""}
              title={heute ? t("todo.nur_heute_tooltip") : undefined}
              onClick={() => {
                setNurHeute(heute);
              }}
            >
              {heute && <Icon name="today" groesse={16} />}
              {t(heute ? "todo.nur_heute" : "todo.mit_datum")}
            </button>
          ))}
        </div>
      )}
      {!nurHeute && (
        <div className="termin-zeitraum">
          <span className="termin-feld">{t("todo.eingeplant")}</span>
          <div className="termin-datum">
            <input
              type="date"
              value={anfang}
              aria-label={t("todo.anfang")}
              title={t("todo.anfang")}
              onChange={(e) => {
                setAnfang(e.target.value);
              }}
            />
            <input
              type="time"
              className="termin-uhr"
              value={anfangUhrzeit}
              disabled={anfang === ""}
              aria-label={t("todo.anfang_uhrzeit")}
              title={t("todo.anfang_uhrzeit")}
              onChange={(e) => {
                setAnfangUhrzeit(e.target.value);
              }}
            />
          </div>
          <span className="termin-feld">{t("todo.bis")}</span>
          <div className="termin-datum">
            <input
              type="date"
              value={ende}
              disabled={anfang === ""}
              aria-label={t("todo.ende")}
              title={t("todo.ende")}
              onChange={(e) => {
                setEnde(e.target.value);
              }}
            />
            <input
              type="time"
              className="termin-uhr"
              value={endeUhrzeit}
              disabled={anfang === ""}
              aria-label={t("todo.ende_uhrzeit")}
              title={t("todo.ende_uhrzeit")}
              onChange={(e) => {
                setEndeUhrzeit(e.target.value);
              }}
            />
          </div>
          <span className="termin-feld">{t("todo.faellig_feld")}</span>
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
              className="termin-uhr"
              value={uhrzeit}
              disabled={faellig === ""}
              aria-label={t("todo.uhrzeit")}
              title={t("todo.uhrzeit")}
              onChange={(e) => {
                setUhrzeit(e.target.value);
              }}
            />
          </div>
        </div>
      )}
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
