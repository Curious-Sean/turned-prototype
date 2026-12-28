import { useCallback, useEffect, useState } from "react";
import type { InhaltEintrag, Ordner, ThemaKurz } from "../shared/schemas";
import { todosOrdnen } from "../shared/todos";
import { inhalteLaden } from "./api";
import { Fehlermeldung } from "./Meldefenster";
import { useSprache, useT } from "./sprache";
import { TodoFormular, todoZeitText, usePrioritaetRand, ZustandKnopf } from "./Todos";
import { Icon } from "./Icon";
import { THEMA_SYMBOL } from "./inhalt-symbole";
import { TagesTodosLasche } from "./TagesTodos";
import { DialogHintergrund } from "./DialogHintergrund";

/**
 * Ticket 242: der Kasten "Todos" der Übersicht, fehlt im Mockup. Er zeigt die offenen Todos nach Thema, in der Reihenfolge
 * der Themen, und zuletzt die ohne Thema. Ein Klick auf den Ring schaltet den Zustand weiter wie in der Liste unter
 * Inhalte. Was die Person hier erledigt, bleibt durchgestrichen stehen, bis die Übersicht neu öffnet: So lässt sich ein
 * Klick zu viel zurücknehmen.
 * Ticket 306, entschieden am 21.12.2026 vom Gründer: Das Plus im Kopf öffnet das Formular für ein neues Todo, wie das Plus
 * bei "Weitermachen". Danach lädt der Kasten neu und zeigt es.
 * Ticket 312, entschieden am 21.12.2026 vom Gründer: Fährt die Maus über ein Todo, erscheint ein Stift. Er öffnet unter
 * der Zeile dasselbe Formular wie in der Liste unter Inhalte, mit den Werten des Todos.
 * Ticket 359: Unten am Kasten hängt die Lasche mit den Tages-Todos, siehe TagesTodos.tsx.
 */
export function TodosHeute(props: {
  themen: ThemaKurz[];
  ordner: Ordner[];
  /** Ticket 456: Ohne offenes Todo fehlt der Kasten, solange die Person noch nichts angelegt hat. */
  nurMitInhalt: boolean;
  themaOeffnen: (id: string) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const [todos, setTodos] = useState<InhaltEintrag[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [neuOffen, setNeuOffen] = useState(false);
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);
  const rand = usePrioritaetRand();
  /** Ticket 359: zählt Speichern im Formular. Die Lasche lädt dann neu, es könnte ein Tages-Todo sein. */
  const [gespeichert, setGespeichert] = useState(0);
  const laden = useCallback(() => {
    setGespeichert((n) => n + 1);
    void inhalteLaden("todos").then((ergebnis) => {
      if (ergebnis.ok) setTodos(todosOrdnen(ergebnis.wert.filter((x) => x.todo?.zustand !== "erledigt")));
      else setFehler(true);
    });
  }, []);
  useEffect(laden, [laden]);
  const gruppen = [
    ...props.themen.map((thema) => ({ thema, todos: (todos ?? []).filter((x) => x.themaId === thema.id) })),
    { thema: null, todos: (todos ?? []).filter((x) => !props.themen.some((thema) => thema.id === x.themaId)) },
  ].filter((g) => g.todos.length > 0);
  if (props.nurMitInhalt && !fehler && !todos?.length) return null;
  return (
    <div className="todos-heute-huelle">
    <section className="kasten todos-heute" aria-label={t("leiste.inhalte.todos")}>
      <div className="kasten-kopf">
        <h2>{t("leiste.inhalte.todos")}</h2>
        <button type="button" className="kasten-plus" title={t("todo.neu")} aria-label={t("todo.neu")} onClick={() => { setNeuOffen(true); }}>
          <Icon name="add" groesse={20} />
        </button>
      </div>
      {neuOffen && (
        <DialogHintergrund>
          <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="todo-neu-titel">
            <div className="dialog-kopf">
              <h3 id="todo-neu-titel">{t("todo.neu")}</h3>
              <button type="button" className="symbol" onClick={() => { setNeuOffen(false); }} aria-label={t("neues_thema.schliessen")}>
                <Icon name="close" groesse={18} />
              </button>
            </div>
            <TodoFormular
              themen={props.themen}
              ordner={props.ordner}
              fertig={() => {
                setNeuOffen(false);
                props.melden(t("start.erstellen.todo_gespeichert"));
                laden();
              }}
              abbrechen={() => { setNeuOffen(false); }}
            />
          </div>
        </DialogHintergrund>
      )}
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} meldbar />}
      {todos?.length === 0 && <span className="leise klein">{t("start.todos_leer")}</span>}
      {gruppen.map(({ thema, todos: eintraege }) => {
        const name = thema?.name ?? t("wiederholen.session.ohne_thema");
        return (
          <div key={thema?.id ?? ""}>
            {thema ? (
              <button
                type="button"
                className="link"
                onClick={() => {
                  props.themaOeffnen(thema.id);
                }}
              >
                <Icon name={THEMA_SYMBOL} groesse={15} />
                {name}
              </button>
            ) : (
              <span className="leise klein">{name}</span>
            )}
            <ul aria-label={name}>
              {eintraege.map((x) => (
                <li key={x.id} className={`todo-zeile todo-kopf todo-rand ${x.todo?.zustand ?? "offen"}`} {...rand(x.todo?.todoPrioritaet)}>
                  <ZustandKnopf
                    todo={x}
                    geaendert={(neu) => {
                      setFehler(false);
                      setTodos((alle) => alle?.map((y) => (y.id === neu.id ? neu : y)) ?? null);
                    }}
                    fehler={() => {
                      setFehler(true);
                    }}
                  />
                  <span className="inhalte-liste-titel">{x.titel}</span>
                  {x.todo && todoZeitText(x.todo, t, sprache) !== "" && <span className="inhalte-liste-ort">{todoZeitText(x.todo, t, sprache)}</span>}
                  <button
                    type="button"
                    className="symbol todo-bearbeiten"
                    title={t("todo.bearbeiten")}
                    aria-label={t("todo.bearbeiten_name", { titel: x.titel })}
                    aria-expanded={bearbeitet === x.id}
                    onClick={() => {
                      setBearbeitet(bearbeitet === x.id ? null : x.id);
                    }}
                  >
                    <Icon name="edit" groesse={16} />
                  </button>
                  {bearbeitet === x.id && (
                    <div className="todo-bearbeiten-formular">
                      <TodoFormular
                        todo={x}
                        themen={props.themen}
                        ordner={props.ordner}
                        fertig={() => {
                          setBearbeitet(null);
                          laden();
                        }}
                        abbrechen={() => {
                          setBearbeitet(null);
                        }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
    <TagesTodosLasche neu={gespeichert} />
    </div>
  );
}
