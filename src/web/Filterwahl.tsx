import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EINTRAEGE, uhrSchema, wiederholFokusSchema, wiederholFolgeSchema, wiederholTiefeSchema, type Filterwerte, type GespeicherteVorlage, type WiederholWahl } from "../shared/schemas";
import { filterLesen, filterSchreiben, KARTEN_NACH_UHR, LERNPHASEN, vorlagenMitStandard, weichtAb, type Filterwahl, type Lernphase } from "../shared/wiederhol-filter";
import { EinstellungenOeffnenKontext } from "./Einstellungen";
import { useEscape } from "./escape";
import { Icon } from "./Icon";
import { useT } from "./sprache";

// Ticket 482, entschieden am 24. und 25.12.2026 vom Gründer: ein Filter für die Übersicht und ihre grosse Ansicht.
// Entwurf `work/prototyp-wiederholen-filter-5.html`. Die Regeln stehen in `wiederhol-filter.ts`.

/** Die Wahl bleibt beim Neuladen, im Browser der Person. */
const SPEICHER = "turned.wiederholen.filter";
/** Der Eintrag von vor Ticket 482. Die nächste Änderung ersetzt ihn. */
const SPEICHER_ALT = "turned.wiederholen.wahl";

/** Ticket 484: die eigenen und geänderten Vorlagen des Kontos. `Start` hält sie, die Einstellungen ändern sie. */
export const VorlagenKontext = createContext<{ gespeichert: GespeicherteVorlage[]; setGespeichert: (neu: GespeicherteVorlage[]) => void }>({
  gespeichert: [],
  setGespeichert: () => undefined,
});

/** Die Werte des Filters als Auswahl von Karten. */
export function kartenwahl({ tiefe, fokus, folge }: Filterwerte): WiederholWahl {
  return { tiefe, fokus, folge, markiert: false };
}

/** Ticket 385: Auch das Glücksrad liest damit die Kartenstapel. */
export function gemerkteKartenwahl(gespeichert: readonly GespeicherteVorlage[]) {
  const { werte } = filterLesen(localStorage.getItem(SPEICHER), localStorage.getItem(SPEICHER_ALT), vorlagenMitStandard(gespeichert));
  return { wahl: kartenwahl(werte), zeit: werte.zeit };
}

interface BenannteLernphase extends Lernphase {
  name: string;
  /** Was sie einstellt, in einer Zeile. */
  hilfe: string;
}

/** Die fünf Werte einer Vorlage in Worten, etwa "Alle Themen", "Standard", "30 Min". */
export function useWertnamen(): (werte: Filterwerte) => Record<keyof Filterwerte, string> {
  const t = useT();
  return ({ fokus, tiefe, zeit, eintraege, folge }) => ({
    fokus: fokus === null ? t("vorlagen.alle_themen") : t(`wiederholen.fokus.${fokus}`),
    tiefe: t(`wiederholen.tiefe.${tiefe ?? "detail"}`),
    zeit: zeit === null ? "" : t("wiederholen.minuten", { minuten: String(zeit) }),
    eintraege: eintraege === null ? t("vorlagen.eintraege_alle") : t("vorlagen.eintraege", { anzahl: String(eintraege) }),
    folge: t(`vorlagen.folge.${folge}`),
  });
}

/** Der Name einer Vorlage. Ohne eigenen Namen folgt er der Sprache. */
export function useVorlagenname(): (vorlage: Pick<GespeicherteVorlage, "id" | "name">) => string {
  const t = useT();
  return ({ id, name }) => {
    const phase = LERNPHASEN.find((l) => l.id === id);
    return name ?? (phase ? t(`lernphase.${phase.id}`) : "");
  };
}

/** Alle Lernphasen mit Namen, in der Reihenfolge der Liste, danach die eigenen Vorlagen (Ticket 484). */
function useLernphasen(): BenannteLernphase[] {
  const t = useT();
  const nameVon = useVorlagenname();
  const wertnamen = useWertnamen();
  const { gespeichert } = useContext(VorlagenKontext);
  return vorlagenMitStandard(gespeichert).map((v) => {
    const standard = LERNPHASEN.find((l) => l.id === v.id);
    // Die Erklärung von Turned nennt Werte und stimmt darum nur, solange die Person keinen geändert hat.
    const hilfe = standard && !weichtAb(v.werte, standard.werte) ? t(`lernphase.${standard.id}_hilfe`) : Object.values(wertnamen(v.werte)).join(", ");
    return { id: v.id, werte: v.werte, name: nameVon(v), hilfe };
  });
}

export type Filterstand = ReturnType<typeof useFilterwahl>;

/** Die gewählte Lernphase und die Werte, die sie gesetzt oder die Person danach geändert hat. */
export function useFilterwahl() {
  const t = useT();
  const phasen = useLernphasen();
  const [eintrag, setEintrag] = useState(() => ({ neu: localStorage.getItem(SPEICHER), alt: localStorage.getItem(SPEICHER_ALT) }));
  // Bei jedem Zeichnen gelesen: Eine in den Einstellungen geänderte oder gelöschte Vorlage gilt hier sofort (Ticket 484).
  const wahl = filterLesen(eintrag.neu, eintrag.alt, phasen);
  function merken(neu: Filterwahl) {
    const text = filterSchreiben(neu, phasen);
    setEintrag({ neu: text, alt: null });
    localStorage.setItem(SPEICHER, text);
    localStorage.removeItem(SPEICHER_ALT);
  }
  const phase = phasen.find((p) => p.id === wahl.vorlage);
  const geaendert = phase !== undefined && weichtAb(wahl.werte, phase.werte);
  const name = phase?.name ?? "";
  return {
    werte: wahl.werte,
    phasen,
    phase,
    geaendert,
    /** "Aktiv" oder "Aktiv, angepasst". */
    name: geaendert ? t("lernphase.angepasst", { name }) : name,
    aendern: (teil: Partial<Filterwerte>) => {
      merken({ ...wahl, werte: { ...wahl.werte, ...teil } });
    },
    phaseWaehlen: (p: Lernphase) => {
      merken({ vorlage: p.id, werte: p.werte });
    },
  };
}

/** Eine Gruppe des Filters: Name links, daneben die Werte als Chips. */
function Gruppe(props: { name: string; className?: string; symbol?: ReactNode; info?: ReactNode; children: ReactNode }) {
  return (
    <div className={props.className ?? "wieder-gruppe"} role="group" aria-label={props.name}>
      <span className="wieder-gruppe-name">
        {props.symbol}
        {props.name}
        {props.info}
      </span>
      <div className="wieder-chips">{props.children}</div>
    </div>
  );
}

function Chip(props: { an: boolean; name: string; hilfe?: string; waehlen: () => void }) {
  return (
    <button type="button" className={props.an ? "chip an" : "chip"} aria-pressed={props.an} title={props.hilfe} onClick={props.waehlen}>
      {props.name}
    </button>
  );
}

interface GruppeProps {
  stand: Pick<Filterstand, "werte" | "aendern">;
}

// Ein Klick auf den gewählten Wert von Fokus, Detailtiefe oder Zeit schaltet ihn ab, dann schränkt die Gruppe nicht ein.

/** `mitAllen`: "Alle Themen" steht als eigener Wert da, in einer Vorlage (Ticket 484). */
export function FokusGruppe({ stand, mitAllen = false }: GruppeProps & { mitAllen?: boolean }) {
  const t = useT();
  const { werte, aendern } = stand;
  return (
    <Gruppe name={t("wiederholen.fokus")}>
      {mitAllen && <Chip an={werte.fokus === null} name={t("vorlagen.alle_themen")} waehlen={() => { aendern({ fokus: null }); }} />}
      {wiederholFokusSchema.options.map((fokus) => (
        <Chip
          key={fokus}
          an={fokus === werte.fokus}
          name={t(`wiederholen.fokus.${fokus}`)}
          hilfe={t(`wiederholen.fokus.${fokus}_hilfe`)}
          waehlen={() => { aendern({ fokus: fokus === werte.fokus && !mitAllen ? null : fokus }); }}
        />
      ))}
    </Gruppe>
  );
}

export function TiefeGruppe({ stand }: GruppeProps) {
  const t = useT();
  const { werte, aendern } = stand;
  return (
    <Gruppe name={t("wiederholen.tiefe")}>
      {wiederholTiefeSchema.options.map((tiefe) => (
        <Chip
          key={tiefe}
          an={tiefe === werte.tiefe}
          name={t(`wiederholen.tiefe.${tiefe}`)}
          hilfe={t(`wiederholen.tiefe.${tiefe}_hilfe`)}
          waehlen={() => { aendern({ tiefe: tiefe === werte.tiefe ? null : tiefe }); }}
        />
      ))}
    </Gruppe>
  );
}

export function ZeitGruppe({ stand }: GruppeProps) {
  const t = useT();
  const { werte, aendern } = stand;
  return (
    <Gruppe name={t("wiederholen.uhr")} symbol={<Icon name="hourglass_bottom" groesse={16} />}>
      {uhrSchema.options.map(({ value: zeit }) => (
        <Chip
          key={zeit}
          an={zeit === werte.zeit}
          name={t("wiederholen.minuten", { minuten: String(zeit) })}
          hilfe={t("wiederholen.uhr_titel", { minuten: String(zeit), karten: String(KARTEN_NACH_UHR[zeit]) })}
          waehlen={() => { aendern({ zeit: zeit === werte.zeit ? null : zeit }); }}
        />
      ))}
    </Gruppe>
  );
}

export function EintraegeGruppe({ stand }: GruppeProps) {
  const t = useT();
  const { werte, aendern } = stand;
  return (
    <Gruppe name={t("start.liste.eintraege")}>
      {[...EINTRAEGE, null].map((eintraege) => (
        <Chip
          key={eintraege}
          an={eintraege === werte.eintraege}
          name={eintraege === null ? t("start.liste.eintraege_alle") : String(eintraege)}
          hilfe={eintraege === null ? t("start.liste.eintraege_alle_hilfe") : t("start.liste.eintraege_hilfe", { anzahl: String(eintraege) })}
          waehlen={() => { aendern({ eintraege }); }}
        />
      ))}
    </Gruppe>
  );
}

const TIPP_RAND = 12;

/** Stellt die Erklärung unter das "i", ohne Platz darunter darüber, immer ganz ins Fenster. */
function tippStellen(knopf: HTMLElement, tipp: HTMLElement) {
  const k = knopf.getBoundingClientRect();
  const { width, height } = tipp.getBoundingClientRect();
  const unten = window.innerHeight - TIPP_RAND - height;
  // Der Abstand aus dem Stil schiebt den Tipp nach unten. Über dem Knopf zählt er doppelt, sonst verdeckt der Tipp den Knopf.
  const darueber = k.top - height - 2 * parseFloat(getComputedStyle(tipp).marginTop);
  const oben = k.bottom <= unten ? k.bottom : darueber >= TIPP_RAND ? darueber : Math.max(TIPP_RAND, unten);
  tipp.style.top = `${String(oben)}px`;
  tipp.style.left = `${String(Math.max(TIPP_RAND, Math.min(k.left, document.documentElement.clientWidth - TIPP_RAND - width)))}px`;
}

/**
 * Ein Knopf, der beim Überfahren, bei Tastaturfokus und beim Antippen etwas erklärt. Die Erklärung hängt am Fenster,
 * sonst schneiden der Kasten der Übersicht und die Einstellungen sie ab.
 */
export function MitTipp(props: { huelle?: string; knopf?: string; name?: string; dunkel?: boolean; erklaerung: ReactNode; children: ReactNode }) {
  const id = useId();
  const [offen, setOffen] = useState(false);
  const knopf = useRef<HTMLButtonElement>(null);
  const tipp = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!offen) return;
    const stellen = () => { if (knopf.current && tipp.current) tippStellen(knopf.current, tipp.current); };
    stellen();
    window.addEventListener("resize", stellen);
    window.addEventListener("scroll", stellen, true);
    return () => {
      window.removeEventListener("resize", stellen);
      window.removeEventListener("scroll", stellen, true);
    };
  }, [offen]);
  const zu = () => { setOffen(false); };
  const auf = () => { setOffen(true); };
  useEscape(offen, zu);
  return (
    <span className={props.huelle} onMouseEnter={auf} onMouseLeave={zu}>
      <button ref={knopf} type="button" className={props.knopf} aria-label={props.name} aria-describedby={offen ? id : undefined} onFocus={auf} onBlur={zu} onClick={auf}>
        {props.children}
      </button>
      {offen && createPortal(
        <span ref={tipp} id={id} role="tooltip" className={props.dunkel ? "folge-tipp dunkel" : "folge-tipp"}>
          {props.erklaerung}
        </span>,
        document.body,
      )}
    </span>
  );
}

/** Ticket 491, vom Gründer gewünscht: das "i" an der Reihenfolge erklärt, worin sich die Werte unterscheiden. */
function FolgeInfo() {
  const t = useT();
  return (
    <MitTipp
      huelle="folge-info"
      name={t("wiederholen.folge.info")}
      erklaerung={
        <>
          {wiederholFolgeSchema.options.map((folge) => (
            <span key={folge}>
              <strong>{t(`wiederholen.folge.${folge}`)}</strong>
              {" "}
              {t(`wiederholen.folge.${folge}_hilfe`)}
            </span>
          ))}
          <span className="folge-tipp-schluss">{t("wiederholen.folge.info_durchgang")}</span>
        </>
      }
    >
      <Icon name="info" groesse={15} />
    </MitTipp>
  );
}

/** Ticket 498: "Markiert" in der grossen Ansicht. Es gilt nur für Karten und setzt die übrigen Gruppen ausser Kraft. */
export function MarkiertGruppe(props: { an: boolean; umschalten: () => void }) {
  const t = useT();
  return (
    <Gruppe name={t("grosse_liste.nur")} className="wieder-gruppe gilt">
      <Chip an={props.an} name={t("wiederholen.markiert")} hilfe={t("wiederholen.markiert_hilfe")} waehlen={props.umschalten} />
    </Gruppe>
  );
}

export function FolgeGruppe({ stand }: GruppeProps) {
  const t = useT();
  const { werte, aendern } = stand;
  return (
    <Gruppe name={t("wiederholen.folge")} className="wieder-gruppe gilt" info={<FolgeInfo />}>
      {wiederholFolgeSchema.options.map((folge) => (
        <Chip
          key={folge}
          an={folge === werte.folge}
          name={t(`wiederholen.folge.${folge}`)}
          hilfe={t(`wiederholen.folge.${folge}_hilfe`)}
          waehlen={() => { aendern({ folge }); }}
        />
      ))}
    </Gruppe>
  );
}

/** Mit diesem Ziel öffnen die Einstellungen bei der aufgeklappten Liste der Vorlagen. */
export const VORLAGEN_ANKER = "einstellungen-vorlagen";

/** Die Lernphasen untereinander mit ihrer Erklärung, in der Übersicht. */
export function Lernphasenliste(props: { stand: Filterstand; gewaehlt: () => void }) {
  const t = useT();
  const einstellungenOeffnen = useContext(EinstellungenOeffnenKontext);
  return (
    <div className="lernphasen" role="group" aria-label={t("lernphase")}>
      {props.stand.phasen.map((p) => {
        const an = p.id === props.stand.phase?.id;
        return (
          <button
            key={p.id}
            type="button"
            className={an ? "an" : undefined}
            aria-pressed={an}
            onClick={() => {
              props.stand.phaseWaehlen(p);
              props.gewaehlt();
            }}
          >
            <strong>{p.name}</strong>
            <span>{p.hilfe}</span>
          </button>
        );
      })}
      {einstellungenOeffnen && (
        <div className="lernphasen-bearbeiten">
          <button type="button" className="link" onClick={() => { einstellungenOeffnen({ bereich: "lernen", anker: VORLAGEN_ANKER }); }}>
            {t("vorlagen.bearbeiten")}
          </button>
        </div>
      )}
    </div>
  );
}

/** Setzt nach einer Änderung alle Werte auf die der Lernphase. */
export function ZurueckZurLernphase({ stand }: { stand: Filterstand }) {
  const t = useT();
  const { phase, geaendert } = stand;
  if (!phase || !geaendert) return null;
  return (
    <button type="button" className="leiser-link unterstrichen" onClick={() => { stand.phaseWaehlen(phase); }}>
      {t("lernphase.zurueck", { name: phase.name })}
    </button>
  );
}
