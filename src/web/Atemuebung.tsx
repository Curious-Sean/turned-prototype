import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ATEM_GRENZEN, ATEM_START, atemlage, atemStellen, STUECKE, weich, type Atemwerte, type Stueck } from "./atem";
import { useEscape } from "./escape";
import { useT } from "./sprache";
import { Turny } from "./Turny";

const SPEICHER = "turned.atem";
interface Einstellung {
  werte: Atemwerte;
  /** Die Person hat das Ausatmen selbst verstellt, es folgt dem Einatmen nicht mehr. */
  ausSelbst: boolean;
}

function gespeichert(): Einstellung {
  try {
    const e = JSON.parse(localStorage.getItem(SPEICHER) ?? "") as Einstellung;
    const gueltig = STUECKE.every((s) => Number.isInteger(e.werte[s]) && e.werte[s] >= ATEM_GRENZEN[s].min && e.werte[s] <= ATEM_GRENZEN[s].max);
    if (gueltig) return e;
  } catch {
    // Nichts oder Unlesbares gespeichert: Es gelten die Startwerte.
  }
  return { werte: ATEM_START, ausSelbst: false };
}

/** Höhe der Kurve beim Anteil `a` eines Stücks, 0 unten, 1 oben. */
const HOEHE: Record<Stueck, (a: number) => number> = { ein: weich, voll: () => 1, aus: (a) => 1 - weich(a), leer: () => 0 };
const linie = (s: Stueck) =>
  "M" + Array.from({ length: 21 }, (_, i) => `${String(i * 5)} ${(36 - 32 * HOEHE[s](i / 20)).toFixed(1)}`).join("L");

/**
 * Ticket 474, entschieden am 24.12.2026 vom Gründer: Atemübung mit Turny über den ganzen Bildschirm, für die Wartezeit auf
 * Lernziele. Der Pegel mit Welle steigt beim Einatmen, steht beim Halten und sinkt beim Ausatmen, Turny atmet mit.
 * Eingestellt wird an der gezeichneten Atemkurve: Unter jedem Stück stehen seine Sekunden mit Minus und Plus, ein Punkt
 * läuft mit. `meldung`: Die Suche ist zu Ende. Die Übung läuft weiter, bis die Person sie beendet. `weiter`: der Text des
 * Knopfs neben der Meldung, ohne ihn "Ansehen". Ticket 205: auch bei Anspannung in der Session und in der Pause.
 */
export function Atemuebung(props: { meldung: string | null; weiter?: string; schliessen: () => void }) {
  const t = useT();
  const [{ werte, ausSelbst }, setEinstellung] = useState(gespeichert);
  const [anzeige, setAnzeige] = useState<{ stueck: Stueck; rest: number }>({ stueck: "ein", rest: werte.ein });
  const pegel = useRef<HTMLDivElement>(null);
  const figur = useRef<HTMLDivElement>(null);
  const punkt = useRef<HTMLSpanElement>(null);
  const beenden = useRef<HTMLButtonElement>(null);
  useEscape(true, props.schliessen);

  useEffect(() => {
    const vorher = document.activeElement;
    beenden.current?.focus();
    return () => {
      if (vorher instanceof HTMLElement && vorher.isConnected) vorher.focus();
    };
  }, []);

  // Neue Werte beginnen die Runde von vorn, sonst spränge der Pegel mitten im Atemzug.
  useEffect(() => {
    const start = performance.now();
    const ruhig = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let bild = 0;
    const takt = () => {
      const lage = atemlage((performance.now() - start) / 1000, werte);
      if (pegel.current) pegel.current.style.transform = `translateY(${String(88 - 74 * lage.pegel)}%)`;
      if (figur.current && !ruhig) figur.current.style.transform = `scale(${String(0.82 + 0.22 * lage.pegel)})`;
      if (punkt.current) {
        punkt.current.style.left = `${String((STUECKE.indexOf(lage.stueck) + lage.anteil) * 25)}%`;
        punkt.current.style.top = `${String(36 - 32 * lage.pegel)}px`;
      }
      setAnzeige((alt) => (alt.stueck === lage.stueck && alt.rest === lage.rest ? alt : { stueck: lage.stueck, rest: lage.rest }));
      bild = requestAnimationFrame(takt);
    };
    takt();
    return () => {
      cancelAnimationFrame(bild);
    };
  }, [werte]);

  function stellen(stueck: Stueck, schritt: number) {
    const selbst = ausSelbst || stueck === "aus";
    const neu = { werte: atemStellen(werte, stueck, schritt, selbst), ausSelbst: selbst };
    localStorage.setItem(SPEICHER, JSON.stringify(neu));
    setEinstellung(neu);
  }

  return createPortal(
    <div className="atem" role="dialog" aria-modal="true" aria-label={t("atem.titel")}>
      <div ref={pegel} className="atem-pegel">
        <svg className="atem-welle" viewBox="0 0 1200 22" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 11Q75 0 150 11T300 11T450 11T600 11T750 11T900 11T1050 11T1200 11V22H0Z" />
        </svg>
      </div>
      <div className="atem-buehne">
        <div ref={figur} className="atem-figur">
          <Turny hoehe={200} ruhig />
        </div>
        <div className="atem-wort" aria-live="polite">
          {t(`atem.${anzeige.stueck}`)}
        </div>
        <div className="atem-zahl" aria-hidden="true">
          {anzeige.rest}
        </div>
      </div>
      {props.meldung !== null && (
        <div className="atem-meldung" role="status">
          {props.meldung}
          <button type="button" className="haupt klein-knopf" onClick={props.schliessen}>
            {props.weiter ?? t("atem.ansehen")}
          </button>
        </div>
      )}
      <div className="atem-unten">
        <div className="atem-kurve">
          <span ref={punkt} className="atem-punkt" aria-hidden="true" />
          {STUECKE.map((s) => {
            const name = t(`atem.${s}_lang`);
            return (
              <div key={s} role="group" aria-label={name} title={name} className={anzeige.stueck === s ? "an" : ""}>
                <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
                  <path d={linie(s)} vectorEffect="non-scaling-stroke" />
                </svg>
                <output>{t("atem.sekunden", { n: String(werte[s]) })}</output>
                <span className="atem-stellen">
                  {([-1, 1] as const).map((schritt) => (
                    <button
                      key={schritt}
                      type="button"
                      aria-label={t(schritt < 0 ? "atem.kuerzer" : "atem.laenger", { name })}
                      disabled={werte[s] === ATEM_GRENZEN[s][schritt < 0 ? "min" : "max"]}
                      onClick={() => {
                        stellen(s, schritt);
                      }}
                    >
                      {schritt < 0 ? "−" : "+"}
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
        <button ref={beenden} type="button" className="neben klein-knopf" onClick={props.schliessen}>
          {t("atem.beenden")}
        </button>
        <span className="leise klein">{t("atem.rat")}</span>
      </div>
    </div>,
    document.body,
  );
}

const PLATZ = ["mitteilungen", "handy", "wasser", "lueften"] as const;

/**
 * Der Hinweis im Dialog, solange Turny Lernziele sucht (Ticket 474). Ticket 645: überall derselbe, mit einem Balken, der
 * sich bewegt. Er nennt keine Prozente, denn die Suche ist eine einzige Anfrage an das Modell und meldet keinen Stand.
 * `atmen` bringt zwei Vorschläge für die Wartezeit dazu. Tickets 650 und 681: Darunter steht, dass man das Fenster
 * schliessen darf, und der Knopf zum Abbrechen.
 */
export function Wartehinweis({ satz, atmen, abbrechen }: { satz: string; atmen?: () => void; abbrechen: () => void }) {
  const t = useT();
  const kasten = useRef<HTMLDivElement>(null);
  // Der Knopf steht oft am unteren Rand des Dialogs, der Hinweis läge sonst darunter.
  useEffect(() => {
    kasten.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const [platz, setPlatz] = useState(false);
  return (
    <div className="wartehinweis" ref={kasten}>
      <div className="wartehinweis-satz" role="status">
        <Turny hoehe={56} />
        <span>{satz}</span>
      </div>
      <div className="ladebalken" aria-hidden="true" />
      {atmen && (
        <>
          <div className="wartehinweis-wahl">
            <button
              type="button"
              className="neben klein-knopf"
              aria-expanded={platz}
              onClick={() => {
                setPlatz(!platz);
              }}
            >
              {t("warten.platz")}
            </button>
            <button type="button" className="neben klein-knopf" onClick={atmen}>
              {t("warten.atmen")}
            </button>
          </div>
          <ul hidden={!platz}>
            {PLATZ.map((p) => (
              <li key={p}>
                <label>
                  <input type="checkbox" /> {t(`warten.platz.${p}`)}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="wartehinweis-ende">
        <span className="leise klein">{t("hintergrund.fenster_schliessen")}</span>
        <button type="button" className="neben klein-knopf" onClick={abbrechen}>
          {t("hintergrund.abbrechen")}
        </button>
      </div>
    </div>
  );
}
