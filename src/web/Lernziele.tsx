import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Lernziel, LernzielAendern, Lernzielplan, Prioritaet, Themenplan, VerlinktVonNachZiel } from "../shared/schemas";
import {
  lernzieleLaden,
  lernzielAendern,
  lernzielplanLaden,
  lernzielplanSpeichern,
  lernzielplanZuruecksetzen,
  verlinktVonLernzielen,
} from "./api";
import { VerlinktVonAbschnitt } from "./Verlinkt";
import { KASTEN, lernzielPlan, pfeilUmschalten, planStand, schrittSetzen, type PlanKasten } from "./lernzielplan";
import { Info } from "./Rahmenfelder";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";

/** Ein Klick in der Spalte "Wichtig" schaltet zur nächsten Stufe, wie im Mockup: niedrig, normal, hoch, niedrig. */
const NAECHSTE: Record<Prioritaet, Prioritaet> = { niedrig: "normal", normal: "hoch", hoch: "niedrig" };

/**
 * Abschnitt "Lernziele" der Themenseite wie im Mockup (Ticket 35): pro Lernziel Kurznummer, Wortlaut mit "Daran
 * erkennst du es", Stand, Priorität in der Spalte "Wichtig" und der Haken "Kann ich". Der Knopf "Plan" klappt den
 * Plan der Lernziele mit ihren Grundlagen auf. Ticket 85: Der Schalter "Aufgabe" fehlt im Mockup und ist eine Ausnahme
 * davon (00-ueberblick.md, Änderungen am 11.12.2026). Er steht wie "Kann ich" als Häkchen in einer eigenen Spalte. Ticket 224:
 * Der Stift neben dem Wortlaut ändert Wortlaut und "Daran erkennst du es". `geaendert` meldet die Lernziele nach jedem Laden und jeder Änderung,
 * die Themenseite rechnet daraus die Minuten bis alles sitzt.
 */
export function Lernziele(props: {
  themaId: string;
  geaendert?: (ziele: Lernziel[]) => void;
  melden?: (text: string, stoerung?: boolean) => void;
  /** Ticket 101: Ein Link zeigt auf dieses Lernziel. Die Liste scrollt dorthin und hebt die Zeile hervor. */
  gezeigt?: string;
}) {
  const t = useT();
  const [ziele, setZiele] = useState<Lernziel[] | null>(null);
  // Ticket 101: "Verlinkt von" je Lernziel, unter seinem Wortlaut.
  const [verlinkt, setVerlinkt] = useState<VerlinktVonNachZiel>({});
  const gezeigtRef = useRef<HTMLLIElement>(null);
  const [fehler, setFehler] = useState(false);
  const [planOffen, setPlanOffen] = useState(false);
  // Ticket 224: das Lernziel, dessen Wortlaut die Person gerade ändert.
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);
  const { geaendert } = props;

  useEffect(() => {
    let aktuell = true;
    void lernzieleLaden(props.themaId).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setZiele(ergebnis.wert);
      else setFehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId]);

  useEffect(() => {
    let aktuell = true;
    void verlinktVonLernzielen(props.themaId).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setVerlinkt(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId]);

  useEffect(() => {
    if (ziele) geaendert?.(ziele);
  }, [ziele, geaendert]);

  const geladen = ziele !== null;
  useEffect(() => {
    if (geladen) gezeigtRef.current?.scrollIntoView({ block: "center" });
  }, [geladen]);

  async function aendern(id: string, aenderung: LernzielAendern): Promise<boolean> {
    const ergebnis = await lernzielAendern(id, aenderung);
    if (!ergebnis.ok) {
      props.melden?.(t("fehler.allgemein"));
      return false;
    }
    setZiele((alt) => alt?.map((l) => (l.id === id ? ergebnis.wert : l)) ?? null);
    return true;
  }

  return (
    <section className="flaeche" aria-labelledby="lernziele-titel">
      <div className="flaeche-titel">
        <h2 id="lernziele-titel" className="wachsen">
          {t("lernziele.titel")}
        </h2>
        {ziele && ziele.length > 0 && (
          <button
            type="button"
            className={`plan-knopf${planOffen ? " an" : ""}`}
            title={t("lernziele.plan_titel")}
            aria-expanded={planOffen}
            onClick={() => {
              setPlanOffen(!planOffen);
            }}
          >
            {t("lernziele.plan")}
            <Icon name={planOffen ? "expand_less" : "expand_more"} groesse={17} />
          </button>
        )}
      </div>
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} />}
      {ziele?.length === 0 && <p className="klein leise">{t("lernziele.keine")}</p>}
      {ziele && ziele.length > 0 && planOffen && <Plan themaId={props.themaId} ziele={ziele} melden={props.melden} />}
      {ziele && ziele.length > 0 && (
        <div className="lernziel-tabelle">
          <div className="lernziel-reihe lernziel-spalten" aria-hidden="true">
            <span />
            <span>{t("lernziele.spalte.lernziel")}</span>
            <span>{t("lernziele.spalte.stand")}</span>
            <span className="hilfe" title={t("lernziele.wichtig_hilfe")}>
              {t("lernziele.wichtig")}
            </span>
            <span title={t("lernziele.kann_ich_hilfe")}>{t("lernziele.kann_ich")}</span>
            <span title={t("lernziele.aufgabe_hilfe")}>{t("lernziele.aufgabe")}</span>
          </div>
          <ol className="lernziel-liste">
            {ziele.map((l) => (
              <li
                key={l.id}
                className={l.id === props.gezeigt ? "lernziel-reihe gezeigt" : "lernziel-reihe"}
                {...(l.id === props.gezeigt ? { ref: gezeigtRef } : {})}
              >
                <span className="lernziel-nr">{l.kurznummer}</span>
                {bearbeitet === l.id ? (
                  <WortlautBearbeiten
                    lernziel={l}
                    speichern={(a) => aendern(l.id, a)}
                    fertig={() => {
                      setBearbeitet(null);
                    }}
                  />
                ) : (
                  <div className="lernziel-inhalt">
                    <span>
                      {l.wortlaut}
                      <span className="lernziel-marke">{t(`lernziele.denkstufe.${l.denkstufe}`)}</span>
                      <button
                        type="button"
                        className="lernziel-bearbeiten"
                        title={t("lernziele.bearbeiten")}
                        aria-label={t("lernziele.bearbeiten")}
                        onClick={() => {
                          setBearbeitet(l.id);
                        }}
                      >
                        <Icon name="edit" groesse={14} />
                      </button>
                    </span>
                    <span className="lernziel-erkennbar">
                      {t("lernziele.erkennbar", {
                        text: l.erkennbarAn === "" ? t("lernziele.erkennbar_offen") : l.erkennbarAn,
                      })}
                    </span>
                    <VerlinktVonAbschnitt liste={verlinkt[l.id]} />
                  </div>
                )}
                <span className={`stand stand-${l.stand}`}>{t(`stand.${l.stand}`)}</span>
                <button
                  type="button"
                  className={`prioritaet prioritaet-${l.prioritaet}`}
                  title={t("lernziele.wichtig_knopf", { stufe: t(`prioritaet.${l.prioritaet}`) })}
                  aria-label={`${t("lernziele.wichtig")}: ${t(`prioritaet.${l.prioritaet}`)}`}
                  onClick={() => void aendern(l.id, { prioritaet: NAECHSTE[l.prioritaet] })}
                >
                  {t(`prioritaet.${l.prioritaet}`)}
                </button>
                <input
                  type="checkbox"
                  className="kann-ich"
                  title={t("lernziele.kann_ich_hilfe")}
                  aria-label={t("lernziele.kann_ich")}
                  checked={l.stand === "selbst"}
                  onChange={(e) => void aendern(l.id, { selbst: e.target.checked })}
                />
                <input
                  type="checkbox"
                  className="kann-ich"
                  title={t("lernziele.aufgabe_hilfe")}
                  aria-label={t("lernziele.aufgabe")}
                  checked={l.aufgabe}
                  onChange={(e) => void aendern(l.id, { aufgabe: e.target.checked })}
                />
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

/**
 * Ticket 224: Wortlaut und "Daran erkennst du es" an Ort und Stelle ändern, mit "Abbrechen" und "Speichern" wie bei einer
 * Karteikarte. Ausnahme vom Mockup, entschieden am 16.12.2026 vom Nutzer. Stand, Versuche, Karten und Plan hängen an
 * der ID des Lernziels und bleiben.
 */
function WortlautBearbeiten(props: {
  lernziel: Lernziel;
  speichern: (a: LernzielAendern) => Promise<boolean>;
  fertig: () => void;
}) {
  const t = useT();
  const [wortlaut, setWortlaut] = useState(props.lernziel.wortlaut);
  const [erkennbarAn, setErkennbarAn] = useState(props.lernziel.erkennbarAn);
  return (
    <div className="lernziel-inhalt">
      <label className="feld">
        {t("lernziele.spalte.lernziel")}
        <textarea
          value={wortlaut}
          rows={2}
          maxLength={300}
          onChange={(e) => {
            setWortlaut(e.target.value);
          }}
        />
      </label>
      <label className="feld">
        {t("lernziele.erkennbar_feld")}
        <textarea
          value={erkennbarAn}
          rows={2}
          maxLength={500}
          onChange={(e) => {
            setErkennbarAn(e.target.value);
          }}
        />
      </label>
      <div className="dialog-fuss rechts">
        <button type="button" className="neben klein-knopf" onClick={props.fertig}>
          {t("karten.abbrechen")}
        </button>
        <button
          type="button"
          className="haupt klein-knopf"
          disabled={wortlaut.trim() === ""}
          onClick={() => {
            void props.speichern({ wortlaut, erkennbarAn }).then((ok) => {
              if (ok) props.fertig();
            });
          }}
        >
          {t("karten.speichern")}
        </button>
      </div>
    </div>
  );
}

/** Ein Ziehen von einem Kasten aus: Lage des Zeigers in der Fläche und das Lernziel darunter. */
interface Ziehen {
  von: string;
  x: number;
  y: number;
  ueber: string | null;
}

/**
 * Plan der Lernziele wie im Mockup: Kästen mit Schritt, Name und Stand, Pfeile von der Grundlage zum Lernziel, das
 * darauf aufbaut. Ticket 168: Die Person bearbeitet ihn. Einen Kasten auf einen anderen ziehen setzt einen Pfeil, einen
 * Pfeil antippen entfernt ihn, die Zahl ändert den Schritt. Ohne Schritt liegt ein Lernziel in der Zwischenablage. Ein
 * Pfeil zu einem früheren Schritt ist rot gestrichelt. Ticket 218: Es ist der gemeinsame Plan von Person und Turny, Turny
 * plant neue Sessions danach. "Vorschlag von Turny" setzt auf Turnys letzten eigenen Vorschlag zurück.
 */
function Plan(props: { themaId: string; ziele: Lernziel[]; melden?: ((text: string, stoerung?: boolean) => void) | undefined }) {
  const t = useT();
  const { themaId, ziele, melden } = props;
  // `undefined` bis geladen, `null` wenn das Laden scheiterte: Dann zeigt die Seite den Plan aus den Grundlagen.
  const [geladen, setGeladen] = useState<Themenplan | null | undefined>(undefined);
  const [ziehen, setZiehen] = useState<Ziehen | null>(null);
  const flaeche = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let aktuell = true;
    void lernzielplanLaden(themaId).then((ergebnis) => {
      if (aktuell) setGeladen(ergebnis.ok ? ergebnis.wert : null);
    });
    return () => {
      aktuell = false;
    };
    // Neue Lernziele bringen neue Kästen und Pfeile mit, darum lädt der Plan mit der Liste neu.
  }, [themaId, ziele.length]);

  if (geladen === undefined) return null;
  const plan = lernzielPlan(ziele, geladen, geladen ? !geladen.wieVorschlag : false);
  const stand = planStand(ziele, geladen);

  async function speichern(neu: Lernzielplan) {
    const vorher = geladen ?? null;
    // Bis der Server antwortet, zeigt der Knopf "Vorschlag von Turny" den Stand von vorher.
    setGeladen({ ...neu, wieVorschlag: vorher?.wieVorschlag ?? true });
    const ergebnis = await lernzielplanSpeichern(themaId, neu);
    if (ergebnis.ok) setGeladen(ergebnis.wert);
    else {
      setGeladen(vorher);
      melden?.(t("fehler.allgemein"));
    }
  }

  async function zuruecksetzen() {
    setZiehen(null);
    const ergebnis = await lernzielplanZuruecksetzen(themaId);
    if (ergebnis.ok) setGeladen(ergebnis.wert);
    else melden?.(t("fehler.allgemein"));
  }

  /** Wie im Mockup: Der Pfeil folgt dem Zeiger, losgelassen auf einem anderen Kasten setzt oder entfernt er den Pfeil. */
  function ziehenBeginnen(von: string) {
    return (e: ReactPointerEvent) => {
      e.preventDefault();
      const lage = (ev: { clientX: number; clientY: number }): Ziehen => {
        const r = flaeche.current?.getBoundingClientRect();
        const kasten = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-lz]")?.getAttribute("data-lz");
        return { von, x: ev.clientX - (r?.left ?? 0), y: ev.clientY - (r?.top ?? 0), ueber: kasten && kasten !== von ? kasten : null };
      };
      setZiehen(lage(e));
      const bewegen = (ev: PointerEvent) => {
        setZiehen(lage(ev));
      };
      const loslassen = (ev: PointerEvent) => {
        window.removeEventListener("pointermove", bewegen);
        window.removeEventListener("pointerup", loslassen);
        window.removeEventListener("pointercancel", loslassen);
        const ende = lage(ev);
        setZiehen(null);
        if (ende.ueber) void speichern(pfeilUmschalten(stand, von, ende.ueber));
      };
      window.addEventListener("pointermove", bewegen);
      window.addEventListener("pointerup", loslassen);
      window.addEventListener("pointercancel", loslassen);
    };
  }

  const lage = new Map(plan.kaesten.map((k) => [k.id, k]));
  const kurz = new Map(ziele.map((z) => [z.id, z.kurznummer]));
  const { breite: B, hoehe: H, spalte: GX } = KASTEN;
  const ROT = "#D9480F";

  function schritt(k: PlanKasten, titel: string) {
    return (
      <span className="lernziel-schritt" title={titel} onPointerDown={(e) => {
          e.stopPropagation();
        }}>
        {k.nr === null ? "–" : String(k.nr)}
        <select
          aria-label={titel}
          value={k.nr === null ? "" : String(k.nr)}
          onChange={(e) => void speichern(schrittSetzen(stand, k.id, e.target.value === "" ? null : Number(e.target.value)))}
        >
          <option value="">{t("lernziele.plan_in_ablage")}</option>
          {ziele.map((_, stelle) => {
            const nr = stelle + 1;
            const belegt = ziele.find((z) => z.id !== k.id && stand.schritte[z.id] === nr);
            return (
              <option key={nr} value={String(nr)}>
                {belegt ? t("lernziele.plan_belegt", { nr: String(nr), kurz: belegt.kurznummer }) : String(nr)}
              </option>
            );
          })}
        </select>
      </span>
    );
  }

  function name(k: PlanKasten, titel: string) {
    return (
      <span className="lernziel-kasten-name">
        {schritt(k, titel)}
        <span aria-hidden="true">·</span>
        <span>{k.name}</span>
      </span>
    );
  }

  const vonKasten = ziehen ? lage.get(ziehen.von) : undefined;
  return (
    <div className="lernziel-plan">
      <div className="lernziel-plan-kopf">
        <span>
          {ziehen ? t("lernziele.plan_loslassen", { kurz: kurz.get(ziehen.von) ?? "" }) : t("lernziele.plan_hinweis")}{" "}
          <Info text={t("lernziele.plan_titel")} />
        </span>
        {plan.bearbeitet && (
          <button type="button" onClick={() => void zuruecksetzen()}>
            {t("lernziele.plan_zuruecksetzen")}
          </button>
        )}
      </div>
      <div className="lernziel-plan-rollen">
        <div
          ref={flaeche}
          className="lernziel-plan-flaeche"
          role="group"
          aria-label={t("lernziele.plan")}
          style={{ width: plan.breite, height: plan.hoehe }}
        >
          <svg width={plan.breite} height={plan.hoehe}>
            <defs>
              <marker id="lernziel-pfeil" viewBox="0 0 10 10" refX={9} refY={5} markerWidth={7} markerHeight={7} orient="auto">
                <path d="M0 0 L10 5 L0 10 z" fill="#8A8475" />
              </marker>
              <marker id="lernziel-pfeil-zurueck" viewBox="0 0 10 10" refX={9} refY={5} markerWidth={7} markerHeight={7} orient="auto">
                <path d="M0 0 L10 5 L0 10 z" fill={ROT} />
              </marker>
              <marker id="lernziel-pfeil-ziehen" viewBox="0 0 10 10" refX={8} refY={5} markerWidth={6} markerHeight={6} orient="auto">
                <path d="M0 0 L10 5 L0 10 z" fill="#00A676" />
              </marker>
            </defs>
            {plan.pfeile.map(({ von, nach, rueckwaerts }) => {
              const a = lage.get(von);
              const b = lage.get(nach);
              if (!a || !b) return null;
              const ya = a.y + H / 2;
              const yb = b.y + H / 2;
              const d =
                b.x > a.x
                  ? `M${String(a.x + B)} ${String(ya)} C ${String(a.x + B + GX / 2)} ${String(ya)}, ${String(b.x - GX / 2)} ${String(yb)}, ${String(b.x)} ${String(yb)}`
                  : `M${String(a.x)} ${String(ya)} C ${String(a.x - 22)} ${String(ya)}, ${String(b.x - 22)} ${String(yb)}, ${String(b.x)} ${String(yb)}`;
              const titel = [
                `${a.kurznummer} → ${b.kurznummer}`,
                ...(rueckwaerts ? [t("lernziele.plan_rueckwaerts")] : []),
                t("lernziele.plan_entfernen"),
              ].join(" · ");
              const entfernen = () => void speichern(pfeilUmschalten(stand, von, nach));
              return (
                <g
                  key={`${von}-${nach}`}
                  className="lernziel-pfeil"
                  role="button"
                  tabIndex={0}
                  aria-label={titel}
                  onClick={entfernen}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      entfernen();
                    }
                  }}
                >
                  <title>{titel}</title>
                  <path d={d} stroke="transparent" strokeWidth={14} fill="none" />
                  <path
                    d={d}
                    stroke={rueckwaerts ? ROT : "#8A8475"}
                    strokeWidth={1.5}
                    fill="none"
                    strokeDasharray={rueckwaerts ? "5 4" : undefined}
                    markerEnd={rueckwaerts ? "url(#lernziel-pfeil-zurueck)" : "url(#lernziel-pfeil)"}
                  />
                </g>
              );
            })}
            {ziehen && vonKasten && (
              <path
                d={(() => {
                  const x1 = vonKasten.x + B;
                  const y1 = vonKasten.y + H / 2;
                  const m = (x1 + ziehen.x) / 2;
                  return `M${String(x1)} ${String(y1)} C ${String(m)} ${String(y1)}, ${String(m)} ${String(ziehen.y)}, ${String(ziehen.x)} ${String(ziehen.y)}`;
                })()}
                stroke="#00A676"
                strokeWidth={2}
                fill="none"
                strokeDasharray={ziehen.ueber ? undefined : "5 4"}
                markerEnd="url(#lernziel-pfeil-ziehen)"
              />
            )}
          </svg>
          {plan.kaesten.map((k) => (
            <div
              key={k.id}
              data-lz={k.id}
              className={`lernziel-kasten ziehbar ${k.status}${ziehen?.von === k.id ? " zieht" : ""}${ziehen?.ueber === k.id ? " ziel" : ""}`}
              title={`${k.kurznummer} · ${k.wortlaut}\n${t("lernziele.plan_ziehen")}`}
              style={{ left: k.x, top: k.y, width: B, height: H }}
              onPointerDown={ziehenBeginnen(k.id)}
            >
              <span className="lernziel-kasten-griff" aria-hidden="true" />
              {name(k, t("lernziele.plan_schritt"))}
              <span className="lernziel-kasten-unter">{`${k.kurznummer} · ${t(`plan.status.${k.status}`)}`}</span>
            </div>
          ))}
        </div>
      </div>
      {plan.zwischenablage.length > 0 && (
        <div className="lernziel-ablage" role="group" aria-label={t("lernziele.plan_zwischenablage")}>
          <span className="lernziel-ablage-titel" aria-hidden="true">
            {t("lernziele.plan_zwischenablage")}
          </span>
          <div className="lernziel-ablage-liste">
            {plan.zwischenablage.map((k) => (
              <div key={k.id} className="lernziel-kasten" title={`${k.kurznummer} · ${k.wortlaut}`} style={{ width: B, height: H }}>
                {name(k, t("lernziele.plan_schritt_waehlen"))}
                <span className="lernziel-kasten-unter">{`${k.kurznummer} · ${t("lernziele.plan_ohne_schritt")}`}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
