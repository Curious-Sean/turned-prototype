import { SICHERHEITEN, type Sicherheit } from "../shared/schemas";
import { useT } from "./sprache";

/** Die Stufe des Reglers als Sicherheit in Prozent, null solange nichts gewählt ist. */
export function sicherheitAus(stufe: number | null): Sicherheit | null {
  return stufe === null ? null : (SICHERHEITEN[stufe] ?? null);
}

/**
 * "Wie sicher bist du?" mit sieben Stufen und "Weiss nicht", wie beim Wiederholen (Ticket 32) und in der Zwischenfrage
 * (Ticket 156). Bis die Person eine Stufe wählt, steht der Regler als ungewählt da; Senden sperrt der Aufrufer.
 */
export function Sicherheitsregler(props: { stufe: number | null; waehlen: (stufe: number) => void; weissNicht: () => void }) {
  const t = useT();
  const sicherheit = sicherheitAus(props.stufe);
  return (
    <>
      <div className="zug-sicher">
        <span className="wachsen klein leise">{t("schritt.wie_sicher")}</span>
        <button type="button" className="zug-weiss" onClick={props.weissNicht}>
          {t("schritt.weiss_nicht")}
        </button>
      </div>
      <div className="zug-regler">
        <span className="klein leise">{t("wiederholen.geraten")}</span>
        <input
          type="range"
          min={0}
          max={SICHERHEITEN.length - 1}
          step={1}
          value={props.stufe ?? 3}
          aria-label={t("schritt.sicherheit")}
          aria-valuetext={sicherheit === null ? t("wiederholen.nicht_gewaehlt") : `${String(sicherheit)} %`}
          className={props.stufe === null ? "ungewaehlt" : undefined}
          onChange={(e) => {
            props.waehlen(Number(e.target.value));
          }}
          onClick={(e) => {
            props.waehlen(Number(e.currentTarget.value));
          }}
        />
        <span className="klein leise">{t("wiederholen.ganz_sicher")}</span>
        <span className="klein">{sicherheit === null ? "–" : `${String(sicherheit)} %`}</span>
      </div>
    </>
  );
}
