import { useEffect, useRef, useState } from "react";
import type { SessionUmzug } from "../shared/schemas";
import { sessionUmzugLaden } from "./api";
import { useT } from "./sprache";

/**
 * Ticket 221: die Meldung, bevor eine Session in ein anderes Thema zieht (04-oberflaeche.md, "Ziehen und Ablegen",
 * entschieden am 16.12.2026 vom Gründer). Sie nennt die Lernziele, die mitgehen, die, die bleiben, mit den Sessions, die
 * sie nutzen, und die Dokumente. Erst "Verschieben" ändert etwas.
 */
export function SessionUmzugFrage(props: {
  session: { id: string; name: string };
  /** Name des Themas, in dem die Session liegt, leer ohne Thema. */
  thema: string;
  ziel: string;
  /** Ticket 268: Die Session geht auf die oberste Ebene, ihre Lernziele gehören danach ihr. */
  nachOben: boolean;
  /** Ticket 340: Die Session geht ohne Thema in den Ordner `ziel`, sonst wie `nachOben`. */
  inOrdner?: boolean;
  abbrechen: () => void;
  /** False, wenn das Verschieben nicht ging. */
  bestaetigen: () => Promise<boolean>;
}) {
  const t = useT();
  const [umzug, setUmzug] = useState<SessionUmzug | null>(null);
  const [fehler, setFehler] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const abbrechenKnopf = useRef<HTMLButtonElement>(null);
  const { thema, ziel, nachOben } = props;

  useEffect(() => {
    abbrechenKnopf.current?.focus();
    void sessionUmzugLaden(props.session.id, nachOben).then((e) => {
      if (e.ok) setUmzug(e.wert);
      else setFehler(true);
    });
  }, [props.session.id, nachOben]);

  async function bestaetigen() {
    setLaeuft(true);
    if (await props.bestaetigen()) return;
    setLaeuft(false);
    setFehler(true);
  }

  const titel = nachOben && !props.inOrdner ? t("umzug.titel.oben", { name: props.session.name }) : t("umzug.titel", { name: props.session.name, ziel });
  // Ohne Thema gehören die Lernziele der Session und gehen alle ins Thema (Ticket 268).
  const wandernText = nachOben ? "umzug.wandern.oben" : thema === "" ? "umzug.wandern.ins_thema" : "umzug.wandern";
  return (
    <div
      className="rueckfrage umzug-frage klein"
      role="alertdialog"
      aria-label={titel}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        props.abbrechen();
      }}
    >
      <strong>{titel}</strong>
      {fehler && <span role="alert">{t("umzug.fehler")}</span>}
      {!umzug && !fehler && <span>{t("umzug.laedt")}</span>}
      {umzug && (
        <>
          {umzug.wandern.length > 0 && (
            <div>
              {t(wandernText, { thema, ziel })}
              <ul>
                {umzug.wandern.map((l) => (
                  <li key={l.kurznummer}>
                    {l.kurznummer} {l.wortlaut}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {umzug.bleiben.length > 0 && (
            <div>
              {t(nachOben ? "umzug.bleiben.oben" : "umzug.bleiben", { thema, ziel })}
              <ul>
                {umzug.bleiben.map((l) => (
                  <li key={l.kurznummer}>
                    {l.kurznummer} {l.wortlaut},{" "}
                    {t("umzug.genutzt", {
                      sessions: l.sessions
                        .map((s) => t(s.imPapierkorb ? "umzug.im_papierkorb" : "umzug.session", { name: s.name ?? "" }))
                        .join(", "),
                    })}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {umzug.dokumente.length > 0 && (
            <div>
              {t("umzug.dokumente")}
              <ul>
                {umzug.dokumente.map((name, i) => (
                  <li key={`${String(i)} ${name}`}>{name}</li>
                ))}
              </ul>
            </div>
          )}
          {umzug.pfeile > 0 && <span>{t("umzug.pfeile", { thema, n: String(umzug.pfeile) })}</span>}
          <span>{t("umzug.kein_zurueck")}</span>
        </>
      )}
      <div className="rueckfrage-knoepfe">
        <button ref={abbrechenKnopf} type="button" className="neben" onClick={props.abbrechen}>
          {t("loeschen.abbrechen")}
        </button>
        <button type="button" className="dunkel" disabled={!umzug || laeuft} onClick={() => void bestaetigen()}>
          {t("umzug.bestaetigen")}
        </button>
      </div>
    </div>
  );
}
