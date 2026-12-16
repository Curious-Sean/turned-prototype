import { useEffect, useState, type ReactNode } from "react";
import {
  ansichtSchema,
  type Ergebnis,
  type Ansicht,
  type KarteAendern,
  type Prioritaet,
  type Uhr,
  type WiederholenAuswahl,
  type WiederholKarte,
  type WiederholSession,
} from "../shared/schemas";
import { kartenFrageLaden, karteAendern, lernzielAendern, wiederholenLaden, wiederholSessionsLaden, wiederholungSenden } from "./api";
import { Nacherzaehlung, Rueckmeldungskarte } from "./Abschluss";
import type { Abschluss } from "../shared/schemas";
import { KarteBearbeiten, faelligText } from "./Karteikarten";
import { Sicherheitsregler, sicherheitAus } from "./Sicherheitsregler";
import { Skizzeneditor } from "./Skizzeneditor";
import { useT } from "./sprache";
import { Icon } from "./Icon";

// Wiederholen, Ticket 32. Vorbild im Mockup: die Seite "Auswahl", der Abschnitt "Wiederholen" auf Heute und der
// Durchgang (TL.startWieder). Abweichung bis zur Bewertung durch Turny: Die Person bewertet sich selbst, siehe
// entscheidungen.md, Ticket 32.

const UHREN: Uhr[] = [15, 30, 60];
const KARTEN_NACH_UHR: Record<Uhr, number> = { 15: 5, 30: 10, 60: 20 };
const STANDARD_ANSICHT: Ansicht = "vor_pruefung_breit";
const STANDARD_UHR: Uhr = 30;
/** Ticket 142: ein Klick auf "Wichtig" schaltet zur nächsten Stufe, wie auf der Themenseite (Lernziele.tsx). */
const NAECHSTE: Record<Prioritaet, Prioritaet> = { niedrig: "normal", normal: "hoch", hoch: "niedrig" };

/** Die Selbstbewertung. Der Server bildet sie auf die Stufen von FSRS ab und setzt den Stand (Ticket 156). */
const BEWERTUNGEN = ["richtig", "teilweise", "falsch"] as const satisfies readonly Ergebnis[];
type Bewertung = (typeof BEWERTUNGEN)[number];

/** Ein laufender Durchgang: die Karten in der Reihenfolge des Abfragens. */
export interface Durchgangsplan {
  /** null: eine Karte von Inhalte, Karten (Ticket 152). Der Titel nennt dann "Karten" statt einer Ansicht. */
  ansicht: Ansicht | null;
  karten: WiederholKarte[];
}

/** Die Karten des Durchgangs in der Reihenfolge, die der Server vorgibt (Themen abwechselnd). */
function planAus(auswahl: WiederholenAuswahl, ansicht: Ansicht): Durchgangsplan {
  const nachId = new Map(auswahl.karten.map((k) => [k.id, k]));
  return { ansicht, karten: auswahl.durchgang.flatMap((id) => nachId.get(id) ?? []) };
}

/** Uhr und Ansicht wählen, wie im Mockup über den Chips. */
function Wahl(props: {
  ansicht: Ansicht;
  uhr: Uhr;
  anzahlen: Record<Ansicht, number> | null;
  setAnsicht: (a: Ansicht) => void;
  setUhr: (u: Uhr) => void;
}) {
  const t = useT();
  return (
    <div className="wieder-wahl">
      <div className="wieder-uhren" role="group" aria-label={t("wiederholen.uhr")}>
        {UHREN.map((u) => (
          <button
            key={u}
            type="button"
            className={u === props.uhr ? "chip an" : "chip"}
            aria-pressed={u === props.uhr}
            title={t("wiederholen.uhr_titel", { minuten: String(u), karten: String(KARTEN_NACH_UHR[u]) })}
            onClick={() => {
              props.setUhr(u);
            }}
          >
            {`${String(u)}′`}
          </button>
        ))}
      </div>
      <div className="wieder-chips" role="group" aria-label={t("wiederholen.ansicht")}>
        {ansichtSchema.options.map((a) => (
          <button
            key={a}
            type="button"
            className={a === props.ansicht ? "chip an" : "chip"}
            aria-pressed={a === props.ansicht}
            title={t(`wiederholen.zweck.${a}`)}
            onClick={() => {
              props.setAnsicht(a);
            }}
          >
            {t(`wiederholen.ansicht.${a}`)}
            {props.anzahlen && <span className="chip-zahl">{props.anzahlen[a]}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Lädt die Auswahl einer Ansicht neu, sobald Ansicht oder Uhr sich ändern. */
function useAuswahl(ansicht: Ansicht, uhr: Uhr, nurFaellig: boolean, melden: (text: string, stoerung?: boolean) => void) {
  const t = useT();
  const [auswahl, setAuswahl] = useState<WiederholenAuswahl | null>(null);
  useEffect(() => {
    let aktuell = true;
    void wiederholenLaden(ansicht, uhr, nurFaellig).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setAuswahl(ergebnis.wert);
      else melden(t("fehler.allgemein"), true);
    });
    return () => {
      aktuell = false;
    };
    // t und melden ändern sich mit jedem Rendern, die Auswahl hängt nicht an ihnen.
  }, [ansicht, uhr, nurFaellig]);
  return [auswahl, setAuswahl] as const;
}

/** Karten oder Sessions, wie der Umschalter im Mockup über der Auswahl. */
export type Art = "karten" | "sessions";

/** Der Umschalter "Karten" und "Sessions". Ticket 167: auch auf der Themenseite. */
export function ArtWahl(props: { art: Art; setArt: (a: Art) => void; name?: string }) {
  const t = useT();
  return (
    <div className="wieder-art" role="group" aria-label={props.name ?? t("wiederholen.art")}>
      {(["karten", "sessions"] as const).map((a) => (
        <button
          key={a}
          type="button"
          className={a === props.art ? "an" : undefined}
          aria-pressed={a === props.art}
          onClick={() => {
            props.setArt(a);
          }}
        >
          <Icon name={a === "karten" ? "style" : "forum"} groesse={15} />
          {t(`wiederholen.art.${a}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * Ticket 33: die abgeschlossenen Sessions zum Nacherzählen, wie im Mockup unter "Sessions". Genau eine ist gewählt,
 * ohne Wahl startet ▶ die erste, also die nächste mit offener Nacherzählung (03-lernablauf.md, "Session nacherzählen").
 */
function Sessionliste(props: { nacherzaehlen: (s: WiederholSession) => void; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const [sessions, setSessions] = useState<WiederholSession[] | null>(null);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  useEffect(() => {
    let aktuell = true;
    void wiederholSessionsLaden().then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setSessions(ergebnis.wert);
      else props.melden(t("fehler.allgemein"), true);
    });
    return () => {
      aktuell = false;
    };
    // Einmal beim Öffnen laden. t und melden ändern sich mit jedem Rendern.
  }, []);
  const start = sessions?.find((s) => s.id === gewaehlt) ?? sessions?.[0] ?? null;
  return (
    <>
      <div className="wieder-start">
        <button
          type="button"
          className="haupt"
          disabled={!start}
          title={start ? t("wiederholen.session.starten", { name: start.name }) : t("wiederholen.session.naechste")}
          onClick={() => {
            if (start) props.nacherzaehlen(start);
          }}
        >
          <Icon name="play_arrow" groesse={22} />
          {start ? "1" : "0"}
        </button>
      </div>
      {sessions && sessions.length === 0 && <p className="leise">{t("wiederholen.sessions_leer")}</p>}
      {sessions && sessions.length > 0 && (
        <div className="wieder-sessions" role="radiogroup" aria-label={t("wiederholen.art.sessions")}>
          {sessions.map((s) => {
            const an = s.id === gewaehlt;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={an}
                className={an ? "wieder-session an" : "wieder-session"}
                onClick={() => {
                  setGewaehlt(an ? null : s.id);
                }}
              >
                <span className="wieder-session-punkt" aria-hidden="true">
                  <Icon name={an ? "radio_button_checked" : "radio_button_unchecked"} groesse={20} />
                </span>
                <span className="wachsen">
                  <span className="wieder-session-name">{s.name}</span>
                  <span className="klein leise">{`${s.thema ?? t("wiederholen.session.ohne_thema")} · ${s.datum}`}</span>
                </span>
                <span className={s.nacherzaehlungOffen ? "stand stand-hinted" : "stand stand-open"}>
                  {t(s.nacherzaehlungOffen ? "wiederholen.session.offen_nacherzaehlung" : "wiederholen.session.gemacht")}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/**
 * Ticket 33: eine abgeschlossene Session nacherzählen. Frage wie im Mockup, Eingabe wie bei der Nacherzählung am Ende
 * der Session, danach Turnys Rückmeldung pro Schritt. In der Session ausgelassene Schritte erscheinen als offen.
 */
export function SessionNacherzaehlen(props: { session: WiederholSession; beenden: () => void }) {
  const t = useT();
  const [abschluss, setAbschluss] = useState<Abschluss | null>(null);
  const s = props.session;
  return (
    <main className="start wiederholen">
      <div className="flaeche-titel">
        <h2 className="wachsen">{s.name}</h2>
        {!abschluss && (
          <button type="button" className="neben" onClick={props.beenden}>
            {t("wiederholen.beenden")}
          </button>
        )}
      </div>
      <div className="karte wieder-karte">
        <span className="klein leise">{`${s.thema ?? t("wiederholen.session.ohne_thema")} · ${t("wiederholen.session.meta")}`}</span>
        {!abschluss ? (
          <Nacherzaehlung
            sessionId={s.id}
            schritte={s.schritte}
            frage={t("wiederholen.session.frage", { name: s.name })}
            weiter={setAbschluss}
          />
        ) : (
          <>
            {abschluss.nacherzaehlung?.text && <p className="wieder-text">{abschluss.nacherzaehlung.text}</p>}
            {abschluss.rueckmeldung ? (
              <Rueckmeldungskarte rueckmeldung={abschluss.rueckmeldung} offen={abschluss.ausgelassen} />
            ) : (
              <p className="leise">{t("wiederholen.session.ohne_bewertung")}</p>
            )}
            <div className="zug-knoepfe">
              <span className="wachsen" />
              <button type="button" className="haupt" onClick={props.beenden}>
                {t("wiederholen.zurueck")}
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

/** Die Seite "Auswahl": Ansicht und Uhr wählen, die Karten sehen, abfragen. Ticket 33: oder eine Session nacherzählen. */
export function Auswahlseite(props: {
  starten: (plan: Durchgangsplan) => void;
  nacherzaehlen: (s: WiederholSession) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const [art, setArt] = useState<Art>("karten");
  if (art === "sessions") {
    return (
      <main className="start wiederholen">
        <div className="wieder-kopf">
          <h1>{t("wiederholen.titel")}</h1>
          <ArtWahl art={art} setArt={setArt} />
        </div>
        <Sessionliste nacherzaehlen={props.nacherzaehlen} melden={props.melden} />
      </main>
    );
  }
  return <Kartenauswahl starten={props.starten} melden={props.melden} artWahl={<ArtWahl art={art} setArt={setArt} />} />;
}

/** Die Karten der Auswahl: Ansicht und Uhr wählen, die Karten sehen, abfragen. */
function Kartenauswahl(props: { starten: (plan: Durchgangsplan) => void; melden: (text: string, stoerung?: boolean) => void; artWahl: ReactNode }) {
  const t = useT();
  const [ansicht, setAnsicht] = useState<Ansicht>(STANDARD_ANSICHT);
  const [uhr, setUhr] = useState<Uhr>(STANDARD_UHR);
  const [auswahl, setAuswahl] = useAuswahl(ansicht, uhr, false, props.melden);
  // Ticket 142: die eigene Auswahl per Checkbox, in der Reihenfolge des Ankreuzens wie TL.selCards im Mockup. Sie bleibt
  // beim Wechsel von Ansicht oder Uhr bestehen, auch für Karten, die die neue Ansicht nicht zeigt.
  const [gewaehlt, setGewaehlt] = useState<WiederholKarte[]>([]);

  async function aendern(karte: WiederholKarte, aenderung: KarteAendern) {
    const ergebnis = await karteAendern(karte.id, aenderung);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    const neu = (k: WiederholKarte) => (k.id === karte.id ? { ...k, ...aenderung } : k);
    setAuswahl((a) => a && { ...a, karten: a.karten.map(neu) });
    setGewaehlt((g) => g.map(neu));
  }

  // Ticket 142: Die Priorität gilt fürs ganze Lernziel, also für jede Karte dieses Lernziels in der Tabelle. Die Zeile
  // bleibt an ihrem Platz; Filter und Sortierung der Ansicht greifen beim nächsten Laden.
  async function prioritaetAendern(karte: WiederholKarte) {
    const prioritaet = NAECHSTE[karte.prioritaet];
    const ergebnis = await lernzielAendern(karte.lernzielId, { prioritaet });
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    const neu = (k: WiederholKarte) => (k.lernzielId === karte.lernzielId ? { ...k, prioritaet } : k);
    setAuswahl((a) => a && { ...a, karten: a.karten.map(neu) });
    setGewaehlt((g) => g.map(neu));
  }

  function ankreuzen(karte: WiederholKarte) {
    setGewaehlt((g) => (g.some((k) => k.id === karte.id) ? g.filter((k) => k.id !== karte.id) : [...g, karte]));
  }

  const angekreuzt = new Set(gewaehlt.map((k) => k.id));
  const eigene = gewaehlt.length > 0;
  const n = eigene ? gewaehlt.length : (auswahl?.karten.length ?? 0);
  const startTitel = !eigene
    ? t("wiederholen.alle", { anzahl: String(n) })
    : n === 1
      ? t("wiederholen.auswahl_eine")
      : t("wiederholen.auswahl_abfragen", { anzahl: String(n) });
  return (
    <main className="start wiederholen">
      <div className="wieder-kopf">
        <h1>{t("wiederholen.titel")}</h1>
        {props.artWahl}
      </div>
      <Wahl ansicht={ansicht} uhr={uhr} anzahlen={auswahl?.anzahlen ?? null} setAnsicht={setAnsicht} setUhr={setUhr} />
      <p className="leise klein">{t("wiederholen.hinweis")}</p>
      <div className="wieder-start">
        <button
          type="button"
          className="haupt"
          disabled={!auswahl || n === 0}
          title={startTitel}
          onClick={() => {
            if (eigene) {
              props.starten({ ansicht, karten: gewaehlt });
              setGewaehlt([]);
            } else if (auswahl) props.starten(planAus(auswahl, ansicht));
          }}
        >
          <Icon name="play_arrow" groesse={22} />
          {String(n)}
        </button>
        {!eigene && auswahl && auswahl.gesamt > n && (
          <span className="leise klein">{t("wiederholen.mehr", { gesamt: String(auswahl.gesamt) })}</span>
        )}
      </div>
      {auswahl && auswahl.karten.length === 0 && <p className="leise">{t("wiederholen.leer")}</p>}
      {auswahl && auswahl.karten.length > 0 && (
        <table className="wieder-tabelle">
          <thead>
            <tr>
              <th title={t("wiederholen.markieren")} />
              <th>#</th>
              <th title={t("karten.unklar")}>?</th>
              <th>{t("wiederholen.spalte.inhalt")}</th>
              <th>{t("wiederholen.spalte.stand")}</th>
              <th>{t("wiederholen.spalte.wichtig")}</th>
              <th title={t("karten.booster")}>{t("wiederholen.spalte.vorziehen")}</th>
              <th>{t("wiederholen.spalte.termin")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {auswahl.karten.map((k, i) => (
              <tr key={k.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={angekreuzt.has(k.id)}
                    title={t("wiederholen.markieren")}
                    aria-label={t("wiederholen.markieren")}
                    onChange={() => {
                      ankreuzen(k);
                    }}
                  />
                </td>
                <td className={!eigene || angekreuzt.has(k.id) ? "wieder-nr laeuft" : "wieder-nr"}>{i + 1}</td>
                <td>
                  <button
                    type="button"
                    className={`karte-knopf fragezeichen${k.unklar ? " an" : ""}`}
                    aria-pressed={k.unklar}
                    title={t("karten.unklar")}
                    aria-label={t("karten.unklar")}
                    onClick={() => void aendern(k, { unklar: !k.unklar })}
                  >
                    ?
                  </button>
                </td>
                <td>
                  <div>{k.frage}</div>
                  <div className="klein leise">{`${k.thema} · ${k.kurznummer}`}</div>
                </td>
                <td className="klein">{t(`stand.${k.stand}`)}</td>
                <td>
                  <button
                    type="button"
                    className={`prioritaet prioritaet-${k.prioritaet}`}
                    title={t("wiederholen.wichtig_knopf", { nr: k.kurznummer, stufe: t(`prioritaet.${k.prioritaet}`) })}
                    aria-label={`${t("lernziele.wichtig")}: ${t(`prioritaet.${k.prioritaet}`)}`}
                    onClick={() => void prioritaetAendern(k)}
                  >
                    {t(`prioritaet.${k.prioritaet}`)}
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className={`karte-knopf booster${k.booster ? " an" : ""}`}
                    aria-pressed={k.booster}
                    title={t("karten.booster")}
                    aria-label={t("karten.booster")}
                    onClick={() => void aendern(k, { booster: !k.booster })}
                  >
                    <Icon name="rocket_launch" groesse={15} />
                  </button>
                </td>
                <td className="klein leise">{faelligText(k.faellig, t)}</td>
                <td>
                  <button
                    type="button"
                    className="karte-knopf"
                    title={t("wiederholen.eine")}
                    aria-label={t("wiederholen.eine")}
                    onClick={() => {
                      props.starten({ ansicht, karten: [k] });
                    }}
                  >
                    <Icon name="play_arrow" groesse={18} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

/** Ticket 142: die Sets auf Heute wie im Mockup (setsAns), je Session mit Karten in der Ansicht eine Checkbox. */
function Setliste(props: { sets: WiederholenAuswahl["sets"]; gewaehlt: string[]; ankreuzen: (id: string) => void }) {
  const t = useT();
  return (
    <div className="wieder-sessions" role="group" aria-label={t("wiederholen.sets")}>
      {props.sets.map((s) => {
        const an = props.gewaehlt.includes(s.id);
        return (
          <button
            key={s.id}
            type="button"
            role="checkbox"
            aria-checked={an}
            className={an ? "wieder-session an" : "wieder-session"}
            onClick={() => {
              props.ankreuzen(s.id);
            }}
          >
            <span className="wieder-session-punkt" aria-hidden="true">
              <Icon name={an ? "check_box" : "check_box_outline_blank"} groesse={20} />
            </span>
            <span className="wachsen wieder-session-name">{s.name}</span>
            <span className="klein leise">{s.thema}</span>
            <span className="klein wieder-set-anzahl">
              {s.anzahl === 1 ? t("wiederholen.set_eine") : t("wiederholen.set_karten", { anzahl: String(s.anzahl) })}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Der Abschnitt "Wiederholen" auf Heute: nur fällige Karten, Ansicht und Uhr aufklappbar. Ticket 164: oder wie im Mockup
 * über "Sessions" eine abgeschlossene Session nacherzählen. Ticket 142: Die angekreuzten Sets kommen zusammen dran, ohne
 * Grenze der Uhr wie TL.selCards im Mockup; ohne Kreuz alle Karten der Ansicht.
 */
export function WiederholenHeute(props: {
  starten: (plan: Durchgangsplan) => void;
  /** Ticket 164: der Umschalter "Karten | Sessions" wie im Mockup auf Heute, Sessions startet das Nacherzählen. */
  nacherzaehlen: (s: WiederholSession) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const [art, setArt] = useState<Art>("karten");
  const [ansicht, setAnsicht] = useState<Ansicht>(STANDARD_ANSICHT);
  const [uhr, setUhr] = useState<Uhr>(STANDARD_UHR);
  const [offen, setOffen] = useState(false);
  const [auswahl] = useAuswahl(ansicht, uhr, true, props.melden);
  // Ticket 142: die angekreuzten Sets in der Reihenfolge des Ankreuzens. Sie bleiben beim Wechsel der Ansicht bestehen
  // wie s.sel im Mockup; zählen und abfragen nur die, die die Ansicht zeigt.
  const [gewaehlt, setGewaehlt] = useState<string[]>([]);
  const sichtbar = gewaehlt.filter((id) => auswahl?.sets.some((s) => s.id === id));
  const eigene = sichtbar.length > 0;
  const n = eigene
    ? (auswahl?.sets ?? []).filter((s) => sichtbar.includes(s.id)).reduce((summe, s) => summe + s.anzahl, 0)
    : (auswahl?.karten.length ?? 0);

  async function starten() {
    if (!eigene) {
      if (auswahl) props.starten(planAus(auswahl, ansicht));
      return;
    }
    const ergebnis = await wiederholenLaden(ansicht, uhr, true, sichtbar);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setGewaehlt([]);
    props.starten(planAus(ergebnis.wert, ansicht));
  }

  return (
    <section className="wieder-heute" aria-label={t("wiederholen.heute")}>
      <div className="flaeche-titel">
        <h2>{t("wiederholen.heute")}</h2>
        <ArtWahl art={art} setArt={setArt} />
        {art === "karten" && (
          <>
            <button
              type="button"
              className="neben"
              aria-expanded={offen}
              onClick={() => {
                setOffen(!offen);
              }}
            >
              <Icon name="tune" groesse={15} />
              {`${t(`wiederholen.ansicht.${ansicht}`)} · ${t("wiederholen.minuten", { minuten: String(uhr) })}`}
              <Icon name={offen ? "expand_less" : "expand_more"} groesse={17} />
            </button>
            <button
              type="button"
              className="haupt"
              disabled={!auswahl || n === 0}
              title={
                !eigene
                  ? t("wiederholen.alle", { anzahl: String(n) })
                  : n === 1
                    ? t("wiederholen.auswahl_eine")
                    : t("wiederholen.auswahl_abfragen", { anzahl: String(n) })
              }
              onClick={() => void starten()}
            >
              <Icon name="play_arrow" groesse={22} />
              {String(n)}
            </button>
          </>
        )}
      </div>
      {art === "sessions" && <Sessionliste nacherzaehlen={props.nacherzaehlen} melden={props.melden} />}
      {art === "karten" && offen && (
        <Wahl ansicht={ansicht} uhr={uhr} anzahlen={auswahl?.anzahlen ?? null} setAnsicht={setAnsicht} setUhr={setUhr} />
      )}
      {art === "karten" && auswahl && auswahl.sets.length > 0 && (
        <Setliste
          sets={auswahl.sets}
          gewaehlt={gewaehlt}
          ankreuzen={(id) => {
            setGewaehlt((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]));
          }}
        />
      )}
      {art === "karten" && auswahl && n === 0 && <p className="leise klein">{t("wiederholen.nichts_faellig")}</p>}
    </section>
  );
}

/** Eine Karte im Durchgang: Frage, eigene Antwort mit Sicherheit, dann Antwort der Karte und Selbstbewertung. */
function Abfrage(props: {
  karte: WiederholKarte;
  aendern: (aenderung: KarteAendern) => Promise<boolean>;
  bewertet: (b: Bewertung) => void;
  weiter: () => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const k = props.karte;
  const [frage, setFrage] = useState<string | null>(null);
  const [eingabe, setEingabe] = useState("");
  const [stufe, setStufe] = useState<number | null>(null);
  const [aufgedeckt, setAufgedeckt] = useState(false);
  const [bewertung, setBewertung] = useState<Bewertung | null>(null);
  // Ticket 142: Stift und Skizze als Antwort wie im Mockup (pToggleEdit, pSketch). Der Stift bearbeitet nur die Frage und
  // meldet bei gesperrter Karte das Schloss (Entscheid des Gründers vom 16.12.2026).
  const [bearbeiten, setBearbeiten] = useState(false);
  const [zeichnet, setZeichnet] = useState(false);
  const [skizze, setSkizze] = useState<string | null>(null);

  // Die Skizze bleibt als Blob-Adresse im Browser; beim Wechsel der Karte oder Ersetzen gibt der Browser sie frei.
  useEffect(
    () => () => {
      if (skizze) URL.revokeObjectURL(skizze);
    },
    [skizze],
  );

  useEffect(() => {
    let aktuell = true;
    void kartenFrageLaden(k.id).then((ergebnis) => {
      if (aktuell) setFrage(ergebnis.ok ? ergebnis.wert.frage : k.frage);
    });
    return () => {
      aktuell = false;
    };
    // Nur beim Wechsel der Karte. Nach dem Bearbeiten (Ticket 142) zeigt die Abfrage die neue Frage wörtlich, ohne
    // sie noch einmal umformulieren zu lassen.
  }, [k.id]);

  async function bewerten(ergebnis: Bewertung) {
    const antwort = await wiederholungSenden(k.id, { ergebnis, sicherheit, antwort: eingabe.trim() });
    if (!antwort.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setBewertung(ergebnis);
    props.bewertet(ergebnis);
  }

  const sicherheit = sicherheitAus(stufe);
  const fehlvorstellung = bewertung !== null && bewertung !== "richtig" && sicherheit !== null && sicherheit > 50;
  const wackelig = bewertung === "richtig" && sicherheit !== null && sicherheit <= 70;

  return (
    <div className="karte wieder-karte">
      <div className="wieder-meta">
        <span className="wachsen klein leise">{`${k.thema} · ${k.kurznummer} · ${t(`stand.${k.stand}`)}`}</span>
        <button
          type="button"
          className={`karte-knopf fragezeichen${k.unklar ? " an" : ""}`}
          aria-pressed={k.unklar}
          title={t("karten.unklar")}
          aria-label={t("karten.unklar")}
          onClick={() => void props.aendern({ unklar: !k.unklar })}
        >
          ?
        </button>
        <button
          type="button"
          className={`karte-knopf booster${k.booster ? " an" : ""}`}
          aria-pressed={k.booster}
          title={t("karten.booster")}
          aria-label={t("karten.booster")}
          onClick={() => void props.aendern({ booster: !k.booster })}
        >
          <Icon name="rocket_launch" groesse={15} />
        </button>
        <button
          type="button"
          className={`karte-knopf${bearbeiten ? " an" : ""}`}
          aria-pressed={bearbeiten}
          title={t("karten.bearbeiten")}
          aria-label={t("karten.bearbeiten")}
          onClick={() => {
            if (k.gesperrt) props.melden(t("wiederholen.gesperrt_bearbeiten"));
            else setBearbeiten(!bearbeiten);
          }}
        >
          <Icon name="edit" groesse={16} />
        </button>
        <button
          type="button"
          className={`karte-knopf${k.gesperrt ? " an" : ""}`}
          aria-pressed={k.gesperrt}
          title={t("karten.sperren")}
          aria-label={t("karten.sperren")}
          onClick={() => void props.aendern({ gesperrt: !k.gesperrt })}
        >
          <Icon name={k.gesperrt ? "lock" : "lock_open"} groesse={16} />
        </button>
      </div>
      {bearbeiten ? (
        <div className="karte bearbeiten">
          <KarteBearbeiten
            karte={k}
            nurFrage
            speichern={async (aenderung) => {
              const ok = await props.aendern(aenderung);
              if (ok && aenderung.frage !== undefined) setFrage(aenderung.frage.trim());
              return ok;
            }}
            fertig={() => {
              setBearbeiten(false);
            }}
          />
        </div>
      ) : (
        <p className="zug-frage">{frage ?? t("wiederholen.laedt")}</p>
      )}

      {!aufgedeckt ? (
        <form
          className="zug-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (stufe !== null) setAufgedeckt(true);
          }}
        >
          <textarea
            aria-label={t("wiederholen.antwort")}
            placeholder={t("wiederholen.antwort_platzhalter")}
            rows={3}
            value={eingabe}
            onChange={(e) => {
              setEingabe(e.target.value);
            }}
          />
          <div className="wieder-skizze">
            <button
              type="button"
              className="neben klein-knopf"
              title={t("wiederholen.skizze")}
              onClick={() => {
                setZeichnet(true);
              }}
            >
              <Icon name="draw" groesse={17} />
              {t("wiederholen.skizze")}
            </button>
            {skizze && (
              <>
                <img src={skizze} alt={t("wiederholen.deine_skizze")} />
                <button
                  type="button"
                  className="symbol"
                  title={t("wiederholen.skizze_entfernen")}
                  aria-label={t("wiederholen.skizze_entfernen")}
                  onClick={() => {
                    setSkizze(null);
                  }}
                >
                  <Icon name="close" groesse={18} />
                </button>
              </>
            )}
          </div>
          <Sicherheitsregler
            stufe={stufe}
            waehlen={setStufe}
            weissNicht={() => {
              setStufe(null);
              setAufgedeckt(true);
            }}
          />
          <div className="zug-knoepfe">
            <span className="wachsen" />
            <button type="submit" className="haupt" disabled={stufe === null}>
              {t("wiederholen.senden")}
            </button>
          </div>
        </form>
      ) : (
        <div className="wieder-ergebnis">
          {(eingabe.trim() !== "" || skizze) && (
            <div>
              <div className="klein leise">{t("wiederholen.deine_antwort")}</div>
              {eingabe.trim() !== "" && <p className="wieder-text">{eingabe.trim()}</p>}
              {skizze && <img className="wieder-skizze-bild" src={skizze} alt={t("wiederholen.deine_skizze")} />}
            </div>
          )}
          <div>
            <div className="klein leise">{t("karten.antwort")}</div>
            <p className="wieder-text">{k.antwort}</p>
          </div>
          {bewertung === null ? (
            <div className="zug-knoepfe" role="group" aria-label={t("wiederholen.selbst")}>
              <span className="wachsen klein leise">{t("wiederholen.selbst")}</span>
              {BEWERTUNGEN.map((b) => (
                <button key={b} type="button" className="neben" onClick={() => void bewerten(b)}>
                  {t(`wiederholen.ergebnis.${b}`)}
                </button>
              ))}
            </div>
          ) : (
            <>
              {fehlvorstellung && <p className="wieder-warnung">{t("wiederholen.fehlvorstellung")}</p>}
              {wackelig && <p className="wieder-warnung">{t("wiederholen.wackelig")}</p>}
              <div className="zug-knoepfe">
                <span className="wachsen klein leise">{t(`wiederholen.ergebnis.${bewertung}`)}</span>
                <button type="button" className="haupt" onClick={props.weiter}>
                  {t("wiederholen.weiter")}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {zeichnet && (
        <Skizzeneditor
          vorlage={null}
          gesendet={() => {
            setZeichnet(false);
          }}
          lokal={(bild) => {
            setSkizze(URL.createObjectURL(bild));
            setZeichnet(false);
          }}
          abbrechen={() => {
            setZeichnet(false);
          }}
        />
      )}
    </div>
  );
}

/** Ein Durchgang: Karte um Karte, am Ende eine kurze Statistik. Läuft ohne Turny weiter, wenn das Modell fehlt. */
export function Durchgang(props: { plan: Durchgangsplan; beenden: () => void; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const [karten, setKarten] = useState(props.plan.karten);
  const [stelle, setStelle] = useState(0);
  const [zaehler, setZaehler] = useState<Record<Bewertung, number>>({ richtig: 0, teilweise: 0, falsch: 0 });
  const karte = karten[stelle];
  const name = props.plan.ansicht ? t(`wiederholen.ansicht.${props.plan.ansicht}`) : t("leiste.inhalte.karten");

  async function aendern(k: WiederholKarte, aenderung: KarteAendern): Promise<boolean> {
    const ergebnis = await karteAendern(k.id, aenderung);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return false;
    }
    const { frage, antwort, unklar, gesperrt, booster } = ergebnis.wert;
    setKarten((alle) => alle.map((x) => (x.id === k.id ? { ...x, frage, antwort, unklar, gesperrt, booster } : x)));
    return true;
  }

  return (
    <main className="start wiederholen">
      <div className="flaeche-titel">
        <h2 className="wachsen">
          {karte ? `${name} · ${String(stelle + 1)} / ${String(karten.length)}` : t("wiederholen.fertig")}
        </h2>
        {karte && (
          <button type="button" className="neben" onClick={props.beenden}>
            {t("wiederholen.beenden")}
          </button>
        )}
      </div>
      {karte ? (
        <Abfrage
          key={karte.id}
          karte={karte}
          aendern={(a) => aendern(karte, a)}
          bewertet={(b) => {
            setZaehler((z) => ({ ...z, [b]: z[b] + 1 }));
          }}
          weiter={() => {
            setStelle(stelle + 1);
          }}
          melden={props.melden}
        />
      ) : (
        <div className="karte wieder-karte">
          <p>
            {t("wiederholen.statistik", {
              richtig: String(zaehler.richtig),
              teilweise: String(zaehler.teilweise),
              falsch: String(zaehler.falsch),
            })}
          </p>
          <div className="zug-knoepfe">
            <span className="wachsen" />
            <button type="button" className="haupt" onClick={props.beenden}>
              {t("wiederholen.zurueck")}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
