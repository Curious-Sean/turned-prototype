import { useEffect, useState } from "react";
import type { Aktualisierung, AktualisierungZugang } from "../shared/aktualisierung";
import { Icon } from "./Icon";
import { useT } from "./sprache";

// Ticket 633: Turned aktualisieren, nur in der Desktop-App. Dort gibt desktop/fenster/preload-turned.cjs den Zugang, im
// Browser und im Schaufenster fehlt er, und nichts davon erscheint. Entschieden am 28.12.2026 vom Gründer: Turned fragt
// einfach, ob man auf die neue Version aktualisieren möchte. Ohne Klick installiert es nichts.

declare global {
  interface Window {
    turnedAktualisierung?: AktualisierungZugang;
  }
}

function useAktualisierung(): Aktualisierung | null {
  const [wert, setWert] = useState<Aktualisierung | null>(null);
  useEffect(() => {
    const zugang = window.turnedAktualisierung;
    if (!zugang) return;
    const ende = zugang.beobachten(setWert);
    void zugang.lesen().then(setWert);
    return ende;
  }, []);
  return wert;
}

/** Nur diese eine Seite der Systemeinstellungen öffnet die App, siehe desktop/fenster/haupt.ts. Die Adresse ist nur aus der Liste github.com/bvanpeski/SystemPreferences belegt. */
const DATENSCHUTZ_SICHERHEIT = "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension";

/** Ticket 795: nach dem Herunterladen auf dem Mac. Dieses Turned bleibt offen, bis das neue startet und es ersetzt. */
function MacAnleitung() {
  const t = useT();
  const [nummer, setNummer] = useState<1 | 2 | 3>(1);
  return (
    <div className="wachsen">
      <small className="aktualisierung-ablauf">{t("aktualisierung.mac_schritt", { nummer: String(nummer) })}</small>
      <div>{t(`aktualisierung.mac_${nummer}`)}</div>
      <div className="aktualisierung-knoepfe">
        {nummer > 1 && (
          <button type="button" className="neben klein-knopf" onClick={() => { setNummer(nummer === 3 ? 2 : 1); }}>
            {t("aktualisierung.mac_zurueck")}
          </button>
        )}
        {nummer === 2 && <a href={DATENSCHUTZ_SICHERHEIT}>{t("aktualisierung.mac_einstellungen")}</a>}
        {nummer < 3 && (
          <button type="button" className="haupt klein-knopf" onClick={() => { setNummer(nummer === 1 ? 2 : 3); }}>
            {t("aktualisierung.mac_weiter")}
          </button>
        )}
      </div>
    </div>
  );
}

/** Die Frage mit ihrem Knopf. Auf dem Mac und unter Linux (Ticket 718) lädt der Knopf nur die Datei, danach steht da, was die Person damit tut. */
function Angebot(props: { vonHand: boolean; version: string }) {
  const t = useT();
  const [stand, setStand] = useState<"frage" | "laeuft" | "geholt" | "fehler">("frage");
  if (stand === "geholt") return navigator.userAgent.includes("Linux") ? <span className="wachsen">{t("aktualisierung.linux_weiter")}</span> : <MacAnleitung />;
  return (
    <>
      <span className="wachsen">
        {t(stand === "fehler" ? "aktualisierung.fehler" : "aktualisierung.frage", { version: props.version })}
        {!props.vonHand && <small className="aktualisierung-ablauf">{t("aktualisierung.ablauf")}</small>}
      </span>
      <button
        type="button"
        className="haupt klein-knopf"
        disabled={stand === "laeuft"}
        onClick={() => {
          setStand("laeuft");
          void window.turnedAktualisierung?.ausfuehren().then((geklappt) => {
            if (!geklappt) setStand("fehler");
            else if (props.vonHand) setStand("geholt");
          });
        }}
      >
        {t(props.vonHand ? "aktualisierung.laden" : "aktualisierung.ja")}
      </button>
    </>
  );
}

/** Unten rechts über jeder Ansicht. Weggeklickt kommt die Frage erst beim nächsten Start wieder. In den Einstellungen steht sie schon in der Hilfe. */
export function Aktualisierungsfrage(props: { verborgen: boolean }) {
  const t = useT();
  const wert = useAktualisierung();
  const [weg, setWeg] = useState<string | null>(null);
  const stand = wert?.stand;
  if (props.verborgen || !stand || (stand.art !== "geladen" && stand.art !== "neu") || weg === stand.version) return null;
  return (
    <div className="aktualisierungsfrage" role="status">
      <Angebot key={stand.version} vonHand={stand.art === "neu"} version={stand.version} />
      <button
        type="button"
        className="symbol"
        title={t("aktualisierung.spaeter")}
        aria-label={t("aktualisierung.spaeter")}
        onClick={() => {
          setWeg(stand.version);
        }}
      >
        <Icon name="close" groesse={18} />
      </button>
    </div>
  );
}

/** Unter der Version in der Hilfe: von Hand suchen und der Schalter für die Suche von selbst. */
export function Aktualisierungszeilen() {
  const t = useT();
  const wert = useAktualisierung();
  if (!wert) return null;
  const { an, stand } = wert;
  const sucht = stand.art === "sucht" || stand.art === "laedt";
  return (
    <>
      <div className="einstellungen-zeile hilfe-aktualisierung">
        {stand.art === "geladen" || stand.art === "neu" ? (
          <Angebot key={stand.version} vonHand={stand.art === "neu"} version={stand.version} />
        ) : (
          <>
            <button type="button" className="neben klein-knopf" disabled={sucht} onClick={() => void window.turnedAktualisierung?.suchen()}>
              {t("aktualisierung.suchen")}
            </button>
            <span className="klein leise" role="status">
              {stand.art !== "ruhe" && t(`aktualisierung.${stand.art}`, stand.art === "laedt" ? { version: stand.version } : {})}
            </span>
          </>
        )}
      </div>
      <div className="einstellungen-zeile hilfe-aktualisierung">
        <span className="wachsen">
          {t("aktualisierung.von_selbst")}
          <span className="einstellungen-info" title={t("aktualisierung.von_selbst_hilfe")} aria-label={t("aktualisierung.von_selbst_hilfe")}>
            {" "}
            <Icon name="info" groesse={15} />
          </span>
        </span>
        <button type="button" role="switch" className={an ? "schalter an" : "schalter"} aria-checked={an} aria-label={t("aktualisierung.von_selbst")} onClick={() => void window.turnedAktualisierung?.setzen(!an)}>
          <span />
        </button>
      </div>
    </>
  );
}
