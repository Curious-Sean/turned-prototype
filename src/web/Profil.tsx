import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { LERNZEITZIEL_GRENZEN, type Freund, type Lernzeitziel, type OffeneEinladung, type Profil, type ZielWahl } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { blockieren, einladungAnlegen, einladungenLaden, einladungWiderrufen, freundeLaden, lernzeitzielAendern } from "./api";
import { Platzhalter } from "./Attrappe";
import { SCHAUFENSTER } from "./fassung";
import { useSprache, useT } from "./sprache";
import { useEinstellungen } from "./Einstellungen";
import { Turny } from "./Turny";
import { Icon } from "./Icon";
import { Schachfigur } from "./Schachfigur";
import { gedaechtnisLesen, gedaechtnisSchreiben, passendeSaetze, satzWaehlen, type Satz } from "./turny-satz";
import { SockenSymbol } from "./TurnyFigur";
import { eintragZu, montagVon, RueckblickKasten, stufeText, useTagebuch, type TagebuchWahl } from "./Tagebuch";
import { kalenderwoche } from "../shared/termine";
import { DialogHintergrund } from "./DialogHintergrund";
import { Zurueck } from "./Zurueck";

// Ticket 38: Streak, Heatmap, Lernzeitziel und XP wie die Ansicht "Streak" im Mockup. Die Zahlen rechnet der Server
// (GET /api/profil), hier steht nur die Anzeige.
// Ticket 39: unter "Freunde · diese Woche" stehen die Freunde mit Streak und XP (04-oberflaeche.md, "Freunde"). Ticket 182:
// dazu die XP von heute und ob ihr Lernzeitziel erreicht ist, ohne das Ziel selbst. "+" erzeugt einen Einladungslink statt "Jemandem folgen" (00-ueberblick.md, "Freunde"). Ein Klick auf einen
// Freund öffnet seinen XP-Verlauf mit "Blockieren".

type T = ReturnType<typeof useT>;

/** Zahl mit Tausendertrennung der Sprache, wie "1’480". */
function zahl(sprache: string, n: number): string {
  return new Intl.NumberFormat(sprache === "de" ? "de-CH" : "en").format(n);
}

/** Minuten als Stunden mit einer Stelle, wie im Mockup: auf Deutsch mit Komma. */
function stunden(sprache: string, minuten: number): string {
  const wert = String(Math.round(minuten / 6) / 10);
  return sprache === "de" ? wert.replace(".", ",") : wert;
}

/** "Do 10.12." aus einem Tag im Format JJJJ-MM-TT. */
function tagKurz(t: T, tag: string): string {
  const d = new Date(`${tag}T12:00:00Z`);
  const wochentag = t(`profil.wochentag.${String(d.getUTCDay())}` as Schluessel);
  return `${wochentag} ${String(d.getUTCDate())}.${String(d.getUTCMonth() + 1)}.`;
}

/** Ein Tag vor `tag`, im Format JJJJ-MM-TT. */
function tagDavor(tag: string, tage: number): string {
  const d = new Date(`${tag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - tage);
  return d.toISOString().slice(0, 10);
}

function zielText(t: T, sprache: string, ziel: Lernzeitziel): string {
  return ziel.art === "woche"
    ? t("profil.ziel_woche_text", { stunden: stunden(sprache, ziel.minuten) })
    : t("profil.ziel_tag_text", { minuten: String(ziel.minuten) });
}

function prozent(stand: number, ziel: number): number {
  return Math.min(100, Math.floor((stand / ziel) * 100));
}

/** Ob das Ziel erreicht ist, das für die Person gilt. null: Es zählt nur der Plan, und heute ist nichts geplant (Ticket 661). */
function zielErreicht({ zielWahl, plan, ziel, zielStand }: Profil): boolean | null {
  if (zielWahl === "plan") return plan && plan.gelernt >= plan.geplant;
  return zielStand >= ziel.minuten;
}

/** Der heutige Tag: der letzte der Heatmap, der nicht in der Zukunft liegt. */
function heute(profil: Profil): string {
  return profil.heatmap.findLast((h) => h.minuten !== null)?.tag ?? profil.heatmap[0]?.tag ?? "";
}

/**
 * Ticket 348, entschieden am 21.12.2026 vom Gründer: Turnys Satz hängt vom Streak ab, "1 Tage" kommt nicht vor.
 * Ticket 354: Je Stufe gibt es mehrere Sätze, dazu Sätze zu Themen, Prüfungen und Meilensteinen, siehe turny-satz.ts.
 */
function useTurnySatz(profil: Profil | null): Satz | null {
  const wahl = useMemo(
    () => (profil ? satzWaehlen(passendeSaetze(profil), heute(profil), gedaechtnisLesen()) : null),
    [profil],
  );
  useEffect(() => {
    if (wahl) gedaechtnisSchreiben(wahl.gedaechtnis);
  }, [wahl]);
  return wahl?.satz ?? null;
}

/** Oben auf der Übersicht: Flamme, Streak und alle XP. Öffnet die Ansicht "Streak". Ticket 269: ohne Streak nur die XP. */
export function StreakKnopf(props: { profil: Profil | null; oeffnen: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const { streakAnzeigen } = useEinstellungen();
  const name = t(streakAnzeigen ? "profil.oeffnen" : "profil.oeffnen_ohne_streak");
  return (
    <button type="button" className="streak-knopf" onClick={props.oeffnen} title={name} aria-label={name}>
      {streakAnzeigen && (
        <>
          <Icon name="local_fire_department-fill" groesse={24} className="flamme" />
          <span className="zahl">{props.profil ? String(props.profil.streak) : "–"}</span>
          <span className="streak-einheit">{t(props.profil?.streak === 1 ? "profil.streak_einheit_eins" : "profil.streak_einheit")}</span>
        </>
      )}
      <span className="zahl xp">{props.profil ? zahl(sprache, props.profil.xpGesamt) : "–"}</span>
      <span className="xp-einheit">{t("profil.xp_einheit")}</span>
    </button>
  );
}

/** Die Ansicht "Streak": Streak mit Turny, Heatmap, Ziel, eigene Zeile unter Freunde und XP-Verlauf. */
export function Profilseite(props: {
  profil: Profil | null;
  geaendert: () => void;
  zurueck: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  schachOeffnen: () => void;
  /** Ticket 748: Turnys Laden. */
  ladenOeffnen: () => void;
}) {
  const t = useT();
  /** Ticket 601: der Rückblick, der unter der Heatmap offen steht. */
  const [rueckblick, setRueckblick] = useState<TagebuchWahl | null>(null);
  /** Wessen XP-Verlauf offen ist: der eigene oder der eines Freundes. */
  const [verlauf, setVerlauf] = useState<"du" | Freund | null>(null);
  const [freunde, setFreunde] = useState<Freund[]>([]);
  const freundeNeuLaden = useCallback(async () => {
    const ergebnis = await freundeLaden();
    if (ergebnis.ok) setFreunde(ergebnis.wert);
  }, []);
  useEffect(() => {
    void freundeNeuLaden();
  }, [freundeNeuLaden]);
  const [zielOffen, setZielOffen] = useState(false);
  // Ticket 348: Die Gesamtzahl der fertigen Socken steht nicht mehr neben Turny. Ticket 353, entschieden am 21.12.2026
  // vom Gründer: Sie steht als Sockensymbol mit Zahl rechts neben dem Streak. Ticket 465, entschieden am 24.12.2026 vom
  // Gründer: immer, auch wenn die Heatmap Minuten zeigt.
  // Ticket 385: Die Zahl zeigt die Socken im Besitz, die Heatmap weiter alle gestrickten.
  const { streakAnzeigen, stricken } = useEinstellungen();
  const [heatmapArt, setHeatmapArt] = useState<"minuten" | "socken">("minuten");
  const { profil } = props;
  const satz = useTurnySatz(profil);
  if (!profil) return <main className="streak-seite" />;
  const n = String(profil.streak);
  return (
    <main className="streak-seite">
      <Zurueck ziel="profil.zurueck" zurueck={props.zurueck} />
      <div className="streak-kopf">
        {streakAnzeigen && (
          <>
            <Icon name="local_fire_department-fill" groesse={24} className="flamme" />
            <span className="streak-tage">{profil.streak === 1 ? t("profil.tag_eins") : t("profil.tage", { n })}</span>
          </>
        )}
        {stricken && (
          <button type="button" className="streak-socken" title={`${t("profil.socken_gesamt", { n: String(profil.sockenImBesitz) })}. ${t("laden.oeffnen")}`} onClick={props.ladenOeffnen}>
            <SockenSymbol hoehe={30} />
            <span className="streak-tage" aria-hidden="true">
              {String(profil.sockenImBesitz)}
            </span>
            <span className="nur-vorlesen">{`${t("profil.socken_gesamt", { n: String(profil.sockenImBesitz) })}. ${t("laden.oeffnen")}`}</span>
          </button>
        )}
        <span className="luecke" />
        {/* Ticket 348: Turny und Blase stehen oben bündig, so sitzt der Zipfel auf Höhe von Turnys Mund. */}
        <span className="streak-turny">
          <Turny hoehe={44} />
          {streakAnzeigen && satz && <span className="streak-blase">{t(satz.schluessel, satz.werte)}</span>}
        </span>
      </div>
      {verlauf === "du" ? (
        <XpVerlauf profil={profil} schliessen={() => { setVerlauf(null); }} />
      ) : verlauf ? (
        <FreundVerlauf
          profil={profil}
          freund={verlauf}
          schliessen={() => { setVerlauf(null); }}
          blockiert={(name) => {
            setVerlauf(null);
            props.melden(t("freunde.blockiert", { name }));
            void freundeNeuLaden();
          }}
          melden={props.melden}
        />
      ) : (
        <>
          <section className="streak-karte streak-oben">
            <Heatmap profil={profil} art={heatmapArt} setArt={setHeatmapArt} rueckblick={rueckblick} oeffnen={setRueckblick} />
            <Ziel profil={profil} setzen={() => { setZielOffen(true); }} />
            {rueckblick && (
              <RueckblickKasten
                wahl={rueckblick}
                heute={heute(profil)}
                waehlen={setRueckblick}
                geloescht={() => { props.melden(t("loeschen.geloescht")); }}
              />
            )}
          </section>
          <Freunde profil={profil} freunde={freunde} oeffnen={setVerlauf} melden={props.melden} />
          <section className="streak-karte schach-kasten" aria-labelledby="schach-titel">
            <span className="schach-symbol" aria-hidden="true">
              <Schachfigur art="n" weiss={false} />
            </span>
            <h2 id="schach-titel">{t("schach.titel")}</h2>
            <button type="button" className="haupt" onClick={props.schachOeffnen}>
              {t("schach.spielen")}
            </button>
          </section>
        </>
      )}
      {zielOffen && (
        <ZielFenster
          ziel={profil.ziel}
          wahl={profil.zielWahl}
          schliessen={() => { setZielOffen(false); }}
          gespeichert={(text) => {
            setZielOffen(false);
            props.melden(text);
            props.geaendert();
          }}
          melden={props.melden}
        />
      )}
    </main>
  );
}

/** Farbe eines Tages nach aktiven Minuten, Stufen wie im Mockup. */
function farbe(minuten: number | null): string {
  if (minuten === null) return "transparent";
  if (minuten === 0) return "var(--linie)";
  if (minuten < 20) return "var(--gruen-rand)";
  if (minuten < 40) return "color-mix(in srgb, var(--gruen-hell) 56%, var(--flaeche))";
  return "var(--gruen-hell)";
}

/** Ticket 307: Farbe eines Tages nach fertigen Socken, in denselben Stufen wie die Minuten. */
function sockenFarbe(n: number | null): string {
  if (n === null) return "transparent";
  if (n === 0) return "var(--linie)";
  if (n === 1) return "var(--gruen-rand)";
  if (n === 2) return "color-mix(in srgb, var(--gruen-hell) 56%, var(--flaeche))";
  return "var(--gruen-hell)";
}

/**
 * Ticket 307, entschieden am 21.12.2026 vom Gründer: Mit "Turny strickt Socken" (Ticket 469) schaltet die Person die Heatmap zwischen
 * aktiven Minuten und fertigen Socken pro Tag um. Ohne die Einstellung zeigt sie nur Minuten.
 *
 * Ticket 582: Der Hinweis zeigt auch Stufe und Satz aus dem Tagebuch, ein Punkt markiert Tage mit Eintrag.
 * Ticket 601: Ein Tag und die Nummer einer Woche darunter öffnen den Rückblick unter der Heatmap.
 */
function Heatmap(props: {
  profil: Profil;
  art: "minuten" | "socken";
  setArt: (art: "minuten" | "socken") => void;
  rueckblick: TagebuchWahl | null;
  oeffnen: (wahl: TagebuchWahl | null) => void;
}) {
  const t = useT();
  const { stricken } = useEinstellungen();
  const { art, setArt } = props;
  const socken = stricken && art === "socken";
  const [gezeigt, setGezeigt] = useState<number | null>(null);
  /** Ticket 607: Am Handy zeigt das erste Antippen nur die Wochenzahlen, ein Tipp daneben blendet sie aus. */
  const [angetippt, setAngetippt] = useState(false);
  const flaeche = useRef<HTMLDivElement>(null);
  const tage = props.profil.heatmap;
  const tagebuch = useTagebuch();
  const hatTage = tagebuch.some((e) => e.tagebuch?.art === "tag");
  const block = useRef<HTMLDivElement>(null);
  const bisHeute = tage.filter((h) => h.minuten !== null);
  const summe = bisHeute.reduce((a, h) => a + (h.minuten ?? 0), 0);
  const sockenSumme = props.profil.sockenTage.reduce<number>((a, n) => a + (n ?? 0), 0);
  const heuteTag = heute(props.profil);
  const eintrag = (i: number) => eintragZu(tagebuch, "tag", tage[i]?.tag ?? "");
  const lernen = (i: number) => {
    const h = tage[i];
    if (!h || h.minuten === null) return "";
    if (socken) {
      const n = props.profil.sockenTage[i] ?? 0;
      const tag = tagKurz(t, h.tag);
      return n === 0 ? t("profil.tag_keine_socke", { tag }) : n === 1 ? t("profil.tag_socke", { tag }) : t("profil.tag_socken", { tag, n: String(n) });
    }
    return h.minuten > 0
      ? t("profil.tag_gelernt", { tag: tagKurz(t, h.tag), minuten: String(h.minuten) })
      : t("profil.tag_nicht", { tag: tagKurz(t, h.tag) });
  };
  const text = (i: number) => {
    const stufe = eintrag(i)?.stufe ?? null;
    return stufe === null ? lernen(i) : `${lernen(i)} · ${stufeText(t, stufe)}`;
  };
  const satz = gezeigt === null ? "" : (eintrag(gezeigt)?.satz ?? "");
  const offen = (art: TagebuchWahl["art"], datum: string) => props.rueckblick?.art === art && props.rueckblick.datum === datum;
  /** Ein zweiter Klick schliesst den Rückblick wieder. */
  const umschalten = (art: TagebuchWahl["art"], datum: string) => { props.oeffnen(offen(art, datum) ? null : { art, datum }); };
  const wochen = tage.filter((h, i) => i % 7 === 0 && h.tag <= heuteTag).map((h) => montagVon(h.tag));
  /** Ein Feld ist mit Tab erreichbar, die Pfeile gehen von dort weiter: hoch und runter ein Tag, seitlich eine Woche. */
  const mitTab = gezeigt ?? bisHeute.length - 1;
  const pfeil = (ereignis: KeyboardEvent, i: number) => {
    const schritt = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[ereignis.key];
    if (schritt === undefined) return;
    ereignis.preventDefault();
    block.current?.querySelector<HTMLButtonElement>(`[data-feld="${String(i + schritt)}"]`)?.focus();
  };
  const wochenDa = angetippt || props.rueckblick !== null;
  useEffect(() => {
    if (!angetippt) return;
    const daneben = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !flaeche.current?.contains(e.target)) setAngetippt(false);
    };
    document.addEventListener("pointerdown", daneben);
    return () => { document.removeEventListener("pointerdown", daneben); };
  }, [angetippt]);
  /** Ohne Überfahren fängt der erste Tipp auf Raster oder Wochen den Klick ab. Die Tastatur (detail 0) geht durch. */
  const ersterTipp = (e: MouseEvent) => {
    if (wochenDa || e.detail === 0 || !window.matchMedia("(hover: none)").matches) return;
    if (!(e.target instanceof Element) || !e.target.closest(".heatmap-raster, .heatmap-wochen")) return;
    e.preventDefault();
    e.stopPropagation();
    setGezeigt(null);
    setAngetippt(true);
  };
  return (
    <div
      className="heatmap-block"
      ref={block}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setGezeigt(null);
      }}
    >
      <div className={wochenDa ? "heatmap wochen-da" : "heatmap"} ref={flaeche} onClickCapture={ersterTipp} onPointerLeave={(e) => { if (e.pointerType === "mouse") setGezeigt(null); }}>
        <div className="heatmap-tage" aria-hidden="true">
          <span>{t("profil.wochentag.1")}</span>
          <span />
          <span>{t("profil.wochentag.3")}</span>
          <span />
          <span>{t("profil.wochentag.5")}</span>
          <span />
          <span>{t("profil.wochentag.0")}</span>
        </div>
        {/* Ticket 353: Der Umschalter steht über dem Raster, seine linke Kante bündig mit dessen linker Kante. */}
        <div className="heatmap-rechts">
          {stricken && (
            <div className="wahl heatmap-wahl" role="radiogroup" aria-label={t("profil.ansicht")}>
              {(["minuten", "socken"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  role="radio"
                  aria-checked={art === w}
                  className={art === w ? "an" : undefined}
                  onClick={() => {
                    setArt(w);
                  }}
                >
                  {t(w === "minuten" ? "profil.ansicht_minuten" : "profil.ansicht_socken")}
                </button>
              ))}
            </div>
          )}
          <ul className="heatmap-raster" aria-label={t(socken ? "profil.heatmap_socken" : "profil.heatmap")}>
            {tage.map((h, i) => (
              <li
                key={h.tag}
                className={[h.tag === heuteTag ? "heute" : "", eintrag(i) ? "mit-eintrag" : "", offen("tag", h.tag) ? "gewaehlt" : ""].filter(Boolean).join(" ") || undefined}
                style={{ background: socken ? sockenFarbe(props.profil.sockenTage[i] ?? null) : farbe(h.minuten) }}
              >
                {h.minuten !== null && (
                  <button
                    type="button"
                    data-feld={i}
                    tabIndex={i === mitTab ? 0 : -1}
                    aria-label={[text(i), eintrag(i)?.satz].filter(Boolean).join(". ")}
                    onPointerEnter={(e) => { if (e.pointerType === "mouse") setGezeigt(i); }}
                    onFocus={() => { setGezeigt(i); }}
                    onKeyDown={(e) => {
                      pfeil(e, i);
                    }}
                    onClick={() => {
                      setGezeigt(i);
                      umschalten("tag", h.tag);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="heatmap-wochen">
            {wochen.map((montag, i) => {
              const name = t("tagebuch.woche_oeffnen", { nr: String(kalenderwoche(montag)) });
              return (
                <button
                  key={montag}
                  type="button"
                  data-woche={i}
                  tabIndex={i === wochen.length - 1 ? 0 : -1}
                  className={[eintragZu(tagebuch, "woche", montag) ? "mit-eintrag" : "", offen("woche", montag) ? "gewaehlt" : ""].filter(Boolean).join(" ") || undefined}
                  title={name}
                  aria-label={name}
                  aria-pressed={offen("woche", montag)}
                  onKeyDown={(e) => {
                    const schritt = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                    if (schritt === undefined) return;
                    e.preventDefault();
                    block.current?.querySelector<HTMLButtonElement>(`[data-woche="${String(i + schritt)}"]`)?.focus();
                  }}
                  onClick={() => { umschalten("woche", montag); }}
                >
                  {kalenderwoche(montag)}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <span className="klein leise">
        {gezeigt !== null && text(gezeigt)
          ? text(gezeigt)
          : socken
            ? t("profil.socken_summe", { n: String(sockenSumme) })
            : t("profil.durchschnitt", { minuten: String(Math.round(summe / Math.max(bisHeute.length, 1))) })}
      </span>
      {hatTage && (
        <div className="heatmap-hinweis klein">
          {satz !== "" && <span className="heatmap-satz">{satz}</span>}
          {gezeigt === null && <span className="leise heatmap-legende">{t("tagebuch.legende")}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * Ticket 661, entschieden am 29.12.2026 vom Gründer: zuerst das Routineziel, das Minimum für jeden Tag. Ist es erreicht,
 * folgt der Plan von heute. Mit "Nur der Plan zählt" steht nur der Plan da.
 */
function Ziel(props: { profil: Profil; setzen: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const { ziel, zielStand, zielWahl, plan } = props.profil;
  const nurPlan = zielWahl === "plan";
  const planZeigen = plan !== null && (nurPlan || zielStand >= ziel.minuten);
  const wert = planZeigen ? prozent(plan.gelernt, plan.geplant) : prozent(zielStand, ziel.minuten);
  return (
    <section className="ziel-karte" aria-labelledby="ziel-titel">
      <div className="ziel-kopf">
        <span id="ziel-titel" className="abschnitt-titel">
          {t(nurPlan ? "profil.planungsziel" : "profil.ziel")}
        </span>
        <button type="button" className="symbol gruen-symbol" onClick={props.setzen} title={t("profil.ziel_setzen")} aria-label={t("profil.ziel_setzen")}>
          <Icon name="edit" groesse={19} />
        </button>
      </div>
      {!nurPlan && <span className="ziel-text">{zielText(t, sprache, ziel)}</span>}
      {(planZeigen || !nurPlan) && (
        <div className="ziel-balken" role="progressbar" aria-labelledby="ziel-titel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={wert}>
          <div style={{ width: `${String(wert)}%` }} />
        </div>
      )}
      <span className="klein leise">
        {planZeigen
          ? `${nurPlan ? "" : `${t("profil.routineziel_erreicht")} `}${t("profil.plan_stand", { stand: String(plan.gelernt), ziel: String(plan.geplant) })}`
          : nurPlan
          ? t("profil.plan_keiner")
          : ziel.art === "woche"
          ? t("profil.ziel_stand_woche", { stand: stunden(sprache, zielStand), ziel: stunden(sprache, ziel.minuten) })
          : t("profil.ziel_stand_tag", { stand: String(zielStand), ziel: String(ziel.minuten) })}
      </span>
    </section>
  );
}

/** XP der letzten 7 Tage, heute zuletzt. */
function xpWoche(profil: Profil): number {
  return profil.xpTage.slice(7).reduce((a, b) => a + b, 0);
}

function Freunde(props: { profil: Profil; freunde: Freund[]; oeffnen: (wer: "du" | Freund) => void; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const { streakAnzeigen } = useEinstellungen();
  const p = props.profil;
  const erreicht = zielErreicht(p);
  const letzter = heute(p);
  const eigeneXp = xpWoche(p);
  // Gemeinsamer Massstab der Balken wie im Mockup: der höchste Tag aller Zeilen.
  const max = Math.max(1, ...p.xpTage.slice(7), ...props.freunde.flatMap((f) => f.xpTage.slice(7)));
  // Rang nach Wochen-XP wie im Mockup.
  const zeilen: ("du" | Freund)[] = ["du" as const, ...props.freunde].sort(
    (x, y) => (y === "du" ? eigeneXp : y.xpWoche) - (x === "du" ? eigeneXp : x.xpWoche),
  );
  const balken = (tage: number[]) =>
    tage.slice(7).map((xp, i) => {
      const tag = tagKurz(t, tagDavor(letzter, 6 - i));
      return <span key={i} title={`${tag} · ${String(xp)} XP`} style={{ height: `${String(Math.max(2, (xp / max) * 100))}%` }} />;
    });
  return (
    <section className="streak-karte" aria-labelledby="freunde-titel">
      {/* Ticket 698: Die App hat nur ein Konto. Die eigene Zeile mit dem XP-Verlauf bleibt. */}
      {SCHAUFENSTER ? (
        <Einladen melden={props.melden} />
      ) : (
        <>
          <h2 id="freunde-titel">{t("profil.freunde")}</h2>
          <Platzhalter attrappe="freunde" icon="person_add" text={t("freunde.einladen")} />
        </>
      )}
      {zeilen.map((z, i) =>
        z === "du" ? (
          <button key="du" type="button" className="freund-zeile du" onClick={() => { props.oeffnen("du"); }} title={t("profil.xp_oeffnen")}>
            <span className="rang">{String(i + 1)}</span>
            <span className="freund-name">
              <span>{t("profil.du")}</span>
              {erreicht !== null && (
                <span className={erreicht ? "klein erreicht" : "klein leise"}>
                  <Icon name={erreicht ? "check_circle" : "radio_button_unchecked"} groesse={14} />
                  {p.zielWahl === "plan" ? t("profil.planungsziel") : t("profil.ziel_zeile", { ziel: zielText(t, sprache, p.ziel) })} ·{" "}
                  {erreicht ? t("profil.ziel_erreicht") : t("profil.ziel_nicht_erreicht")}
                </span>
              )}
            </span>
            {streakAnzeigen && (
              <span className="freund-streak" title={t("profil.streak")}>
                <Icon name="local_fire_department-fill" groesse={16} className="flamme" />
                {String(p.streak)}
              </span>
            )}
            <span className="freund-xp">{t("profil.xp", { xp: zahl(sprache, eigeneXp) })}</span>
            <span className="mini-balken" aria-hidden="true">
              {balken(p.xpTage)}
            </span>
          </button>
        ) : (
          <button key={z.benutzername} type="button" className="freund-zeile" onClick={() => { props.oeffnen(z); }} title={t("profil.xp_oeffnen")}>
            <span className="rang">{String(i + 1)}</span>
            <span className="freund-name">
              <span>{z.benutzername}</span>
              {z.zielErreicht !== null && (
                <span className={z.zielErreicht ? "klein erreicht" : "klein leise"}>
                  <Icon name={z.zielErreicht ? "check_circle" : "radio_button_unchecked"} groesse={14} />
                  {z.zielErreicht ? t("freunde.ziel_erreicht") : t("freunde.ziel_nicht_erreicht")}
                </span>
              )}
            </span>
            <span className="freund-streak" title={t("profil.streak")}>
              <Icon name="local_fire_department-fill" groesse={16} className="flamme" />
              {String(z.streak)}
            </span>
            <span className="freund-xp">{t("profil.xp", { xp: zahl(sprache, z.xpWoche) })}</span>
            <span className="mini-balken" aria-hidden="true">
              {balken(z.xpTage)}
            </span>
          </button>
        ),
      )}
    </section>
  );
}

/** Titel mit "+": erzeugt einen Einladungslink, zeigt ihn zum Kopieren und die offenen Einladungen zum Widerrufen. */
function Einladen(props: { melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [link, setLink] = useState<string | null>(null);
  const [offen, setOffen] = useState<OffeneEinladung[]>([]);

  async function offeneLaden() {
    const ergebnis = await einladungenLaden();
    if (ergebnis.ok) setOffen(ergebnis.wert);
  }
  useEffect(() => {
    void offeneLaden();
  }, []);

  async function einladen() {
    const ergebnis = await einladungAnlegen();
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setLink(`${window.location.origin}/einladung/${ergebnis.wert.token}`);
    await offeneLaden();
  }

  async function widerrufen(id: string) {
    const ergebnis = await einladungWiderrufen(id);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setLink(null);
    props.melden(t("freunde.widerrufen_erledigt"));
    await offeneLaden();
  }

  const datum = (iso: string) =>
    new Intl.DateTimeFormat(sprache === "de" ? "de-CH" : "en", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }).format(
      new Date(iso),
    );

  return (
    <>
      <div className="vorbilder-kopf">
        <h2 id="freunde-titel">{t("profil.freunde")}</h2>
        <button type="button" className="symbol gruen-symbol" onClick={() => void einladen()} title={t("freunde.einladen")} aria-label={t("freunde.einladen")}>
          <Icon name="person_add" groesse={22} />
        </button>
      </div>
      {link && (
        <div className="einladung-link">
          <input readOnly value={link} aria-label={t("freunde.link")} onFocus={(e) => { e.target.select(); }} />
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(link).then(() => { props.melden(t("freunde.kopiert")); });
            }}
          >
            {t("freunde.kopieren")}
          </button>
          <span className="klein leise">{t("freunde.link_hinweis")}</span>
        </div>
      )}
      {offen.map((e) => (
        <div key={e.id} className="einladung-offen klein leise">
          <span>{t("freunde.offen", { datum: datum(e.gueltigBis) })}</span>
          <button type="button" onClick={() => void widerrufen(e.id)}>
            {t("freunde.widerrufen")}
          </button>
        </div>
      ))}
    </>
  );
}

/** XP-Verlauf eines Freundes, 14 Tage wie der eigene. Darunter "Blockieren" mit Rückfrage. */
function FreundVerlauf(props: {
  profil: Profil;
  freund: Freund;
  schliessen: () => void;
  blockiert: (name: string) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const [fragen, setFragen] = useState(false);
  const f = props.freund;
  const letzter = heute(props.profil);
  const tage = f.xpTage;
  const max = Math.max(1, ...tage);
  const name = f.benutzername;

  async function jaBlockieren() {
    const ergebnis = await blockieren(name);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    props.blockiert(name);
  }

  return (
    <section className="streak-karte">
      <Zurueck ziel="profil.xp_zurueck" zurueck={props.schliessen} />
      <div className="xp-kopf">
        <h2>{t("freunde.xp_verlauf", { name })}</h2>
        <span className="klein leise">{t("profil.xp_woche", { xp: zahl(sprache, f.xpWoche) })}</span>
      </div>
      <ul className="xp-balken" aria-label={t("freunde.xp_verlauf", { name })}>
          {tage.map((xp, i) => {
            const tag = tagDavor(letzter, 13 - i);
            const wochentag = t(`profil.wochentag.${String(new Date(`${tag}T12:00:00Z`).getUTCDay())}` as Schluessel);
            return (
              <li key={tag} title={`${tagKurz(t, tag)} · ${String(xp)} XP`} className={i === 13 ? "heute" : undefined}>
                <span className="xp-wert">{xp ? String(xp) : ""}</span>
                <span className="xp-saeule">
                  <span style={{ height: `${String((xp / max) * 100)}%` }} />
                </span>
                <span className="xp-tag">{wochentag}</span>
              </li>
            );
          })}
        </ul>
      {fragen ? (
        <div className="blockieren-frage">
          <span>{t("freunde.blockieren_frage", { name })}</span>
          <div className="knoepfe">
            <button type="button" onClick={() => { setFragen(false); }}>
              {t("freunde.abbrechen")}
            </button>
            <button type="button" className="gefahr" onClick={() => void jaBlockieren()}>
              {t("freunde.blockieren_ja")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="blockieren" onClick={() => { setFragen(true); }}>
          {t("freunde.blockieren")}
        </button>
      )}
    </section>
  );
}

function XpVerlauf(props: { profil: Profil; schliessen: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const p = props.profil;
  const letzter = heute(p);
  const max = Math.max(1, ...p.xpTage);
  return (
    <section className="streak-karte">
      <Zurueck ziel="profil.xp_zurueck" zurueck={props.schliessen} />
      <div className="xp-kopf">
        <h2>{t("profil.xp_verlauf")}</h2>
        <span className="klein leise">{t("profil.xp_woche", { xp: zahl(sprache, xpWoche(p)) })}</span>
      </div>
      <ul className="xp-balken" aria-label={t("profil.xp_verlauf")}>
        {p.xpTage.map((xp, i) => {
          const tag = tagDavor(letzter, 13 - i);
          const wochentag = t(`profil.wochentag.${String(new Date(`${tag}T12:00:00Z`).getUTCDay())}` as Schluessel);
          return (
            <li key={tag} title={`${tagKurz(t, tag)} · ${String(xp)} XP`} className={i === 13 ? "heute" : undefined}>
              <span className="xp-wert">{xp > 0 ? String(xp) : ""}</span>
              <span className="xp-saeule">
                <span style={{ height: `${String((xp / max) * 100)}%` }} />
              </span>
              <span className="xp-tag">{wochentag}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const STUFEN = [
  { schluessel: "profil.ziel_leicht", icon: "potted_plant", tag: 10, woche: 60 },
  { schluessel: "profil.ziel_normal", icon: "track_changes", tag: 15, woche: 90 },
  { schluessel: "profil.ziel_intensiv", icon: "rocket_launch", tag: 45, woche: 300 },
] as const;

/**
 * "Ziel setzen" wie im Mockup: Tag oder Woche, Minus und Plus, drei Stufen, Speichern. Ticket 661: `wahl` steht da, sobald
 * die Person einen Plan bestätigt hat. Dann wählt sie darüber, ob das Routineziel oder nur der Plan zählt.
 */
export function ZielFenster(props: {
  ziel: Lernzeitziel;
  wahl: ZielWahl | null;
  schliessen: () => void;
  gespeichert: (text: string) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const [entwurf, setEntwurf] = useState<Lernzeitziel>(props.ziel);
  const [wahl, setWahl] = useState(props.wahl);
  const woche = entwurf.art === "woche";
  const schritt = woche ? 30 : 5;
  const grenze = LERNZEITZIEL_GRENZEN[entwurf.art];

  async function speichern() {
    const ergebnis = await lernzeitzielAendern(entwurf, wahl ?? undefined);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    props.gespeichert(t("profil.ziel_gespeichert", { ziel: wahl === "plan" ? t("profil.nur_plan") : zielText(t, sprache, entwurf) }));
  }

  return (
    <DialogHintergrund onClick={props.schliessen}>
      <div
        className="dialog ziel-fenster"
        role="dialog"
        aria-modal="true"
        aria-label={t("profil.ziel_setzen")}
        onClick={(e) => { e.stopPropagation(); }}
      >
        <div className="dialog-kopf">
          <h3>{t("profil.ziel_frage")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} title={t("profil.ziel_schliessen")} aria-label={t("profil.ziel_schliessen")}>
            <Icon name="close" groesse={20} />
          </button>
        </div>
        {wahl !== null && (
          <>
            <div className="ziel-art">
              {(["routine", "plan"] as const).map((w) => (
                <button key={w} type="button" aria-pressed={wahl === w} onClick={() => { setWahl(w); }}>
                  {t(w === "routine" ? "profil.routineziel_behalten" : "profil.nur_plan")}
                </button>
              ))}
            </div>
            <p className="klein leise">{t(wahl === "routine" ? "profil.routineziel_hilfe" : "profil.nur_plan_hilfe")}</p>
          </>
        )}
        {wahl !== "plan" && (
          <>
            <div className="ziel-art">
              <button
                type="button"
                aria-pressed={!woche}
                onClick={() => {
                  if (woche) setEntwurf({ art: "tag", minuten: Math.max(5, Math.round(entwurf.minuten / 5 / 5) * 5) });
                }}
              >
                {t("profil.ziel_tag")}
              </button>
              <button
                type="button"
                aria-pressed={woche}
                onClick={() => {
                  if (!woche) setEntwurf({ art: "woche", minuten: Math.max(30, Math.round((entwurf.minuten * 5) / 30) * 30) });
                }}
              >
                {t("profil.ziel_woche")}
              </button>
            </div>
            <div className="ziel-zaehler">
              <div>
                <button
                  type="button"
                  className="symbol"
                  title={t("profil.ziel_weniger")}
                  aria-label={t("profil.ziel_weniger")}
                  onClick={() => { setEntwurf({ ...entwurf, minuten: Math.max(grenze.min, entwurf.minuten - schritt) }); }}
                >
                  <Icon name="remove" groesse={20} />
                </button>
                <span data-testid="ziel-wert">{woche ? stunden(sprache, entwurf.minuten) : String(entwurf.minuten)}</span>
                <button
                  type="button"
                  className="symbol"
                  title={t("profil.ziel_mehr")}
                  aria-label={t("profil.ziel_mehr")}
                  onClick={() => { setEntwurf({ ...entwurf, minuten: Math.min(grenze.max, entwurf.minuten + schritt) }); }}
                >
                  <Icon name="add" groesse={20} />
                </button>
              </div>
              <span className="klein leise">{woche ? t("profil.ziel_einheit_woche") : t("profil.ziel_einheit_tag")}</span>
            </div>
            <div className="ziel-stufen">
              {STUFEN.map((s) => {
                const minuten = woche ? s.woche : s.tag;
                return (
                  <button
                    key={s.schluessel}
                    type="button"
                    aria-pressed={entwurf.minuten === minuten}
                    onClick={() => { setEntwurf({ ...entwurf, minuten }); }}
                  >
                    <Icon name={s.icon} groesse={18} />
                    {t(s.schluessel)}
                    <span className="klein leise">
                      {woche ? `${stunden(sprache, minuten)} h` : t("pomodoro.minuten_kurz", { minuten: String(minuten) })}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <button type="button" className="haupt" onClick={() => void speichern()}>
          {t("profil.ziel_speichern")}
        </button>
      </div>
    </DialogHintergrund>
  );
}
