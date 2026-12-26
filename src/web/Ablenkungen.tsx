import { Fragment, useState } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { useT } from "./sprache";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/** Was die Person vor dem Start abhaken kann, mit Erklärung darunter, in der Reihenfolge des Mockups. */
const PUNKTE: { text: Schluessel; hilfe?: Schluessel }[] = [
  { text: "ablenkung.mitteilungen" },
  { text: "ablenkung.stumm", hilfe: "ablenkung.stumm_hilfe" },
  { text: "ablenkung.weg", hilfe: "ablenkung.weg_hilfe" },
];

type System = "windows" | "macos";

/**
 * Anleitung und Link zur Einstellung je System. Quellen: Microsoft Support, "Benachrichtigungen und Nicht stören in
 * Windows" (support.microsoft.com/help/4014934); Microsoft Learn, "Launch Windows Settings" (Zeile "Notifications &
 * actions"); Apple Support, Mac-Benutzerhandbuch, Fokus ein- und ausschalten über das Kontrollzentrum
 * (support.apple.com/guide/mac-help/mchl999b7c1a). Der macOS-Link ist nur aus der Liste
 * github.com/bvanpeski/SystemPreferences belegt. Öffnet er nichts, bleibt die Anleitung.
 */
const ANLEITUNG: Record<System, { text: Schluessel; link: string; anderes: System; umschalten: Schluessel }> = {
  windows: {
    text: "ablenkung.windows_anleitung",
    link: "ms-settings:notifications",
    anderes: "macos",
    umschalten: "ablenkung.zu_macos",
  },
  macos: {
    text: "ablenkung.macos_anleitung",
    link: "x-apple.systempreferences:com.apple.Focus-Settings.extension",
    anderes: "windows",
    umschalten: "ablenkung.zu_windows",
  },
};

/**
 * Das Betriebssystem laut Browser: zuerst `navigator.userAgentData.platform` (Chromium), sonst `navigator.userAgent`.
 * iPhone und iPad melden "like Mac OS X", aber nicht "Macintosh", und gelten darum nicht als macOS.
 */
function systemErkennen(): System | null {
  const nav = navigator as Navigator & { userAgentData?: { platform: string } };
  const plattform = nav.userAgentData?.platform;
  if (plattform !== undefined && plattform !== "") {
    if (plattform === "Windows") return "windows";
    if (plattform === "macOS") return "macos";
    return null;
  }
  if (nav.userAgent.includes("Windows")) return "windows";
  if (nav.userAgent.includes("Macintosh")) return "macos";
  return null;
}

/** Unter "Mitteilungen am Computer aus": wie es auf diesem System geht, mit Link und Umschalter aufs andere System. */
function MitteilungenAnleitung() {
  const t = useT();
  const [system, setSystem] = useState(systemErkennen);
  if (system === null) {
    return <span className="leise klein haken-zusatz">{t("ablenkung.andere_anleitung")}</span>;
  }
  const a = ANLEITUNG[system];
  return (
    <span className="leise klein haken-zusatz">
      <span>{t(a.text)}</span>
      <a href={a.link}>{t("ablenkung.einstellungen")}</a>
      <button
        type="button"
        className="link"
        onClick={() => {
          setSystem(a.anderes);
        }}
      >
        {t(a.umschalten)}
      </button>
    </span>
  );
}

/**
 * Der Ablenkungs-Hinweis vor dem Start einer Session, siehe 03-lernablauf.md, "Session starten": Mitteilungen
 * stummschalten, Handy weglegen. Der Knopf heisst "Los geht’s", wenn alles abgehakt ist, sonst "Trotzdem starten".
 * Der Browser kann die Mitteilungen des Computers nicht abschalten. Darum steht auch dieser Punkt bei dem, was die
 * Person selbst macht, anders als im Mockup unter "Macht Turned", mit einer Anleitung für ihr System (Ticket 61).
 * `starten` bekommt, ob die Person "Nicht mehr fragen" gewählt hat. × bricht ab, ohne Session.
 */
export function Ablenkungen(props: { starten: (nichtMehrFragen: boolean) => void; abbrechen: () => void }) {
  const t = useT();
  const [erledigt, setErledigt] = useState<Schluessel[]>([]);
  const [nichtMehr, setNichtMehr] = useState(false);
  const alle = erledigt.length === PUNKTE.length;
  return (
    <DialogHintergrund>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="ablenkung-titel">
        <div className="dialog-kopf">
          <h3 id="ablenkung-titel">{t("ablenkung.titel")}</h3>
          <button type="button" className="symbol" onClick={props.abbrechen} aria-label={t("ablenkung.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <span className="abschnitt-titel">{t("ablenkung.machst_du")}</span>
        {PUNKTE.map((p) => (
          <Fragment key={p.text}>
            <label className="haken">
              <input
                type="checkbox"
                checked={erledigt.includes(p.text)}
                onChange={(e) => {
                  const an = e.target.checked;
                  setErledigt((alt) => (an ? [...alt, p.text] : alt.filter((x) => x !== p.text)));
                }}
              />
              <span>
                {t(p.text)}
                {p.hilfe && <span className="leise klein haken-hilfe">{t(p.hilfe)}</span>}
              </span>
            </label>
            {p.text === "ablenkung.mitteilungen" && <MitteilungenAnleitung />}
          </Fragment>
        ))}
        <div className="dialog-fuss">
          <label className="haken klein">
            <input
              type="checkbox"
              checked={nichtMehr}
              onChange={(e) => {
                setNichtMehr(e.target.checked);
              }}
            />
            {t("ablenkung.nicht_mehr")}
          </label>
          <span />
          <button
            type="button"
            className="haupt"
            autoFocus
            onClick={() => {
              props.starten(nichtMehr);
            }}
          >
            {t(alle ? "ablenkung.los" : "ablenkung.trotzdem")}
          </button>
        </div>
      </div>
    </DialogHintergrund>
  );
}
