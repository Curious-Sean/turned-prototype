import { useCallback, useEffect, useState } from "react";
import { SICHERUNG_PASSWORT_MIN, type SicherungAblehnung, type Sicherungsstand, type SicherungZugang } from "../shared/sicherung";
import { Icon } from "./Icon";
import { useSprache, useT } from "./sprache";

// Ticket 660: Die verschlüsselte Sicherung, nur in der Desktop-App und nur für Administratoren. Den Zugang gibt
// desktop/fenster/preload-turned.cjs, im Browser und im Schaufenster fehlt er. Für andere Konten antwortet er mit null,
// und nichts davon erscheint. Wiederherstellen geht im Menü "Hilfe" der App und vor dem ersten Konto.

declare global {
  interface Window {
    turnedSicherung?: SicherungZugang;
  }
}

function useSicherung(): [Sicherungsstand | null, (neu: Promise<Sicherungsstand | null>) => void] {
  const [stand, setStand] = useState<Sicherungsstand | null>(null);
  const uebernehmen = useCallback((neu: Promise<Sicherungsstand | null>) => void neu.then(setStand), []);
  useEffect(() => {
    if (window.turnedSicherung) uebernehmen(window.turnedSicherung.lesen());
  }, [uebernehmen]);
  return [stand, uebernehmen];
}

/** Im Bereich "Daten" der Einstellungen. */
export function Sicherungsbereich() {
  const t = useT();
  const { sprache } = useSprache();
  const [stand, uebernehmen] = useSicherung();
  const [offen, setOffen] = useState(false);
  const zugang = window.turnedSicherung;
  if (!zugang || !stand) return null;
  const letzte = stand.letzte === null ? t("sicherung.nie") : t("sicherung.letzte", { zeit: new Intl.DateTimeFormat(sprache, { dateStyle: "long", timeStyle: "short" }).format(new Date(stand.letzte)) });
  return (
    <div className="einstellungen-karte" role="group" aria-label={t("sicherung.titel")}>
      <div>
        {t("sicherung.titel")}
        <div className="klein leise">{letzte}</div>
      </div>
      <div className="einstellungen-zeile">
        <span className="wachsen">{stand.ordner === null ? t("sicherung.kein_ordner") : t("sicherung.ordner", { name: stand.ordner })}</span>
        <button type="button" className="neben klein-knopf" onClick={() => { uebernehmen(zugang.ordnerWaehlen()); }}>
          {t(stand.ordner === null ? "sicherung.ordner_waehlen" : "sicherung.ordner_aendern")}
        </button>
      </div>
      <div className="einstellungen-zeile">
        <span className="wachsen">{t("sicherung.erinnern")}</span>
        <button type="button" role="switch" className={stand.erinnern ? "schalter an" : "schalter"} aria-checked={stand.erinnern} aria-label={t("sicherung.erinnern")} onClick={() => { uebernehmen(zugang.erinnern(!stand.erinnern)); }}>
          <span />
        </button>
      </div>
      {offen ? (
        <Passwortfrage sichern={zugang.sichern} abbrechen={() => { setOffen(false); }} />
      ) : (
        <button type="button" className="haupt klein-knopf sicherung-los" disabled={stand.ordner === null} onClick={() => { setOffen(true); }}>
          {t("sicherung.jetzt")}
        </button>
      )}
    </div>
  );
}

function Passwortfrage(props: { sichern: SicherungZugang["sichern"]; abbrechen: () => void }) {
  const t = useT();
  const [passwort, setPasswort] = useState("");
  const [nochmals, setNochmals] = useState("");
  const [fehler, setFehler] = useState<SicherungAblehnung | "ungleich" | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function los() {
    if (passwort.length < SICHERUNG_PASSWORT_MIN) setFehler("passwort");
    else if (passwort !== nochmals) setFehler("ungleich");
    else {
      setFehler(null);
      setLaeuft(true);
      const antwort = await props.sichern(passwort).catch(() => null);
      if (antwort === "laeuft") return;
      setLaeuft(false);
      setFehler(antwort ?? "fehler");
    }
  }

  return (
    <form
      className="einstellungen-loeschen-frage"
      aria-label={t("sicherung.jetzt")}
      onSubmit={(ereignis) => {
        ereignis.preventDefault();
        void los();
      }}
    >
      <span>{t("sicherung.inhalt")}</span>
      <span>{t("sicherung.geloeschtes")}</span>
      <strong>{t("sicherung.ohne_passwort")}</strong>
      <span>{t("sicherung.unterbricht")}</span>
      <label>
        {t("sicherung.passwort", { anzahl: String(SICHERUNG_PASSWORT_MIN) })}
        <input type="password" autoComplete="new-password" value={passwort} onChange={(ereignis) => { setPasswort(ereignis.target.value); setFehler(null); }} />
      </label>
      <label>
        {t("sicherung.passwort_nochmals")}
        <input type="password" autoComplete="new-password" value={nochmals} onChange={(ereignis) => { setNochmals(ereignis.target.value); setFehler(null); }} />
      </label>
      {fehler && (
        <span className="klein fehler" role="alert">
          {t(`sicherung.fehler_${fehler}`, fehler === "passwort" ? { anzahl: String(SICHERUNG_PASSWORT_MIN) } : {})}
        </span>
      )}
      <div className="einstellungen-loeschen-knoepfe">
        <button type="button" className="einstellungen-abbrechen" disabled={laeuft} onClick={props.abbrechen}>
          {t("einstellungen.abbrechen")}
        </button>
        <button type="submit" className="haupt klein-knopf" disabled={laeuft || passwort === "" || nochmals === ""}>
          {t("sicherung.jetzt")}
        </button>
      </div>
    </form>
  );
}

/**
 * Unten rechts wie die Frage nach dem Aktualisieren, einmal beim Öffnen von Turned. Weggeklickt kommt der Hinweis
 * frühestens nach 30 Tagen wieder (entschieden am 29.12.2026 vom Gründer: einmal im Monat).
 */
export function Sicherungshinweis(props: { verborgen: boolean; oeffnen: () => void }) {
  const t = useT();
  const [stand, uebernehmen] = useSicherung();
  if (props.verborgen || !stand?.faellig) return null;
  const weg = () => {
    if (window.turnedSicherung) uebernehmen(window.turnedSicherung.spaeter());
  };
  return (
    <div className="aktualisierungsfrage" role="status">
      <span className="wachsen">{t(stand.letzte === null ? "sicherung.hinweis_nie" : "sicherung.hinweis")}</span>
      <button type="button" className="haupt klein-knopf" onClick={() => { weg(); props.oeffnen(); }}>
        {t("sicherung.hinweis_oeffnen")}
      </button>
      <button type="button" className="symbol" title={t("aktualisierung.spaeter")} aria-label={t("aktualisierung.spaeter")} onClick={weg}>
        <Icon name="close" groesse={18} />
      </button>
    </div>
  );
}
