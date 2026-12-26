import type { DienstVonTurned } from "../shared/schemas";
import { Icon, type IconName } from "./Icon";
import { useT } from "./sprache";

/**
 * Ticket 318: die Stationen im Weg einer Eingabe. `sprach` steht für alle Sprachmodelle, die übrigen sind je ein Dienst.
 * Im Code heisst das günstigere Modell weiter "guenstig", der Entscheider Jev weiter "typesafe".
 */
export type Station = "sprach" | DienstVonTurned;
export const STATION_ICON: Record<Station, IconName> = {
  deepgram: "mic",
  typesafe: "alt_route",
  sprach: "chat_bubble",
  cohere: "search",
  tavily: "travel_explore",
};

/**
 * Ticket 318: der Weg einer Eingabe als Kästen und Pfeile auf einem festen Raster. Die Spracherkennung führt von oben in
 * die Eingabe, unter dem Sprachmodell hängen die zwei Suchen an einem Doppelpfeil: Das Modell fragt, die Suche liefert
 * Stellen zurück. Ein gestrichelter Kasten hat keinen Schlüssel. Seit Ticket 332 auch in den Einstellungen der Person,
 * dort zählt ihr eigener Schlüssel und die Vorgabe der Verwaltung.
 */
export function Weg(props: { an: (s: Station) => boolean; gewaehlt: Station; waehlen: (s: Station) => void }) {
  const t = useT();
  const kasten = (s: Station) => {
    const an = props.an(s);
    return (
      <button
        type="button"
        className={an ? "admin-station" : "admin-station aus"}
        aria-pressed={props.gewaehlt === s}
        title={t(an ? "modelle.weg.an" : "modelle.weg.aus")}
        onClick={() => { props.waehlen(s); }}
      >
        <Icon name={STATION_ICON[s]} groesse={20} />
        {t(`modelle.station.${s}.name`)}
        <span className="admin-station-punkt" aria-hidden="true" />
      </button>
    );
  };
  const pfeil = (name: IconName, ort: string, titel?: string) => (
    <span className="admin-pfeil" style={{ gridArea: ort }} title={titel}>
      <Icon name={name} groesse={18} />
    </span>
  );
  return (
    <div className="admin-weg-rahmen">
      <div className="admin-weg" role="group" aria-label={t("modelle.weg.titel")}>
        <div style={{ gridArea: "1 / 1" }}>{kasten("deepgram")}</div>
        {pfeil("arrow_downward", "2 / 1")}
        <div className="admin-ende" style={{ gridArea: "3 / 1" }}>{t("modelle.weg.eingabe")}</div>
        {pfeil("arrow_forward", "3 / 2")}
        <div style={{ gridArea: "3 / 3" }}>{kasten("typesafe")}</div>
        {pfeil("arrow_forward", "3 / 4")}
        <div style={{ gridArea: "3 / 5" }}>{kasten("sprach")}</div>
        {pfeil("arrow_forward", "3 / 6")}
        <div className="admin-ende" style={{ gridArea: "3 / 7" }}>{t("modelle.weg.antwort")}</div>
        {pfeil("height", "4 / 5", t("modelle.weg.suche"))}
        <div className="admin-klammer" aria-hidden="true" />
        <div className="admin-unten">
          {kasten("cohere")}
          {kasten("tavily")}
        </div>
        <div className="admin-legende">
          <span><i className="admin-muster" />{t("modelle.weg.an")}</span>
          <span><i className="admin-muster aus" />{t("modelle.weg.aus")}</span>
        </div>
      </div>
    </div>
  );
}
