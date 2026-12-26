import { useEffect, useState, type ReactNode } from "react";
import type { KarteAendern, Listenkarte, Prioritaet, Weitermachen, WiederholSessionEintrag } from "../shared/schemas";
import { heuteIso, isoDatum, tageBis } from "../shared/termine";
import { grosseZeilen, type GrosseZeile, type Stapelzeile } from "../shared/wiederhol-filter";
import { karteAendern, lernzielAendern, listenkartenLaden, weitermachenLaden, wiederholSessionsLaden } from "./api";
import { kartenwahl, MitTipp, useFilterwahl } from "./Filterwahl";
import { Icon } from "./Icon";
import { useListenaktionen, type Listenwege } from "./listenaktionen";
import { imReiter, Listenkopf, type Reiter } from "./Listenkopf";
import { useT } from "./sprache";
import { SYMBOL, Tun, Zeit } from "./Uebersichtsliste";

// Ticket 498, entschieden am 25.12.2026 vom Gründer, Entwurf `work/prototyp-grosse-ansicht-3.html`: die Liste der
// Übersicht über die ganze Breite. Sie ersetzt die Seite "Wiederholen". Hier stehen auch die noch nicht fälligen Karten
// und Sessions, und ein Thema klappt zu seinen einzelnen Karten auf.

/** Ticket 142: ein Klick auf "Wichtig" schaltet zur nächsten Stufe, wie auf der Themenseite (Lernziele.tsx). */
const NAECHSTE: Record<Prioritaet, Prioritaet> = { niedrig: "normal", normal: "hoch", hoch: "niedrig" };

/** Der Farbcode der Fälligkeit: seit einer Woche oder länger, seit weniger als einer Woche, heute, noch nicht fällig. */
type Frist = "lang" | "kurz" | "heute" | "spaet";
const FRISTEN: readonly Frist[] = ["lang", "kurz", "heute", "spaet"];

/** Tage bis zur Fälligkeit, negativ: seit so vielen Tagen fällig. */
const tageBisFaellig = (wann: number) => tageBis(isoDatum(new Date(wann)), heuteIso());

function frist(wann: number, faellig: boolean): Frist {
  if (!faellig) return "spaet";
  const tage = tageBisFaellig(wann);
  return tage <= -7 ? "lang" : tage < 0 ? "kurz" : "heute";
}
const istFaellig = (k: Listenkarte, jetzt: number) => Date.parse(k.faellig) <= jetzt;
const fristDerKarte = (k: Listenkarte, jetzt: number) => frist(Date.parse(k.faellig), istFaellig(k, jetzt));

/** Zeitangaben in Worten: "2 Monaten", "vor 2 Monaten", "seit 2 Monaten". */
function useFristworte() {
  const t = useT();
  const dauer = (tage: number) => {
    const [einheit, n] = tage < 7 ? (["tag", tage] as const) : tage < 30 ? (["woche", Math.round(tage / 7)] as const) : (["monat", Math.round(tage / 30)] as const);
    return n === 1 ? t(`grosse_liste.${einheit}`) : t(`grosse_liste.${einheit}_mehrere`, { anzahl: String(n) });
  };
  return {
    seit: (wann: number) => {
      const tage = -tageBisFaellig(wann);
      return tage <= 0 ? t("grosse_liste.seit_heute") : t("grosse_liste.seit", { dauer: dauer(tage) });
    },
    /** Das Wort in der Spalte "Fällig". Was heute erst später fällig wird, heisst nicht wie Fälliges nur "heute". */
    wann: (wann: number, faellig: boolean) => {
      const tage = tageBisFaellig(wann);
      if (tage === 0) return t(faellig ? "grosse_liste.heute" : "grosse_liste.spaeter_heute");
      return tage < 0 ? t("grosse_liste.vor", { dauer: dauer(-tage) }) : t("grosse_liste.in", { dauer: dauer(tage) });
    },
  };
}

/** Ein Stück je Karte oder Lernzielgruppe. Was es sagt, steht im Text darüber. */
function Balken(props: { stuecke: (Frist | "fertig" | "offen")[] }) {
  if (props.stuecke.length === 0) return null;
  return (
    <span className={props.stuecke.length > 30 ? "liste-balken dicht" : "liste-balken"} aria-hidden="true">
      {props.stuecke.map((art, i) => <i key={i} className={`frist-${art}`} />)}
    </span>
  );
}

export function GrosseListe(
  props: Listenwege & {
    reiter: Reiter;
    setReiter: (r: Reiter) => void;
    /** Zurück zur Übersicht. */
    verkleinern: () => void;
    neueKarte: () => void;
    neueSession: () => void;
    /** Steigt mit jeder neuen Karteikarte, dann lädt die Liste neu. */
    fassung: number;
  },
) {
  const t = useT();
  const worte = useFristworte();
  const filter = useFilterwahl();
  const { werte } = filter;
  const aktionen = useListenaktionen(props, werte);
  const [sessions, setSessions] = useState<Weitermachen | null>(null);
  const [nacherzaehlungen, setNacherzaehlungen] = useState<WiederholSessionEintrag[] | null>(null);
  const [karten, setKarten] = useState<Listenkarte[] | null>(null);
  const [markiert, setMarkiert] = useState(false);
  const [offen, setOffen] = useState<string[]>([]);
  const [mitAusgeblendeten, setMitAusgeblendeten] = useState(false);
  /** Die ausgewählten Karten in der Reihenfolge des Ankreuzens. Sie bleiben beim Wechsel von Reiter und Filter ausgewählt. */
  const [gewaehlt, setGewaehlt] = useState<string[]>([]);
  // Nach diesem Stand filtert und ordnet die Liste. Setzt die Person eine Karte auf "niedrig", bleibt sie so an ihrem
  // Platz, bis die Person den Filter ändert.
  const wahlschluessel = JSON.stringify([werte, markiert]);
  const [basis, setBasis] = useState<{ schluessel: string; karten: Listenkarte[] | null }>({ schluessel: wahlschluessel, karten: null });
  if (karten !== null && (basis.schluessel !== wahlschluessel || basis.karten === null)) setBasis({ schluessel: wahlschluessel, karten });

  useEffect(() => {
    void weitermachenLaden().then((ergebnis) => {
      setSessions(ergebnis.ok ? ergebnis.wert : []);
      if (!ergebnis.ok) props.melden(t("fehler.allgemein"), true);
    });
    void wiederholSessionsLaden().then((ergebnis) => {
      setNacherzaehlungen(ergebnis.ok ? ergebnis.wert : []);
      if (!ergebnis.ok) props.melden(t("fehler.allgemein"), true);
    });
    // Einmal beim Öffnen laden. t und melden ändern sich mit jedem Rendern.
  }, []);
  useEffect(() => {
    void listenkartenLaden().then((ergebnis) => {
      const neu = ergebnis.ok ? ergebnis.wert : [];
      setKarten(neu);
      setBasis((b) => ({ ...b, karten: neu }));
      if (!ergebnis.ok) props.melden(t("fehler.allgemein"), true);
    });
  }, [props.fassung]);

  const rahmen = (inhalt: ReactNode) => (
    <main className="start">
      <h1 className="nur-vorlesen">{t("grosse_liste.titel")}</h1>
      <section className="kasten grosse-liste" aria-label={t("grosse_liste.titel")} aria-busy={inhalt === null}>
        {inhalt}
      </section>
    </main>
  );
  if (!sessions || !nacherzaehlungen || !karten || !basis.karten) return rahmen(null);

  const jetzt = Date.now();
  const gruppen = grosseZeilen({ sessions: aktionen.mitThema(sessions), nacherzaehlungen, karten: basis.karten }, werte, markiert, jetzt);
  const hatSessions = sessions.length + nacherzaehlungen.length > 0;
  const beide = hatSessions && karten.length > 0;
  const reiter = beide ? props.reiter : "alles";
  const dran = gruppen.jetzt.filter(imReiter[reiter]);
  const spaeter = gruppen.spaeter.filter(imReiter[reiter]);
  const ausgeblendet = gruppen.ausgeblendet.filter(imReiter[reiter]);
  const nachId = new Map(karten.map((k) => [k.id, k]));
  /** Die Karten mit allem, was die Person seit dem Ordnen geändert hat. */
  const aktuell = (liste: Listenkarte[]) => liste.map((k) => nachId.get(k.id) ?? k);
  const kartenDerWahl = gewaehlt.flatMap((id) => nachId.get(id) ?? []);
  const wahl = { ...kartenwahl(werte), markiert };

  async function aendern(karte: Listenkarte, aenderung: KarteAendern) {
    const ergebnis = await karteAendern(karte.id, aenderung);
    if (ergebnis.ok) setKarten((alle) => alle && alle.map((k) => (k.id === karte.id ? { ...k, ...aenderung } : k)));
    else props.melden(t("fehler.allgemein"), true);
  }
  /** Die Priorität gilt fürs ganze Lernziel, also für jede Karte dieses Lernziels. */
  async function prioritaetAendern(karte: Listenkarte) {
    const prioritaet = NAECHSTE[karte.prioritaet];
    const ergebnis = await lernzielAendern(karte.lernzielId, { prioritaet });
    if (ergebnis.ok) setKarten((alle) => alle && alle.map((k) => (k.lernzielId === karte.lernzielId ? { ...k, prioritaet } : k)));
    else props.melden(t("fehler.allgemein"), true);
  }
  /** Wählt alle diese Karten aus, oder ab, wenn schon alle ausgewählt sind. */
  function umschalten(ids: string[]) {
    setGewaehlt((g) => (ids.every((id) => g.includes(id)) ? g.filter((id) => !ids.includes(id)) : [...new Set([...g, ...ids])]));
  }

  const spalte = (feld: string, name: string, erklaerung: ReactNode) => (
    <div className={feld} role="columnheader">
      <MitTipp knopf="liste-erklaert" dunkel erklaerung={erklaerung}>{name}</MitTipp>
    </div>
  );
  const tabelle = (name: string, zeilen: Listenkarte[]) => (
    <div className="kartentabelle" role="table" aria-label={name}>
      <div className="kartenzeile kartenkopf" role="row">
        <div className="k-wahl" role="columnheader" aria-label={t("start.liste.auswaehlen")} />
        {spalte("k-frage", t("grosse_liste.spalte.unklar"), t("grosse_liste.unklar_hilfe"))}
        <div className="k-inhalt" role="columnheader">{t("wiederholen.spalte.inhalt")}</div>
        {spalte("k-stand", t("wiederholen.spalte.stand"), t("grosse_liste.stand_hilfe"))}
        {spalte("k-wichtig", t("wiederholen.spalte.wichtig"), t("lernziele.wichtig_hilfe"))}
        {spalte("k-vorziehen", t("wiederholen.spalte.vorziehen"), t("grosse_liste.vorziehen_hilfe"))}
        {spalte(
          "k-frist",
          t("grosse_liste.spalte.faellig"),
          <>
            <strong>{t("grosse_liste.legende")}</strong>
            {FRISTEN.map((f) => (
              <span key={f}>
                <span className={`frist frist-${f}`}>{t(`grosse_liste.legende.${f}`)}</span>
                {" "}
                {t(`grosse_liste.legende.${f}_hilfe`)}
              </span>
            ))}
          </>,
        )}
        <div className="k-start" role="columnheader" aria-label={t("wiederholen.eine")} />
      </div>
      {zeilen.map((k) => {
        const an = gewaehlt.includes(k.id);
        const faellig = istFaellig(k, jetzt);
        const stufe = t(`prioritaet.${k.prioritaet}`);
        return (
          <div key={k.id} role="row" className={["kartenzeile", ...(faellig ? [] : ["spaeter"]), ...(an ? ["gewaehlt"] : [])].join(" ")}>
            <div className="k-wahl" role="cell">
              <input type="checkbox" checked={an} title={t("start.liste.auswaehlen")} aria-label={`${t("start.liste.auswaehlen")}: ${k.frage}`} onChange={() => { umschalten([k.id]); }} />
            </div>
            <div className="k-frage" role="cell">
              <button type="button" className={`karte-knopf fragezeichen${k.unklar ? " an" : ""}`} aria-pressed={k.unklar} title={t("karten.unklar")} aria-label={t("karten.unklar")} onClick={() => void aendern(k, { unklar: !k.unklar })}>
                ?
              </button>
            </div>
            <div className="k-inhalt" role="cell">{k.frage}</div>
            <div className="k-stand" role="cell"><span className={`stand stand-${k.stand}`}>{t(`stand.${k.stand}`)}</span></div>
            <div className="k-wichtig" role="cell">
              <button type="button" className={`wort-prioritaet wort-${k.prioritaet}`} title={t("wiederholen.wichtig_knopf", { nr: k.kurznummer, stufe })} aria-label={`${t("lernziele.wichtig")}: ${stufe}`} onClick={() => void prioritaetAendern(k)}>
                {stufe}
              </button>
            </div>
            <div className="k-vorziehen" role="cell">
              <button type="button" className={`karte-knopf booster${k.booster ? " an" : ""}`} aria-pressed={k.booster} title={t("karten.booster")} aria-label={t("karten.booster")} onClick={() => void aendern(k, { booster: !k.booster })}>
                <Icon name="rocket_launch" groesse={16} />
              </button>
            </div>
            <div className="k-frist" role="cell"><span className={`frist frist-${fristDerKarte(k, jetzt)}`}>{worte.wann(Date.parse(k.faellig), faellig)}</span></div>
            <div className="k-start" role="cell">
              <button type="button" className="rund" title={t("wiederholen.eine")} aria-label={`${t("wiederholen.eine")}: ${k.frage}`} onClick={() => { props.starten({ wahl, karten: [k] }); }}>
                <Icon name="play_arrow" groesse={20} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  /** Der ganze Satz zur Fälligkeit eines Themas, "6 von 8 Karten fällig, die älteste seit 2 Monaten". */
  const kartensatz = (z: Stapelzeile) => {
    const alle = z.karten.length;
    const n = z.faellige.length;
    if (n > 0) return t(n === 1 ? "grosse_liste.satz_eine" : "grosse_liste.satz", { anzahl: String(n), alle: String(alle), seit: worte.seit(z.faelligSeit) });
    const wann = worte.wann(z.faelligSeit, false);
    return alle === 1 ? t("grosse_liste.satz_spaeter_eine", { wann }) : t("grosse_liste.satz_spaeter", { alle: String(alle), wann });
  };
  /** Kurzer Text, ganzer Satz für den Hover und Balken einer Zeile. */
  const angaben = (z: GrosseZeile): { kurz: string; farbe?: Frist; satz: string; stuecke: Parameters<typeof Balken>[0]["stuecke"] } => {
    if (z.art === "karten") {
      const n = z.faellige.length;
      return {
        kurz: n > 0 ? t("grosse_liste.faellige", { anzahl: String(n) }) : worte.wann(z.faelligSeit, false),
        satz: kartensatz(z),
        stuecke: [...z.karten].sort((a, b) => Date.parse(a.faellig) - Date.parse(b.faellig)).map((k) => fristDerKarte(k, jetzt)),
      };
    }
    const thema = z.thema ?? t("wiederholen.session.ohne_thema");
    if (z.art === "session") {
      const { schritteErledigt: erledigt, schritte: alle } = z.session;
      const uebrig = alle - erledigt;
      return {
        kurz: alle === 0 ? t("grosse_liste.angefangen") : uebrig > 0 ? t("grosse_liste.offene", { anzahl: String(uebrig) }) : t("grosse_liste.abschluss_offen"),
        satz: t(alle === 0 ? "grosse_liste.session_satz_ohne_plan" : "grosse_liste.session_satz", { thema, erledigt: String(erledigt), alle: String(alle), wann: worte.wann(z.faelligSeit, true) }),
        stuecke: Array.from({ length: alle }, (_, i) => (i < erledigt ? "fertig" : "offen")),
      };
    }
    const faellig = gruppen.jetzt.includes(z) || (gruppen.ausgeblendet.includes(z) && z.faelligSeit <= jetzt);
    const wann = worte.wann(z.faelligSeit, faellig);
    return {
      kurz: faellig ? t("grosse_liste.faellig") : wann,
      farbe: frist(z.faelligSeit, faellig),
      satz: faellig ? t("grosse_liste.nacherzaehlung_satz", { thema, seit: worte.seit(z.faelligSeit) }) : t("grosse_liste.nacherzaehlung_satz_spaeter", { thema, wann }),
      stuecke: z.session.schritte.map(() => "fertig"),
    };
  };

  const zeile = (z: GrosseZeile, verborgen = false) => {
    const { kurz, farbe, satz, stuecke } = angaben(z);
    const name = z.name ?? t("lernziel.ohne_thema");
    const auf = offen.includes(z.schluessel);
    const ids = z.art !== "karten" ? [] : (z.faellige.length > 0 ? z.faellige : z.karten).map((k) => k.id);
    const an = ids.length > 0 && ids.every((id) => gewaehlt.includes(id));
    const wahltitel = t(an ? "start.liste.abwaehlen" : "start.liste.auswaehlen");
    const tun = () => {
      if (z.art === "session") aktionen.fortfahren(z.session.id);
      else if (z.art === "nacherzaehlung") aktionen.nacherzaehlen(z);
      else void aktionen.wiederholen([z.stapel], { ungefiltert: verborgen, auchSpaeter: z.faellige.length === 0, markiert });
    };
    return (
      <li key={z.schluessel}>
        <div className={verborgen ? "start-zeile ausgeblendet" : "start-zeile"}>
          {z.art === "karten" ? (
            <button type="button" className="start-vor" aria-pressed={an} title={wahltitel} aria-label={`${name}: ${wahltitel}`} onClick={() => { umschalten(ids); }}>
              <Icon name="style" groesse={19} />
            </button>
          ) : (
            <span className="start-vor"><Icon name={SYMBOL[z.art]} groesse={19} /></span>
          )}
          <span className="start-zeile-name">
            <strong title={name}>{name}</strong>
            <MitTipp huelle="zeile-angabe" knopf={farbe ? `frist frist-${farbe}` : undefined} dunkel erklaerung={satz}>{kurz}</MitTipp>
            <Balken stuecke={stuecke} />
          </span>
          {z.art === "karten" && (
            <button
              type="button"
              className="liste-symbol zeile-auf"
              aria-expanded={auf}
              title={t("grosse_liste.einzelne")}
              aria-label={`${name}: ${t("grosse_liste.einzelne")}`}
              onClick={() => { setOffen(auf ? offen.filter((s) => s !== z.schluessel) : [...offen, z.schluessel]); }}
            >
              <Icon name="expand_more" groesse={22} />
            </button>
          )}
          <Zeit minuten={z.minuten} />
          {gewaehlt.length === 0 && <Tun art={z.art} name={name} tun={tun} />}
        </div>
        {z.art === "karten" && auf && (
          <div className="zeile-karten">
            <p>{satz}</p>
            {tabelle(name, aktuell(z.karten))}
          </div>
        )}
      </li>
    );
  };
  const gruppe = (titel: string, zeilen: GrosseZeile[]) =>
    zeilen.length > 0 && (
      <>
        <h2>{titel}</h2>
        <ul aria-label={titel}>{zeilen.map((z) => zeile(z))}</ul>
      </>
    );

  return rahmen(
    <>
      <div className="uebersichtsliste">
        <Listenkopf
          reiter={beide ? reiter : null}
          reiterWaehlen={props.setReiter}
          anzahl={(r) => [...gruppen.jetzt, ...gruppen.spaeter].filter(imReiter[r]).length}
          titel={t(karten.length > 0 ? "wiederholen.art.karten" : "wiederholen.art.sessions")}
          filter={filter}
          gross
          groesseWechseln={props.verkleinern}
          markiert={{ an: markiert, umschalten: () => { setMarkiert(!markiert); } }}
        />
        {kartenDerWahl.length > 0 && (
          <div className="auswahlleiste">
            <strong>{kartenDerWahl.length === 1 ? t("grosse_liste.gewaehlt_eine") : t("grosse_liste.gewaehlt", { anzahl: String(kartenDerWahl.length) })}</strong>
            <button type="button" className="link" onClick={() => { setGewaehlt([]); }}>{t("start.liste.abwaehlen")}</button>
            <button type="button" className="zeile-tun" onClick={() => { props.starten({ wahl, karten: kartenDerWahl }); }}>
              <Icon name="cycle" groesse={19} />
              {t("start.liste.wiederholen")}
            </button>
          </div>
        )}
        {gruppe(t("grosse_liste.jetzt"), dran)}
        {gruppe(t("grosse_liste.spaeter"), spaeter)}
        {dran.length + spaeter.length === 0 && <p className="leise">{t(hatSessions || karten.length > 0 ? "start.liste.nichts_passt" : "grosse_liste.leer")}</p>}
        {mitAusgeblendeten && ausgeblendet.length > 0 && <ul>{ausgeblendet.map((z) => zeile(z, true))}</ul>}
        {ausgeblendet.length > 0 && (
          <button type="button" className="leiser-link" aria-expanded={mitAusgeblendeten} onClick={() => { setMitAusgeblendeten(!mitAusgeblendeten); }}>
            {mitAusgeblendeten ? t("start.weniger") : t("start.liste.ausgeblendet", { anzahl: String(ausgeblendet.length) })}
          </button>
        )}
      </div>
      <div className="start-unten">
        <button type="button" className="link start-neue-karte" onClick={props.neueKarte}>
          <Icon name="add" groesse={18} />
          {t("wiederholen.neue_karte")}
        </button>
        <button type="button" className="link start-neue-session" onClick={props.neueSession}>
          <Icon name="add" groesse={18} />
          {t("kopf.neu.session")}
        </button>
      </div>
    </>,
  );
}
