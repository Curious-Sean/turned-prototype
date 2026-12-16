import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Termin, TerminAnlegen, TerminArt, ThemaKurz } from "../shared/schemas";
import { abstandText, heuteIso, kommendeTermine, naechsteTermine, TERMINART_TEXT } from "../shared/termine";
import type { Schluessel } from "../shared/woerterbuch";
import { terminAnlegen, terminLoeschen, termineLaden } from "./api";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon, type IconName } from "./Icon";

interface TermineWert {
  termine: Termin[];
  anlegen: (eingabe: TerminAnlegen) => Promise<boolean>;
  loeschen: (id: string) => Promise<boolean>;
}

const TermineKontext = createContext<TermineWert>({
  termine: [],
  anlegen: () => Promise.resolve(false),
  loeschen: () => Promise.resolve(false),
});

/**
 * Hält alle Termine der Person. Kalender, Themenseite und "Heute" lesen und ändern sie über `useTermine`,
 * so zeigen alle drei nach jeder Änderung denselben Stand.
 */
export function TermineAnbieter({ children }: { children: ReactNode }) {
  const [termine, setTermine] = useState<Termin[]>([]);

  const neuLaden = useCallback(async () => {
    const ergebnis = await termineLaden();
    if (ergebnis.ok) setTermine(ergebnis.wert);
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
      anlegen: async (eingabe) => danach((await terminAnlegen(eingabe)).ok),
      loeschen: async (id) => danach((await terminLoeschen(id)).ok),
    };
  }, [termine, neuLaden]);

  return <TermineKontext.Provider value={wert}>{children}</TermineKontext.Provider>;
}

export function useTermine(): TermineWert {
  return useContext(TermineKontext);
}

/** Reihenfolge der Arten im Formular. Wie im Mockup steht der Lerntermin vorn und ist vorgewählt. */
const ARTEN_IM_FORMULAR: TerminArt[] = ["lerntermin", "pruefung", "abgabe", "uebrige"];

/** Symbol jeder Art im Kalender. Prüfung und Abgabe teilen sich die Fahne wie im Mockup. */
const SYMBOL: Record<TerminArt, IconName> = { pruefung: "flag", abgabe: "flag", lerntermin: "school", uebrige: "event" };

/** Name mit Uhrzeit, wenn der Termin eine hat, etwa "Hirnnerven · 14:30" wie auf der Themenseite des Mockups. */
function mitUhrzeit(text: string, termin: Termin): string {
  return termin.uhrzeit ? `${text} · ${termin.uhrzeit}` : text;
}

/**
 * Neuer Termin wie im Kalender des Mockups: Name, Knöpfe für die Art, Datum, ✓. Beim Lerntermin dazu die Uhrzeit.
 * Ist ein Thema offen, gehört der Termin zu ihm. Sonst wählt die Person das Thema.
 */
export function TerminFormular(props: {
  themen: ThemaKurz[];
  /** Das Thema, dessen Seite offen ist, sonst null. */
  offenesThema: string | null;
  /** Vorgabe für das Datum als JJJJ-MM-TT. */
  datum: string;
  speichern: (eingabe: TerminAnlegen) => Promise<boolean>;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [art, setArt] = useState<TerminArt>("lerntermin");
  const [datum, setDatum] = useState(props.datum);
  const [uhrzeit, setUhrzeit] = useState("");
  const [gewaehltesThema, setGewaehltesThema] = useState(props.themen[0]?.id ?? "");
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [sendet, setSendet] = useState(false);
  const themaId = props.offenesThema ?? gewaehltesThema;
  const lerntermin = art === "lerntermin";

  async function senden() {
    const fehlt: Schluessel | null =
      name.trim() === ""
        ? "termin.name_fehlt"
        : datum === ""
          ? "termin.datum_fehlt"
          : lerntermin && uhrzeit === ""
            ? "termin.uhrzeit_fehlt"
            : themaId === ""
              ? "termin.kein_thema"
              : null;
    if (fehlt) {
      setMeldung(fehlt);
      return;
    }
    setSendet(true);
    const ok = await props.speichern({ themaId, name, art, datum, ...(lerntermin ? { uhrzeit } : {}) });
    setSendet(false);
    setMeldung(ok ? null : "fehler.allgemein");
  }

  if (themaId === "") return <p className="termin-form leise klein">{t("termin.kein_thema")}</p>;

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
      {props.offenesThema === null && (
        <select
          value={gewaehltesThema}
          aria-label={t("termin.thema")}
          onChange={(e) => {
            setGewaehltesThema(e.target.value);
          }}
        >
          {props.themen.map((th) => (
            <option key={th.id} value={th.id}>
              {th.name}
            </option>
          ))}
        </select>
      )}
      <div className="termin-arten" role="radiogroup">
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
            {t(TERMINART_TEXT[a])}
          </button>
        ))}
      </div>
      <div className="termin-datum">
        <input
          type="date"
          value={datum}
          aria-label={t("termin.datum")}
          onChange={(e) => {
            setDatum(e.target.value);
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
      {lerntermin && (
        <div className="termin-zeit">
          <input
            type="time"
            value={uhrzeit}
            title={t("termin.uhrzeit")}
            aria-label={t("termin.uhrzeit")}
            onChange={(e) => {
              setUhrzeit(e.target.value);
            }}
          />
        </div>
      )}
      {meldung && (
        <Fehlermeldung text={t(meldung)} meldbar={meldung === "fehler.allgemein"} />
      )}
    </div>
  );
}

/** Marke der Art, Name mit Uhrzeit und Abstand, wie eine Zeile unter "Termine" auf der Themenseite des Mockups. */
function ZeilenInhalt(props: { termin: Termin; mitThema?: boolean }) {
  const t = useT();
  const { termin } = props;
  return (
    <>
      <span className="termin-marke">{t(TERMINART_TEXT[termin.art])}</span>
      <span className="termin-name">
        {mitUhrzeit(termin.name, termin)}
        {props.mitThema && <span className="termin-unter"> · {termin.themaName}</span>}
      </span>
      <span className="termin-abstand">{abstandText(termin.datum, heuteIso(), t)}</span>
    </>
  );
}

/**
 * Ein Termin, der sich per Klick öffnet. Offen zeigt er wie im Mockup nur "Erledigt", das löscht den Termin.
 * Im Kalender mit Symbol und darunter der Art, auf "Heute" als Zeile mit Thema.
 */
export function TerminEintrag(props: { termin: Termin; form: "kalender" | "zeile"; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { loeschen } = useTermine();
  const [offen, setOffen] = useState(false);
  const { termin } = props;

  return (
    <div className={`termin ${props.form === "kalender" ? "im-kalender" : "als-zeile"} ${termin.art}`}>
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
              <span className="termin-unter">{mitUhrzeit(t(TERMINART_TEXT[termin.art]), termin)}</span>
            </span>
          </>
        ) : (
          <ZeilenInhalt termin={termin} mitThema />
        )}
      </button>
      {offen && (
        <div className="termin-aktionen">
          <button
            type="button"
            className="erledigt"
            onClick={() => {
              void loeschen(termin.id).then((ok) => {
                props.melden(ok ? t("termin.erledigt_meldung", { name: termin.name }) : t("fehler.allgemein"));
              });
            }}
          >
            <Icon name="check" groesse={16} />
            {t("termin.erledigt")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Abschnitt "Termine" der Themenseite wie im Mockup: Prüfungen, Abgaben und Lerntermine des Themas ab heute,
 * frühester zuerst, rechts die Tage bis dahin. Ohne + und ohne Klick, neue Termine kommen über den Kalender.
 */
export function TermineAbschnitt(props: { themaId: string }) {
  const t = useT();
  const { termine } = useTermine();

  return (
    <section className="flaeche termine">
      <div className="flaeche-titel">
        <h2>{t("termine.titel")}</h2>
      </div>
      {kommendeTermine(termine, props.themaId, heuteIso()).map((x) => (
        <div key={x.id} className={`termin als-zeile ${x.art}`}>
          <div className="termin-kopf">
            <ZeilenInhalt termin={x} />
          </div>
        </div>
      ))}
    </section>
  );
}

/** "Termine" auf "Heute": Prüfungen, Abgaben und Lerntermine aller Themen von heute bis in sechs Tagen. */
export function TermineHeute(props: { melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { termine } = useTermine();
  const naechste = naechsteTermine(termine, heuteIso());

  return (
    <section className="flaeche termine">
      <div className="flaeche-titel">
        <h2>{t("termine.titel")}</h2>
      </div>
      {naechste.length === 0 && <span className="leise klein">{t("termine.nichts_geplant")}</span>}
      {naechste.map((x) => (
        <TerminEintrag key={x.id} termin={x} form="zeile" melden={props.melden} />
      ))}
    </section>
  );
}
