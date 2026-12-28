import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { endetVorAnfang, type Termin, type TerminAendern, type TerminAnlegen, type TerminArt, type TerminErledigt, type ThemaKurz, type TodoPrioritaet, type Zweck } from "../shared/schemas";
import { abstandAb, abstandText, heuteIso, kommendeTermine, letzterTag, naechsteTermine, TERMINART_TEXT } from "../shared/termine";
import { PRIORITAET_TEXT, TODO_PRIORITAETEN } from "../shared/todos";
import type { Schluessel } from "../shared/woerterbuch";
import { terminAendern, terminAnlegen, terminErledigen, terminLoeschen, termineLaden } from "./api";
import { useSprache, useT } from "./sprache";
import { PrioritaetPunkt } from "./Todos";
import { Fehlermeldung } from "./Meldefenster";
import { Icon, type IconName } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

interface TermineWert {
  termine: Termin[];
  /** Falsch, bis der Server die Termine geliefert hat. */
  geladen: boolean;
  /** Ticket 389: die Themen für die Themenwahl in jedem Formular, auch beim Ändern. */
  themen: ThemaKurz[];
  anlegen: (eingabe: TerminAnlegen) => Promise<boolean>;
  /** Ticket 236. */
  aendern: (id: string, aenderung: TerminAendern) => Promise<boolean>;
  loeschen: (id: string) => Promise<boolean>;
  /** Ticket 595: "Erledigt". Leer, wenn es nicht ging. */
  erledigen: (id: string) => Promise<TerminErledigt | null>;
  /** Ticket 583: nachdem die Planung Lerntermine eingetragen oder weggelegt hat. */
  neuLaden: () => Promise<void>;
}

const TermineKontext = createContext<TermineWert>({
  termine: [],
  geladen: false,
  themen: [],
  anlegen: () => Promise.resolve(false),
  aendern: () => Promise.resolve(false),
  loeschen: () => Promise.resolve(false),
  erledigen: () => Promise.resolve(null),
  neuLaden: () => Promise.resolve(),
});

/**
 * Hält alle Termine der Person. Kalender, Themenseite und "Heute" lesen und ändern sie über `useTermine`,
 * so zeigen alle drei nach jeder Änderung denselben Stand.
 */
export function TermineAnbieter({ children, themen }: { children: ReactNode; themen: ThemaKurz[] }) {
  const [termine, setTermine] = useState<Termin[]>([]);
  const [geladen, setGeladen] = useState(false);

  const neuLaden = useCallback(async () => {
    const ergebnis = await termineLaden();
    if (!ergebnis.ok) return;
    setTermine(ergebnis.wert);
    setGeladen(true);
  }, []);

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  const wert = useMemo<TermineWert>(() => {
    const danach = async (ok: boolean) => {
      if (ok) await neuLaden();
      return ok;
    };
    return {
      termine,
      geladen,
      themen,
      anlegen: async (eingabe) => danach((await terminAnlegen(eingabe)).ok),
      aendern: async (id, aenderung) => danach((await terminAendern(id, aenderung)).ok),
      loeschen: async (id) => danach((await terminLoeschen(id)).ok),
      erledigen: async (id) => {
        const e = await terminErledigen(id);
        await danach(e.ok);
        return e.ok ? e.wert : null;
      },
      neuLaden,
    };
  }, [termine, geladen, themen, neuLaden]);

  return <TermineKontext.Provider value={wert}>{children}</TermineKontext.Provider>;
}

export function useTermine(): TermineWert {
  return useContext(TermineKontext);
}

/**
 * Reihenfolge der Arten im Formular. Wie im Mockup steht der Lerntermin vorn und ist vorgewählt. Ticket 389: Der
 * persönliche Meilenstein steht vor "Übrige", die als Rest zuletzt kommt.
 */
const ARTEN_IM_FORMULAR: TerminArt[] = ["lerntermin", "pruefung", "abgabe", "meilenstein", "uebrige"];

/**
 * Symbol jeder Art im Kalender. Ticket 597, entschieden am 27.12.2026 vom Gründer: Die Fahne steht in der App nur noch
 * für das Melden, darum hat jede Art ein eigenes Symbol.
 */
const SYMBOL: Record<TerminArt, IconName> = {
  // Ticket 601: ein Blatt mit Stift statt der Sprechblasen mit Fragezeichen.
  pruefung: "contract_edit",
  abgabe: "assignment_turned_in",
  lerntermin: "school",
  meilenstein: "trophy",
  uebrige: "event",
};

/** Ticket 389: Diese Arten wirken mit Thema auf "Wiederholen", ohne Thema nicht. Das Formular sagt es im Tooltip. */
const WIRKT_MIT_THEMA: TerminArt[] = ["pruefung", "abgabe"];

/** Ein Datum kurz, etwa "Mo 3.3.", in der Sprache der Person. */
function tagKurz(iso: string, sprache: string): string {
  return new Intl.DateTimeFormat(sprache, { weekday: "short", day: "numeric", month: "numeric" }).format(new Date(`${iso}T00:00:00`));
}

/**
 * Zeit des Termins als Text. Ein Zeitpunkt zeigt nur die Uhrzeit, etwa "14:30". Ticket 389: Eine Spanne zeigt Anfang und
 * Ende, etwa "Mo 1.3. 08:00 – Mi 3.3. 12:00"; am selben Tag nur die Uhrzeiten.
 */
export function zeitText(termin: Pick<Termin, "datum" | "uhrzeit" | "endeDatum" | "endeUhrzeit">, sprache: string): string {
  if (termin.endeDatum === null) return termin.uhrzeit ?? "";
  if (termin.endeDatum === termin.datum) {
    return termin.uhrzeit || termin.endeUhrzeit ? `${termin.uhrzeit ?? ""}–${termin.endeUhrzeit ?? ""}` : "";
  }
  const teil = (datum: string, uhrzeit: string | null) => [tagKurz(datum, sprache), uhrzeit].filter(Boolean).join(" ");
  return `${teil(termin.datum, termin.uhrzeit)} – ${teil(termin.endeDatum, termin.endeUhrzeit)}`;
}

/** Name mit Zeit, wenn der Termin eine hat, etwa "Hirnnerven · 14:30" wie auf der Themenseite des Mockups. */
function mitZeit(text: string, termin: Termin, sprache: string): string {
  const zeit = zeitText(termin, sprache);
  return zeit ? `${text} · ${zeit}` : text;
}

/** Ticket 389: die Priorität als Punkt wie beim Todo, mit Namen im Tooltip. */
function TerminPunkt(props: { prioritaet: TodoPrioritaet }) {
  const t = useT();
  const text = t("termin.prioritaet_ist", { prioritaet: t(PRIORITAET_TEXT[props.prioritaet]) });
  return (
    <span className="todo-punkt termin-punkt" role="img" title={text} aria-label={text}>
      <PrioritaetPunkt prioritaet={props.prioritaet} />
    </span>
  );
}

/**
 * Neuer Termin wie im Kalender des Mockups: Name, Knöpfe für die Art, Datum, ✓.
 * Ticket 389, entschieden am 22.12.2026 vom Gründer: In der Themenwahl steht "Kein Thema"; ein offenes Thema ist
 * vorgewählt, sonst "Kein Thema" (entschieden nach Rückfrage bei Fable). Dazu Priorität wie beim Todo, Anfang und
 * optional Ende, je mit Datum und optional Uhrzeit, für alle Arten. Ticket 236: Mit `termin` ändert es diesen Termin,
 * vorausgefüllt, samt Thema.
 */
export function TerminFormular(props: {
  /** Das Thema, dessen Seite offen ist, sonst null. */
  offenesThema: string | null;
  /** Vorgabe für das Datum als JJJJ-MM-TT, leer: ohne Vorgabe. */
  datum: string;
  /** Vorgewählte Art. Ohne Angabe Lerntermin wie im Mockup. */
  art?: TerminArt;
  /** Ticket 236: der Termin, den das Formular ändert. */
  termin?: Termin;
  speichern: (eingabe: TerminAnlegen) => Promise<boolean>;
}) {
  const t = useT();
  const { themen } = useTermine();
  const alt = props.termin;
  const [name, setName] = useState(alt?.name ?? "");
  const [art, setArt] = useState<TerminArt>(alt?.art ?? props.art ?? "lerntermin");
  const [prioritaet, setPrioritaet] = useState<TodoPrioritaet>(alt?.prioritaet ?? "normal");
  const [datum, setDatum] = useState(alt?.datum ?? props.datum);
  const [uhrzeit, setUhrzeit] = useState(alt?.uhrzeit ?? "");
  const [endeDatum, setEndeDatum] = useState(alt?.endeDatum ?? "");
  const [endeUhrzeit, setEndeUhrzeit] = useState(alt?.endeUhrzeit ?? "");
  const [themaId, setThemaId] = useState(alt ? (alt.themaId ?? "") : (props.offenesThema ?? ""));
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [sendet, setSendet] = useState(false);
  const ohneWirkung = themaId === "" && WIRKT_MIT_THEMA.includes(art);
  const endeVorAnfang = endeDatum !== "" && endetVorAnfang({ datum, uhrzeit }, { datum: endeDatum, uhrzeit: endeUhrzeit });

  async function senden() {
    const fehlt: Schluessel | null =
      name.trim() === ""
        ? "termin.name_fehlt"
        : datum === ""
          ? "termin.datum_fehlt"
          : endeUhrzeit !== "" && endeDatum === ""
            ? "termin.ende_datum_fehlt"
            : endeVorAnfang
              ? "termin.ende_vor_anfang"
              : null;
    if (fehlt) {
      setMeldung(fehlt);
      return;
    }
    setSendet(true);
    const ok = await props.speichern({
      ...(themaId === "" ? {} : { themaId }),
      name,
      art,
      prioritaet,
      datum,
      ...(uhrzeit === "" ? {} : { uhrzeit }),
      ...(endeDatum === "" ? {} : { endeDatum }),
      ...(endeUhrzeit === "" ? {} : { endeUhrzeit }),
    });
    setSendet(false);
    setMeldung(ok ? null : "fehler.allgemein");
  }

  return (
    <div className="termin-form">
      <input
        value={name}
        placeholder={t("termin.name_beispiel")}
        aria-label={t("termin.name")}
        autoFocus
        onChange={(e) => {
          setName(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") void senden();
        }}
      />
      <div className="termin-thema">
        <select
          value={themaId}
          aria-label={t("termin.thema")}
          title={ohneWirkung ? t("termin.ohne_thema_tooltip") : undefined}
          onChange={(e) => {
            setThemaId(e.target.value);
          }}
        >
          <option value="">{t("termin.ohne_thema")}</option>
          {themen.map((th) => (
            <option key={th.id} value={th.id}>
              {th.name}
            </option>
          ))}
        </select>
        {ohneWirkung && (
          <span className="termin-hinweis" role="img" title={t("termin.ohne_thema_tooltip")} aria-label={t("termin.ohne_thema_tooltip")}>
            <Icon name="info" groesse={16} />
          </span>
        )}
      </div>
      <div className="termin-arten umbrechen" role="radiogroup" aria-label={t("termin.art_wahl")}>
        {ARTEN_IM_FORMULAR.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={art === a}
            className={art === a ? "an" : ""}
            onClick={() => {
              setArt(a);
            }}
          >
            {a === "meilenstein" && <Icon name="trophy" groesse={14} />}
            {t(TERMINART_TEXT[a])}
          </button>
        ))}
      </div>
      <div className="termin-arten" role="radiogroup" aria-label={t("termin.prioritaet")}>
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
      <div className="termin-zeitraum">
        <span className="termin-feld">{t("termin.anfang")}</span>
        <div className="termin-datum">
          <input
            type="date"
            value={datum}
            aria-label={t("termin.datum")}
            onChange={(e) => {
              setDatum(e.target.value);
            }}
          />
          <input
            type="time"
            className="termin-uhr"
            value={uhrzeit}
            title={t("termin.uhrzeit")}
            aria-label={t("termin.uhrzeit")}
            onChange={(e) => {
              setUhrzeit(e.target.value);
            }}
          />
          {/* Platzhalter in der Breite des Knopfs darunter, so stehen die Felder bündig. */}
          <span className="speichern-platz" />
        </div>
        <span className="termin-feld">{t("termin.ende")}</span>
        <div className="termin-datum">
          <input
            type="date"
            value={endeDatum}
            min={datum || undefined}
            aria-label={t("termin.ende_datum")}
            title={t("termin.ende_datum")}
            onChange={(e) => {
              setEndeDatum(e.target.value);
            }}
          />
          <input
            type="time"
            className="termin-uhr"
            value={endeUhrzeit}
            disabled={endeDatum === ""}
            title={t("termin.ende_uhrzeit")}
            aria-label={t("termin.ende_uhrzeit")}
            onChange={(e) => {
              setEndeUhrzeit(e.target.value);
            }}
          />
          <button
            type="button"
            className="speichern"
            title={t("termin.speichern")}
            aria-label={t("termin.speichern")}
            disabled={sendet}
            onClick={() => void senden()}
          >
            <Icon name="check" groesse={18} />
          </button>
        </div>
      </div>
      {meldung && (
        <Fehlermeldung text={t(meldung)} meldbar={meldung === "fehler.allgemein"} />
      )}
    </div>
  );
}

/**
 * Ticket 428, entschieden am 23.12.2026 vom Gründer: Termin eintragen und ändern öffnen ein Popup mit einem Kreuz, das
 * ohne Speichern abbricht, wie "Neues Todo". Vorschläge von Claude, vom Gründer nicht einzeln bestätigt: Escape bricht
 * ebenfalls ab; ein Klick neben das Popup auch, aber nur solange die Person nichts eingetragen hat. Der Fokus liegt
 * beim Öffnen im ersten Feld und kehrt beim Schliessen zum auslösenden Knopf zurück.
 */
export function TerminPopup(props: { titel: Schluessel; schliessen: () => void; children: ReactNode }) {
  const t = useT();
  const { schliessen } = props;
  // Beim ersten Aufbau gemerkt, bevor das erste Feld den Fokus nimmt.
  const [ausloeser] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const [beruehrt, setBeruehrt] = useState(false);

  useEffect(
    () => () => {
      if (ausloeser?.isConnected) ausloeser.focus();
    },
    [ausloeser],
  );

  return (
    <DialogHintergrund
      className="termin-popup"
      beiEscape={schliessen}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !beruehrt) schliessen();
      }}
    >
      <div
        className="dialog schmal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="termin-popup-titel"
        onInput={() => {
          setBeruehrt(true);
        }}
        onClick={() => {
          setBeruehrt(true);
        }}
      >
        <div className="dialog-kopf">
          <h3 id="termin-popup-titel">{t(props.titel)}</h3>
          <button type="button" className="symbol" onClick={schliessen} aria-label={t("termin.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        {props.children}
      </div>
    </DialogHintergrund>
  );
}

/**
 * Marke der Art, Punkt der Priorität, Name mit Zeit und Abstand, wie eine Zeile unter "Termine" auf der Themenseite des
 * Mockups. Ticket 389: Ohne Thema steht kein Thema dahinter; eine laufende Spanne zählt ab heute.
 */
function ZeilenInhalt(props: { termin: Termin; mitThema?: boolean }) {
  const t = useT();
  const { sprache } = useSprache();
  const { termin } = props;
  const heute = heuteIso();
  return (
    <>
      <span className="termin-marke">
        {termin.art === "meilenstein" && <Icon name="trophy" groesse={12} />}
        {t(TERMINART_TEXT[termin.art])}
      </span>
      <TerminPunkt prioritaet={termin.prioritaet} />
      <span className="termin-name">
        {mitZeit(termin.name, termin, sprache)}
        {props.mitThema && termin.themaName !== null && <span className="termin-unter"> · {termin.themaName}</span>}
      </span>
      <span className="termin-abstand">
        {/* Ticket 600: Die Planung zeigt auch einen Termin, der schon vorbei ist. */}
        {letzterTag(termin) < heute
          ? new Intl.DateTimeFormat(sprache === "de" ? "de-CH" : "en-GB", { day: "numeric", month: "numeric", year: "numeric" }).format(new Date(`${letzterTag(termin)}T12:00`))
          : abstandText(abstandAb(termin, heute), heute, t)}
      </span>
    </>
  );
}

/** Ticket 601, entschieden am 27.12.2026 vom Gründer: "Ändern" und "Erledigt" nur als Symbole, in allen Ansichten. */
export function EintragAktionen(props: {
  aendern: () => void;
  /** Fehlt bei einem schon erledigten Todo. */
  erledigen?: () => void;
  /** Auf der Themenseite heisst "Erledigt" "Entfernen". */
  entfernen?: boolean;
}) {
  const t = useT();
  const ende = t(props.entfernen ? "termin.entfernen" : "termin.erledigt");
  return (
    <div className="termin-aktionen">
      <button type="button" className="symbol" title={t("termin.aendern")} aria-label={t("termin.aendern")} onClick={props.aendern}>
        <Icon name="edit" groesse={18} />
      </button>
      {props.erledigen && (
        <button type="button" className="symbol" title={ende} aria-label={ende} onClick={props.erledigen}>
          <Icon name={props.entfernen ? "delete" : "check"} groesse={18} />
        </button>
      )}
    </div>
  );
}

/**
 * Ein Termin, der sich per Klick öffnet. Offen zeigt er wie im Mockup "Erledigt", das löscht den Termin, und seit
 * Ticket 236 "Ändern" mit dem Formular des Kalenders. Im Kalender mit Symbol und darunter der Art, auf "Heute" als Zeile
 * mit Thema. Auf der Themenseite (Ticket 236) als Zeile ohne Thema, dort heisst "Erledigt" "Entfernen": Ein
 * Prüfungstermin fällt weg, statt erledigt zu sein.
 */
export function TerminEintrag(props: {
  termin: Termin;
  form: "kalender" | "zeile" | "thema";
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const { aendern, loeschen, erledigen } = useTermine();
  const [offen, setOffen] = useState(false);
  const [bearbeiten, setBearbeiten] = useState(false);
  const { termin } = props;
  const imThema = props.form === "thema";
  /** Der Satz für die Person, leer, wenn es nicht ging. */
  const wegnehmen = async (): Promise<string | null> => {
    if (imThema) return (await loeschen(termin.id)) ? t("termin.entfernt_meldung", { name: termin.name }) : null;
    const erledigt = await erledigen(termin.id);
    if (!erledigt) return null;
    return erledigt.planungEndet
      ? t("termin.erledigt_planung", { name: termin.name, thema: termin.themaName ?? "" })
      : t("termin.erledigt_meldung", { name: termin.name });
  };

  return (
    <div className={`termin ${props.form === "kalender" ? "im-kalender" : "als-zeile"} ${termin.art}`}>
      {bearbeiten && (
        <TerminPopup
          titel="termin.titel_aendern"
          schliessen={() => {
            setBearbeiten(false);
          }}
        >
          <TerminFormular
            offenesThema={termin.themaId}
            datum={termin.datum}
            termin={termin}
            speichern={async (eingabe) => {
              const ok = await aendern(termin.id, eingabe);
              if (ok) {
                setBearbeiten(false);
                props.melden(t("termin.geaendert"));
              }
              return ok;
            }}
          />
        </TerminPopup>
      )}
      <button
        type="button"
        className="termin-kopf"
        aria-expanded={offen}
        onClick={() => {
          setOffen(!offen);
        }}
      >
        {props.form === "kalender" ? (
          <>
            <Icon name={SYMBOL[termin.art]} groesse={16} className="termin-symbol" />
            <span className="termin-text">
              <span className="termin-name">{termin.name}</span>
              <span className="termin-unter">
                {mitZeit(t(TERMINART_TEXT[termin.art]), termin, sprache)}
              </span>
            </span>
            <TerminPunkt prioritaet={termin.prioritaet} />
          </>
        ) : (
          <ZeilenInhalt termin={termin} mitThema={!imThema} />
        )}
      </button>
      {offen && (
        <EintragAktionen
          entfernen={imThema}
          aendern={() => {
            setBearbeiten(true);
          }}
          erledigen={() => {
            void wegnehmen().then((text) => {
              props.melden(text ?? t("fehler.allgemein"), text === null);
            });
          }}
        />
      )}
    </div>
  );
}

/**
 * Abschnitt "Termine" der Themenseite wie im Mockup: Prüfungen, Abgaben und Lerntermine des Themas ab heute,
 * frühester zuerst, rechts die Tage bis dahin. Ticket 236, Ausnahme vom Mockup: Das "+" im Kopf trägt einen Termin nach,
 * mit vorgewählter Prüfung, denn darum ging es im Befund. Ein Klick auf eine Zeile zeigt "Ändern" und "Entfernen".
 */
export function TermineAbschnitt(props: { themaId: string; zweck: Zweck; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { termine, geladen, anlegen } = useTermine();
  const [formOffen, setFormOffen] = useState(false);
  /** Ticket 494: Wer auf eine Prüfung lernt und noch keinen Termin hat, bekommt den Hinweis dazu. */
  const kommende = kommendeTermine(termine, props.themaId, heuteIso());
  const terminFehlt = geladen && props.zweck !== "praxis" && !termine.some((x) => x.themaId === props.themaId);

  return (
    <section className="flaeche termine" aria-labelledby="termine-titel">
      <div className="flaeche-titel">
        <h2 id="termine-titel" className="wachsen">
          {t("termine.titel")}
        </h2>
        <button
          type="button"
          className="kasten-plus"
          data-hinweis={terminFehlt ? "termin" : undefined}
          title={t("termin.hinzufuegen")}
          aria-label={t("termin.hinzufuegen")}
          aria-expanded={formOffen}
          onClick={() => {
            setFormOffen(!formOffen);
          }}
        >
          <Icon name="add" groesse={20} />
        </button>
      </div>
      {formOffen && (
        <TerminPopup
          titel="termin.titel_neu"
          schliessen={() => {
            setFormOffen(false);
          }}
        >
          <TerminFormular
            offenesThema={props.themaId}
            datum=""
            art="pruefung"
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
      {geladen && kommende.length === 0 && <span className="leise klein">{t("termine.nichts_geplant")}</span>}
      {kommende.map((x) => (
        <TerminEintrag key={x.id} termin={x} form="thema" melden={props.melden} />
      ))}
    </section>
  );
}

/**
 * "Termine" auf "Heute": Prüfungen, Abgaben und Lerntermine aller Themen von heute bis in sechs Tagen. Ticket 306,
 * entschieden am 21.12.2026 vom Gründer: Das Plus im Kopf öffnet das Formular für einen neuen Termin, wie das Plus bei
 * "Weitermachen". Die Person wählt darin das Thema oder "Kein Thema" (Ticket 389).
 */
export function TermineHeute(props: {
  /** Ticket 456: Ohne Termin fehlt der Kasten, solange die Person noch nichts angelegt hat. */
  nurMitInhalt: boolean;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { termine, anlegen } = useTermine();
  const [formOffen, setFormOffen] = useState(false);
  const naechste = naechsteTermine(termine, heuteIso());
  if (props.nurMitInhalt && naechste.length === 0) return null;

  return (
    <section className="flaeche termine" aria-label={t("termine.titel")}>
      <div className="flaeche-titel">
        <h2>{t("termine.titel")}</h2>
        <button
          type="button"
          className="kasten-plus"
          title={t("termin.hinzufuegen")}
          aria-label={t("termin.hinzufuegen")}
          aria-expanded={formOffen}
          onClick={() => {
            setFormOffen(!formOffen);
          }}
        >
          <Icon name="add" groesse={20} />
        </button>
      </div>
      {formOffen && (
        <TerminPopup
          titel="termin.titel_neu"
          schliessen={() => {
            setFormOffen(false);
          }}
        >
          <TerminFormular
            offenesThema={null}
            datum=""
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
      {naechste.length === 0 && <span className="leise klein">{t("termine.nichts_geplant")}</span>}
      {naechste.map((x) => (
        <TerminEintrag key={x.id} termin={x} form="zeile" melden={props.melden} />
      ))}
    </section>
  );
}
