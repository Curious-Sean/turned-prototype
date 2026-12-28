import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Square } from "chess.js";
import { imSchach, zuegeVon } from "../shared/schach";
import {
  BOTSTAERKEN,
  FALSCHE_MAX,
  PARTIEWAHL_STANDARD,
  UHRZEITEN,
  UMWANDLUNGEN,
  ZUEGE_PRO_KARTE_MAX,
  type Partiewahl,
  type Schachzug,
} from "../shared/schach-formen";
import type { SchachAntwort, Schachstand, ThemaKurz } from "../shared/schemas";
import { karteAendern, schachAufgeben, schachBeginnen, schachkarteBewerten, schachLaden, schachZiehen, type Ergebnis } from "./api";
import { useLernzeit } from "./aktiveMinuten";
import { DialogHintergrund } from "./DialogHintergrund";
import { Icon } from "./Icon";
import { useT } from "./sprache";
import { Abfrage } from "./Wiederholen";
import { Zurueck } from "./Zurueck";

// Ticket 626: Schach gegen den Bot (03-lernablauf.md, "Schach"). Der Server führt die Partie, hier stehen Brett, Karte und
// Einstellungen. Die Figuren stammen aus der Rohform des Gründers in work/schachspiel.

type Figurart = "p" | "n" | "b" | "r" | "q" | "k";
const FIGUREN: Record<Figurart, string> = {
  p: "M50 11a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M43 34c0 8-4 13-9 19-4 5-6 12-6 22h44c0-10-2-17-6-22-5-6-9-11-9-19z",
  r: "M30 14h12v10h16V14h12v22H30z M34 36h32l3 35H31z",
  n: "M31 75c1-13 5-21 14-29-3-7-8-12-17-16 9-5 20-7 29-3 12 5 17 17 14 29l-3 19z",
  b: "M50 13c12 10 16 19 9 29-2 3-4 6-4 10 8 7 12 16 12 26H33c0-10 4-19 12-26 0-4-2-7-4-10-7-10-3-19 9-29z",
  q: "M27 14a5 5 0 1 0 0 10a5 5 0 1 0 0-10z M50 8a5 5 0 1 0 0 10a5 5 0 1 0 0-10z M73 14a5 5 0 1 0 0 10a5 5 0 1 0 0-10z M27 27l8 18 15-22 15 22 8-18-5 42H32z",
  k: "M46 9h8v11h11v8H54v10h-8V28H35v-8h11z M50 36c12 8 17 15 10 24-2 3-4 7-4 12h16v7H28v-7h16c0-5-2-9-4-12-7-9-2-16 10-24z",
};
const SOCKEL = "M27 79h46l7 8H20z M20 88h60v6H20z";

function Figur(props: { art: Figurart; weiss: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className={props.weiss ? "schach-figur weiss" : "schach-figur schwarz"} aria-hidden="true">
      <path d={`${FIGUREN[props.art]} ${SOCKEL}`} />
    </svg>
  );
}

/** Die 64 Felder von a8 bis h1 mit ihrer Figur, in der Reihenfolge der Stellung als Text. */
function felderAus(fen: string): { feld: Square; figur: { art: Figurart; weiss: boolean } | null }[] {
  const zeichen = (fen.split(" ")[0] ?? "").replaceAll("/", "").replace(/\d/g, (n) => " ".repeat(Number(n)));
  return Array.from({ length: 64 }, (_, i) => {
    const z = zeichen[i] ?? " ";
    return {
      feld: `${"abcdefgh"[i % 8] ?? "a"}${String(8 - Math.floor(i / 8))}` as Square,
      figur: z === " " ? null : { art: z.toLowerCase() as Figurart, weiss: z !== z.toLowerCase() },
    };
  });
}

function Brett(props: { stand: Schachstand; gesperrt: boolean; ziehen: (zug: Schachzug) => void }) {
  const t = useT();
  const { fen, letzterZug, vorgemerkt } = props.stand;
  const [gewaehlt, setGewaehlt] = useState<Square | null>(null);
  const [umwandlung, setUmwandlung] = useState<Schachzug | null>(null);
  /** Das eine Feld, das die Tabulatortaste erreicht. Von dort führen die Pfeiltasten weiter. */
  const [zeiger, setZeiger] = useState(52);
  const knoepfe = useRef<(HTMLButtonElement | null)[]>([]);
  const felder = useMemo(() => felderAus(fen), [fen]);
  const von = props.gesperrt ? null : gewaehlt;
  const ziele = useMemo(() => (von ? zuegeVon(fen, von) : []), [fen, von]);
  const bedroht = useMemo(() => imSchach(fen), [fen]);

  function klick(feld: Square, eigene: boolean) {
    if (props.gesperrt) return;
    const zug = ziele.find((z) => z.nach === feld);
    if (!zug) {
      setGewaehlt(eigene && feld !== gewaehlt ? feld : null);
      return;
    }
    setGewaehlt(null);
    if (zug.umwandlung) setUmwandlung(zug);
    else props.ziehen(zug);
  }

  function taste(e: KeyboardEvent, i: number) {
    const x = i % 8;
    const nach =
      e.key === "ArrowLeft" && x > 0 ? i - 1 : e.key === "ArrowRight" && x < 7 ? i + 1 : e.key === "ArrowUp" ? i - 8 : e.key === "ArrowDown" ? i + 8 : null;
    if (nach === null || nach < 0 || nach > 63) return;
    e.preventDefault();
    setZeiger(nach);
    knoepfe.current[nach]?.focus();
  }

  return (
    <>
      <div className="schach-brett" role="group" aria-label={t("schach.brett")}>
        {felder.map(({ feld, figur }, i) => {
          const ziel = ziele.some((z) => z.nach === feld);
          const klassen = [
            "schach-feld",
            (i + Math.floor(i / 8)) % 2 === 1 ? "dunkel-feld" : "",
            letzterZug && (letzterZug.von === feld || letzterZug.nach === feld) ? "letzter" : "",
            feld === von || vorgemerkt?.von === feld || vorgemerkt?.nach === feld ? "gewaehlt" : "",
            ziel ? (figur ? "ziel-figur" : "ziel") : "",
            bedroht && figur?.art === "k" && figur.weiss === (fen.split(" ")[1] === "w") ? "bedroht" : "",
          ];
          const name = figur && t(figur.weiss ? "schach.weiss" : "schach.schwarz", { figur: t(`schach.figur.${figur.art}`) });
          return (
            <button
              key={feld}
              ref={(el) => {
                knoepfe.current[i] = el;
              }}
              type="button"
              className={klassen.filter(Boolean).join(" ")}
              tabIndex={i === zeiger ? 0 : -1}
              aria-label={name ? t("schach.feld", { feld, figur: name }) : feld}
              aria-pressed={feld === von}
              onClick={() => {
                setZeiger(i);
                klick(feld, figur?.weiss === true);
              }}
              onKeyDown={(e) => {
                taste(e, i);
              }}
            >
              {figur && <Figur {...figur} />}
            </button>
          );
        })}
      </div>
      {umwandlung && (
        <DialogHintergrund onClick={() => { setUmwandlung(null); }}>
          <div className="dialog schmal" role="dialog" aria-modal="true" aria-label={t("schach.umwandeln")} onClick={(e) => { e.stopPropagation(); }}>
            <h3>{t("schach.umwandeln")}</h3>
            <div className="schach-umwandlung">
              {UMWANDLUNGEN.map((art) => (
                <button
                  key={art}
                  type="button"
                  className="neben"
                  title={t(`schach.figur.${art}`)}
                  aria-label={t(`schach.figur.${art}`)}
                  onClick={() => {
                    setUmwandlung(null);
                    props.ziehen({ ...umwandlung, umwandlung: art });
                  }}
                >
                  <Figur art={art} weiss />
                </button>
              ))}
            </div>
          </div>
        </DialogHintergrund>
      )}
    </>
  );
}

/** Die eigene Bedenkzeit. Der Server rechnet sie, hier läuft sie zwischen zwei Antworten weiter. */
function Schachuhr(props: { uhr: NonNullable<Schachstand["uhr"]>; laeuft: boolean; abgelaufen: () => void }) {
  const t = useT();
  const { uhr, laeuft, abgelaufen } = props;
  const [seit, setSeit] = useState(0);
  useEffect(() => {
    if (!laeuft) return;
    const beginn = Date.now();
    const takt = window.setInterval(() => { setSeit(Date.now() - beginn); }, 250);
    // Eine Reserve, damit der Server die Zeit sicher auch für abgelaufen hält.
    const ende = window.setTimeout(abgelaufen, uhr.restMs + uhr.pauseMs + 300);
    return () => {
      window.clearInterval(takt);
      window.clearTimeout(ende);
      setSeit(0);
    };
  }, [uhr, laeuft, abgelaufen]);
  const steht = !laeuft || seit < uhr.pauseMs;
  const sekunden = Math.ceil(Math.max(0, uhr.restMs - Math.max(0, seit - uhr.pauseMs)) / 1000);
  return (
    <span className={`schach-uhr${steht ? " steht" : ""}`} role="timer" aria-label={t("schach.uhr")}>
      {`${String(Math.floor(sekunden / 60))}:${String(sekunden % 60).padStart(2, "0")}`}
    </span>
  );
}

const ZAHLEN = (bis: number) => Array.from({ length: bis }, (_, i) => i + 1);

/** Die Einstellungen vor der Partie. */
function Partiewahlfeld(props: { anfang: Partiewahl; themen: ThemaKurz[]; beginnen: (wahl: Partiewahl) => void }) {
  const t = useT();
  const [wahl, setWahl] = useState(() =>
    props.themen.some((x) => x.id === props.anfang.themaId) ? props.anfang : { ...props.anfang, themaId: null },
  );
  return (
    <form
      className="streak-karte schach-wahl"
      onSubmit={(e) => {
        e.preventDefault();
        props.beginnen(wahl);
      }}
    >
      <div className="schach-zeile">
        <span>{t("schach.staerke")}</span>
        <div className="wieder-art" role="group" aria-label={t("schach.staerke")}>
          {BOTSTAERKEN.map((s) => (
            <button key={s} type="button" className={s === wahl.staerke ? "an" : undefined} aria-pressed={s === wahl.staerke} onClick={() => { setWahl({ ...wahl, staerke: s }); }}>
              {t(`schach.staerke.${s}`)}
            </button>
          ))}
        </div>
      </div>
      <label className="schach-zeile">
        <span>{t("schach.karten")}</span>
        <select value={wahl.themaId ?? ""} onChange={(e) => { setWahl({ ...wahl, themaId: e.target.value || null }); }}>
          <option value="">{t("schach.alle_themen")}</option>
          {props.themen.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <div className="schach-zeile">
        <span>{t("schach.uhr")}</span>
        <div className="wieder-art" role="group" aria-label={t("schach.uhr")}>
          {([null, ...UHRZEITEN] as const).map((m) => (
            <button key={m ?? 0} type="button" className={m === wahl.uhrMinuten ? "an" : undefined} aria-pressed={m === wahl.uhrMinuten} onClick={() => { setWahl({ ...wahl, uhrMinuten: m }); }}>
              {m === null ? t("schach.uhr.ohne") : t("schach.uhr.minuten", { n: String(m) })}
            </button>
          ))}
        </div>
      </div>
      <details className="schach-regeln">
        <summary>{t("schach.regeln")}</summary>
      <label className="schach-zeile">
        <span>{t("schach.zuege_pro_karte")}</span>
        <select value={wahl.zuegeProKarte} onChange={(e) => { setWahl({ ...wahl, zuegeProKarte: Number(e.target.value) }); }}>
          {ZAHLEN(ZUEGE_PRO_KARTE_MAX).map((n) => <option key={n}>{n}</option>)}
        </select>
      </label>
      <label className="schach-zeile">
        <span>{t("schach.falsche")}</span>
        <select value={wahl.falscheBisWechsel} onChange={(e) => { setWahl({ ...wahl, falscheBisWechsel: Number(e.target.value) }); }}>
          {ZAHLEN(FALSCHE_MAX).map((n) => <option key={n}>{n}</option>)}
        </select>
      </label>
      </details>
      <button type="submit" className="haupt">
        {t("schach.beginnen")}
      </button>
    </form>
  );
}

export default function Schachseite(props: { themen: ThemaKurz[]; zurueck: () => void; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { melden } = props;
  /** undefined: lädt noch. */
  const [stand, setStand] = useState<Schachstand | null | undefined>(undefined);
  const [neu, setNeu] = useState(false);
  const [sicher, setSicher] = useState(false);
  const [sendet, setSendet] = useState(false);
  const kartenplatz = useRef<HTMLDivElement>(null);

  const laden = useCallback(async () => {
    const antwort = await schachLaden();
    if (antwort.ok) setStand(antwort.wert.stand);
    else melden(t("fehler.allgemein"), true);
  }, [melden, t]);
  const neuLaden = useCallback(() => void laden(), [laden]);
  useEffect(() => {
    void laden();
  }, [laden]);

  /** Schickt eine Änderung und übernimmt den neuen Stand. Lehnt der Server ab, gilt der Stand vom Server. */
  async function schicken(anfrage: Promise<Ergebnis<SchachAntwort>>): Promise<boolean> {
    setSendet(true);
    setSicher(false);
    const antwort = await anfrage;
    setSendet(false);
    if (antwort.ok) {
      setStand(antwort.wert.stand);
      setNeu(false);
      return true;
    }
    melden(t(antwort.code === "keine_karten" ? "schach.keine_karten" : "fehler.allgemein"), antwort.code !== "keine_karten");
    if (antwort.code !== "keine_karten") await laden();
    return false;
  }

  const karte = stand?.karte ?? null;
  const kartennummer = karte?.nr;
  // Lernzeit ist nur, was die Person an einer Karte verbringt, nicht das Nachdenken über einen Zug.
  useLernzeit(karte !== null, true);
  // Am Handy steht die Karte über dem Brett und kann ausserhalb des Bildschirms liegen.
  useEffect(() => {
    if (kartennummer !== undefined) kartenplatz.current?.scrollIntoView({ block: "nearest" });
  }, [kartennummer]);

  if (stand === undefined) return <main className="streak-seite" />;
  const kopf = <Zurueck ziel="profil.xp_zurueck" zurueck={props.zurueck} />;
  if (stand === null || neu) {
    return (
      <main className="streak-seite">
        {kopf}
        <h2 className="schach-titel">{t("schach.titel")}</h2>
        <Partiewahlfeld anfang={stand?.wahl ?? PARTIEWAHL_STANDARD} themen={props.themen} beginnen={(wahl) => { if (!sendet) void schicken(schachBeginnen(wahl)); }} />
      </main>
    );
  }

  const { ende, wahl } = stand;
  const satz = ende
    ? `${t(ende.sieger === null ? "schach.ende.unentschieden" : ende.sieger === "w" ? "schach.ende.gewonnen" : "schach.ende.verloren")} · ${t(`schach.ende.${ende.art}`)}`
    : karte
      ? stand.falsche > 0
        ? t("schach.falsch_stand", { n: String(stand.falsche), max: String(wahl.falscheBisWechsel) })
        : t("schach.karte")
      : imSchach(stand.fen)
      ? t("schach.im_schach")
      : stand.ausgesetzt
        ? t("schach.ausgesetzt", { n: String(wahl.falscheBisWechsel) })
        : t("schach.am_zug");
  return (
    <main className="streak-seite">
      {kopf}
      <div className="schach-tisch">
        <Brett key={stand.fen} stand={stand} gesperrt={ende !== null || karte !== null || sendet} ziehen={(zug) => void schicken(schachZiehen(zug))} />
        <div className="schach-seite" ref={kartenplatz}>
          <div className="schach-stand">
            <div className="wachsen" role="status">
              <h2>{satz}</h2>
            </div>
            {stand.uhr && <Schachuhr uhr={stand.uhr} laeuft={ende === null} abgelaufen={neuLaden} />}
            {!ende && (
              <button
                type="button"
                className={sicher ? "neben" : "symbol"}
                title={t("schach.aufgeben")}
                aria-label={t(sicher ? "schach.aufgeben_sicher" : "schach.aufgeben")}
                disabled={sendet}
                onBlur={() => { setSicher(false); }}
                onClick={() => {
                  if (sicher) void schicken(schachAufgeben());
                  else setSicher(true);
                }}
              >
                {sicher ? t("schach.aufgeben_sicher") : <Icon name="flag" groesse={20} />}
              </button>
            )}
          </div>
          {!ende && !karte && stand.frei > 0 && <span className="klein leise">{t("schach.frei", { n: String(stand.frei) })}</span>}
          {karte && (
              <Abfrage
                key={karte.nr}
                karte={karte.inhalt}
                aendern={async (aenderung) => {
                  const antwort = await karteAendern(karte.inhalt.id, aenderung);
                  if (antwort.ok) await laden();
                  else melden(t("fehler.allgemein"), true);
                  return antwort.ok;
                }}
                bewerten={(eingabe) => schicken(schachkarteBewerten({ nr: karte.nr, ...eingabe }))}
                weiter={neuLaden}
                melden={melden}
              />
          )}
          {ende && (
            <button type="button" className="haupt schach-neu" onClick={() => { setNeu(true); }}>
              {t("schach.neu")}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
