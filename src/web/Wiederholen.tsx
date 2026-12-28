import { useEffect, useState } from "react";
import type { Abschluss, Ergebnis, KarteAendern, Sicherheit, WiederholenAuswahl, WiederholKarte, WiederholSession, WiederholWahl } from "../shared/schemas";
import { nacherzaehlfrage, Nacherzaehlung, Rueckmeldungskarte } from "./Abschluss";
import { kartenFrageLaden, karteAendern, wiederholungSenden } from "./api";
import { Icon } from "./Icon";
import type { LetzteKarten } from "./letzte-karten";
import { SESSION_SYMBOL } from "./inhalt-symbole";
import { KarteBearbeiten } from "./Karteikarten";
import { Sicherheitsregler, sicherheitAus } from "./Sicherheitsregler";
import { Skizzeneditor } from "./Skizzeneditor";
import { useT } from "./sprache";

// Wiederholen, Ticket 32: der Durchgang und die Nacherzählung. Was drankommt, wählt die Person auf der Übersicht oder in
// ihrer grossen Ansicht (Ticket 498, GrosseListe.tsx). Vorbild im Mockup: der Durchgang (TL.startWieder). Abweichung bis zur Bewertung durch Turny: Die Person bewertet sich selbst, siehe
// entscheidungen.md, Ticket 32.

/** Die Selbstbewertung. Der Server bildet sie auf die Stufen von FSRS ab und setzt den Stand (Ticket 156). */
const BEWERTUNGEN = ["richtig", "teilweise", "falsch"] as const satisfies readonly Ergebnis[];
type Bewertung = (typeof BEWERTUNGEN)[number];

/** Ein laufender Durchgang: die Karten in der Reihenfolge des Abfragens. */
export interface Durchgangsplan {
  /** null: eine Karte von Inhalte, Karten (Ticket 152). Der Titel nennt dann "Karten" statt der Auswahl. */
  wahl: WiederholWahl | null;
  karten: WiederholKarte[];
  /** Ticket 631: Der Durchgang geht dort weiter, wo die Person ihn verlassen hat. Fehlt es, beginnt er vorn. */
  beginn?: { stelle: number; zaehler: Record<Bewertung, number> };
}

/** Die Karten des Durchgangs in der Reihenfolge, die der Server vorgibt (Ticket 501: die gewählte Reihenfolge, Themen nicht gemischt). */
export function planAus(auswahl: WiederholenAuswahl, wahl: WiederholWahl): Durchgangsplan {
  const nachId = new Map(auswahl.karten.map((k) => [k.id, k]));
  return { wahl, karten: auswahl.durchgang.flatMap((id) => nachId.get(id) ?? []) };
}

/** Die Auswahl in Worten, für den Titel des Durchgangs: "Prüfung · Standard", ohne Fokus "Karten · Standard". */
function useWahlName(): (wahl: WiederholWahl) => string {
  const t = useT();
  return ({ markiert, fokus, tiefe }) =>
    markiert
      ? t("wiederholen.markiert")
      : [fokus ? t(`wiederholen.fokus.${fokus}`) : t("wiederholen.art.karten"), ...(tiefe ? [t(`wiederholen.tiefe.${tiefe}`)] : [])].join(" · ");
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
          <Icon name={a === "karten" ? "style" : SESSION_SYMBOL} groesse={15} />
          {t(`wiederholen.art.${a}`)}
        </button>
      ))}
    </div>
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
            frage={nacherzaehlfrage(t, s.schritte)}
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

/** Eine Karte im Durchgang: Frage, eigene Antwort mit Sicherheit, dann Antwort der Karte und Selbstbewertung. */
export function Abfrage(props: {
  karte: WiederholKarte;
  aendern: (aenderung: KarteAendern) => Promise<boolean>;
  /** Hält die Selbstbewertung fest. false: Das ging nicht, die Person bewertet noch einmal. */
  bewerten: (eingabe: { ergebnis: Bewertung; sicherheit: Sicherheit | null; antwort: string }) => Promise<boolean>;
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
  const [sendet, setSendet] = useState(false);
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
    if (sendet) return;
    setSendet(true);
    const ok = await props.bewerten({ ergebnis, sicherheit, antwort: eingabe.trim() });
    setSendet(false);
    if (ok) setBewertung(ergebnis);
    else props.melden(t("fehler.allgemein"), true);
  }

  const sicherheit = sicherheitAus(stufe);
  const fehlvorstellung = bewertung !== null && bewertung !== "richtig" && sicherheit !== null && sicherheit > 50;
  const wackelig = bewertung === "richtig" && sicherheit !== null && sicherheit <= 70;

  return (
    <div className="karte wieder-karte">
      <div className="wieder-meta">
        <span className="wachsen klein leise">{`${k.thema ?? t("lernziel.ohne_thema")} · ${k.kurznummer} · ${t(`stand.${k.stand}`)}`}</span>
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
            beschriftet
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

/**
 * Ein Durchgang: Karte um Karte, am Ende eine kurze Statistik. Läuft ohne Turny weiter, wenn das Modell fehlt.
 * `merken` (Ticket 631) bekommt nach jeder Karte den Stand zum Fortsetzen, am Ende null.
 */
export function Durchgang(props: {
  plan: Durchgangsplan;
  beenden: () => void;
  merken: (stand: LetzteKarten | null) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const [karten, setKarten] = useState(props.plan.karten);
  const [stelle, setStelle] = useState(props.plan.beginn?.stelle ?? 0);
  const [zaehler, setZaehler] = useState<Record<Bewertung, number>>(props.plan.beginn?.zaehler ?? { richtig: 0, teilweise: 0, falsch: 0 });
  const karte = karten[stelle];
  const { merken } = props;
  const stand = (neu: Pick<LetzteKarten, "stelle" | "zaehler">): LetzteKarten => ({ wahl: props.plan.wahl, karten: karten.map((k) => k.id), ...neu });
  useEffect(() => {
    merken(stelle < karten.length ? stand({ stelle, zaehler }) : null);
    // Nur der Wechsel der Karte zählt. Die Bewertung dazwischen merkt `bewertet`.
  }, [stelle]);
  const wahlName = useWahlName();
  const name = props.plan.wahl ? wahlName(props.plan.wahl) : t("leiste.inhalte.karten");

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
          bewerten={async (eingabe) => {
            const { ok } = await wiederholungSenden(karte.id, eingabe);
            if (!ok) return false;
            const neu = { ...zaehler, [eingabe.ergebnis]: zaehler[eingabe.ergebnis] + 1 };
            setZaehler(neu);
            // Ticket 631: Eine bewertete Karte kommt beim Fortsetzen nicht noch einmal.
            merken(stand({ stelle: stelle + 1, zaehler: neu }));
            return true;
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
