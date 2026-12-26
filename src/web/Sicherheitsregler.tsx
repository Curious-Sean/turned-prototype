import type { KeyboardEvent, ReactNode } from "react";
import { SICHERHEITEN, type Sicherheit } from "../shared/schemas";
import { useT } from "./sprache";

/** Die Stufe des Reglers als Sicherheit in Prozent, null solange nichts gewählt ist. */
export function sicherheitAus(stufe: number | null): Sicherheit | null {
  return stufe === null ? null : (SICHERHEITEN[stufe] ?? null);
}

/** Die Farbe je Stufe, von geraten (rot) bis ganz sicher (grün), wie im Mockup. */
const FARBEN = ["#ef4444", "#f87171", "#f97316", "#eab308", "#84cc16", "#10b981", "#00a676"] as const;
/** Ohne Wahl steht der Griff grau in der Mitte. */
const MITTE = 3;
const FARBE_UNGEWAEHLT = "#a9a293";

/** Ticket 511, entschieden am 26.12.2026 vom Gründer: Jede Stufe sitzt an ihrem Prozentwert, 10 % also bei einem Zehntel der Schiene. */
const prozent = (stufe: number) => SICHERHEITEN[stufe] ?? 0;
const ort = (stufe: number) => `${String(prozent(stufe))}%`;

/** Die Stufe, die einer Stelle auf der Schiene am nächsten liegt. */
const naechsteStufe = (stelle: number) =>
  SICHERHEITEN.reduce<number>((beste, wert, stufe) => (Math.abs(wert - stelle) < Math.abs(prozent(beste) - stelle) ? stufe : beste), 0);

/** Die Tasten des Schiebers springen von Stufe zu Stufe, nicht von Prozent zu Prozent. */
function stufeNachTaste(taste: string, stufe: number): number | null {
  const letzte = SICHERHEITEN.length - 1;
  if (["ArrowRight", "ArrowUp", "PageUp"].includes(taste)) return Math.min(letzte, stufe + 1);
  if (["ArrowLeft", "ArrowDown", "PageDown"].includes(taste)) return Math.max(0, stufe - 1);
  if (taste === "Home") return 0;
  return taste === "End" ? letzte : null;
}

/**
 * "Wie sicher bist du?" mit sieben Stufen und "Weiss nicht", gezeichnet wie im Mockup (Ticket 246): in der Session, beim
 * Wiederholen (Ticket 32) und in der Zwischenfrage (Ticket 156). Bis die Person eine Stufe wählt, steht der Regler grau
 * da; Senden sperrt der Aufrufer. `beschriftet` schreibt "geraten", "50 %" und "ganz sicher" unter die Schiene, wie im
 * Mockup beim Wiederholen. `neben` steht rechts neben "Weiss nicht", in der Session "Überspringen" (Ticket 253).
 *
 * Der Schieber des Browsers liegt unsichtbar über der Zeichnung. So bleiben Tastatur und Bildschirmleser wie gewohnt.
 */
export function Sicherheitsregler(props: {
  stufe: number | null;
  waehlen: (stufe: number) => void;
  weissNicht: () => void;
  beschriftet?: boolean;
  neben?: ReactNode;
  /** Ticket 412: Die Person wollte senden, ohne eine Stufe zu wählen. Der Hinweis steht beim Regler. */
  hinweis?: boolean;
}) {
  const t = useT();
  const sicherheit = sicherheitAus(props.stufe);
  const links = ort(props.stufe ?? MITTE);
  const farbe = props.stufe === null ? FARBE_UNGEWAEHLT : FARBEN[props.stufe];
  return (
    <div className={`sicher-regler${props.beschriftet ? " beschriftet" : ""}${props.hinweis ? " hinweis" : ""}`}>
      <div className="zug-sicher">
        <span className="wachsen">{t("schritt.wie_sicher")}</span>
        <button type="button" className="zug-weiss" onClick={props.weissNicht}>
          {t("schritt.weiss_nicht")}
        </button>
        {props.neben}
      </div>
      <div className="zug-regler">
        <div className="sicher-regler-feld">
          <div className="sicher-regler-schiene">
            <span className="sicher-regler-bahn" />
            {props.stufe !== null && <span className="sicher-regler-fuellung" style={{ width: links, background: farbe }} />}
            {/* Ticket 509, entschieden am 25.12.2026 vom Gründer: eine Kerbe an jeder Raststelle ausser an den Enden, 0 und 100 %. */}
            {SICHERHEITEN.map(
              (wert, stufe) =>
                stufe > 0 && stufe < SICHERHEITEN.length - 1 && <span key={wert} className="sicher-regler-linie" style={{ left: ort(stufe) }} />,
            )}
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={prozent(props.stufe ?? MITTE)}
              aria-label={t("schritt.sicherheit")}
              aria-valuetext={sicherheit === null ? t("wiederholen.nicht_gewaehlt") : `${String(sicherheit)} %`}
              onChange={(e) => {
                props.waehlen(naechsteStufe(Number(e.target.value)));
              }}
              onClick={(e) => {
                props.waehlen(naechsteStufe(Number(e.currentTarget.value)));
              }}
              onKeyDown={(e: KeyboardEvent) => {
                const neu = stufeNachTaste(e.key, props.stufe ?? MITTE);
                if (neu === null) return;
                e.preventDefault();
                props.waehlen(neu);
              }}
            />
            <span className="sicher-regler-griff" style={{ left: links, background: farbe }} />
          </div>
          {props.beschriftet && (
            <div className="sicher-regler-enden" aria-hidden="true">
              <span>{t("wiederholen.geraten")}</span>
              <span>{t("wiederholen.mitte")}</span>
              <span>{t("wiederholen.ganz_sicher")}</span>
            </div>
          )}
        </div>
        <span className="sicher-regler-wert">{sicherheit === null ? "–" : `${String(sicherheit)} %`}</span>
      </div>
      {props.hinweis && (
        <p className="sicher-regler-hinweis" role="alert">
          {t("schritt.sicherheit_hinweis")}
        </p>
      )}
    </div>
  );
}
