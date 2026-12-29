import { useCallback, useEffect, useRef, useState } from "react";
import type { Modellzugang } from "../shared/schemas";
import { modellzugangLaden } from "./api";
import { Begruessung } from "./Begruessung";
import { useEscape } from "./escape";
import { geprueftVerbunden, turnyVerbunden, verbindungswege, Zugangsbereich, type Verbindungsweg } from "./Modellzugang";
import { useT } from "./sprache";
import { Turny } from "./Turny";

/** Im Schaufenster antwortet Turny aus der Aufnahme. Dort gibt es nichts zu verbinden, die Demo geht immer. */
export const SCHAUFENSTER = import.meta.env.VITE_APP_FASSUNG === "Schaufenster";

/**
 * Ticket 610, entschieden am 28.12.2026 vom Gründer: Beim ersten Öffnen verbindet die Person zuerst Turny mit Claude,
 * ChatGPT oder einem API-Schlüssel, danach kommen Film und Demo. Hat Turny schon ein Modell oder geht für sie kein Weg,
 * beginnt es mit der Begrüssung.
 */
export function Einrichten(props: { gesehen: () => void; administrator: boolean; verwaltungGewaehlt: (anzeigen: boolean) => void }) {
  const [schritt, setSchritt] = useState<"laedt" | "verbinden" | "rolle" | "begruessung">(SCHAUFENSTER ? "begruessung" : "laedt");
  /** null: nicht geladen. */
  const [zugang, setZugang] = useState<Modellzugang | null>(null);

  /**
   * Ticket 649, entschieden am 29.12.2026 vom Gründer: Nach dem Verbinden fragt die Desktop-App, ob die Person Benutzer
   * oder Administrator ist. Ihr Konto ist dort immer Administrator, die Wahl blendet nur das Symbol "Verwaltung" aus.
   */
  const fragtRolle = useRef(false);
  const nachVerbinden = () => {
    setSchritt(fragtRolle.current ? "rolle" : "begruessung");
  };

  const laden = useCallback(async () => {
    const ergebnis = await modellzugangLaden();
    setZugang(ergebnis.ok ? ergebnis.wert : null);
    if (ergebnis.ok && ergebnis.wert.claudeCode?.desktop && props.administrator) fragtRolle.current = true;
    const verbinden = ergebnis.ok && !turnyVerbunden(ergebnis.wert) && verbindungswege(ergebnis.wert).length > 0;
    setSchritt(verbinden ? "verbinden" : fragtRolle.current ? "rolle" : "begruessung");
  }, [props.administrator]);
  useEffect(() => {
    if (!SCHAUFENSTER) void laden();
  }, [laden]);

  if (schritt === "laedt") return <div className="begruessung-hintergrund" />;
  if (schritt === "verbinden" && zugang) {
    return (
      <Verbinden
        zugang={zugang}
        geaendert={(neu) => {
          setZugang(neu);
          if (geprueftVerbunden(neu)) nachVerbinden();
        }}
        weiter={nachVerbinden}
      />
    );
  }
  if (schritt === "rolle") {
    return (
      <Rolle
        weiter={(administrator) => {
          fragtRolle.current = false;
          props.verwaltungGewaehlt(administrator);
          setSchritt("begruessung");
        }}
      />
    );
  }
  return (
    <Begruessung
      gesehen={props.gesehen}
      demoGeht={SCHAUFENSTER || (zugang !== null && turnyVerbunden(zugang))}
      verbinden={zugang && verbindungswege(zugang).length === 0 ? null : () => void laden()}
    />
  );
}

/** Der Schritt selbst: ein Knopf je Weg, darunter der Bereich aus den Einstellungen. */
function Verbinden(props: { zugang: Modellzugang; geaendert: (neu: Modellzugang) => void; weiter: () => void }) {
  const t = useT();
  const { zugang } = props;
  const wege = verbindungswege(zugang);
  const { modus } = zugang.stand;
  const [gewaehlt, setGewaehlt] = useState<Verbindungsweg | null>(() => wege.find((w) => w === modus) ?? null);
  const weg = wege.length === 1 ? wege[0] : gewaehlt;
  const fenster = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fenster.current?.focus();
  }, []);
  // Escape trifft nichts unter diesem Fenster, wie bei der Begrüssung.
  useEscape(true, () => undefined);
  const name = { claudeCode: "Claude", chatgpt: "ChatGPT", lokal: t("lokal.titel"), eigenerSchluessel: t("verbinden.schluessel") };
  return (
    <div className="begruessung-hintergrund">
      <div ref={fenster} tabIndex={-1} className="begruessung verbinden" role="dialog" aria-modal="true" aria-label={t("verbinden.titel")}>
        <div className="begruessung-turny">
          <Turny hoehe={71} />
          <span className="begruessung-blase">{t("verbinden.turny")}</span>
        </div>
        {wege.length > 1 && (
          <div className="verbinden-wege" role="group" aria-label={t("verbinden.titel")}>
            {wege.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={w === weg}
                onClick={() => {
                  setGewaehlt(w);
                }}
              >
                {name[w]}
              </button>
            ))}
          </div>
        )}
        {weg && (
          <div className="admin-tafel einstellungen-tafel">
            <Zugangsbereich weg={weg} zugang={zugang} kurz geaendert={props.geaendert} />
          </div>
        )}
        <div className="begruessung-fuss">
          <button type="button" className="begruessung-selbst" onClick={props.weiter}>
            {t(turnyVerbunden(zugang) ? "verbinden.weiter" : "verbinden.spaeter")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Ticket 649: Benutzer ist vorausgewählt, ein Satz je Wahl sagt, für wen sie ist. */
function Rolle(props: { weiter: (administrator: boolean) => void }) {
  const t = useT();
  const [administrator, setAdministrator] = useState(false);
  const fenster = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fenster.current?.focus();
  }, []);
  useEscape(true, () => undefined);
  return (
    <div className="begruessung-hintergrund">
      <div ref={fenster} tabIndex={-1} className="begruessung verbinden" role="dialog" aria-modal="true" aria-label={t("rolle.titel")}>
        <div className="begruessung-turny">
          <Turny hoehe={71} />
          <span className="begruessung-blase">{t("rolle.turny")}</span>
        </div>
        <div className="rolle-wahl" role="radiogroup" aria-label={t("rolle.titel")}>
          {([false, true] as const).map((admin) => (
            <label key={String(admin)} className={admin === administrator ? "gewaehlt" : ""}>
              <input
                type="radio"
                name="rolle"
                checked={admin === administrator}
                onChange={() => {
                  setAdministrator(admin);
                }}
              />
              <span>
                <strong>{t(admin ? "rolle.administrator" : "rolle.benutzer")}</strong>
                <span>{t(admin ? "rolle.administrator_hilfe" : "rolle.benutzer_hilfe")}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="begruessung-fuss">
          <span>{t("rolle.spaeter")}</span>
          <button
            type="button"
            className="begruessung-selbst"
            onClick={() => {
              props.weiter(administrator);
            }}
          >
            {t("verbinden.weiter")}
          </button>
        </div>
      </div>
    </div>
  );
}
