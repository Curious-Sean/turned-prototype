import { HINWEISE, hinweiseAn, hinweiseSchalten, hinweiseZuruecksetzen, zaehlerAn, zaehlerSchalten } from "./Hinweise";
import { useRef, useState } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { useT } from "./sprache";
import { Ablaufbereich } from "./Ablaeufe";
import { Aktualisierungszeilen } from "./Aktualisierung";
import { Icon } from "./Icon";
import { demoStarten } from "./Demo";
import { Erklaerfilm } from "./Erklaerfilm";

/**
 * Die häufigen Fragen aus den Einstellungen des Mockups, in seiner Reihenfolge. `datenschutz`: Die Antwort endet wie dort
 * mit dem Knopf "Zur Datenschutzerklärung". Die Antwort zur KI nennt statt "Modellwissen" die Materialtreue
 * (04-oberflaeche.md, "Hilfe").
 */
const FAQ = [
  { id: "fertig" },
  { id: "session_karte" },
  // Ticket 252: nicht im Mockup. Pause und Abschliessen stehen im Pomodoro, die Hilfe nennt den Ort.
  { id: "pause" },
  { id: "wiederholung" },
  // Ticket 564, entschieden am 27.12.2026 vom Gründer: nicht im Mockup.
  { id: "suche" },
  { id: "steuern" },
  { id: "nebenfenster" },
  { id: "ki_richtig" },
  { id: "lernen" },
  { id: "daten", datenschutz: true },
  { id: "kosten" },
] as const satisfies readonly { id: string; datenschutz?: true }[];


const VERSION = import.meta.env.VITE_APP_VERSION as string | undefined;

type FaqId = (typeof FAQ)[number]["id"];

/**
 * Ticket 41: der Bereich "Hilfe" unten im Fenster "Einstellungen", wie im Mockup. "Häufige Fragen" klappt die Fragen auf,
 * jede Frage ihre Antwort, immer nur eine zugleich. Darunter Hinweise, Datenschutz und Impressum. Drei Antworten weichen
 * vom Mockup ab, weil sie in der App nicht stimmen: "fertig", "daten" und "kosten" (entschieden vom Gründer am 14.12.2026).
 */
export function Hilfebereich(props: {
  datenschutzOeffnen: () => void;
  impressumOeffnen: () => void;
  /** Ticket 283: Die Überschrift steht schon über dem Bereich. */
  ohneTitel?: boolean;
  /** Ticket 610: Ohne Modell startet die Demo nicht, der Eintrag führt dann zum Verbinden. null: noch nicht geladen. */
  demoGeht: boolean | null;
  verbinden: () => void;
}) {
  const t = useT();
  const [faqOffen, setFaqOffen] = useState(false);
  const [filmZuEnde, setFilmZuEnde] = useState(false);
  const starten = useRef<HTMLButtonElement>(null);
  const [offeneFrage, setOffeneFrage] = useState<FaqId | null>(null);
  return (
    <>
      {!props.ohneTitel && <span className="einstellungen-bereich">{t("hilfe.titel")}</span>}
      <div className="hilfe" role="group" aria-label={t("hilfe.titel")}>
        {/* Ticket 563, entschieden am 27.12.2026 vom Gründer: der Erklärfilm zuoberst, danach geht es zur Demo. */}
        <Erklaerfilm
          ende={() => {
            setFilmZuEnde(true);
            starten.current?.focus();
          }}
        />
        <Ablaufbereich />
        <button
          type="button"
          className="hilfe-eintrag"
          aria-expanded={faqOffen}
          onClick={() => {
            setFaqOffen(!faqOffen);
          }}
        >
          <Icon name="help" groesse={18} className="leise-symbol" />
          <span className="wachsen">{t("hilfe.faq")}</span>
          <Icon name={faqOffen ? "expand_less" : "expand_more"} groesse={18} className="leise-symbol" />
        </button>
        {faqOffen && (
          <div className="hilfe-faq">
            {FAQ.map((f) => {
              const offen = offeneFrage === f.id;
              return (
                <div key={f.id} className="hilfe-frage">
                  <button
                    type="button"
                    aria-expanded={offen}
                    onClick={() => {
                      setOffeneFrage(offen ? null : f.id);
                    }}
                  >
                    <span className="wachsen">{t(`hilfe.faq.${f.id}.frage` as Schluessel)}</span>
                    <Icon name={offen ? "remove" : "add"} groesse={16} className="leise-symbol" />
                  </button>
                  {offen && (
                    <p>
                      {t(`hilfe.faq.${f.id}.antwort` as Schluessel)}
                      {"datenschutz" in f && (
                        <>
                          {" "}
                          <button type="button" className="hilfe-link" onClick={props.datenschutzOeffnen}>
                            {t("hilfe.zur_datenschutzerklaerung")}
                          </button>
                        </>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {/* Ticket 315, entschieden vom Gründer am 21.12.2026: statt Demo-Tour und Demo die Hinweise zum Nachlesen. */}
        {/* Ticket 493: startet die Demo von vorn, auch mitten in einer laufenden. */}
        <button ref={starten} type="button" className={filmZuEnde ? "hilfe-eintrag film-weiter" : "hilfe-eintrag"} disabled={props.demoGeht === null} onClick={props.demoGeht === false ? props.verbinden : demoStarten}>
          <Icon name={props.demoGeht === false ? "key" : "play_circle"} groesse={18} className="leise-symbol" />
          <span className="wachsen">{t(props.demoGeht === false ? "verbinden.titel" : "hilfe.demo")}</span>
        </button>
        <HinweiseNachlesen />
        <button type="button" className="hilfe-eintrag" onClick={props.datenschutzOeffnen}>
          <Icon name="shield" groesse={18} className="leise-symbol" />
          <span className="wachsen">{t("hilfe.datenschutz")}</span>
        </button>
        <button type="button" className="hilfe-eintrag" onClick={props.impressumOeffnen}>
          <Icon name="info" groesse={18} className="leise-symbol" />
          <span className="wachsen">{t("hilfe.impressum")}</span>
        </button>
        {/* Ticket 585: aus package.json, siehe vite.config.ts. Das Schaufenster hat keine Version. */}
        {VERSION !== undefined && <span className="hilfe-version klein leise">{t("hilfe.version", { version: VERSION })}</span>}
        <Aktualisierungszeilen />
      </div>
    </>
  );
}

/** Ticket 315: alle Hinweise zum Nachlesen, ein Schalter und "Alle wieder zeigen". */
function HinweiseNachlesen() {
  const t = useT();
  const [an, setAn] = useState(hinweiseAn);
  const [zaehler, setZaehler] = useState(zaehlerAn);
  const [zurueck, setZurueck] = useState(false);
  return (
    <details className="hilfe-hinweise">
      <summary className="hilfe-eintrag">
        <Icon name="signpost" groesse={18} className="leise-symbol" />
        <span className="wachsen">{t("hilfe.hinweise")}</span>
        <Icon name="expand_more" groesse={18} className="leise-symbol" />
      </summary>
      <label className="haken klein">
        <input
          type="checkbox"
          checked={an}
          onChange={(e) => {
            hinweiseSchalten(e.target.checked);
            setAn(e.target.checked);
          }}
        />
        <span>{t("hilfe.hinweise_zeigen")}</span>
      </label>
      {/* Ticket 495: blendet den Zähler im Fuss der Seitenleiste wieder ein, den sein Kreuz ausgeblendet hat. */}
      <label className="haken klein">
        <input
          type="checkbox"
          checked={zaehler}
          onChange={(e) => {
            zaehlerSchalten(e.target.checked);
            setZaehler(e.target.checked);
          }}
        />
        <span>{t("hilfe.hinweise_zaehler")}</span>
      </label>
      <dl className="hilfe-hinweise-liste">
        {HINWEISE.map((h) => (
          <div key={h.id}>
            <dt>{t(`hinweis.${h.id}.titel` as Schluessel)}</dt>
            <dd>{t(`hinweis.${h.id}.text` as Schluessel)}</dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        className="link klein"
        onClick={() => {
          hinweiseZuruecksetzen();
          setAn(true);
          setZaehler(true);
          setZurueck(true);
        }}
      >
        {t(zurueck ? "hilfe.hinweise_wieder_gesetzt" : "hilfe.hinweise_wieder")}
      </button>
    </details>
  );
}
