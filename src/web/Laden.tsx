import { useEffect, useState, type CSSProperties } from "react";
import type { LadenStand } from "../shared/schemas";
import { THEME_GRUPPEN, THEME_IDS, THEMES, type Theme, type ThemeId } from "../shared/themes";
import { themeEinschalten, themeKaufen } from "./api";
import { DialogHintergrund } from "./DialogHintergrund";
import { Icon } from "./Icon";
import { useT } from "./sprache";
import { themeAnwenden } from "./theme";
import { SockenSymbol } from "./TurnyFigur";

/**
 * Ticket 748, entschieden am 31.12.2026 vom Gründer: Turnys Laden. An Wäscheleinen hängen Miniaturen der Themes mit
 * Preisschild. Ein Klick probiert ein Theme an, Kaufen kostet Socken. Der Laden steht unten, die Seite darüber zeigt es.
 */
export function Laden(props: LadenStand & { geaendert: (stand: LadenStand) => void; schliessen: () => void; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { theme, themes, sockenImBesitz } = props;
  const [probe, setProbe] = useState<ThemeId>(theme);
  const [wartet, setWartet] = useState(false);
  useEffect(() => {
    themeAnwenden(probe);
    return () => {
      themeAnwenden(theme);
    };
  }, [probe, theme]);

  const gehoertDir = (id: ThemeId) => id === "turned" || themes.includes(id);
  const fehlen = THEMES[probe].preis - sockenImBesitz;

  async function nehmen() {
    setWartet(true);
    const ergebnis = await (gehoertDir(probe) ? themeEinschalten(probe) : themeKaufen(probe));
    setWartet(false);
    if (ergebnis.ok) props.geaendert(ergebnis.wert);
    else props.melden(t("fehler.allgemein"), true);
  }

  return (
    <DialogHintergrund
      className="laden-hintergrund"
      beiEscape={props.schliessen}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.schliessen();
      }}
    >
      <div className="laden" role="dialog" aria-modal="true" aria-label={t("laden.titel")}>
        <div className="laden-kopf">
          <h2>{t("laden.titel")}</h2>
          <span className="laden-besitz" title={t("profil.socken_gesamt", { n: String(sockenImBesitz) })}>
            <SockenSymbol hoehe={22} />
            <span aria-hidden="true">{String(sockenImBesitz)}</span>
            <span className="nur-vorlesen">{t("profil.socken_gesamt", { n: String(sockenImBesitz) })}</span>
          </span>
          <button type="button" className="icon-knopf" title={t("laden.schliessen")} aria-label={t("laden.schliessen")} onClick={props.schliessen}>
            <Icon name="close" groesse={20} />
          </button>
        </div>
        <div className="laden-leinen">
          {THEME_GRUPPEN.map((gruppe) => (
            <section key={gruppe}>
              <h3>{t(`laden.gruppe.${gruppe}`)}</h3>
              <ul className="laden-leine">
                {THEME_IDS.filter((id) => THEMES[id].gruppe === gruppe).map((id) => (
                  <li key={id}>
                    <button
                      type="button"
                      aria-pressed={id === probe}
                      onClick={() => {
                        setProbe(id);
                      }}
                    >
                      <i className="laden-klammer" />
                      <i className="laden-klammer rechts" />
                      <Miniatur theme={THEMES[id]} />
                      {gehoertDir(id) ? (
                        <span className="laden-schild meins">{t(id === theme ? "laden.an" : "laden.meins")}</span>
                      ) : (
                        <span className="laden-schild">
                          <SockenSymbol hoehe={13} />
                          <span aria-hidden="true">{String(THEMES[id].preis)}</span>
                          <span className="nur-vorlesen">{t("laden.preis", { n: String(THEMES[id].preis) })}</span>
                        </span>
                      )}
                      <span>{t(`theme.${id}`)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="laden-fuss">
          <p aria-live="polite">
            <strong>{t(`theme.${probe}`)}</strong>
            {t(`theme.${probe}.satz`)}
          </p>
          <button type="button" className="haupt" disabled={wartet || probe === theme || (!gehoertDir(probe) && fehlen > 0)} onClick={() => void nehmen()}>
            {probe === theme
              ? t("laden.eingeschaltet")
              : gehoertDir(probe)
                ? t("laden.einschalten")
                : fehlen > 0
                  ? t(fehlen === 1 ? "laden.fehlt_eine" : "laden.fehlen", { n: String(fehlen) })
                  : t("laden.kaufen", { n: String(THEMES[probe].preis) })}
          </button>
        </div>
      </div>
    </DialogHintergrund>
  );
}

/** Die Seite im Kleinen: Leiste oben, Seitenleiste, eine Karte mit Zeilen und Knopf. */
function Miniatur({ theme: th }: { theme: Theme }) {
  const t = useT();
  const { form } = th;
  // Ticket 762: Ecken, Ränder und Schatten gleich wie auf der Seite, nur halb so gross.
  const halb = (wert: string) => wert.replace(/(\d+)px/g, (_, zahl: string) => `${String(Number(zahl) / 2)}px`);
  const kasten: CSSProperties = form
    ? { background: form.deckend === undefined ? th.flaeche : `color-mix(in srgb, ${th.flaeche} ${String(form.deckend)}%, transparent)`, border: halb(form.rahmen), borderRadius: halb(form.ecken[2]), boxShadow: halb(form.schatten) }
    : { background: th.flaeche, border: `1px solid ${th.rand}` };
  return (
    <span className="laden-mini" style={{ background: th.muster ? `${th.muster}, ${th.grund}` : th.grund }} aria-hidden="true">
      <i style={{ inset: "0 0 auto", height: 10, borderRadius: 0, background: th.kopf }} />
      <i style={{ left: 5, top: 15, width: 20, height: 42, ...kasten }} />
      <i style={{ left: 8, top: 20, width: 13, height: 2, background: th.leise }} />
      <i style={{ left: 8, top: 26, width: 10, height: 2, background: th.leise }} />
      <i style={{ left: 30, top: 15, width: 46, height: form ? 38 : 30, ...kasten }} />
      {form ? (
        <>
          <b style={{ color: th.text, fontFamily: form.titel.schrift ?? "var(--schrift)", fontWeight: form.titel.staerke, letterSpacing: form.titel.weite, textTransform: form.titel.gross ? "uppercase" : undefined }}>{t("laden.mini")}</b>
          <i style={{ left: 37, top: 33, width: 32, height: 2, background: th.leise }} />
          <i style={{ left: 37, top: 39, width: 18, height: 8, background: th.akzent, borderRadius: halb(form.ecken[1]), boxShadow: halb(form.schattenKnopf) }} />
        </>
      ) : (
        <>
          <i style={{ left: 34, top: 20, width: 28, height: 3, background: th.text }} />
          <i style={{ left: 34, top: 27, width: 36, height: 2, background: th.leise }} />
          <i style={{ left: 34, top: 34, width: 16, height: 7, background: th.akzent }} />
        </>
      )}
    </span>
  );
}
