import { useState } from "react";
import type { Filterwerte, WiederholFolge } from "../shared/schemas";
import { heuteIso, isoDatum, tageBis } from "../shared/termine";
import { KARTEN_NACH_UHR, MINUTEN_JE_KARTE, uebersichtZeilen, type UebersichtDaten, type Zeile } from "../shared/wiederhol-filter";
import type { Filterstand } from "./Filterwahl";
import { Icon, type IconName } from "./Icon";
import { SESSION_SYMBOL } from "./inhalt-symbole";
import { imReiter, Listenkopf, type Neu, type Reiter } from "./Listenkopf";
import { useT } from "./sprache";
import { minutenText } from "./themenstand";

// Ticket 482, entschieden am 24. und 25.12.2026 vom Gründer, Entwurf `work/prototyp-wiederholen-filter-5.html`: die Liste
// unter der grossen Session. Reiter Alles, Sessions und Karten, dazu ein Filter und eine Lernphase für alle drei.

/** Ticket 494: Ab mehr Zeilen lohnen sich Filter, Sortieren und Lernphase, dann erscheint ihr Hinweis. */
const ZEILEN_FUER_FILTERHINWEIS = 5;
type Kartenzeile = Extract<Zeile, { art: "karten" }>;
const istKarten = (z: Zeile): z is Kartenzeile => z.art === "karten";

export const SYMBOL: Record<Zeile["art"], IconName> = { session: SESSION_SYMBOL, nacherzaehlung: SESSION_SYMBOL, karten: "style" };
const TUN: Record<Zeile["art"], { symbol: IconName; name: "start.liste.fortfahren" | "start.nacherzaehlen" | "start.liste.wiederholen" }> = {
  session: { symbol: "play_arrow", name: "start.liste.fortfahren" },
  nacherzaehlung: { symbol: "edit_note", name: "start.nacherzaehlen" },
  karten: { symbol: "cycle", name: "start.liste.wiederholen" },
};

export function Zeit(props: { minuten: number }) {
  const t = useT();
  if (props.minuten <= 0) return null;
  const zeit = minutenText(props.minuten);
  return (
    <span className="karten-zeit" title={t("start.noch_etwa", { zeit })}>
      <Icon name="hourglass_bottom" groesse={16} />
      {zeit}
    </span>
  );
}

export function Schritte(props: { session: { schritte: number; schritteErledigt: number } }) {
  const t = useT();
  const { schritte, schritteErledigt } = props.session;
  if (schritte === 0) return null;
  const name = t("start.schritte", { erledigt: String(schritteErledigt), alle: String(schritte) });
  return (
    <span className="session-karte-schritte" role="img" aria-label={name} title={name}>
      {Array.from({ length: schritte }, (_, i) => (
        <span key={i} className={i < schritteErledigt ? "erledigt" : undefined} />
      ))}
    </span>
  );
}

/** Die kleine Zeile unter dem Namen: "3 Karten, fällig seit gestern", "Atmung, offen seit 2 Tagen". */
function useAngabe(ohneThema: boolean): (z: Zeile, folge: WiederholFolge) => string {
  const t = useT();
  const seit = (was: "faellig" | "zuletzt" | "offen" | "abgeschlossen" | "erstellt", wann: number) => {
    const tage = -tageBis(isoDatum(new Date(wann)), heuteIso());
    return tage <= 0 ? t(`start.liste.${was}_heute`) : tage === 1 ? t(`start.liste.${was}_gestern`) : t(`start.liste.${was}_tage`, { tage: String(tage) });
  };
  /** Die Zeile nennt das Datum, nach dem die Liste geordnet ist. */
  return (z, folge) => {
    if (z.art === "karten") {
      const karten = z.anzahl === 1 ? t("wiederholen.set_eine") : t("wiederholen.set_karten", { anzahl: String(z.anzahl) });
      const wann = folge === "erstellt" ? seit("erstellt", z.erstellt) : folge !== "lange" ? seit("faellig", z.faelligSeit) : z.zuletzt === null ? t("start.liste.zuletzt_nie") : seit("zuletzt", z.zuletzt);
      return `${karten}, ${wann}`;
    }
    const wann = folge === "erstellt" ? seit("erstellt", z.erstellt) : z.art === "session" ? seit("offen", z.faelligSeit) : seit("abgeschlossen", Date.parse(z.session.abgeschlossenAm));
    return ohneThema ? wann : `${z.thema ?? t("wiederholen.session.ohne_thema")}, ${wann}`;
  };
}

/** Der Knopf einer Zeile, Symbol und Wort. */
export function Tun(props: { art: Zeile["art"]; name: string; tun: () => void }) {
  const t = useT();
  const { symbol, name } = TUN[props.art];
  const titel = `${t(name)}: ${props.name}`;
  return (
    <button type="button" className="zeile-tun" title={titel} aria-label={titel} onClick={props.tun}>
      <Icon name={symbol} groesse={19} />
      {t(name)}
    </button>
  );
}

export interface Listenaktionen {
  fortfahren: (id: string) => void;
  nacherzaehlen: (z: Extract<Zeile, { art: "nacherzaehlung" }>) => void;
  /** `stapel` null: alles, was der Filter zeigt. `ungefiltert`: Karten eines Themas, das der Filter ausblendet. */
  wiederholen: (stapel: string[] | null, ungefiltert?: boolean) => void;
}

export function Uebersichtsliste(
  props: {
    daten: UebersichtDaten;
    filter: Filterstand;
    /** Ticket 570: Die Liste gehört zu einem Thema. Sie ist kurz, zeigt alles und hat darum weder Lernphase noch Sortieren und Filtern. */
    imThema?: boolean;
    reiter: Reiter;
    setReiter: (r: Reiter) => void;
    /** Öffnet die grosse Ansicht. null: Sie wäre leer. */
    vergroessern: (() => void) | null;
    /** Ticket 569: das Plus am Reiter. */
    neu: Neu;
  } & Listenaktionen,
) {
  const t = useT();
  const { filter, imThema = false } = props;
  const angabe = useAngabe(imThema);
  const werte: Filterwerte = imThema ? { ...filter.werte, eintraege: null, folge: "faellig" } : filter.werte;
  const [mehr, setMehr] = useState(false);
  const [mitAusgeblendeten, setMitAusgeblendeten] = useState(false);
  /** Die gewählten Themen. null: Es läuft keine Auswahl. */
  const [auswahl, setAuswahl] = useState<string[] | null>(null);

  const { zeilen, ausgeblendet } = uebersichtZeilen(props.daten, werte, Date.now(), imThema);
  const alle = [...zeilen, ...ausgeblendet];
  const { vergroessern } = props;
  if (vergroessern === null) return null;
  const kopf = { anzahl: (r: Reiter) => zeilen.filter(imReiter[r]).length, gross: false, groesseWechseln: vergroessern };
  if (alle.length === 0)
    return (
      // Ticket 506: Nichts ist fällig, die grosse Ansicht hat aber Karten oder Sessions zum Nacherzählen. Dann erscheint ihr Hinweis.
      <div className="uebersichtsliste" data-nur-spaeter={props.daten.nacherzaehlungen.length + props.daten.karten.length > 0 ? "" : undefined}>
        <Listenkopf {...kopf} reiter={null} reiterWaehlen={props.setReiter} titel={t("grosse_liste.titel")} filter={null} />
      </div>
    );
  const beide = alle.some(istKarten) && !alle.every(istKarten);
  const reiter = beide ? props.reiter : "alles";
  const da = zeilen.filter(imReiter[reiter]);
  const weg = ausgeblendet.filter(imReiter[reiter]);
  const sichtbar = mehr || werte.eintraege === null ? da : da.slice(0, werte.eintraege);
  /** Ticket 494: Worauf der Hinweis "Wiederholen" zeigt, die erste fällige Zeile. Ist sie eingeklappt, der Knopf dazu. */
  const faellig = da.find((z) => z.art !== "session");
  const faelligSichtbar = faellig !== undefined && sichtbar.includes(faellig);
  const ueberzaehlig = da.length - (werte.eintraege ?? da.length);

  const karten = da.filter(istKarten);
  const gewaehlt = karten.filter((k) => auswahl?.includes(k.schluessel));
  const kartenname = (k: Kartenzeile) => k.name ?? t("lernziel.ohne_thema");
  const kopfzeile = gewaehlt.length > 0 ? gewaehlt : reiter === "karten" && karten.length > 1 ? karten : null;

  function umschalten(schluessel: string) {
    setAuswahl((a) => (a?.includes(schluessel) ? a.filter((s) => s !== schluessel) : [...(a ?? []), schluessel]));
  }

  /** Vor den Karten eines Themas wählt das Symbol das Thema aus. */
  const symbol = (z: Zeile, waehlbar: boolean) => {
    if (z.art !== "karten" || !waehlbar) return <span className="start-vor"><Icon name={SYMBOL[z.art]} groesse={19} /></span>;
    const an = auswahl?.includes(z.schluessel) ?? false;
    const titel = t(an ? "start.liste.abwaehlen" : "start.liste.auswaehlen");
    return (
      <button type="button" className="start-vor" aria-pressed={an} title={titel} aria-label={`${kartenname(z)}: ${titel}`} onClick={() => { umschalten(z.schluessel); }}>
        <Icon name="style" groesse={19} />
      </button>
    );
  };
  const zeile = (z: Zeile, verborgen: boolean) => {
    const name = z.art === "karten" ? kartenname(z) : z.name;
    const tun = () => {
      if (z.art === "session") props.fortfahren(z.session.id);
      else if (z.art === "nacherzaehlung") props.nacherzaehlen(z);
      else props.wiederholen([z.stapel], verborgen || imThema);
    };
    return (
      <li key={z.schluessel} className={verborgen ? "start-zeile ausgeblendet" : "start-zeile"} data-hinweis={z === faellig ? "wiederholen" : undefined}>
        {symbol(z, !verborgen && !imThema)}
        <span className="start-zeile-name">
          <strong title={name}>{name}</strong>
          <span className="session-karte-thema">{angabe(z, werte.folge)}</span>
        </span>
        {z.art === "session" && <Schritte session={z.session} />}
        <Zeit minuten={z.minuten} />
        {auswahl === null && <Tun art={z.art} name={name} tun={tun} />}
      </li>
    );
  };
  /** Ein Durchgang über mehrere Themen: "Alle" oben im Reiter Karten, während der Auswahl die gewählten. */
  const sammelzeile = (themen: Kartenzeile[]) => {
    const eigene = gewaehlt.length > 0;
    const [erste] = themen;
    const name = !eigene ? t("start.liste.alle_themen") : themen.length === 1 && erste ? kartenname(erste) : t("start.liste.themen", { anzahl: String(themen.length) });
    const passend = themen.reduce((n, k) => n + k.passend, 0);
    const anzahl = werte.zeit === null ? passend : Math.min(passend, KARTEN_NACH_UHR[werte.zeit]);
    return (
      <div className="start-zeile sammelzeile">
        <span className="start-vor"><Icon name="style" groesse={24} /></span>
        <span className="start-zeile-name">
          <strong>{name}</strong>
          {eigene && themen.length > 1 && <span className="session-karte-thema">{themen.map(kartenname).join(", ")}</span>}
        </span>
        <Zeit minuten={anzahl * MINUTEN_JE_KARTE} />
        {(auswahl === null || eigene) && <Tun art="karten" name={name} tun={() => { props.wiederholen(eigene ? themen.map((k) => k.stapel) : null); }} />}
      </div>
    );
  };

  return (
    <div className="uebersichtsliste">
      <Listenkopf
        {...kopf}
        reiter={beide ? reiter : null}
        reiterWaehlen={(r) => {
          props.setReiter(r);
          setAuswahl(null);
          setMehr(false);
          setMitAusgeblendeten(false);
        }}
        titel={t(alle.every(istKarten) ? "wiederholen.art.karten" : "wiederholen.art.sessions")}
        filter={imThema ? null : filter}
        mitHinweis={!imThema && zeilen.length > ZEILEN_FUER_FILTERHINWEIS}
        neu={props.neu}
      />
      {(auswahl !== null || (reiter === "karten" && karten.length > 1)) && (
        <button type="button" className="link liste-mehrere" onClick={() => { setAuswahl(auswahl === null ? [] : null); }}>
          {t(auswahl === null ? "start.liste.mehrere" : "start.liste.fertig")}
        </button>
      )}
      {kopfzeile && sammelzeile(kopfzeile)}
      {da.length === 0 && <p className="leise">{t("start.liste.nichts_passt")}</p>}
      {sichtbar.length > 0 && <ul>{sichtbar.map((z) => zeile(z, false))}</ul>}
      {ueberzaehlig > 0 && (
        <button type="button" className="leiser-link" data-hinweis={faellig && !faelligSichtbar ? "wiederholen" : undefined} aria-expanded={mehr} onClick={() => { setMehr(!mehr); }}>
          {mehr ? t("start.weniger") : t("start.liste.mehr", { anzahl: String(ueberzaehlig) })}
        </button>
      )}
      {mitAusgeblendeten && weg.length > 0 && <ul>{weg.map((z) => zeile(z, true))}</ul>}
      {weg.length > 0 && (
        <button type="button" className="leiser-link" aria-expanded={mitAusgeblendeten} onClick={() => { setMitAusgeblendeten(!mitAusgeblendeten); }}>
          {mitAusgeblendeten ? t("start.weniger") : t("start.liste.ausgeblendet", { anzahl: String(weg.length) })}
        </button>
      )}
    </div>
  );
}
