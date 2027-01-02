import { useCallback, useEffect, useRef, useState } from "react";
import type { Modellzugang } from "../shared/schemas";
import { modellzugangLaden } from "./api";
import { Begruessung } from "./Begruessung";
import { useEscape } from "./escape";
import { SCHAUFENSTER } from "./fassung";
import { geprueftVerbunden, turnyVerbunden, verbindungswege, Zugangsbereich, type Verbindungsweg } from "./Modellzugang";
import { useT } from "./sprache";
import { Turny } from "./Turny";

/**
 * Ticket 610, entschieden am 28.12.2026 vom Gründer: Beim ersten Öffnen verbindet die Person zuerst Turny mit Claude,
 * ChatGPT oder einem API-Schlüssel, danach kommen Film und Demo. Hat Turny schon ein Modell oder geht für sie kein Weg,
 * beginnt es mit der Begrüssung. Im Schaufenster antwortet Turny aus der Aufnahme: Dort gibt es nichts zu verbinden, die
 * Demo geht immer.
 */
export function Einrichten(props: { gesehen: () => void }) {
  const [schritt, setSchritt] = useState<"laedt" | "verbinden" | "begruessung">(SCHAUFENSTER ? "begruessung" : "laedt");
  /** null: nicht geladen. */
  const [zugang, setZugang] = useState<Modellzugang | null>(null);

  const laden = useCallback(async () => {
    const ergebnis = await modellzugangLaden();
    setZugang(ergebnis.ok ? ergebnis.wert : null);
    const verbinden = ergebnis.ok && !turnyVerbunden(ergebnis.wert) && verbindungswege(ergebnis.wert).length > 0;
    setSchritt(verbinden ? "verbinden" : "begruessung");
  }, []);
  useEffect(() => {
    if (!SCHAUFENSTER) void laden();
  }, [laden]);

  if (schritt === "laedt") return <div className="begruessung-hintergrund" />;
  if (schritt === "verbinden" && zugang) {
    const nachVerbinden = () => {
      setSchritt("begruessung");
    };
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
  /** Ticket 751: "Kein bezahltes Abo?" öffnet beim API-Schlüssel gleich die Anleitung zu OpenRouter. */
  const [gratis, setGratis] = useState(false);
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
                  setGratis(false);
                }}
              >
                {name[w]}
              </button>
            ))}
          </div>
        )}
        {wege.length > 1 && wege.includes("eigenerSchluessel") && !gratis && (
          <button
            type="button"
            className="begruessung-selbst"
            onClick={() => {
              setGewaehlt("eigenerSchluessel");
              setGratis(true);
            }}
          >
            {t("openrouter.kurz")}
          </button>
        )}
        {weg && (
          <div className="admin-tafel einstellungen-tafel">
            <Zugangsbereich key={String(gratis)} weg={weg} zugang={zugang} kurz gratis={gratis} geaendert={props.geaendert} />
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
