import { useEffect, useState } from "react";
import type { Beleg } from "../shared/antwort";
import type { BelegDokument, MeinFehler, WiederholKarte } from "../shared/schemas";
import type { Zeichenbereich } from "../shared/seitentext";
import { fehlerKarte, fehlerKarteZuruecknehmen, fehlerLaden } from "./api";
import { Quellansicht } from "./Dokumentansicht";
import { KarteUmschalter } from "./Lesezeichen";
import { Belegknopf } from "./Schrittgespraech";
import { useT } from "./sprache";
import { Icon } from "./Icon";

type Filter = "offen" | "fehlvorstellung" | "luecke" | "behoben";

function passt(f: MeinFehler, filter: Filter): boolean {
  if (filter === "behoben") return f.status === "behoben";
  return f.status === "offen" && (filter === "offen" || f.art === filter);
}

/** Tage seit `datum`, wie im Mockup "vor 4 T". */
function tageSeit(datum: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(datum).getTime()) / 86_400_000));
}

/**
 * Ticket 33: die Seite "Meine Fehler" wie im Mockup. Reiter Offen, Fehlvorstellungen, Lücken und Behoben, der neueste
 * Fehler zuoberst (Ticket 164). "Nochmal üben" startet eine Wiederholung der Frage mit ihrer Karte (03-lernablauf.md, "Meine Fehler").
 */
export function MeineFehler(props: {
  ueben: (karte: WiederholKarte) => void;
  /** Ticket 164: öffnet die Session, in der der Fehler passiert ist, wie "In der Session öffnen" in der Ansicht "Lesen". */
  sessionOeffnen: (sessionId: string) => void;
  /** Ticket 164: Dieser Fehler steht mit Lösung aufgeklappt da, wie nach einem Klick in der Seitenleiste. */
  aufgeklappt?: string;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const [fehler, setFehler] = useState<MeinFehler[] | null>(null);
  const [filter, setFilter] = useState<Filter>("offen");
  const [offen, setOffen] = useState<Set<string>>(new Set(props.aufgeklappt ? [props.aufgeklappt] : []));
  /** Ticket 164: die geöffnete Fundstelle, rechts im Bereich "Dokumente" wie im Gespräch (Ticket 174). */
  const [quelle, setQuelle] = useState<{
    dokument: BelegDokument;
    beleg: Beleg;
    bereich?: Zeichenbereich;
  } | null>(null);
  useEffect(() => {
    let aktuell = true;
    void fehlerLaden().then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setFehler(ergebnis.wert);
      else props.melden(t("fehler.allgemein"), true);
    });
    return () => {
      aktuell = false;
    };
    // Einmal beim Öffnen laden. t und melden ändern sich mit jedem Rendern.
  }, []);

  async function ueben(f: MeinFehler) {
    const ergebnis = await fehlerKarte(f.id);
    if (ergebnis.ok) props.ueben(ergebnis.wert);
    else props.melden(t("fehler.allgemein"), true);
  }

  /** Ticket 488: merkt sich in der Liste, ob die Karte liegt, damit der Knopf auch nach einem Wechsel des Reiters stimmt. */
  function alsKarteSetzen(id: string, alsKarte: boolean) {
    setFehler((alt) => alt?.map((f) => (f.id === id ? { ...f, alsKarte } : f)) ?? null);
  }

  async function karteSpeichern(id: string) {
    const ergebnis = await fehlerKarte(id);
    if (!ergebnis.ok) return ergebnis;
    alsKarteSetzen(id, true);
    return { ok: true, wert: true } as const;
  }

  async function karteEntfernen(id: string, bestaetigt: boolean) {
    const ergebnis = await fehlerKarteZuruecknehmen(id, bestaetigt);
    if (ergebnis.ok) alsKarteSetzen(id, false);
    return ergebnis;
  }

  const alle = fehler ?? [];
  const offene = alle.filter((f) => f.status === "offen");
  const anzahl: Record<Filter, number> = {
    offen: offene.length,
    fehlvorstellung: offene.filter((f) => f.art === "fehlvorstellung").length,
    luecke: offene.filter((f) => f.art === "luecke").length,
    behoben: alle.length - offene.length,
  };
  // Ticket 164: die Reihenfolge des Servers, der neueste Fehler zuoberst. Im Mockup stehen Fehlvorstellungen zuerst.
  const gezeigt = alle.filter((f) => passt(f, filter));
  return (
    <div className={quelle ? "fehler-mit-quelle" : undefined}>
      <main className="start fehlerseite">
        <h1>{t("fehler_seite.titel")}</h1>
        <p className="leise">
          {anzahl.fehlvorstellung > 0
            ? t("fehler_seite.intro", {
                anzahl: String(anzahl.fehlvorstellung),
              })
            : t("fehler_seite.keine_fehlvorstellung")}{" "}
          {t("fehler_seite.behoben_wenn")}
        </p>
        <div className="fehler-reiter" role="tablist">
          {(["offen", "fehlvorstellung", "luecke", "behoben"] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={r === filter}
              className={r === filter ? "chip an" : "chip"}
              onClick={() => {
                setFilter(r);
              }}
            >
              {`${t(`fehler_seite.reiter.${r}`)} · ${String(anzahl[r])}`}
            </button>
          ))}
        </div>
        {fehler && gezeigt.length === 0 && <p className="leise">{t("fehler_seite.leer")}</p>}
        <ul className="fehler-liste">
          {gezeigt.map((f) => {
            const auf = offen.has(f.id);
            const art = f.status === "behoben" ? "behoben" : f.art;
            const tage = tageSeit(f.datum);
            const meta = [
              f.thema ?? t("wiederholen.session.ohne_thema"),
              ...(f.session === null ? [] : [f.session]),
              ...(f.kurznummer ? [f.kurznummer] : []),
              tage === 0 ? t("fehler_seite.heute") : t("fehler_seite.vor_tagen", { tage: String(tage) }),
              ...(f.versuche > 1 ? [t("fehler_seite.versuche", { anzahl: String(f.versuche) })] : []),
            ].join(" · ");
            return (
              <li key={f.id} className="karte fehler-karte" aria-label={f.frage}>
                <div className="fehler-kopf">
                  <span className={`fehler-art fehler-art-${art}`}>{t(`fehler_seite.art.${art}`)}</span>
                  <span className="klein leise">{meta}</span>
                </div>
                <p className="fehler-frage">{f.frage}</p>
                {f.antwort !== null && (
                  <div className="fehler-antwort">
                    <span className="fehler-marke">{t("fehler_seite.deine_antwort")}</span>
                    {f.sicherheit !== null && (
                      <span className="fehler-sicher">
                        {t("fehler_seite.sicher", {
                          prozent: String(f.sicherheit),
                        })}
                      </span>
                    )}
                    <p>{f.antwort}</p>
                  </div>
                )}
                <button
                  type="button"
                  className="neben"
                  aria-expanded={auf}
                  onClick={() => {
                    setOffen((s) => {
                      const neu = new Set(s);
                      if (auf) neu.delete(f.id);
                      else neu.add(f.id);
                      return neu;
                    });
                  }}
                >
                  {t("fehler_seite.loesung")}
                  <Icon name={auf ? "expand_less" : "expand_more"} groesse={16} />
                </button>
                {auf && (
                  <div className="fehler-loesung">
                    {f.ursache && <p className="fehler-ursache">{f.ursache}</p>}
                    <span className="fehler-marke">{t("fehler_seite.bewertungspunkte")}</span>
                    <ol>
                      {f.punkte.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ol>
                  </div>
                )}
                <div className="zug-knoepfe">
                  {f.fundstelle && (
                    <Belegknopf
                      dokument={f.fundstelle.dokument}
                      beleg={f.fundstelle.beleg}
                      aussage={f.fundstelle.aussage}
                      vorsatz={t("fehler_seite.fundstelle")}
                      oeffnen={(dokument, beleg, bereich) => {
                        setQuelle(bereich ? { dokument, beleg, bereich } : { dokument, beleg });
                      }}
                    />
                  )}
                  {f.sessionId !== null && (
                    <button
                      type="button"
                      className="neben"
                      onClick={() => {
                        if (f.sessionId !== null) props.sessionOeffnen(f.sessionId);
                      }}
                    >
                      {t("fehler_seite.in_session")}
                    </button>
                  )}
                  <span className="wachsen" />
                  <KarteUmschalter
                    beschriftet
                    gesetzt={f.alsKarte}
                    gesperrt={!f.kannUeben}
                    setzen={() => karteSpeichern(f.id)}
                    zuruecknehmen={(bestaetigt) => karteEntfernen(f.id, bestaetigt)}
                  />
                  <button type="button" className="haupt" disabled={!f.kannUeben} onClick={() => void ueben(f)}>
                    {t(f.status === "behoben" ? "fehler_seite.pruefen" : "fehler_seite.ueben")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </main>
      {quelle && (
        <aside className="schritt-seite fehler-quelle" aria-label={t("schritt.reiter.dokumente")}>
          <div className="fehler-quelle-kopf">
            <span className="fehler-marke">{t("schritt.reiter.dokumente")}</span>
            <button
              type="button"
              className="symbol"
              title={t("fehler_seite.quelle_schliessen")}
              aria-label={t("fehler_seite.quelle_schliessen")}
              onClick={() => {
                setQuelle(null);
              }}
            >
              <Icon name="close" groesse={18} />
            </button>
          </div>
          <div className="quelle">
            {/* Wie im Reiter "Dokumente" des Gesprächs, Schrittgespraech.tsx. */}
            <Quellansicht
              key={`${quelle.dokument.id}-${String(quelle.beleg.seite)}-${String(quelle.beleg.zeitmarke)}-${String(quelle.bereich?.von)}`}
              dokument={quelle.dokument}
              ziel={
                quelle.beleg.seite === null
                  ? { zeitmarke: quelle.beleg.zeitmarke ?? "" }
                  : { seite: quelle.beleg.seite }
              }
              {...(quelle.beleg.seite !== null && quelle.bereich
                ? {
                    fundstelle: {
                      seite: quelle.beleg.seite,
                      ...quelle.bereich,
                    },
                  }
                : {})}
            />
          </div>
        </aside>
      )}
    </div>
  );
}
