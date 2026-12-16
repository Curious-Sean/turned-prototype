import { useEffect, useState } from "react";
import type { InhaltEintrag, TerminArt, ThemaKurz } from "../shared/schemas";
import { heuteIso, isoDatum, plusTage, tageBis } from "../shared/termine";
import { inhalteLaden, TERMINE_ICS } from "./api";
import { useSprache, useT } from "./sprache";
import { TerminEintrag, TerminFormular, useTermine } from "./Termine";
import { ZustandKnopf } from "./Todos";
import { Icon } from "./Icon";

/** Wie im Mockup: fünf Wochen ab dem Montag der laufenden Woche. */
const TAGE_IM_RASTER = 35;

/**
 * Marken unter einem Tag, wie im Mockup: grüner Punkt für Lerntermine, rotes Quadrat für Prüfung und Abgabe.
 * Ticket 108: zuletzt ein grauer Ring für Todos, in der Farbe des offenen Zustands, nach Rückfrage bei Fable.
 */
const MARKEN = ["lernen", "frist", "uebrige", "todo"] as const;
const MARKE: Record<TerminArt, (typeof MARKEN)[number]> = {
  lerntermin: "lernen",
  pruefung: "frist",
  abgabe: "frist",
  uebrige: "uebrige",
};

/**
 * Kalender über das Symbol im Kopf, wie im Mockup: Monatsraster mit einer Marke an jedem Tag mit Termin.
 * Ein Klick auf einen Tag zeigt seine Termine. Das + legt einen Termin an, für das offene Thema oder ein gewähltes.
 * Übrige Termine stehen nur hier und in der ICS-Datei. Ticket 108: dazu die Todos mit Datum, mit Ring zum Weiterschalten,
 * auch erledigte. Angelegt werden sie unter Inhalte, Todos.
 * Der Pfeil lädt alle Termine und Todos mit Datum als ICS-Datei herunter.
 */
export function Kalender(props: {
  themen: ThemaKurz[];
  /** Das Thema, dessen Seite gerade offen ist. Neue Termine gehören zuerst zu ihm. */
  themaId: string | null;
  melden: (text: string, stoerung?: boolean) => void;
  schliessen: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const { termine, anlegen } = useTermine();
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [formOffen, setFormOffen] = useState(false);
  const [todos, setTodos] = useState<InhaltEintrag[]>([]);
  const todosLaden = () =>
    void inhalteLaden("todos").then((e) => {
      if (e.ok) setTodos(e.wert);
    });
  useEffect(todosLaden, []);

  const heute = heuteIso();
  const jetzt = new Date();
  const montag = plusTage(jetzt, -((jetzt.getDay() + 6) % 7));
  const tage = Array.from({ length: TAGE_IM_RASTER }, (_, i) => plusTage(montag, i));
  const letzter = plusTage(montag, TAGE_IM_RASTER - 1);
  const monat = new Intl.DateTimeFormat(sprache, { month: "long" });
  const kopfzeile =
    monat.format(montag) +
    (montag.getMonth() !== letzter.getMonth() ? `, ${monat.format(letzter)}` : "") +
    ` ${String(letzter.getFullYear())}`;
  const wochentage = t("kalender.wochentage").split(" ");
  const tagText = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    return `${wochentage[(d.getDay() + 6) % 7] ?? ""} ${String(d.getDate())}.${String(d.getMonth() + 1)}.`;
  };
  const amTag = gewaehlt ? termine.filter((x) => x.datum === gewaehlt) : [];
  const todosAm = (iso: string) => todos.filter((x) => x.todo?.faellig === iso);
  // Ganztägige zuerst, dann nach Uhrzeit.
  const todosAmTag = gewaehlt ? todosAm(gewaehlt).sort((a, b) => (a.todo?.uhrzeit ?? "").localeCompare(b.todo?.uhrzeit ?? "")) : [];

  return (
    <>
      <div className="menue-hintergrund" onClick={props.schliessen} />
      <div className="kalender" role="dialog" aria-label={t("kalender.titel")}>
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
            }}
          >
            <Icon name="add" groesse={20} />
          </button>
          <a className="symbol" href={TERMINE_ICS} download title={t("kalender.export")} aria-label={t("kalender.export")}>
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
          {formOffen && (
            <TerminFormular
              // Neu aufbauen, wenn ein anderer Tag gewählt ist: Das Datum kommt aus der Wahl.
              key={gewaehlt ?? heute}
              themen={props.themen}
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
          )}
          <span className="kalender-monat">{kopfzeile}</span>
          <div className="kalender-raster">
            {wochentage.map((w) => (
              <span key={w} className="kalender-wochentag">
                {w}
              </span>
            ))}
            {tage.map((d) => {
              const iso = isoDatum(d);
              const abstand = tageBis(iso, heute);
              const arten = new Set<(typeof MARKEN)[number]>(termine.filter((x) => x.datum === iso).map((x) => MARKE[x.art]));
              if (todosAm(iso).length > 0) arten.add("todo");
              const klassen = [
                "kalender-tag",
                abstand === 0 ? "heute" : "",
                iso === gewaehlt ? "gewaehlt" : "",
                abstand < 0 ? "vorbei" : "",
              ];
              return (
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
                  <span className="kalender-zahl">{d.getDate()}</span>
                  <span className="kalender-marken">
                    {MARKEN.filter((m) => arten.has(m)).map((m) => (
                      <span key={m} className={`kalender-marke ${m}`} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          {gewaehlt && (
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
          )}
          {gewaehlt && amTag.length === 0 && todosAmTag.length === 0 && (
            <span className="leise klein">{t("termine.nichts_geplant")}</span>
          )}
          {amTag.map((x) => (
            <TerminEintrag key={x.id} termin={x} form="kalender" melden={props.melden} />
          ))}
          {todosAmTag.map((x) => (
            <div key={x.id} className={`kalender-todo ${x.todo?.zustand ?? ""}`}>
              <ZustandKnopf
                todo={x}
                geaendert={todosLaden}
                fehler={() => {
                  props.melden(t("fehler.allgemein"), true);
                }}
              />
              <span className="termin-text">
                <span className="termin-name">{x.todo?.uhrzeit ? `${x.todo.uhrzeit} ${x.titel}` : x.titel}</span>
                <span className="termin-unter">{[t("todo.art"), x.ort].filter(Boolean).join(" · ")}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
