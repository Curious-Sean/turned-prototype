import { useEffect, useState } from "react";
import type {
  InhaltEintrag,
  Ordner,
  ThemaKurz,
  TodoPrioritaet,
} from "../shared/schemas";
import {
  heuteIso,
  isoDatum,
  kalenderwoche,
  letzterTag,
  plusTage,
  tageBis,
} from "../shared/termine";
import { PRIORITAET_FARBE, TODO_PRIORITAETEN } from "../shared/todos";
import { inhalteLaden, TERMINE_ICS, todoAendern } from "./api";
import { useSprache, useT } from "./sprache";
import { EintragAktionen, TerminEintrag, TerminFormular, TerminPopup, useTermine } from "./Termine";
import { TodoFormular, todoZeitText, uhrzeiten, usePrioritaetRand, ZustandKnopf } from "./Todos";
import { Icon } from "./Icon";
import {
  ExterneQuellen,
  ExternerEintrag,
  ExternVerbinden,
  useExterneKalender,
} from "./KalenderExtern";
import { useEscape } from "./escape";
import { montagVon } from "./Tagebuch";

/** Wie im Mockup: fünf Wochen, zuerst ab dem Montag der laufenden Woche. */
const TAGE_IM_RASTER = 35;

/** Ticket 582: So viele Wochen springt ein Pfeil. Eine Woche bleibt stehen, das hilft beim Zurechtfinden. */
const WOCHEN_JE_SPRUNG = 4;

/**
 * Ticket 601, entschieden am 27.12.2026 vom Gründer: Punkte, Balken und Ränder zeigen im ganzen Kalender die Priorität,
 * nie die Art. Ein Punkt je Priorität und Tag, die höchste zuerst. Externe Termine haben keine Priorität und sind grau.
 */
const farbeVon = (prio: TodoPrioritaet) => ({ background: PRIORITAET_FARBE[prio] });

/** Ticket 389: So viele Balken für Spannen haben in einem Tag Platz. Weitere stehen nur in der Liste des Tages. */
const BAHNEN = 3;

/** Ticket 392: So viele Namen zeigt ein Tag im Vollbild. Der Rest steht als "+n", die Liste des Tages zeigt alles. */
const NAMEN_JE_TAG = 4;

/**
 * Ticket 461: Ob die eingeplante Zeit des Todos auf `iso` fällt. Ein Todo steht im Kalender an seinen eingeplanten Tagen
 * und am Tag der Fälligkeit, an einem gemeinsamen Tag nur einmal.
 */
function eingeplantAm(x: InhaltEintrag, iso: string): boolean {
  return !!x.todo?.anfang && x.todo.anfang <= iso && iso <= (x.todo.ende ?? x.todo.anfang);
}

/** Die Uhrzeit des Todos an diesem Tag: die eingeplante, sonst die der Fälligkeit. Bei mehreren Tagen steht sie darunter. */
function uhrzeitAm({ todo }: InhaltEintrag, eingeplant: boolean): string | null {
  if (!todo) return null;
  if (!eingeplant) return todo.uhrzeit;
  return todo.ende && todo.ende !== todo.anfang ? null : uhrzeiten(todo.anfangUhrzeit, todo.endeUhrzeit);
}

/** Ticket 389: eine Spanne über mehrere Tage, als Termin oder Todo. */
interface Spanne {
  id: string;
  von: string;
  bis: string;
  prio: TodoPrioritaet;
  name: string;
}

/**
 * Ticket 389, entschieden nach Rückfrage bei Fable: Jede Spanne bekommt eine feste Bahn, so liegt ihr Balken an jedem
 * Tag auf derselben Höhe. Die früheste zuerst, jede in die erste Bahn, die an ihrem Anfang frei ist.
 */
function bahnenVerteilen(spannen: Spanne[]): Map<string, number> {
  const frei: string[] = [];
  const bahn = new Map<string, number>();
  for (const sp of [...spannen].sort(
    (a, b) => a.von.localeCompare(b.von) || b.bis.localeCompare(a.bis),
  )) {
    const i = frei.findIndex((bis) => bis < sp.von);
    const nr = i === -1 ? frei.length : i;
    frei[nr] = sp.bis;
    bahn.set(sp.id, nr);
  }
  return bahn;
}

/**
 * Kalender über das Symbol im Kopf, wie im Mockup: Monatsraster mit einer Marke an jedem Tag mit Termin.
 * Ein Klick auf einen Tag zeigt seine Termine. Das + legt einen Termin an, für das offene Thema oder ein gewähltes.
 * Übrige Termine stehen nur hier und in der ICS-Datei. Ticket 108: dazu die Todos mit Datum, mit Ring zum Weiterschalten,
 * auch erledigte. Angelegt werden sie unter Inhalte, Todos. Ticket 389: Termine und eingeplante Todos über mehrere
 * Tage sind Balken über die Tage, abgerundet nur an ihrem Anfang und Ende.
 * Ticket 582: Die Pfeile blättern zurück und nach vorn. Ticket 601: Die Rückblicke stehen nur noch bei der Heatmap.
 * Der Pfeil lädt alle Termine und Todos mit Datum als ICS-Datei herunter.
 */
export function Kalender(props: {
  themen: ThemaKurz[];
  /** Das Thema, dessen Seite gerade offen ist. Neue Termine gehören zuerst zu ihm. */
  themaId: string | null;
  ordner: Ordner[];
  /** Ticket 583: öffnet die Planung. */
  planen: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const { termine, anlegen } = useTermine();
  const heute = heuteIso();
  /** Der Tag, dessen Einträge unter dem Raster stehen. */
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  /** Ticket 582: So viele Wochen nach der laufenden beginnt das Raster. */
  const [versatz, setVersatz] = useState(0);
  const [formOffen, setFormOffen] = useState(false);
  // Ticket 393: externe Kalender über einen iCal-Link.
  const [externOffen, setExternOffen] = useState(false);
  const extern = useExterneKalender(props.melden);
  // Ticket 390: Vollbild wie im Mockup. Escape verkleinert nur, geschlossen wird mit dem X.
  const [gross, setGross] = useState(false);
  useEscape(true, () => {
    setGross(false);
  });
  const [todos, setTodos] = useState<InhaltEintrag[]>([]);
  const rand = usePrioritaetRand();
  const todosLaden = () =>
    void inhalteLaden("todos").then((e) => {
      if (e.ok) setTodos(e.wert);
    });
  useEffect(todosLaden, []);

  const montag = plusTage(new Date(`${montagVon(heute)}T00:00:00`), versatz * 7);
  const tage = Array.from({ length: TAGE_IM_RASTER }, (_, i) =>
    plusTage(montag, i),
  );
  const letzter = plusTage(montag, TAGE_IM_RASTER - 1);
  const monat = new Intl.DateTimeFormat(sprache, { month: "long" });
  const kopfzeile =
    monat.format(montag) +
    (montag.getMonth() !== letzter.getMonth()
      ? `, ${monat.format(letzter)}`
      : "") +
    ` ${String(letzter.getFullYear())}`;
  const wochentage = t("kalender.wochentage").split(" ");
  const tagText = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    return `${wochentage[(d.getDay() + 6) % 7] ?? ""} ${String(d.getDate())}.${String(d.getMonth() + 1)}.`;
  };
  // Ticket 389: Ein Tag zeigt alles, was ihn berührt, auch Spannen, die vorher beginnen oder später enden.
  const amTag = gewaehlt
    ? termine.filter((x) => x.datum <= gewaehlt && gewaehlt <= letzterTag(x))
    : [];
  const externAmTag = gewaehlt
    ? extern.termine.filter(
        (x) => x.datum <= gewaehlt && gewaehlt <= letzterTag(x),
      )
    : [];
  const todosAm = (iso: string) =>
    todos.filter(
      (x) =>
        eingeplantAm(x, iso) || x.todo?.faellig === iso,
    );
  const spannen: Spanne[] = [
    ...termine
      .filter((x) => x.endeDatum !== null && x.endeDatum > x.datum)
      .map((x) => ({
        id: x.id,
        von: x.datum,
        bis: letzterTag(x),
        prio: x.prioritaet,
        name: x.name,
      })),
    ...extern.termine
      .filter((x) => x.endeDatum !== null && x.endeDatum > x.datum)
      .map((x) => ({
        id: x.id,
        von: x.datum,
        bis: letzterTag(x),
        prio: "keine" as const,
        name: x.name,
      })),
    ...todos.flatMap((x) =>
      x.todo?.anfang && x.todo.ende && x.todo.anfang < x.todo.ende
        ? [
            {
              id: x.id,
              von: x.todo.anfang,
              bis: x.todo.ende,
              prio: x.todo.todoPrioritaet,
              name: x.titel,
            },
          ]
        : [],
    ),
  ];
  const bahnen = bahnenVerteilen(spannen);
  const istSpanne = new Set(spannen.map((sp) => sp.id));
  // Die Fälligkeit nach einer Spanne steht nicht im Balken, sie braucht ihre eigene Marke.
  const einzelneTodosAm = (iso: string) =>
    todosAm(iso).filter((x) => !(istSpanne.has(x.id) && eingeplantAm(x, iso)));
  const todoName = (x: InhaltEintrag, iso: string) =>
    eingeplantAm(x, iso) ? x.titel : t("todo.faellig_titel", { titel: x.titel });
  // Ganztägige zuerst, dann nach Uhrzeit.
  const todosAmTag = gewaehlt
    ? todosAm(gewaehlt).sort((a, b) =>
        (uhrzeitAm(a, eingeplantAm(a, gewaehlt)) ?? "").localeCompare(uhrzeitAm(b, eingeplantAm(b, gewaehlt)) ?? ""),
      )
    : [];

  return (
    <>
      <div className="menue-hintergrund" onClick={props.schliessen} />
      <div
        className={gross ? "kalender gross" : "kalender"}
        role="dialog"
        aria-label={t("kalender.titel")}
      >
        <div className="kalender-kopf">
          <span className="kalender-titel">{t("kalender.titel")}</span>
          <button
            type="button"
            className="symbol"
            title={t("termin.hinzufuegen")}
            aria-label={t("termin.hinzufuegen")}
            aria-expanded={formOffen}
            onClick={() => {
              setFormOffen(!formOffen);
              setExternOffen(false);
            }}
          >
            <Icon name="add" groesse={20} />
          </button>
          <button
            type="button"
            className="symbol"
            title={t("kalender.extern_verbinden")}
            aria-label={t("kalender.extern_verbinden")}
            aria-expanded={externOffen}
            onClick={() => {
              setExternOffen(!externOffen);
              setFormOffen(false);
            }}
          >
            <Icon name="add_link" groesse={20} />
          </button>
          <button
            type="button"
            className="symbol"
            title={gross ? t("kalender.klein") : t("kalender.gross")}
            aria-label={gross ? t("kalender.klein") : t("kalender.gross")}
            onClick={() => {
              setGross(!gross);
            }}
          >
            <Icon
              name={gross ? "close_fullscreen" : "open_in_full"}
              groesse={18}
            />
          </button>
          <a
            className="symbol"
            href={TERMINE_ICS}
            download
            title={t("kalender.export")}
            aria-label={t("kalender.export")}
          >
            <Icon name="download" groesse={20} />
          </a>
          <button
            type="button"
            className="symbol"
            title={t("kalender.schliessen")}
            aria-label={t("kalender.schliessen")}
            onClick={props.schliessen}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <div className="kalender-inhalt">
          {externOffen && <ExternVerbinden verbinden={extern.verbinden} />}
          {formOffen && (
            <TerminPopup
              titel="termin.titel_neu"
              schliessen={() => {
                setFormOffen(false);
              }}
            >
              <TerminFormular
                // Neu aufbauen, wenn ein anderer Tag gewählt ist: Das Datum kommt aus der Wahl.
                key={gewaehlt ?? heute}
                offenesThema={props.themaId}
                datum={gewaehlt ?? heute}
                speichern={async (eingabe) => {
                  const ok = await anlegen(eingabe);
                  if (ok) {
                    setFormOffen(false);
                    props.melden(t("termin.gespeichert"));
                  }
                  return ok;
                }}
              />
            </TerminPopup>
          )}
          <div className="kalender-monatszeile">
            <span className="kalender-monat">{kopfzeile}</span>
            <button type="button" className="neben klein-knopf" onClick={props.planen}>
              {t("planung.planen")}
            </button>
            {versatz !== 0 && (
              <button
                type="button"
                className="kalender-heute"
                onClick={() => {
                  setVersatz(0);
                }}
              >
                {t("kalender.heute")}
              </button>
            )}
            <button
              type="button"
              className="symbol"
              title={t("kalender.zurueck")}
              aria-label={t("kalender.zurueck")}
              onClick={() => {
                setVersatz(versatz - WOCHEN_JE_SPRUNG);
              }}
            >
              <Icon name="chevron_left" groesse={20} />
            </button>
            <button
              type="button"
              className="symbol"
              title={t("kalender.weiter")}
              aria-label={t("kalender.weiter")}
              onClick={() => {
                setVersatz(versatz + WOCHEN_JE_SPRUNG);
              }}
            >
              <Icon name="chevron_right" groesse={20} />
            </button>
          </div>
          <div
            className={
              gewaehlt ? "kalender-koerper mit-liste" : "kalender-koerper"
            }
          >
            <div className="kalender-raster">
              <span className="kalender-wochentag" title={t("tagebuch.kw_lang")}>
                {t("tagebuch.kw")}
              </span>
              {wochentage.map((w) => (
                <span key={w} className="kalender-wochentag">
                  {w}
                </span>
              ))}
              {tage.map((d) => {
                const iso = isoDatum(d);
                const abstand = tageBis(iso, heute);
                // Einzelne Tage tragen eine Marke, Spannen einen Balken (Ticket 389).
                const prios = new Set<TodoPrioritaet>([
                  ...termine
                    .filter((x) => x.datum === iso && !istSpanne.has(x.id))
                    .map((x) => x.prioritaet),
                  ...einzelneTodosAm(iso).map((x) => x.todo?.todoPrioritaet ?? "keine"),
                ]);
                if (
                  extern.termine.some(
                    (x) => x.datum === iso && !istSpanne.has(x.id),
                  )
                )
                  prios.add("keine");
                const balken = spannen.filter(
                  (sp) =>
                    sp.von <= iso &&
                    iso <= sp.bis &&
                    (bahnen.get(sp.id) ?? 0) < BAHNEN,
                );
                // Ticket 392: Im Vollbild stehen die Namen im Tag: erst die Spannen in ihrer Bahn, dann einzelne Termine, dann Todos.
                const namen = [
                  ...spannen
                    .filter((sp) => sp.von <= iso && iso <= sp.bis)
                    .sort(
                      (a, b) =>
                        (bahnen.get(a.id) ?? 0) - (bahnen.get(b.id) ?? 0),
                    )
                    .map((sp) => ({
                      id: sp.id,
                      name: sp.name,
                      prio: sp.prio,
                      ende: [
                        sp.von === iso ? "anfang" : "",
                        sp.bis === iso ? "ende" : "",
                      ]
                        .filter(Boolean)
                        .join(" "),
                    })),
                  ...termine
                    .filter((x) => x.datum === iso && !istSpanne.has(x.id))
                    .map((x) => ({
                      id: x.id,
                      name: x.uhrzeit ? `${x.uhrzeit} ${x.name}` : x.name,
                      prio: x.prioritaet,
                      ende: "",
                    })),
                  ...extern.termine
                    .filter((x) => x.datum === iso && !istSpanne.has(x.id))
                    .map((x) => ({
                      id: x.id,
                      name: x.uhrzeit ? `${x.uhrzeit} ${x.name}` : x.name,
                      prio: "keine" as const,
                      ende: "",
                    })),
                  ...einzelneTodosAm(iso)
                    .map((x) => ({
                      id: x.id,
                      name: todoName(x, iso),
                      prio: x.todo?.todoPrioritaet,
                      ende: "",
                    })),
                ];
                const klassen = [
                  "kalender-tag",
                  abstand === 0 ? "heute" : "",
                  iso === gewaehlt ? "gewaehlt" : "",
                  abstand < 0 ? "vorbei" : "",
                ];
                const tagKnopf = (
                  <button
                    key={iso}
                    type="button"
                    className={klassen.filter(Boolean).join(" ")}
                    title={tagText(iso)}
                    aria-pressed={iso === gewaehlt}
                    onClick={() => {
                      setGewaehlt(iso === gewaehlt ? null : iso);
                    }}
                  >
                    <span className="kalender-zahl" data-iso={iso}>
                      {d.getDate()}
                    </span>
                    <span className="kalender-marken">
                      {TODO_PRIORITAETEN.filter((p) => prios.has(p)).map((p) => (
                        <span key={p} className={`kalender-marke ${p}`} style={farbeVon(p)} />
                      ))}
                    </span>
                    <span className="kalender-namen">
                      {namen.slice(0, NAMEN_JE_TAG).map((n) => (
                        <span
                          key={n.id}
                          className={`kalender-name ${n.ende}`}
                          {...rand(n.prio)}
                        >
                          {n.name}
                        </span>
                      ))}
                      {namen.length > NAMEN_JE_TAG && (
                        <span className="kalender-name mehr">
                          +{namen.length - NAMEN_JE_TAG}
                        </span>
                      )}
                    </span>
                    {spannen.length > 0 && (
                      <span className="kalender-balken" aria-hidden="true">
                        {balken.map((sp) => (
                          <span
                            key={sp.id}
                            title={sp.name}
                            className={[
                              "kalender-balken-teil",
                              sp.von === iso ? "anfang" : "",
                              sp.bis === iso ? "ende" : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            style={{ gridRow: (bahnen.get(sp.id) ?? 0) + 1, ...farbeVon(sp.prio) }}
                          />
                        ))}
                      </span>
                    )}
                  </button>
                );
                if (d.getDay() !== 1) return tagKnopf;
                // Ticket 582: Vor dem Montag steht die Nummer der Woche.
                return [
                  <span key={`w${iso}`} className="kalender-woche">
                    {kalenderwoche(iso)}
                  </span>,
                  tagKnopf,
                ];
              })}
            </div>
            {gewaehlt && (
              <div className="kalender-liste">
                <div className="kalender-auswahl">
                  <span>{tagText(gewaehlt)}</span>
                  <button
                    type="button"
                    className="symbol"
                    title={t("kalender.auswahl_schliessen")}
                    aria-label={t("kalender.auswahl_schliessen")}
                    onClick={() => {
                      setGewaehlt(null);
                    }}
                  >
                    <Icon name="close" groesse={18} />
                  </button>
                </div>
                {amTag.length === 0 &&
                  todosAmTag.length === 0 &&
                  externAmTag.length === 0 && (
                    <span className="leise klein">
                      {t("termine.nichts_geplant")}
                    </span>
                  )}
                {amTag.map((x) => (
                  <TerminEintrag
                    key={x.id}
                    termin={x}
                    form="kalender"
                    melden={props.melden}
                  />
                ))}
                {externAmTag.map((x) => (
                  <ExternerEintrag key={x.id} termin={x} />
                ))}
                {todosAmTag.map((x) => (
                  <KalenderTodo
                    key={x.id}
                    todo={x}
                    name={[uhrzeitAm(x, eingeplantAm(x, gewaehlt)), todoName(x, gewaehlt)].filter(Boolean).join(" ")}
                    themen={props.themen}
                    ordner={props.ordner}
                    geaendert={todosLaden}
                    melden={props.melden}
                  />
                ))}
              </div>
            )}
          </div>
          <ExterneQuellen
            kalender={extern.kalender}
            trennen={(id, name) => void extern.trennen(id, name)}
          />
        </div>
      </div>
    </>
  );
}

/** Ein Todo in der Liste des Tages. Ticket 601: Ein Klick zeigt wie beim Termin die Symbole "Ändern" und "Erledigt". */
function KalenderTodo(props: {
  todo: InhaltEintrag;
  name: string;
  themen: ThemaKurz[];
  ordner: Ordner[];
  geaendert: () => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const rand = usePrioritaetRand();
  const [offen, setOffen] = useState(false);
  const [bearbeiten, setBearbeiten] = useState(false);
  const { todo } = props.todo;
  if (!todo) return null;
  const fehler = () => {
    props.melden(t("fehler.allgemein"), true);
  };
  return (
    <div className={`kalender-todo todo-rand ${todo.zustand}`} {...rand(todo.todoPrioritaet)}>
      <div className="kalender-todo-zeile">
        <ZustandKnopf todo={props.todo} geaendert={props.geaendert} fehler={fehler} />
        <button
          type="button"
          className="termin-text"
          aria-expanded={offen}
          onClick={() => {
            setOffen(!offen);
          }}
        >
          <span className="termin-name">{props.name}</span>
          {/* Ticket 461: Hier stehen eingeplante Zeit und Fälligkeit ganz. */}
          <span className="termin-unter">
            {[t("todo.art"), props.todo.ort, todoZeitText(todo, t, sprache)].filter(Boolean).join(" · ")}
          </span>
        </button>
      </div>
      {offen && (
        <EintragAktionen
          aendern={() => {
            setBearbeiten(true);
          }}
          {...(todo.zustand === "erledigt"
            ? {}
            : {
                erledigen: () => {
                  void todoAendern(props.todo.id, { zustand: "erledigt" }).then((e) => {
                    if (e.ok) props.geaendert();
                    else fehler();
                  });
                },
              })}
        />
      )}
      {bearbeiten && (
        <TerminPopup
          titel="todo.titel_aendern"
          schliessen={() => {
            setBearbeiten(false);
          }}
        >
          <TodoFormular
            todo={props.todo}
            themen={props.themen}
            ordner={props.ordner}
            fertig={() => {
              setBearbeiten(false);
              props.geaendert();
            }}
            abbrechen={() => {
              setBearbeiten(false);
            }}
          />
        </TerminPopup>
      )}
    </div>
  );
}
