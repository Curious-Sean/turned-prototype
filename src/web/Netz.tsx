import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { Lernziel, Lernzielplan } from "../shared/schemas";
import { Icon } from "./Icon";
import { nachGrundlagenOrdnen, zuFrueh } from "./netzgesten";
import { GRUPPEN_FARBEN, NETZ, gruppenRahmen, netzLage, pfadStrecken, type NetzKasten, type Richtung } from "./netzlage";
import { useT } from "./sprache";
import { escapeAnmelden, useEscape } from "./escape";

// Ticket 300: der Plan der Lernziele als Netz, wie im Prototyp `work/prototyp-plan/netz.html` mit den Entscheiden des
// Nutzers vom 20.12.2026 in Ticket 223. Die Themenseite zeigt es, Ticket 302 auch die Session. Ticket 301: die Gesten
// des Prototyps. Das Plus eines Lernziels auf ein anderes ziehen setzt einen Pfeil, nahe einem Lernziel rastet er ein.
// Einen Pfeil antippen entfernt ihn, ohne Symbol auf dem Pfeil. Doppelklick ändert den Namen. Klick auf ein Schritticon
// öffnet den Pfad als Liste, Klick auf eine Gruppe die Zuordnung als Tabelle unter der Gruppenzeile.

const farbe = (g: number) => GRUPPEN_FARBEN[g % GRUPPEN_FARBEN.length] ?? GRUPPEN_FARBEN[0];

/** Abstand in Pixeln, ab dem eine gezogene Verbindung an einem Lernziel einrastet. */
const EINRASTEN = 36;

/** Umriss einer Wolke im Mass des Kastens, aus dem Prototyp. */
const WOLKE = (() => {
  const [l, o] = [9, 9];
  const [w, h] = [NETZ.breite - 2 * l, NETZ.hoehe - 2 * o];
  let d = `M${String(l)} ${String(o)}`;
  const boegen = (n: number, dx: number, dy: number) => {
    for (let i = 0; i < n; i++) {
      const r = (Math.hypot(dx, dy) / n) * 0.56;
      d += `a${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${(dx / n).toFixed(1)} ${(dy / n).toFixed(1)}`;
    }
  };
  boegen(5, w, 0);
  boegen(2, 0, h);
  boegen(5, -w, 0);
  boegen(2, 0, -h);
  return `${d}z`;
})();

interface Zug {
  von: string;
  x: number;
  y: number;
  ueber: string | null;
}

export function Netz(props: {
  ziele: Lernziel[];
  plan: Lernzielplan;
  /** Pfeil setzen oder entfernen. Ohne alle `on…`: nur Anzeige. */
  onPfeil?: ((von: string, nach: string) => void) | undefined;
  /** Neue Reihenfolge des Pfads, die Lernziel-IDs von Schritt 1 an. */
  onPfad?: ((folge: string[]) => void) | undefined;
  /** Lernziel einer anderen Lernzielgruppe zuordnen. */
  onGruppe?: ((id: string, gruppeId: string) => void) | undefined;
  /** Name des Lernziels ändern. */
  onUmbenennen?: ((id: string, wortlaut: string) => void) | undefined;
  /** Letzte Änderung zurücknehmen, `undefined` wenn es keine gibt. */
  onZurueck?: (() => void) | undefined;
  /**
   * Ticket 302, Session: das Lernziel des aktuellen Schritts, `null` ohne. Fehlt es, ist es wie auf der Themenseite das
   * erste nicht gefestigte im Pfad.
   */
  aktuell?: string | null;
  /** Ticket 302, Session: Lernziele erledigter und ausgelassener Stücke. Sie sind fest. */
  status?: ReadonlyMap<string, "erledigt" | "ausgelassen">;
  /** Ticket 302, Session: Farbe je Gruppe in `plan.gruppen`, damit sie der Farbe auf der Themenseite gleicht. */
  farbstellen?: readonly number[];
  /**
   * Ticket 223, Session: Lernziel aus dem Pfad herausnehmen. Die Liste des Pfads zeigt dann je Zeile ein Minus. Ticket 304:
   * Das Minus bietet erst beim Klick die Wahl zwischen Herausnehmen und `onLoeschen`.
   */
  onHerausnehmen?: ((id: string) => void) | undefined;
  /** Ticket 304, Session: Lernziel ganz löschen, also in den Papierkorb legen. Fehlt `onHerausnehmen`, ist es die einzige Wahl. */
  onLoeschen?: ((id: string) => void) | undefined;
  /** Ticket 223, Session: Lernziele des Themas ausserhalb der Session, die Liste des Pfads bietet sie zum Hinzuholen an. */
  hinzu?: readonly Lernziel[];
  onHinzuholen?: ((id: string) => void) | undefined;
}) {
  const t = useT();
  const { ziele, plan, onPfeil, onPfad, onGruppe, onUmbenennen, onZurueck } = props;
  const [richtung, setRichtung] = useState<Richtung>("unten");
  const [gross, setGross] = useState(false);
  useEscape(gross, () => {
    setGross(false);
  });
  const [ganzerPfad, setGanzerPfad] = useState(false);
  const [alleGruppen, setAlleGruppen] = useState(false);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [zeiger, setZeiger] = useState<number | null>(null);
  const [tabelle, setTabelle] = useState<number | null>(null);
  const [liste, setListe] = useState(false);
  const [zug, setZug] = useState<Zug | null>(null);
  const [umbenennen, setUmbenennen] = useState<string | null>(null);
  const flaeche = useRef<HTMLDivElement>(null);
  const warte = useRef<number | undefined>(undefined);
  const { aktuell: aktuellVorgabe, status, farbstellen } = props;
  const lage = useMemo(() => {
    const l = netzLage(ziele, plan, richtung);
    if (aktuellVorgabe === undefined) return l;
    return { ...l, aktuell: aktuellVorgabe === null ? -1 : l.folge.indexOf(aktuellVorgabe) };
  }, [ziele, plan, richtung, aktuellVorgabe]);
  const gruppenFarbe = (g: number) => farbe(farbstellen?.[g] ?? g);

  useEffect(
    () => () => {
      window.clearTimeout(warte.current);
    },
    [],
  );
  useEffect(() => {
    if (gewaehlt && !ziele.some((z) => z.id === gewaehlt)) setGewaehlt(null);
  }, [ziele, gewaehlt]);
  useEscape(tabelle !== null || liste, () => {
    setTabelle(null);
    setListe(false);
  });
  useEscape(gewaehlt !== null, () => {
    setGewaehlt(null);
  });

  const kastenVon = new Map(lage.kaesten.map((k) => [k.id, k]));
  const kurz = (id: string) => kastenVon.get(id)?.kurznummer ?? ziele.find((z) => z.id === id)?.kurznummer ?? "";
  const aktuellId = lage.folge[lage.aktuell] ?? null;
  const nah = gewaehlt
    ? new Set([
        gewaehlt,
        ...plan.pfeile.filter((p) => p.nach === gewaehlt).map((p) => p.von),
        ...plan.pfeile.filter((p) => p.von === gewaehlt).map((p) => p.nach),
      ])
    : null;
  const gruppeVon = (id: string | null) => (id === null ? null : (kastenVon.get(id)?.gruppe ?? null));
  const gezeigt = zeiger ?? tabelle ?? gruppeVon(gewaehlt) ?? gruppeVon(aktuellId);
  const gerahmt = alleGruppen ? plan.gruppen.map((_, i) => i) : gezeigt === null ? [] : [gezeigt];

  function zeigen(g: number | null) {
    window.clearTimeout(warte.current);
    if (zug) return;
    if (g === null) {
      warte.current = window.setTimeout(() => {
        setZeiger(null);
      }, 250);
    } else setZeiger(g);
  }

  /** Ticket 329: Verbindet die Person ein Lernziel mit einem, das mindestens einen Schritt früher kommt, geht der Pfeil rückwärts. */
  function rueckwaerts(von: string, nach: string): boolean {
    const a = kastenVon.get(von)?.schritt ?? null;
    const b = kastenVon.get(nach)?.schritt ?? null;
    return a !== null && b !== null && b < a;
  }
  /** Gibt es diesen Pfeil schon? */
  const schonDa = (von: string, nach: string) => plan.pfeile.some((p) => p.von === von && p.nach === nach);

  /**
   * Das Lernziel unter dem Zeiger oder sonst das nächste innerhalb von EINRASTEN Pixeln. Ticket 329, entschieden am
   * 21.12.2026 vom Gründer: Turned verbietet keine Verbindung, auch keinen Kreis. Nur ein Pfeil, den es schon gibt, rastet nicht ein.
   */
  function ziel(x: number, y: number, von: string): string | null {
    let bestes: string | null = null;
    let abstand = EINRASTEN;
    for (const k of lage.kaesten) {
      if (k.id === von || schonDa(von, k.id)) continue;
      const dx = Math.max(k.x - x, 0, x - (k.x + NETZ.breite));
      const dy = Math.max(k.y - y, 0, y - (k.y + NETZ.hoehe));
      const d = Math.hypot(dx, dy);
      if (d < abstand) {
        bestes = k.id;
        abstand = d;
      }
    }
    return bestes;
  }

  function zugBeginnen(von: string) {
    return (e: ReactPointerEvent) => {
      if (!onPfeil || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const pfeil = onPfeil;
      const ort = (ev: { clientX: number; clientY: number }): Zug => {
        const r = flaeche.current?.getBoundingClientRect();
        const x = ev.clientX - (r?.left ?? 0);
        const y = ev.clientY - (r?.top ?? 0);
        return { von, x, y, ueber: ziel(x, y, von) };
      };
      let stand = ort(e);
      setZug(stand);
      const bewegen = (ev: PointerEvent) => {
        stand = ort(ev);
        setZug(stand);
      };
      const ende = (ev?: PointerEvent) => {
        window.removeEventListener("pointermove", bewegen);
        window.removeEventListener("pointerup", ende);
        window.removeEventListener("pointercancel", ende);
        abmelden();
        setZug(null);
        const nach = stand.ueber;
        if (ev?.type !== "pointerup" || !nach) return;
        if (plan.pfeile.some((p) => p.von === von && p.nach === nach)) return;
        pfeil(von, nach);
      };
      window.addEventListener("pointermove", bewegen);
      window.addEventListener("pointerup", ende);
      window.addEventListener("pointercancel", ende);
      // Escape bricht zuerst das Ziehen ab, erst danach verkleinert es das Netz.
      const abmelden = escapeAnmelden(() => {
        ende();
      });
    };
  }

  function schrittIcon(k: NetzKasten, i: number) {
    const klasse = `netz-icon${i === lage.aktuell ? " jetzt" : Math.abs(i - lage.aktuell) > 1 ? " fern" : ""}`;
    if (!onPfad) return <span className={klasse}>{String(i + 1)}</span>;
    const titel = t("netz.pfad_oeffnen", { nr: String(i + 1) });
    return (
      <button
        type="button"
        className={klasse}
        title={titel}
        aria-label={`${k.kurznummer}: ${titel}`}
        onClick={(e) => {
          e.stopPropagation();
          setListe(true);
          setTabelle(null);
          window.setTimeout(() => {
            document.querySelector<HTMLElement>(`[data-reihe="${k.id}"]`)?.focus();
          }, 0);
        }}
      >
        {String(i + 1)}
      </button>
    );
  }

  const vonKasten = zug ? kastenVon.get(zug.von) : undefined;
  const zielKasten = zug?.ueber ? kastenVon.get(zug.ueber) : undefined;
  const { breite: B, hoehe: H } = NETZ;
  const unten = lage.richtung === "unten";
  // Den Hinweis zu den Gesten zeigt, wer das Netz einbettet, etwa der Kopf des Plans auf der Themenseite.
  const hinweis = zug ? t("netz.zieht", { kurz: kurz(zug.von) }) : "";
  const richtungText = richtung === "unten" ? t("netz.nach_rechts") : t("netz.nach_unten");
  return (
    <div className={`netz${gross ? " gross" : ""}`}>
      {/* Ticket 334, entschieden am 21.12.2026 vom Gründer: Symbolknöpfe mit Tooltip statt Text, dazu Vergrössern. */}
      <div className="netz-leiste">
        <button
          type="button"
          className="plan-knopf netz-symbol"
          title={richtungText}
          aria-label={richtungText}
          onClick={() => {
            setRichtung(richtung === "unten" ? "rechts" : "unten");
          }}
        >
          <Icon name={richtung === "unten" ? "arrow_forward" : "arrow_downward"} />
        </button>
        <button
          type="button"
          className={`plan-knopf netz-symbol${ganzerPfad ? " an" : ""}`}
          title={t("netz.ganzer_pfad")}
          aria-label={t("netz.ganzer_pfad")}
          aria-pressed={ganzerPfad}
          onClick={() => {
            setGanzerPfad(!ganzerPfad);
          }}
        >
          <Icon name="route" />
        </button>
        {plan.gruppen.length > 0 && (
          <button
            type="button"
            className={`plan-knopf netz-symbol${alleGruppen ? " an" : ""}`}
            title={t("netz.alle_gruppen")}
            aria-label={t("netz.alle_gruppen")}
            aria-pressed={alleGruppen}
            onClick={() => {
              setAlleGruppen(!alleGruppen);
            }}
          >
            <Icon name="workspaces" />
          </button>
        )}
        <button
          type="button"
          className="plan-knopf netz-symbol netz-gross-knopf"
          title={gross ? t("netz.verkleinern") : t("netz.vergroessern")}
          aria-label={gross ? t("netz.verkleinern") : t("netz.vergroessern")}
          aria-pressed={gross}
          onClick={() => {
            setGross(!gross);
          }}
        >
          <Icon name={gross ? "close_fullscreen" : "open_in_full"} />
        </button>
        {onZurueck && (
          <button type="button" className="plan-knopf netz-zurueck" title={t("netz.zurueck")} aria-label={t("netz.zurueck")} onClick={onZurueck}>
            <Icon name="undo" />
          </button>
        )}
      </div>
      {plan.gruppen.length > 0 && (
        <div className="netz-gruppen" role="group" aria-label={t("netz.gruppen")}>
          {plan.gruppen.map((g, i) => (
            <button
              key={g.id}
              type="button"
              className={`netz-gruppe${gerahmt.includes(i) ? " an" : ""}`}
              style={{ "--f": gruppenFarbe(i) } as CSSProperties}
              aria-pressed={tabelle === i}
              title={onGruppe ? t("netz.gruppe_oeffnen", { name: g.name }) : g.name}
              onMouseEnter={() => {
                zeigen(i);
              }}
              onMouseLeave={() => {
                zeigen(null);
              }}
              onClick={() => {
                setTabelle(tabelle === null && onGruppe ? i : null);
                setListe(false);
              }}
            >
              {g.name}
            </button>
          ))}
        </div>
      )}
      {tabelle !== null && onGruppe && (
        <Zuordnung
          ziele={ziele}
          plan={plan}
          onGruppe={onGruppe}
          schliessen={() => {
            setTabelle(null);
          }}
        />
      )}
      {onPfeil && (
        <div className="netz-hinweis" role="status">
          {hinweis}
        </div>
      )}
      <div className="netz-arbeit">
        <div
          className="netz-rolle"
          onClick={() => {
            setGewaehlt(null);
          }}
        >
          <div
            ref={flaeche}
            className={`netz-flaeche${zug ? " zieht" : ""}`}
            role="group"
            aria-label={t("lernziele.plan")}
            style={{ width: lage.breite, height: lage.hoehe }}
          >
            {gerahmt.flatMap((g) =>
              gruppenRahmen(lage, g).map((r, j) => (
                <div
                  key={`${String(g)}-${String(j)}`}
                  className={`netz-rahmen${onGruppe ? " klickbar" : ""}`}
                  title={onGruppe ? t("netz.gruppe_oeffnen", { name: plan.gruppen[g]?.name ?? "" }) : plan.gruppen[g]?.name}
                  style={{ "--f": gruppenFarbe(g), left: r.l, top: r.o, width: r.r - r.l, height: r.u - r.o } as CSSProperties}
                  onMouseEnter={() => {
                    zeigen(g);
                  }}
                  onMouseLeave={() => {
                    zeigen(null);
                  }}
                  onClick={(e) => {
                    if (!onGruppe) return;
                    e.stopPropagation();
                    setTabelle(g);
                    setListe(false);
                  }}
                />
              )),
            )}
            <svg width={lage.breite} height={lage.hoehe}>
              <defs>
                {/* Ticket 329: eine Spitze je Farbe, weil "context-stroke" nicht in jedem Browser greift. */}
                {(["", "-stark", "-rueck", "-neu", "-weg"] as const).map((art) => (
                  <marker
                    key={art}
                    id={`netz-spitze${art}`}
                    className={`netz-spitze${art}`}
                    viewBox="0 0 10 10"
                    refX={9}
                    refY={5}
                    markerUnits="userSpaceOnUse"
                    markerWidth={11}
                    markerHeight={11}
                    orient="auto"
                  >
                    <path d="M0 0L10 5L0 10z" />
                  </marker>
                ))}
              </defs>
              {ganzerPfad &&
                pfadStrecken(lage).map((d) => <path key={d} className="netz-weg" d={d} markerEnd="url(#netz-spitze-weg)" />)}
              {lage.pfeile.map((p) => {
                const stark = gewaehlt !== null && (p.von === gewaehlt || p.nach === gewaehlt);
                const titel = `${kurz(p.von)} → ${kurz(p.nach)}${onPfeil ? ` · ${t("lernziele.plan_entfernen")}` : ""}`;
                const rueck = rueckwaerts(p.von, p.nach);
                const klasse = `netz-pfeil${stark ? " stark" : nah || ganzerPfad ? " blass" : ""}${rueck ? " rueck" : ""}`;
                return (
                  <g key={`${p.von}-${p.nach}`} className={klasse}>
                    <title>{titel}</title>
                    {onPfeil && (
                      <path
                        className="netz-griff"
                        d={p.d}
                        role="button"
                        tabIndex={0}
                        aria-label={titel}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPfeil(p.von, p.nach);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " " || e.key === "Delete" || e.key === "Backspace") {
                            e.preventDefault();
                            onPfeil(p.von, p.nach);
                          }
                        }}
                      />
                    )}
                    <path className="netz-linie" d={p.d} markerEnd={`url(#netz-spitze${rueck ? "-rueck" : stark ? "-stark" : ""})`} />
                  </g>
                );
              })}
              {zug && vonKasten && (
                <path
                  className={`netz-neu${zielKasten && rueckwaerts(zug.von, zielKasten.id) ? " rueck" : ""}`}
                  d={(() => {
                    const [x1, y1] = unten ? [vonKasten.x + B / 2, vonKasten.y + H] : [vonKasten.x + B, vonKasten.y + H / 2];
                    // Eingerastet endet die Linie an der Kante des Ziels, sonst am Zeiger.
                    const [x2, y2] = zielKasten
                      ? unten
                        ? [zielKasten.x + B / 2, zielKasten.y]
                        : [zielKasten.x, zielKasten.y + H / 2]
                      : [zug.x, zug.y];
                    const m = unten
                      ? `${String(x1)} ${String((y1 + y2) / 2)} ${String(x2)} ${String((y1 + y2) / 2)}`
                      : `${String((x1 + x2) / 2)} ${String(y1)} ${String((x1 + x2) / 2)} ${String(y2)}`;
                    return `M${String(x1)} ${String(y1)}C${m} ${String(x2)} ${String(y2)}`;
                  })()}
                  markerEnd={zielKasten ? `url(#netz-spitze${rueckwaerts(zug.von, zielKasten.id) ? "-rueck" : "-neu"})` : undefined}
                />
              )}
            </svg>
            {lage.kaesten.map((k) => {
              const i = k.schritt === null ? -1 : k.schritt - 1;
              const fest = status?.get(k.id);
              const zustand = `${k.gefestigt ? " gefestigt" : i === lage.aktuell ? " laeuft" : ""}${fest ? ` ${fest}` : ""}`;
              const naehe = nah ? (k.id === gewaehlt ? " gewaehlt" : nah.has(k.id) ? " nah" : " blass") : "";
              const ziehen = zug
                ? zug.von === k.id
                  ? " zieht"
                  : zug.ueber === k.id
                    ? " treffer"
                    : schonDa(zug.von, k.id)
                      ? " nein"
                      : ""
                : "";
              const icon = i >= 0 && lage.aktuell >= 0 && (ganzerPfad || Math.abs(i - lage.aktuell) <= 1);
              const ganz = i >= 0 && lage.aktuell < 0 && ganzerPfad;
              const name = () => {
                if (!onUmbenennen) return;
                setGewaehlt(k.id);
                setUmbenennen(k.id);
              };
              return (
                <div
                  key={k.id}
                  data-lz={k.id}
                  className={`netz-ziel${zustand}${naehe}${ziehen}`}
                  style={{ left: k.x, top: k.y, width: B, height: H }}
                  title={[
                    `${k.kurznummer} · ${k.wortlaut}`,
                    ...(k.gefestigt ? [t("stand.retained")] : []),
                    ...(fest ? [t(fest === "erledigt" ? "netz.erledigt" : "netz.ausgelassen")] : []),
                  ].join("\n")}
                  role="button"
                  tabIndex={0}
                  aria-pressed={gewaehlt === k.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    setGewaehlt(gewaehlt === k.id ? null : k.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    name();
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setGewaehlt(gewaehlt === k.id ? null : k.id);
                    }
                    if (e.key === "F2") {
                      e.preventDefault();
                      name();
                    }
                  }}
                  onMouseEnter={() => {
                    zeigen(k.gruppe);
                  }}
                  onMouseLeave={() => {
                    zeigen(null);
                  }}
                >
                  {k.gefestigt && (
                    <svg className="netz-wolke" viewBox={`0 0 ${String(B)} ${String(H)}`} aria-hidden="true">
                      <path d={WOLKE} />
                    </svg>
                  )}
                  <span className="netz-text" lang="de">
                    <b>{k.kurznummer}</b> {k.wortlaut}
                  </span>
                  {(icon || ganz) && schrittIcon(k, i)}
                  {onPfeil && !zug && (
                    <span
                      className={`netz-plus${unten ? "" : " rechts"}`}
                      title={t("netz.plus", { kurz: k.kurznummer })}
                      data-plus={k.id}
                      onPointerDown={zugBeginnen(k.id)}
                      onClick={(e) => {
                        e.stopPropagation();
                      }}
                    >
                      <Icon name="add" />
                    </span>
                  )}
                  {umbenennen === k.id && onUmbenennen && (
                    <NameFeld
                      wortlaut={ziele.find((z) => z.id === k.id)?.wortlaut ?? k.wortlaut}
                      fertig={(neu) => {
                        setUmbenennen(null);
                        if (neu !== null) onUmbenennen(k.id, neu);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {liste && onPfad && (
          <PfadListe
            folge={lage.folge}
            plan={plan}
            kurz={kurz}
            wortlaut={(id) => ziele.find((z) => z.id === id)?.wortlaut ?? ""}
            aktuell={lage.aktuell}
            fest={props.status}
            onPfad={onPfad}
            onHerausnehmen={props.onHerausnehmen}
            onLoeschen={props.onLoeschen}
            hinzu={props.hinzu ?? []}
            onHinzuholen={props.onHinzuholen}
            schliessen={() => {
              setListe(false);
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Feld zum Ändern des Namens, über dem Kasten. Enter oder Verlassen speichert, Escape bricht ab. */
function NameFeld(props: { wortlaut: string; fertig: (neu: string | null) => void }) {
  const t = useT();
  const fertig = useRef(false);
  const ende = (wert: string | null) => {
    if (fertig.current) return;
    fertig.current = true;
    const neu = wert?.trim() ?? "";
    props.fertig(wert !== null && neu !== "" && neu !== props.wortlaut ? neu : null);
  };
  return (
    <textarea
      className="netz-name"
      aria-label={t("netz.name")}
      defaultValue={props.wortlaut}
      maxLength={300}
      autoFocus
      onFocus={(e) => {
        e.currentTarget.select();
      }}
      onClick={(e) => {
        e.stopPropagation();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          ende(e.currentTarget.value);
        }
        if (e.key === "Escape") ende(null);
      }}
      onBlur={(e) => {
        ende(e.currentTarget.value);
      }}
    />
  );
}

/**
 * Der Pfad als Liste. Ein Lernziel wandert durch Ziehen, mit den Pfeiltasten oder mit Klick erst auf seine Zeile und dann
 * auf die Zeile am neuen Platz. Kommt ein Schritt vor seiner Grundlage, warnt die Zeile und "Nach Grundlagen ordnen"
 * erscheint. Auf der Themenseite ist kein Schritt fest, der Plan gilt für künftige Sessions. In der Session sind die
 * Lernziele erledigter und ausgelassener Stücke fest (Ticket 223), die übrigen lassen sich herausnehmen, und Lernziele des
 * Themas ausserhalb der Session stehen unter der Liste zum Hinzuholen.
 */
function PfadListe(props: {
  folge: string[];
  plan: Lernzielplan;
  kurz: (id: string) => string;
  wortlaut: (id: string) => string;
  aktuell: number;
  fest?: ReadonlyMap<string, unknown> | undefined;
  onPfad: (folge: string[]) => void;
  onHerausnehmen?: ((id: string) => void) | undefined;
  onLoeschen?: ((id: string) => void) | undefined;
  hinzu: readonly Lernziel[];
  onHinzuholen?: ((id: string) => void) | undefined;
  schliessen: () => void;
}) {
  const t = useT();
  const { folge, plan, kurz, onPfad, onHerausnehmen, onLoeschen, onHinzuholen } = props;
  // Ticket 304: das Lernziel, dessen Minus offen ist, und ob die Rückfrage zum Löschen steht.
  const [entfernen, setEntfernen] = useState<{ id: string; rueckfrage: boolean } | null>(null);
  const fest = (id: string) => props.fest?.has(id) ?? false;
  const offen = folge.filter((id) => !fest(id)).length;
  const [gepackt, setGepackt] = useState<string | null>(null);
  const [ziehen, setZiehen] = useState<string | null>(null);
  const [ablage, setAblage] = useState<{ id: string; nach: boolean } | null>(null);
  const gruppeVon = new Map<string, number>();
  plan.gruppen.forEach((g, i) => {
    for (const id of g.lernziele) gruppeVon.set(id, i);
  });
  const falsch = folge.some((id) => zuFrueh(folge, plan.pfeile, id).length > 0);

  function setzen(id: string, platz: number) {
    const von = folge.indexOf(id);
    if (fest(id)) return;
    const ziel = Math.max(0, Math.min(folge.length - 1, platz));
    if (von < 0 || ziel === von) return;
    const neu = folge.filter((x) => x !== id);
    neu.splice(ziel, 0, id);
    onPfad(neu);
    window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-reihe="${id}"]`)?.focus();
    }, 0);
  }
  const halb = (e: DragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2;
  };

  return (
    <div className="netz-liste" role="group" aria-label={t("netz.pfad")}>
      <div className="netz-liste-kopf">
        <b>{t("netz.pfad")}</b>
        <span />
        {falsch && (
          <button
            type="button"
            className="plan-knopf"
            onClick={() => {
              onPfad(nachGrundlagenOrdnen(folge, plan.pfeile, plan.gruppen));
            }}
          >
            {t("netz.ordnen")}
          </button>
        )}
        <button type="button" className="netz-zu" title={t("netz.schliessen")} aria-label={t("netz.schliessen")} onClick={props.schliessen}>
          <Icon name="close" />
        </button>
      </div>
      <div className="netz-leise">{t("netz.pfad_hinweis")}</div>
      {folge.map((id, i) => {
        const g = gruppeVon.get(id);
        const vorher = zuFrueh(folge, plan.pfeile, id);
        const klasse = [
          "netz-reihe",
          i === props.aktuell ? "jetzt" : "",
          gepackt === id ? "gepackt" : "",
          ablage?.id === id ? (ablage.nach ? "nach" : "vor") : "",
          fest(id) ? "fest" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <Fragment key={id}>
          <div
            data-reihe={id}
            className={klasse}
            style={{ "--f": g === undefined ? "var(--rand)" : farbe(g) } as CSSProperties}
            title={g === undefined ? undefined : plan.gruppen[g]?.name}
            tabIndex={0}
            role="button"
            aria-label={`${String(i + 1)}. ${kurz(id)} ${props.wortlaut(id)}`}
            aria-pressed={gepackt === id}
            aria-disabled={fest(id) || undefined}
            draggable={!fest(id)}
            onClick={() => {
              if (gepackt === null) {
                if (!fest(id)) setGepackt(id);
              }
              else {
                if (gepackt !== id) setzen(gepackt, i);
                setGepackt(null);
              }
            }}
            onKeyDown={(e) => {
              const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
              if (d !== 0) {
                e.preventDefault();
                setzen(id, i + d);
              } else if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.currentTarget.click();
              }
            }}
            onDragStart={(e) => {
              setZiehen(id);
              e.dataTransfer.setData("text/plain", id);
            }}
            onDragEnd={() => {
              setZiehen(null);
              setAblage(null);
            }}
            onDragOver={(e) => {
              if (!ziehen) return;
              e.preventDefault();
              setAblage({ id, nach: halb(e) });
            }}
            onDrop={(e) => {
              e.preventDefault();
              const s = ziehen;
              setZiehen(null);
              setAblage(null);
              if (s && s !== id) setzen(s, i + (halb(e) ? 1 : 0) - (folge.indexOf(s) < i ? 1 : 0));
            }}
          >
            <span className="netz-reihe-nr">{String(i + 1)}</span>
            <span className="netz-reihe-text" lang="de">
              <b>{kurz(id)}</b> {props.wortlaut(id)}
              {vorher.length > 0 && <span className="netz-warn">{t("netz.zu_frueh", { kurz: vorher.map(kurz).join(", ") })}</span>}
            </span>
            {(onHerausnehmen ?? onLoeschen) && !fest(id) && offen > 1 && (
              <button
                type="button"
                className="netz-zu"
                title={t("netz.entfernen", { kurz: kurz(id) })}
                aria-label={t("netz.entfernen", { kurz: kurz(id) })}
                aria-expanded={entfernen?.id === id}
                onClick={(e) => {
                  e.stopPropagation();
                  setEntfernen(entfernen?.id === id ? null : { id, rueckfrage: false });
                }}
              >
                <Icon name="remove" />
              </button>
            )}
          </div>
          {entfernen?.id === id && (
            <EntfernenWahl
              kurz={kurz(id)}
              rueckfrage={entfernen.rueckfrage}
              onHerausnehmen={
                onHerausnehmen &&
                (() => {
                  setEntfernen(null);
                  onHerausnehmen(id);
                })
              }
              onLoeschen={
                onLoeschen &&
                (() => {
                  if (!entfernen.rueckfrage) {
                    setEntfernen({ id, rueckfrage: true });
                    return;
                  }
                  setEntfernen(null);
                  onLoeschen(id);
                })
              }
              abbrechen={() => {
                setEntfernen(null);
              }}
            />
          )}
          </Fragment>
        );
      })}
      {onHinzuholen && props.hinzu.length > 0 && (
        <>
          <div className="netz-leise">{t("netz.hinzuholen")}</div>
          {props.hinzu.map((z) => (
            <button
              key={z.id}
              type="button"
              className="netz-reihe netz-hinzu"
              title={t("netz.hinzuholen_eines", { kurz: z.kurznummer })}
              onClick={() => {
                onHinzuholen(z.id);
              }}
            >
              <Icon name="add" />
              <span className="netz-reihe-text" lang="de">
                <b>{z.kurznummer}</b> {z.wortlaut}
              </span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}

/**
 * Ticket 304: was das Minus an einer Zeile des Pfads anbietet, erst nach dem Klick darauf. "Aus dieser Session entfernen"
 * lässt das Lernziel im Thema, "Ganz löschen" fragt erst nach und legt es dann in den Papierkorb, wie beim Löschen
 * eines Themas oder einer Session.
 */
function EntfernenWahl(props: {
  kurz: string;
  rueckfrage: boolean;
  onHerausnehmen?: (() => void) | undefined;
  onLoeschen?: (() => void) | undefined;
  abbrechen: () => void;
}) {
  const t = useT();
  if (props.rueckfrage) {
    return (
      <div className="rueckfrage netz-entfernen" role="alertdialog" aria-label={t("netz.ganz_loeschen")}>
        <span className="klein">{t("lernziel.loeschen_frage", { kurz: props.kurz })}</span>
        <div className="rueckfrage-knoepfe">
          <button type="button" className="neben klein-knopf" onClick={props.abbrechen}>
            {t("loeschen.abbrechen")}
          </button>
          <button type="button" className="loeschen" onClick={props.onLoeschen}>
            {t("loeschen")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="netz-entfernen" role="group" aria-label={t("netz.entfernen", { kurz: props.kurz })}>
      {props.onHerausnehmen && (
        <button type="button" className="neben klein-knopf" title={t("netz.aus_session_hilfe")} onClick={props.onHerausnehmen}>
          {t("netz.aus_session")}
        </button>
      )}
      {props.onLoeschen && (
        <button type="button" className="neben klein-knopf" onClick={props.onLoeschen}>
          {t("netz.ganz_loeschen")}
        </button>
      )}
    </div>
  );
}

/** Zuordnung der Lernziele zu Lernzielgruppen als Tabelle. Die Gruppenzeile darüber ist ihre Kopfzeile. */
function Zuordnung(props: { ziele: Lernziel[]; plan: Lernzielplan; onGruppe: (id: string, gruppeId: string) => void; schliessen: () => void }) {
  const t = useT();
  const { plan, onGruppe } = props;
  const [ziehen, setZiehen] = useState<string | null>(null);
  const [ablage, setAblage] = useState<string | null>(null);
  const zielVon = new Map(props.ziele.map((z) => [z.id, z]));
  return (
    <div className="netz-zuordnung" role="group" aria-label={t("netz.zuordnung")}>
      <div className="netz-tabelle">
        {plan.gruppen.map((g, i) => (
          <div
            key={g.id}
            className={`netz-spalte${ablage === g.id ? " ablage" : ""}`}
            style={{ "--f": farbe(i) } as CSSProperties}
            role="list"
            aria-label={g.name}
            onDragOver={(e) => {
              if (!ziehen) return;
              e.preventDefault();
              setAblage(g.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setAblage(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setAblage(null);
              if (ziehen) onGruppe(ziehen, g.id);
              setZiehen(null);
            }}
          >
            {g.lernziele.map((id) => {
              const z = zielVon.get(id);
              if (!z) return null;
              return (
                <div
                  key={id}
                  data-eintrag={id}
                  className="netz-eintrag"
                  role="listitem"
                  tabIndex={0}
                  draggable
                  title={t("netz.zuordnung_hinweis")}
                  onDragStart={(e) => {
                    setZiehen(id);
                    e.dataTransfer.setData("text/plain", id);
                  }}
                  onDragEnd={() => {
                    setZiehen(null);
                  }}
                  onKeyDown={(e) => {
                    const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
                    const neu = plan.gruppen[i + d];
                    if (d === 0 || !neu) return;
                    e.preventDefault();
                    onGruppe(id, neu.id);
                    window.setTimeout(() => {
                      document.querySelector<HTMLElement>(`[data-eintrag="${id}"]`)?.focus();
                    }, 0);
                  }}
                >
                  <b>{z.kurznummer}</b> {z.wortlaut}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="netz-zuordnung-fuss">
        <span className="netz-leise">{t("netz.zuordnung_hinweis")}</span>
        <button type="button" className="netz-zu" title={t("netz.schliessen")} aria-label={t("netz.schliessen")} onClick={props.schliessen}>
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
}
