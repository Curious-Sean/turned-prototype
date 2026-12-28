import { Fragment, useState } from "react";
import { useEscape } from "./escape";
import type { Zeile } from "../shared/wiederhol-filter";
import { EintraegeGruppe, FokusGruppe, FolgeGruppe, Lernphasenliste, MarkiertGruppe, TiefeGruppe, ZeitGruppe, ZurueckZurLernphase, type Filterstand } from "./Filterwahl";
import { Icon, type IconName } from "./Icon";
import { useT } from "./sprache";

// Der Kopf der Liste, auf der Übersicht und in der grossen Ansicht gleich (Ticket 498): Reiter, Lernphase, Sortieren,
// Filtern und ganz rechts das Symbol, das zwischen klein und gross wechselt.

export type Reiter = "alles" | "sessions" | "karten";
export const imReiter: Record<Reiter, (z: { art: Zeile["art"] }) => boolean> = {
  alles: () => true,
  sessions: (z) => z.art !== "karten",
  karten: (z) => z.art === "karten",
};

export function Listenkopf(props: {
  /** Der gewählte Reiter. null: Es gibt nur Karten oder nur Sessions, dann steht statt der Reiter `titel`. */
  reiter: Reiter | null;
  reiterWaehlen: (r: Reiter) => void;
  /** So viele Zeilen hat ein Reiter. */
  anzahl: (r: Reiter) => number;
  titel: string;
  /** null: ohne Lernphase, Sortieren und Filtern, weil nichts offen ist. */
  filter: Filterstand | null;
  /** Ob die grosse Ansicht offen ist. */
  gross: boolean;
  groesseWechseln: () => void;
  /** Nur in der grossen Ansicht. */
  markiert?: { an: boolean; umschalten: () => void };
  /** Ticket 494: Hier erscheint der Hinweis zum Filter. */
  mitHinweis?: boolean;
  /** Ticket 569: das Plus am gewählten Reiter. Ohne fehlt es, etwa wenn nichts offen ist. */
  neu?: Neu;
}) {
  const t = useT();
  const { filter, markiert } = props;
  const [auf, setAuf] = useState<"phase" | "folge" | "filter" | null>(null);
  function aufklappen(was: NonNullable<typeof auf>) {
    setAuf(auf === was ? null : was);
  }

  const phase = (className: string) => filter && (
    <button type="button" className={`lernphase-knopf ${className}`} aria-expanded={auf === "phase"} title={t("lernphase.titel")} onClick={() => { aufklappen("phase"); }}>
      <span>{filter.name}</span>
      <Icon name="expand_more" groesse={16} />
    </button>
  );
  const symbolknopf = (was: "folge" | "filter", symbol: IconName, name: string, punkt = false) => (
    <button type="button" className="liste-symbol" aria-expanded={auf === was} title={name} aria-label={name} onClick={() => { aufklappen(was); }}>
      <Icon name={symbol} groesse={21} />
      {punkt && <span className="liste-punkt" />}
    </button>
  );
  const gefiltert = (filter?.geaendert ?? false) || (markiert?.an ?? false);
  const groesse = t(props.gross ? "leiste.suche.klein" : "leiste.suche.gross");
  const knoepfe = (
    <div className="liste-knoepfe" data-hinweis={props.mitHinweis ? "filter" : undefined}>
      {phase("breit")}
      {filter && symbolknopf("folge", "swap_vert", t("start.liste.sortieren"))}
      {filter && symbolknopf("filter", "filter_list", t(gefiltert ? "start.liste.filtern_geaendert" : "start.liste.filtern"), gefiltert)}
      <button type="button" className="liste-symbol" data-tour="gross" title={groesse} aria-label={groesse} onClick={props.groesseWechseln}>
        <Icon name={props.gross ? "close_fullscreen" : "open_in_full"} groesse={19} />
      </button>
    </div>
  );

  return (
    <>
      {props.reiter ? (
        <div className="liste-reiter">
          <div role="group" aria-label={t("start.liste.reiter")}>
            {(["alles", "sessions", "karten"] as const).map((r) => (
              <Fragment key={r}>
                <button type="button" className={r === props.reiter ? "an" : undefined} aria-pressed={r === props.reiter} onClick={() => { props.reiterWaehlen(r); }}>
                  {r === "alles" ? t("start.liste.alles") : t(`wiederholen.art.${r}`)}
                  <small>{props.anzahl(r)}</small>
                </button>
                {props.neu && r === props.reiter && <ReiterPlus neu={props.neu} reiter={r} />}
              </Fragment>
            ))}
          </div>
          {knoepfe}
        </div>
      ) : (
        <div className="liste-kopf">
          <h3>{props.titel}</h3>
          {props.neu && <ReiterPlus neu={props.neu} reiter="alles" />}
          {knoepfe}
        </div>
      )}
      {phase("schmal")}
      {filter && auf && (
        <div className={markiert?.an ? "liste-einstellen nur-markiert" : "liste-einstellen"}>
          {auf === "phase" && <Lernphasenliste stand={filter} gewaehlt={() => { setAuf(null); }} />}
          {auf === "folge" && <FolgeGruppe stand={filter} />}
          {auf === "filter" && (
            <>
              <h4>{t("start.liste.inhalt")}</h4>
              <FokusGruppe stand={filter} />
              <TiefeGruppe stand={filter} />
              {markiert && <MarkiertGruppe {...markiert} />}
              <h4>{t("start.liste.umfang")}</h4>
              <ZeitGruppe stand={filter} />
              {!props.gross && <EintraegeGruppe stand={filter} />}
            </>
          )}
          {auf !== "phase" && <ZurueckZurLernphase stand={filter} />}
        </div>
      )}
    </>
  );
}

/** Ticket 569: Was das Plus am Reiter öffnet. */
export interface Neu {
  session: () => void;
  karten: () => void;
}

/**
 * Ticket 569, entschieden am 27.12.2026 vom Gründer: ein kleines Plus nur am gewählten Reiter. Am Reiter Sessions öffnet
 * es "Neue Session", am Reiter Karten "Karten erstellen". Am Reiter Alles und neben einem Titel statt der Reiter öffnet es
 * ein Menü mit beidem (Vorschlag von Claude).
 */
function ReiterPlus(props: { neu: Neu; reiter: Reiter }) {
  const t = useT();
  const [menue, setMenue] = useState<{ links: number; oben: number } | null>(null);
  useEscape(menue !== null, () => {
    setMenue(null);
  });
  const einzeln = props.reiter === "sessions" ? props.neu.session : props.reiter === "karten" ? props.neu.karten : null;
  const name = t(props.reiter === "sessions" ? "kopf.neu.session" : props.reiter === "karten" ? "karten.erstellen" : "start.liste.neu");
  const eintrag = (text: string, tun: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setMenue(null);
        tun();
      }}
    >
      {text}
    </button>
  );
  return (
    <>
      <button
        type="button"
        className="reiter-plus"
        title={name}
        aria-label={name}
        aria-haspopup={einzeln ? undefined : "menu"}
        aria-expanded={einzeln ? undefined : menue !== null}
        onClick={(e) => {
          if (einzeln) {
            einzeln();
            return;
          }
          // Unter dem Plus, im Fenster, wie das Menü "Erstellen" der Übersicht.
          const r = e.currentTarget.getBoundingClientRect();
          setMenue(menue ? null : { links: Math.max(8, Math.min(window.innerWidth - 210, r.left)), oben: r.bottom + 4 });
        }}
      >
        <Icon name="add" groesse={18} />
      </button>
      {menue && (
        <>
          <div className="menue-hintergrund" onClick={() => { setMenue(null); }} />
          <div className="menue" role="menu" aria-label={name} style={{ left: menue.links, top: menue.oben }}>
            {eintrag(t("kopf.neu.session"), props.neu.session)}
            {eintrag(t("karten.erstellen"), props.neu.karten)}
          </div>
        </>
      )}
    </>
  );
}
