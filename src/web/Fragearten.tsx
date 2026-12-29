import { useState, type FocusEvent, type MouseEvent } from "react";
import { fokusSchema, reglerstufeSchema, startregler, type Fokus, type Regler, type ReglerName } from "../shared/schemas";
import { Icon, type IconName } from "./Icon";
import { useT } from "./sprache";
import { Wahl } from "./Steuerfelder";

// Die Fragearten in "Neue Session" und "Session anpassen", in beiden gleich (Ticket 254, 03-lernablauf.md, "Anordnung in
// der Oberfläche"): das Hauptziel direkt über drei Zeilen zum Aufklappen, darin die neun Regler.

type Zeile = { name: "wissen" | "arbeiten" | "bau"; icon: IconName | null; regler: ReglerName[] };
const DENKEN: Zeile[] = [
  { name: "wissen", icon: "school", regler: ["remember", "understand"] },
  { name: "arbeiten", icon: "track_changes", regler: ["apply", "analyse", "evaluate", "create"] },
];
/** "Wie ist die Frage gebaut?" ist selbst die Zeile, ohne Unterkategorie und ohne Icon. */
const BAU: Zeile = { name: "bau", icon: null, regler: ["integrativ", "transfer", "freieAntwort"] };
const ALLE = [...DENKEN, BAU].flatMap((z) => z.regler);

/**
 * Hauptziel und Regler. Ein Wechsel des Hauptziels setzt die Regler auf seine Startwerte. Ein von Hand geänderter Regler
 * ist farbig abgesetzt und nennt den Wert des Hauptziels; nur dann stehen der Satz mit den geänderten Reglern und
 * "Zurücksetzen" da. Die Erklärung zum Namen unter Maus oder Fokus erscheint bei diesem Namen (Ticket 282, entschieden
 * am 20.12.2026 vom Gründer): im breiten Fenster rechts neben dem Dialog auf der Höhe des Namens, dort verdeckt sie
 * weder andere Fragearten noch ein Eingabefeld. Im schmalen Fenster fehlt dieser Platz, dort steht sie klein über dem Namen.
 */
/**
 * Rückt die Erklärung so weit nach oben oder unten, dass sie ganz im Fenster steht, etwa bei der untersten Frageart am
 * unteren Fensterrand. Seitlich steht sie durch das Stylesheet richtig.
 */
function imFensterHalten(tipp: HTMLElement | null) {
  if (!tipp) return;
  const { top, bottom } = tipp.getBoundingClientRect();
  const rand = 8;
  const versatz = bottom > window.innerHeight - rand ? window.innerHeight - rand - bottom : top < rand ? rand - top : 0;
  if (versatz !== 0) tipp.style.transform = `translateY(${String(versatz)}px)`;
}

export function Fragearten(props: {
  fokus: Fokus;
  regler: Regler;
  aendern: (neu: { fokus: Fokus; regler: Regler }) => void;
  /** Ticket 657: Eine Karteikarte beantwortet man immer frei. Der Regler dafür und der Satz über Sessions fehlen dort. */
  fuerKarten?: boolean;
}) {
  const t = useT();
  const { fokus, regler, aendern } = props;
  const [offen, setOffen] = useState<ReadonlySet<Zeile["name"]>>(new Set());
  const [unterMaus, setUnterMaus] = useState<string | null>(null);
  const [imFokus, setImFokus] = useState<string | null>(null);
  const erklaerung = unterMaus ?? imFokus;

  const soll = startregler(fokus);
  const bau = props.fuerKarten ? { ...BAU, regler: BAU.regler.filter((r) => r !== "freieAntwort") } : BAU;
  const geaendert = ALLE.filter((r) => regler[r] !== soll[r]);
  const stufe = (r: ReglerName) => t(`neue_session.stufe.${regler[r]}`);
  const tipp = (e: MouseEvent | FocusEvent) => (e.target as Element).closest<HTMLElement>("[data-tipp]")?.dataset.tipp ?? null;
  /** Die Erklärung zum Ort `ort`, nur solange Maus oder Fokus dort stehen. Die Maus greift durch sie hindurch. */
  const erklaert = (ort: string, text: string) =>
    erklaerung === ort && (
      <span className="fragearten-tipp" role="tooltip" ref={imFensterHalten}>
        {text}
      </span>
    );

  function kurz(zeile: Zeile) {
    const erste = zeile.regler[0];
    if (erste && zeile.regler.every((r) => regler[r] === regler[erste])) {
      const ab = zeile.regler.some((r) => geaendert.includes(r));
      return <span className={ab ? "ab" : ""}>{t(zeile.regler.length === 2 ? "fragearten.beide" : "fragearten.alle", { stufe: stufe(erste) })}</span>;
    }
    return zeile.regler.map((r, i) => (
      <span key={r} className={geaendert.includes(r) ? "ab" : ""}>
        {i > 0 && <span className="trenner"> · </span>}
        {t(`neue_session.regler.${r}`)} {stufe(r)}
      </span>
    ));
  }

  function zeile(z: Zeile) {
    const auf = offen.has(z.name);
    const betont = z.regler.some((r) => r !== "freieAntwort" && soll[r] === "maximal");
    const name = z.name === "bau" ? t("fragearten.kopf.bau") : t(`fragearten.gruppe.${z.name}`);
    const hilfe = z.name === "bau" ? t("fragearten.kopf.bau_hilfe") : t(`fragearten.gruppe.${z.name}_hilfe`);
    return (
      <div key={z.name} className="fragearten-gruppe">
        <button
          type="button"
          className={z.icon ? "fragearten-zeile" : "fragearten-zeile ohne-icon"}
          aria-expanded={auf}
          data-tipp={z.name}
          onClick={() => {
            const neu = new Set(offen);
            if (auf) neu.delete(z.name);
            else neu.add(z.name);
            setOffen(neu);
          }}
        >
          {z.icon && <Icon name={z.icon} groesse={20} className="fragearten-bild" />}
          <span>
            <span className="fragearten-zeile-kopf">
              <span className={z.icon ? "fragearten-name" : "fragearten-frage"}>{name}</span>
              {betont && <span className="fragearten-pille">{t("fragearten.betont")}</span>}
            </span>
            {!auf && <span className="fragearten-kurz">{kurz(z)}</span>}
          </span>
          <Icon name={auf ? "expand_less" : "expand_more"} groesse={20} className="fragearten-pfeil" />
        </button>
        {erklaert(z.name, hilfe)}
        {auf && (
          <div className="fragearten-teile">
            {z.regler.map((r) => {
              const ab = geaendert.includes(r);
              return (
                <label key={r} data-tipp={r}>
                  <span>
                    {t(`neue_session.regler.${r}`)}
                    {ab && <span className="fragearten-soll ab">{t("fragearten.soll", { stufe: t(`neue_session.stufe.${soll[r]}`) })}</span>}
                  </span>
                  <span className="fragearten-schieber">
                    <input
                      type="range"
                      min={0}
                      max={4}
                      step={1}
                      value={reglerstufeSchema.options.indexOf(regler[r])}
                      aria-label={t(`neue_session.regler.${r}`)}
                      aria-valuetext={stufe(r)}
                      aria-description={t(`neue_session.regler.${r}_hilfe`)}
                      onChange={(e) => {
                        const neu = reglerstufeSchema.options[Number(e.target.value)];
                        if (neu) aendern({ fokus, regler: { ...regler, [r]: neu } });
                      }}
                    />
                    {/* Marke am Wert, den das Hauptziel setzt. 16 px ist die Breite des Griffs. */}
                    <i
                      className="fragearten-marke"
                      style={{ left: `calc(8px + (100% - 16px) * ${String(reglerstufeSchema.options.indexOf(soll[r]) / 4)})` }}
                    />
                  </span>
                  <span className={ab ? "klein ab" : "klein"}>{stufe(r)}</span>
                  {erklaert(r, t(`neue_session.regler.${r}_hilfe`))}
                </label>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="feld fragearten"
      onMouseOver={(e) => {
        setUnterMaus(tipp(e));
      }}
      onMouseLeave={() => {
        setUnterMaus(null);
      }}
      onFocus={(e) => {
        setImFokus(tipp(e));
      }}
      onBlur={() => {
        setImFokus(null);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || erklaerung === null) return;
        setUnterMaus(null);
        setImFokus(null);
      }}
    >
      {!props.fuerKarten && (
        <div className="fragearten-ort">
          <span className="feldname">
            {t("anpassen.fragearten")}
            <span className="fragearten-hinweis" tabIndex={0} role="img" aria-label={t("fragearten.hinweis")} data-tipp="fragearten">
              <Icon name="info" groesse={15} />
            </span>
          </span>
          {erklaert("fragearten", t("anpassen.fragearten_hilfe"))}
        </div>
      )}
      <div className="fragearten-ziel">
        <span className="feldname">{t("neue_session.ziel")}</span>
        <Wahl
          name={t("neue_session.ziel")}
          werte={fokusSchema.options}
          wert={fokus}
          text={(w) => t(`neue_session.fokus.${w}`)}
          hilfe={(w) => t(`neue_session.fokus.${w}_hilfe`)}
          hilfeSichtbar
          waehlen={(w) => {
            aendern({ fokus: w, regler: startregler(w) });
          }}
        />
        {geaendert.length > 0 && (
          <div className="fragearten-geaendert">
            <span>
              {t(geaendert.length === 1 ? "fragearten.geaendert_einer" : "fragearten.geaendert", {
                n: String(geaendert.length),
                namen: geaendert.map((r) => t(`neue_session.regler.${r}`)).join(", "),
              })}
            </span>
            <button
              type="button"
              className="fragearten-zurueck"
              onClick={() => {
                aendern({ fokus, regler: soll });
              }}
            >
              <Icon name="undo" groesse={15} />
              {t("neue_session.zuruecksetzen")}
            </button>
          </div>
        )}
      </div>
      <div className="fragearten-block">
        <div className="fragearten-ort">
          <span className="fragearten-frage" tabIndex={0} data-tipp="denken">
            {t("fragearten.kopf.denken")}
          </span>
          {erklaert("denken", t("fragearten.kopf.denken_hilfe"))}
        </div>
        {DENKEN.map(zeile)}
      </div>
      <div className="fragearten-block">{zeile(bau)}</div>
    </div>
  );
}
