import { useEffect, useRef, useState, type DragEvent } from "react";
import { sitzt, type PlanSchritt, type Session } from "../shared/schemas";
import { pfadSetzen } from "./api";
import { gruppenStil } from "./gruppenstil";
import { useHalten, type Ablage } from "./halten";
import { Icon } from "./Icon";
import { zuFrueh } from "./netzgesten";
import type { SessionNetz } from "./sessionnetz";
import { useT } from "./sprache";

/** Wiedererkennen einer Zeile, auch nachdem der Server die Schritte neu nummeriert hat. */
const kennung = (p: PlanSchritt) => p.lernziele[0]?.id ?? String(p.nr);

/**
 * Ticket 591, entschieden am 27.12.2026 vom Gründer: der Lernpfad im Reiter "Plan", eine Zeile je Schritt, in den Farben des
 * vergrösserten Netzes. Unter dem Zeiger bietet eine offene Zeile rechts den Sprung zu ihrem Lernziel. Ziehen ordnet den
 * Lernpfad, wie die Liste im Netz ab dem laufenden Schritt. `netz` fehlt, solange es lädt: Dann fehlen Farben und Sprung.
 */
export function Planpfad(props: {
  session: Session;
  netz: SessionNetz | null | undefined;
  oeffnen: (ausloeser: HTMLElement, lernziel: string | null) => void;
  neuLaden: () => void;
  melden: (text: string) => void;
  /** Ticket 593: das Lernziel, zu dem Turny wechselt, sobald er zu Ende geschrieben hat. null: keines. */
  sprung: string | null;
  /** Der Sprung zu einem Lernziel. null nimmt ihn zurück, solange Turny noch schreibt. */
  springen: (lernziel: string | null) => void;
}) {
  const t = useT();
  const { session, netz } = props;
  const plan = session.plan ?? [];
  const laufend = session.status === "laeuft" ? plan.find((p) => p.status === "laeuft") : undefined;
  const offen = plan.filter((p) => p.status === "offen");
  const beweglich = (id: string) => laufend !== undefined && offen.length > 1 && offen.some((p) => kennung(p) === id);

  /** Das Lernziel, vor dessen Sprung die Meldung zu fehlenden Grundlagen steht. */
  const [warnung, setWarnung] = useState<string | null>(null);
  const [ziehen, setZiehen] = useState<string | null>(null);
  const [ablage, setAblage] = useState<Ablage | null>(null);
  const liste = useRef<HTMLOListElement>(null);
  const fokus = useRef<string | null>(null);
  useEffect(() => {
    if (fokus.current === null) return;
    liste.current?.querySelector<HTMLElement>(`[data-reihe="${fokus.current}"] .plan-pfad-gruppe`)?.focus();
    fokus.current = null;
  }, [session.planStand]);

  const zielVon = new Map(netz?.ziele.map((z) => [z.id, z]));
  const nochOffen = (id: string) => {
    const z = zielVon.get(id);
    return z !== undefined && !sitzt(z.stand);
  };
  /** Wohin der Sprung führt: das erste Lernziel der Zeile, das noch nicht sitzt, sonst ihr erstes. */
  const sprungziel = (p: PlanSchritt) =>
    netz && laufend && p.status === "offen" ? (p.lernziele.find((l) => nochOffen(l.id)) ?? p.lernziele[0]) : undefined;
  const fehlendVon = (id: string) =>
    (netz?.plan.pfeile ?? [])
      .filter((pf) => pf.nach === id && netz?.status.get(pf.von) !== "erledigt" && nochOffen(pf.von))
      .flatMap((pf) => zielVon.get(pf.von) ?? []);
  const folge = plan.flatMap((p) => p.lernziele.map((l) => l.id));
  const kurz = (id: string) => zielVon.get(id)?.kurznummer ?? "";

  function springen(id: string | null) {
    setWarnung(null);
    props.springen(id);
  }

  /** Vor dem laufenden Schritt und hinter ausgelassenen ist kein Platz: Die Ablage rückt an den nächsten erlaubten. */
  function erlaubt(a: Ablage): Ablage | null {
    const p = plan.find((x) => kennung(x) === a.id);
    const letzter = offen.at(-1);
    if (p?.status === "offen") return a;
    if (p?.status === "ausgelassen") return letzter ? { id: kennung(letzter), nach: true } : null;
    return laufend ? { id: kennung(laufend), nach: true } : null;
  }
  function ablegen(id: string, wunsch: Ablage) {
    const ziel = erlaubt(wunsch);
    const bewegt = offen.find((p) => kennung(p) === id);
    if (!laufend || !bewegt || !ziel || ziel.id === id) return;
    const alt = [laufend, ...offen];
    const neu = alt.filter((p) => p !== bewegt);
    neu.splice(neu.findIndex((p) => kennung(p) === ziel.id) + (ziel.nach ? 1 : 0), 0, bewegt);
    if (neu.every((p, i) => p === alt[i])) return;
    void pfadSetzen(session.id, { folge: neu.flatMap((p) => p.lernziele.map((l) => l.id)), stand: session.planStand }).then((ergebnis) => {
      if (!ergebnis.ok) props.melden(t(ergebnis.code === "geaendert" ? "netz.plan_geaendert" : "fehler.allgemein"));
      props.neuLaden();
    });
  }
  useHalten(liste, {
    darf: beweglich,
    zeigen: (a) => {
      setAblage(a && erlaubt(a));
    },
    ablegen,
  });
  const unterZeiger = (e: DragEvent<HTMLElement>, id: string): Ablage => {
    const r = e.currentTarget.getBoundingClientRect();
    return { id, nach: e.clientY > r.top + r.height / 2 };
  };

  return (
    <ol className="plan-pfad" ref={liste}>
      {plan.map((p) => {
        const id = kennung(p);
        const farbe = netz?.farbstellen[netz.plan.gruppen.findIndex((g) => g.lernziele.includes(id))];
        const ziel = sprungziel(p);
        const gewaehlt = ziel !== undefined && p.lernziele.some((l) => l.id === props.sprung);
        const fehlend = ziel && !gewaehlt && warnung === ziel.id ? fehlendVon(ziel.id) : [];
        const zuerst = fehlend.find((z) => z.id !== netz?.aktuell && !netz?.status.has(z.id));
        const zieht = beweglich(id);
        const frueh = p.status === "offen" ? p.lernziele.flatMap((l) => {
          const vorher = zuFrueh(folge, netz?.plan.pfeile ?? [], l.id).filter(nochOffen);
          return vorher.length > 0 ? [`${l.kurznummer} ${t("netz.zu_frueh", { kurz: vorher.map(kurz).join(", ") })}`] : [];
        }) : [];
        const oeffnen = (e: { currentTarget: HTMLElement }) => {
          props.oeffnen(e.currentTarget, p.lernziele[0]?.id ?? null);
        };
        return (
          <li
            key={id}
            data-reihe={id}
            className={[p.status, farbe === undefined ? "" : "farbig", ablage?.id === id && ziehen !== id ? (ablage.nach ? "nach" : "vor") : ""]
              .filter(Boolean)
              .join(" ")}
            style={farbe === undefined ? undefined : gruppenStil(farbe)}
            draggable={zieht}
            onDragStart={(e) => {
              setZiehen(id);
              e.dataTransfer.setData("text/plain", p.name);
            }}
            onDragEnd={() => {
              setZiehen(null);
              setAblage(null);
            }}
            onDragOver={(e) => {
              if (ziehen === null) return;
              e.preventDefault();
              setAblage(erlaubt(unterZeiger(e, id)));
            }}
            onDrop={(e) => {
              if (ziehen === null) return;
              e.preventDefault();
              setZiehen(null);
              setAblage(null);
              ablegen(ziehen, unterZeiger(e, id));
            }}
          >
            <div className="plan-pfad-zeile">
              {/* Kein "button": Firefox lässt daran nicht ziehen. */}
              <div
                role="button"
                tabIndex={0}
                className="plan-pfad-gruppe"
                aria-current={p.status === "laeuft" ? "step" : undefined}
                title={[
                  t("netz.tipp_gruppe", { name: p.name, anzahl: String(p.lernziele.length) }),
                  ...(p.status === "erledigt" || p.status === "ausgelassen" ? [t(`netz.${p.status}`)] : []),
                  ...(zieht ? [t("netz.reihe_hilfe")] : []),
                ].join("\n")}
                onClick={oeffnen}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    oeffnen(e);
                  }
                  const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
                  const nachbar = offen[offen.indexOf(p) + d];
                  if (d === 0 || !zieht) return;
                  e.preventDefault();
                  if (!nachbar) return;
                  fokus.current = id;
                  ablegen(id, { id: kennung(nachbar), nach: d > 0 });
                }}
              >
                <i aria-hidden="true" />
                {p.name}
              </div>
              {ziel && !gewaehlt && (
                <button
                  type="button"
                  className="plan-sprung"
                  title={t("netz.springen_hilfe", { kurz: ziel.kurznummer, wortlaut: ziel.wortlaut })}
                  aria-label={t("netz.springen_hilfe", { kurz: ziel.kurznummer, wortlaut: ziel.wortlaut })}
                  onClick={() => {
                    if (fehlendVon(ziel.id).length > 0) setWarnung(warnung === ziel.id ? null : ziel.id);
                    else springen(ziel.id);
                  }}
                >
                  {t("netz.springen")}
                  <Icon name="arrow_forward" />
                </button>
              )}
            </div>
            {frueh.length > 0 && <p>{frueh.join(". ")}</p>}
            {gewaehlt && (
              <p role="status">
                {t("netz.kommt_danach")}{" "}
                <button type="button" className="link" onClick={() => { springen(null); }}>
                  {t("netz.wahl_zuruecknehmen")}
                </button>
              </p>
            )}
            {ziel && fehlend.length > 0 && (
              <p role="alert">
                {t("netz.grundlage_fehlt", { grundlagen: fehlend.map((z) => `${z.kurznummer} ${z.wortlaut}`).join(", ") })}{" "}
                {zuerst && (
                  <button type="button" className="link" onClick={() => { springen(zuerst.id); }}>
                    {t("netz.zuerst_lernen", { kurz: zuerst.kurznummer })}
                  </button>
                )}{" "}
                <button type="button" className="link" onClick={() => { springen(ziel.id); }}>
                  {t("netz.trotzdem", { kurz: ziel.kurznummer })}
                </button>
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
