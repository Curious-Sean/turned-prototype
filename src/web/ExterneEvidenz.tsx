import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { evidenzSchema, quellenartSchema, type Evidenz, type EvidenzHinzufuegen, type Fehlergrund, type Quellenart } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { evidenzBerichten, evidenzSuchen, websucheVorschlagen, type Ergebnis } from "./api";
import { EinstellungenOeffnenKontext, useEinstellungen } from "./Einstellungen";
import { EVIDENZ_WEG, evidenzauftrag, evidenzauftragMerken, liegtOderLaeuft, useImHintergrund, type Evidenzort } from "./hintergrund";
import { Icon } from "./Icon";
import { Fehlermeldung } from "./Meldefenster";
import { useT } from "./sprache";

// Ticket 709, ADR 0017, entschieden am 30.12.2026 vom Gründer (Prototyp Variante B): Externe Evidenz ist der Reiter "Aus dem
// Web" in "Dokument hinzufügen". Ein Feld für Thema, Frage oder Website, darunter die Funde. Was die Person hinzufügt,
// landet dort, wo ein Upload am selben Ort landet. Gesucht wird erst mit "Suchen". Kann kein Zugang suchen, fehlt der Reiter.

/** Womit der Reiter "Aus dem Web" aufgeht. */
export interface EvidenzVorgabe {
  /** Steht im Feld, etwa der Text der Bitte im Chat. */
  frage?: string;
  /** Ein Widerspruch im Material: Turny schreibt daraus die Frage und wählt Quellenarten vor. */
  widerspruch?: { paar: string; vorschlag: string; stellen: string[] };
}

/** Öffnet den Reiter "Aus dem Web" für die laufende Session. Das Gespräch stellt es bereit, null ohne Zugang. */
export const EvidenzKontext = createContext<((vorgabe: EvidenzVorgabe) => void) | null>(null);

export function useEvidenzOeffnen(): ((vorgabe: EvidenzVorgabe) => void) | null {
  return useContext(EvidenzKontext);
}

/** Ob ein Zugang der Person im Web suchen kann. Start fragt den Server. */
export const EvidenzZugangKontext = createContext(false);

export function useEvidenzZugang(): boolean {
  return useContext(EvidenzZugangKontext);
}

/** Der Name eines Knopfs zum Hochladen: "Dokument hinzufügen", wenn es den Reiter "Aus dem Web" gibt, sonst `ohne`. */
export function useHinzufuegenName(ohne: Schluessel): Schluessel {
  return useEvidenzZugang() ? "upload.titel" : ohne;
}

export type Fund = EvidenzHinzufuegen["fund"];
/** Woran ein Fund in der Liste zu erkennen ist. Einen Bericht gibt es je Suche nur einmal. */
export const fundschluessel = (f: Fund) => (f.art === "quelle" ? f.url : "bericht");

/** Dieselbe Erkennung wie im Prototyp: Das ganze Feld ist eine Adresse, mit oder ohne https. */
const WEBSITE = /^\s*(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?\s*$/i;

/** Der Text zu einem Fehler der Suche. */
function fehlertext(ergebnis: Extract<Ergebnis<unknown>, { ok: false }>, t: ReturnType<typeof useT>): string {
  // Ticket 333: Mit Grund steht die Meldung des Suchdienstes darunter, nicht im ersten Satz.
  if (ergebnis.code === "websuche_fehler" && ergebnis.meldung && !ergebnis.grund) return t("websuche.fehler_grund", { grund: ergebnis.meldung });
  return t(
    ergebnis.code === "keine_websuche"
      ? "websuche.keine"
      : ergebnis.code === "kostenlimit_erreicht"
        ? "websuche.kostenlimit"
        : ergebnis.code === "kein_schluessel"
          ? "websuche.kein_modell"
          : "websuche.fehler",
  );
}

export type Dokumentreiter = "geraet" | "web";

/** Die beiden Reiter von "Dokument hinzufügen". */
export function Dokumentreiterzeile(props: { reiter: Dokumentreiter; waehlen: (r: Dokumentreiter) => void }) {
  const t = useT();
  return (
    <div className="dokument-reiter" role="tablist">
      {(["geraet", "web"] as const).map((r) => (
        <button
          key={r}
          type="button"
          role="tab"
          aria-selected={props.reiter === r}
          onClick={() => {
            props.waehlen(r);
          }}
        >
          <Icon name={r === "geraet" ? "upload" : "travel_explore"} groesse={16} />
          {t(`evidenz.reiter.${r}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * Stand der Suche in einem Fenster. Er bleibt, wenn die Person den Reiter wechselt. Schliesst sie das Fenster, sucht Turny
 * weiter, und das nächste Fenster zeigt den Stand (hintergrund.ts). `aktiv`: Das Fenster zeigt die Reiter. `ort`: wohin die
 * Funde kommen, damit die Kopfleiste dorthin zurückführt.
 */
export function useEvidenzSuche({ aktiv, ort, vorgabe }: { aktiv: boolean; ort: Evidenzort; vorgabe?: EvidenzVorgabe | undefined }) {
  const t = useT();
  const zugang = useEvidenzZugang();
  const an = aktiv && zugang;
  const [reiter, setReiter] = useState<Dokumentreiter>(() => (vorgabe || liegtOderLaeuft(EVIDENZ_WEG) ? "web" : "geraet"));
  const [text, setText] = useState(() => (vorgabe ? (vorgabe.frage ?? "") : liegtOderLaeuft(EVIDENZ_WEG) ? (evidenzauftrag()?.auftrag ?? "") : ""));
  const [quellen, setQuellen] = useState<Quellenart[]>([]);
  const [andere, setAndere] = useState("");
  const [evidenz, setEvidenz] = useState<Evidenz | null>(null);
  const [fehler, setFehler] = useState<{ text: string; grund?: Fehlergrund; stoerung: boolean } | null>(null);
  /** Turny schreibt die Frage zum Widerspruch noch. */
  const [schreibt, setSchreibt] = useState(vorgabe?.widerspruch !== undefined);
  const getippt = useRef(false);
  /** Je Fund, ob er gerade dazukommt oder schon da ist. Hier, damit der andere Reiter es nicht vergisst. */
  const [fundstand, setFundstand] = useState<Partial<Record<string, "laeuft" | "da">>>({});

  function zeigen(e: Ergebnis<Evidenz>) {
    if (e.ok) {
      setEvidenz(e.wert);
      return;
    }
    // Ticket 333: Kein Zugang, kein Modell und das Kostenlimit sind bekannte Zustände, kein Grund und kein "Melden".
    const stoerung = !["keine_websuche", "kein_schluessel", "kostenlimit_erreicht"].includes(e.code ?? "");
    setFehler({ text: fehlertext(e, t), ...(e.grund ? { grund: e.grund } : {}), stoerung });
  }
  const { laeuft, starten, abbrechen } = useImHintergrund(an ? EVIDENZ_WEG : null, evidenzSchema, (e) => {
    // Das Ergebnis einer Suche, die ein früheres Fenster begann: Ihr Auftrag gehört ins Feld.
    getippt.current = true;
    setText(evidenzauftrag()?.auftrag ?? "");
    zeigen(e);
  });

  // Am Widerspruch schreibt das günstige Modell die Frage. Scheitert das, steht Turnys Vorschlag im Feld.
  const widerspruch = vorgabe?.widerspruch;
  const sessionId = ort.sessionId;
  useEffect(() => {
    if (!an || !widerspruch) return;
    const lage = { aktiv: true };
    void websucheVorschlagen(widerspruch.stellen, widerspruch.vorschlag, sessionId).then((e) => {
      if (!lage.aktiv) return;
      setSchreibt(false);
      if (getippt.current) return;
      if (e.ok) {
        setText(e.wert.frage);
        setQuellen(e.wert.quellen);
      } else setText(widerspruch.vorschlag);
    });
    return () => {
      lage.aktiv = false;
    };
  }, [an, widerspruch, sessionId]);

  /** Ticket 726: Turny schreibt den Bericht zu den Quellen einer Suche ohne Bericht. Er steht dann zuoberst in der Liste. */
  const [berichtLaeuft, setBerichtLaeuft] = useState(false);
  const [berichtFehler, setBerichtFehler] = useState<string | null>(null);
  async function berichtSchreiben() {
    const auftrag = evidenzauftrag()?.auftrag ?? text.trim();
    if (!evidenz || berichtLaeuft || auftrag === "") return;
    setBerichtFehler(null);
    setBerichtLaeuft(true);
    const quellen = evidenz.quellen.map(({ titel, url, auszug, umfang }) => ({ titel, url, auszug, ...(umfang === "ki" ? { ki: true } : {}) }));
    const e = await evidenzBerichten({ auftrag, quellen, ...(sessionId === undefined ? {} : { sessionId }) });
    setBerichtLaeuft(false);
    if (e.ok) setEvidenz((alt) => alt && { ...alt, bericht: e.wert });
    else setBerichtFehler(fehlertext(e, t));
  }

  /** Ticket 734: Eine weggeklickte Quelle fehlt in der Liste und im Bericht, den Turny danach schreibt. */
  function wegklicken(url: string) {
    setEvidenz((alt) => alt && { ...alt, quellen: alt.quellen.filter((q) => q.url !== url) });
  }

  async function suchen() {
    const auftrag = text.trim();
    if (laeuft) return;
    setFehler(null);
    if (auftrag === "") {
      setFehler({ text: t("evidenz.leer"), stoerung: false });
      return;
    }
    setEvidenz(null);
    setBerichtFehler(null);
    setFundstand({});
    evidenzauftragMerken({ auftrag, ort });
    const e = await starten(
      (signal) => evidenzSuchen({ auftrag, quellen, andere: andere.trim(), ...(sessionId === undefined ? {} : { sessionId }) }, signal),
      { fertig: "hintergrund.evidenz_da", fehler: "hintergrund.evidenz_fehler", aufheben: true },
    );
    if (e) zeigen(e);
  }

  return {
    /** Der offene Reiter, ohne Zugang immer "geraet". */
    reiter: zugang ? reiter : ("geraet" as const),
    setReiter,
    zugang,
    laeuft,
    /** Während der Suche steht ihr Auftrag im Feld, auch in einem Fenster mit anderer Vorgabe. */
    text: laeuft ? (evidenzauftrag()?.auftrag ?? text) : text,
    tippen: (neu: string) => {
      getippt.current = true;
      setText(neu);
    },
    quellen,
    quellenWaehlen: (neu: Quellenart[]) => {
      getippt.current = true;
      setQuellen(neu);
    },
    andere,
    setAndere,
    evidenz,
    fundstand,
    setFundstand,
    fehler,
    schreibt,
    widerspruch,
    suchen,
    abbrechen,
    berichtSchreiben,
    wegklicken,
    berichtLaeuft,
    berichtFehler,
  };
}
export type EvidenzSuche = ReturnType<typeof useEvidenzSuche>;

/**
 * Der Inhalt des Reiters "Aus dem Web". `hinzufuegen` übernimmt einen Fund und gibt den Text eines Fehlers zurück, null bei
 * Erfolg. `drin` nennt Funde, die das Fenster schon hat, sie fehlen in der Liste.
 */
export function AusDemWeb(props: { suche: EvidenzSuche; hinzufuegen: (fund: Fund) => Promise<string | null>; drin?: readonly Fund[] }) {
  const t = useT();
  const { suche } = props;
  const { leitlinienWebsites } = useEinstellungen();
  const einstellungenOeffnen = useContext(EinstellungenOeffnenKontext);
  const { laeuft, evidenz, widerspruch, quellen } = suche;
  const website = WEBSITE.test(suche.text);
  /** Ticket 305: "Leitlinien & Behörden" gewählt, aber keine Website eingetragen. */
  const ohneLeitlinien = quellen.includes("leitlinien") && leitlinienWebsites.length === 0;

  return (
    <>
      {widerspruch && !evidenz && (
        <div className="evidenz-widerspruch">
          <Icon name="lightbulb" groesse={17} />
          <span>
            <span className="evidenz-paar">{t("evidenz.widerspruch", { paar: widerspruch.paar })}</span>
            {widerspruch.vorschlag !== "" && <span>{t("evidenz.vorschlag", { text: widerspruch.vorschlag })}</span>}
          </span>
        </div>
      )}
      <form
        className="evidenz-suchzeile"
        onSubmit={(e) => {
          e.preventDefault();
          void suche.suchen();
        }}
      >
        <Icon name={website ? "public" : "travel_explore"} groesse={18} />
        <textarea
          rows={1}
          value={suche.text}
          readOnly={laeuft}
          maxLength={2000}
          placeholder={t(suche.schreibt ? "evidenz.frage.laeuft" : "evidenz.auftrag")}
          aria-label={t("evidenz.auftrag")}
          autoFocus
          onChange={(e) => {
            suche.tippen(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void suche.suchen();
          }}
        />
        <button type="submit" className="haupt" disabled={laeuft}>
          {t("evidenz.suchen")}
        </button>
      </form>
      {suche.fehler && <Fehlermeldung als="span" klasse="klein" text={suche.fehler.text} grund={suche.fehler.grund} meldbar={suche.fehler.stoerung} />}
      {laeuft && (
        <>
          <div className="evidenz-sucht">
            <span className="evidenz-puls" />
            <span role="status">{t("evidenz.sucht")}</span>
            <button type="button" className="link" onClick={suche.abbrechen}>
              {t("hintergrund.abbrechen")}
            </button>
          </div>
          <span className="klein leise">{t("evidenz.fenster_schliessen")}</span>
        </>
      )}
      {!laeuft && !evidenz && (
        <>
          <span className="klein leise">{t(website ? "evidenz.website_erkannt" : "evidenz.hilfe")}</span>
          <div className="evidenz-arten" role="group" aria-label={t("evidenz.quellen")}>
            {quellenartSchema.options.map((q) => {
              const an = quellen.includes(q);
              return (
                <button
                  key={q}
                  type="button"
                  className="evidenz-art"
                  aria-pressed={an}
                  onClick={() => {
                    suche.quellenWaehlen(an ? quellen.filter((x) => x !== q) : [...quellen, q]);
                  }}
                >
                  {t(`evidenz.quelle.${q}`)}
                </button>
              );
            })}
            <input
              className="evidenz-andere"
              value={suche.andere}
              placeholder={t("evidenz.andere.platzhalter")}
              aria-label={t("evidenz.andere.platzhalter")}
              maxLength={200}
              onChange={(e) => {
                suche.setAndere(e.target.value);
              }}
            />
          </div>
          {ohneLeitlinien && (
            <span className="klein leise">
              {t("evidenz.leitlinien_ohne")}
              {einstellungenOeffnen && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      einstellungenOeffnen({ bereich: "lernen", anker: "einstellungen-evidenz" });
                    }}
                  >
                    {t("evidenz.leitlinien_eintragen")}
                  </button>
                </>
              )}
            </span>
          )}
        </>
      )}
      {!laeuft && evidenz && <Fundliste evidenz={evidenz} wegklicken={suche.wegklicken} stand={suche.fundstand} setStand={suche.setFundstand} hinzufuegen={props.hinzufuegen} drin={props.drin ?? []} />}
      {!laeuft && evidenz && evidenz.bericht === null && evidenz.quellen.length > 0 && (
        <>
          {suche.berichtLaeuft ? (
            <div className="evidenz-sucht">
              <span className="evidenz-puls" />
              <span role="status">{t("evidenz.bericht.schreibt")}</span>
            </div>
          ) : (
            <button type="button" className="evidenz-bericht-knopf" onClick={() => void suche.berichtSchreiben()}>
              <Icon name="edit_note" groesse={18} />
              {t("evidenz.bericht.schreiben")}
            </button>
          )}
          {suche.berichtFehler && <Fehlermeldung als="span" klasse="klein" text={suche.berichtFehler} meldbar={false} />}
        </>
      )}
    </>
  );
}

/** Die Funde mit Marke für ganzen Text oder Auszug. Nichts ist vorgewählt, was hinzugefügt ist, fehlt. */
function Fundliste(props: {
  evidenz: Evidenz;
  wegklicken: (url: string) => void;
  stand: EvidenzSuche["fundstand"];
  setStand: EvidenzSuche["setFundstand"];
  hinzufuegen: (fund: Fund) => Promise<string | null>;
  drin: readonly Fund[];
}) {
  const t = useT();
  const { stand, setStand } = props;
  const { quellen, bericht } = props.evidenz;
  const [fehler, setFehler] = useState<string | null>(null);
  const drin = new Set(props.drin.map(fundschluessel));
  const offen = (f: Fund) => stand[fundschluessel(f)] !== "da" && !drin.has(fundschluessel(f));

  async function hinzufuegen(f: Fund) {
    const k = fundschluessel(f);
    setFehler(null);
    setStand((alt) => ({ ...alt, [k]: "laeuft" }));
    const grund = await props.hinzufuegen(f);
    setStand((alt) => ({ ...alt, [k]: grund === null ? "da" : undefined }));
    if (grund !== null) setFehler(`${f.titel}: ${grund}`);
  }

  const knopf = (f: Fund) =>
    stand[fundschluessel(f)] === "laeuft" ? (
      <span className="hintergrundarbeit-kreis" role="status" aria-label={t("evidenz.kommt_dazu", { name: f.titel })} />
    ) : (
      <button type="button" className="evidenz-hinzu" title={t("evidenz.hinzufuegen")} aria-label={`${t("evidenz.hinzufuegen")}: ${f.titel}`} onClick={() => void hinzufuegen(f)}>
        <Icon name="add_circle" groesse={22} />
      </button>
    );

  const berichtFund: Fund | null = bericht && { art: "bericht", ...bericht };
  const zeilen: ReactNode[] = [];
  if (bericht && berichtFund && offen(berichtFund)) {
    zeilen.push(
      <li key="bericht" className="evidenz-fund">
        <div className="wachsen">
          <strong>{bericht.titel}</strong>
          <span className="evidenz-meta">
            <span className="evidenz-marke">{t("evidenz.bericht")}</span> {t("evidenz.bericht.von_turny")}
          </span>
          <details>
            <summary>{t("evidenz.bericht.lesen")}</summary>
            <Berichttext text={bericht.text} />
          </details>
        </div>
        {knopf(berichtFund)}
      </li>,
    );
  }
  for (const q of quellen) {
    const fund: Fund = { art: "quelle", titel: q.titel, url: q.url, auszug: q.auszug, ...(q.umfang === "ki" ? { ki: true } : {}) };
    if (!offen(fund)) continue;
    // Ticket 722: Ohne ganzen Text und ohne Auszug gäbe es nichts zu übernehmen, die Quelle bleibt ein Link.
    const leer = q.umfang === "auszug" && q.auszug.trim() === "";
    zeilen.push(
      <li key={q.url} className="evidenz-fund">
        <div className="wachsen">
          <a href={q.url} target="_blank" rel="noopener noreferrer" title={t("evidenz.webquelle")}>
            {q.titel}
          </a>
          <span className="evidenz-meta">
            {q.art !== "" && <span className="evidenz-marke">{q.art}</span>} {[new URL(q.url).hostname.replace(/^www\./, ""), ...(q.jahr === null ? [] : [String(q.jahr)])].join(" · ")} ·{" "}
            <span className={`evidenz-marke ${q.umfang}`} {...(q.umfang === "ki" ? { title: t("evidenz.ki_erzeugt.titel") } : {})}>
              {leer ? t("evidenz.nicht_lesbar") : q.umfang === "ki" ? t("evidenz.ki_erzeugt") : q.umfang === "auszug" ? t("evidenz.nur_auszug") : q.seiten === null ? t("evidenz.ganzer_text") : t("evidenz.ganzer_text_seiten", { n: String(q.seiten) })}
            </span>
          </span>
        </div>
        {!leer && knopf(fund)}
        <button
          type="button"
          className="evidenz-weg"
          title={t("evidenz.wegklicken")}
          aria-label={`${t("evidenz.wegklicken")}: ${q.titel}`}
          onClick={() => {
            props.wegklicken(q.url);
          }}
        >
          <Icon name="close" groesse={18} />
        </button>
      </li>,
    );
  }

  return (
    <>
      {fehler && <Fehlermeldung als="span" klasse="klein" text={fehler} meldbar={false} />}
      {zeilen.length > 0 ? (
        <ul className="evidenz-liste" aria-label={t("evidenz.gefunden")}>
          {zeilen}
        </ul>
      ) : (
        <span className="klein" role="status">
          {t(quellen.length === 0 && !bericht ? "websuche.nichts" : "evidenz.alle_drin")}
        </span>
      )}
      <span className="klein leise">{t("evidenz.hinweis")}</span>
    </>
  );
}

/** Links und Fettschrift in einer Zeile des Berichts. */
const IN_DER_ZEILE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)\]>"]*[^\s)\]>".,;:])|\*\*([^*]+)\*\*/g;

/** Der Bericht zum Lesen: Überschriften und Fettschrift fett, jede Adresse ein Link. Der Rest steht wie geschrieben. */
function Berichttext({ text }: { text: string }) {
  return (
    <div className="evidenz-bericht">
      {text.split("\n").map((zeile, nr) => {
        const ueberschrift = /^#+\s+(.*)$/.exec(zeile)?.[1];
        const inhalt = ueberschrift ?? zeile;
        const teile: ReactNode[] = [];
        let ab = 0;
        for (const m of inhalt.matchAll(IN_DER_ZEILE)) {
          const [ganz, name, ziel, adresse, fett] = m;
          const url = ziel ?? adresse;
          teile.push(inhalt.slice(ab, m.index));
          teile.push(
            url ? (
              <a href={url} target="_blank" rel="noopener noreferrer">
                {name ?? url}
              </a>
            ) : (
              <strong>{fett}</strong>
            ),
          );
          ab = m.index + ganz.length;
        }
        teile.push(inhalt.slice(ab));
        const zeileninhalt = teile.map((teil, i) => <Fragment key={i}>{teil}</Fragment>);
        return <p key={nr}>{ueberschrift === undefined ? zeileninhalt : <strong>{zeileninhalt}</strong>}</p>;
      })}
    </div>
  );
}
