import { useState, type SyntheticEvent } from "react";
import type { Anbieter, Dienst, DienstschluesselStand, Modellzugang } from "../shared/schemas";
import { dienstschluesselLoeschen, dienstschluesselSpeichern, modellzugangLoeschen, modellzugangSpeichern } from "./api";
import { useT } from "./sprache";

/**
 * Bereich "Modell" im Fenster "Einstellungen" (ADR 0007, Ticket 51). Die Person wählt zwischen "Modell von Turned" und
 * "Eigener Schlüssel". Mit eigenem Schlüssel wählt sie Anbieter, gutes und, wenn sie will, günstiges Modell aus
 * Auswahllisten. Vor dem Speichern sagt ein Hinweis, wohin die Inhalte gehen. Ein gespeicherter Schlüssel erscheint nur
 * mit den letzten vier Zeichen. "Modell von Turned" löscht ihn nach einer Rückfrage.
 */
export function Modellzugangbereich(props: { zugang: Modellzugang; geaendert: (neu: Modellzugang) => void }) {
  const t = useT();
  const { stand, auswahl, verfuegbar } = props.zugang;
  const gespeichert = stand.modus === "eigenerSchluessel" ? stand : null;
  const [eigen, setEigen] = useState(gespeichert !== null);
  const [anbieter, setAnbieter] = useState<Anbieter>(gespeichert?.anbieter ?? "anthropic");
  const modelle = (art: "gut" | "guenstig") => auswahl[art].find((a) => a.anbieter === anbieter)?.modelle ?? [];
  const [gut, setGut] = useState(gespeichert?.gut ?? modelle("gut")[0]?.id ?? "");
  const [guenstig, setGuenstig] = useState<string | null>(gespeichert?.guenstig ?? null);
  const [schluessel, setSchluessel] = useState("");
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [loeschenFragen, setLoeschenFragen] = useState(false);

  // Ohne Geheimnis auf dem Server bietet turned den eigenen Schlüssel nicht an. Ein gespeicherter lässt sich löschen.
  if (!verfuegbar && !gespeichert) return null;

  const neuerAnbieter = gespeichert === null || gespeichert.anbieter !== anbieter;
  const preis = (m: { eingabe: number | null; ausgabe: number | null }) =>
    m.eingabe === null || m.ausgabe === null
      ? t("modellzugang.preis_unbekannt")
      : t("modellzugang.preis", { eingabe: String(m.eingabe), ausgabe: String(m.ausgabe) });

  async function speichern(e: SyntheticEvent) {
    e.preventDefault();
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await modellzugangSpeichern({
      anbieter,
      gut,
      guenstig,
      ...(schluessel.trim() === "" ? {} : { schluessel: schluessel.trim() }),
    });
    setLaeuft(false);
    if (ergebnis.ok) {
      setSchluessel("");
      props.geaendert(ergebnis.wert);
      setMeldung(t("modellzugang.gespeichert"));
    } else {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
    }
  }

  async function loeschen() {
    setLaeuft(true);
    const ergebnis = await modellzugangLoeschen();
    setLaeuft(false);
    setLoeschenFragen(false);
    if (ergebnis.ok) {
      setEigen(false);
      setMeldung(null);
      props.geaendert(ergebnis.wert);
    } else {
      setMeldung(t("fehler.allgemein"));
    }
  }

  return (
    <>
      <span className="einstellungen-bereich">{t("modellzugang.bereich")}</span>
      <div className="einstellungen-karte modellzugang">
        <div role="radiogroup" aria-label={t("modellzugang.bereich")} className="modellzugang-modus">
          <label>
            <input
              type="radio"
              name="modus"
              checked={!eigen}
              onChange={() => {
                if (gespeichert) setLoeschenFragen(true);
                else setEigen(false);
              }}
            />
            {t("modellzugang.turned")}
          </label>
          <label>
            <input
              type="radio"
              name="modus"
              checked={eigen}
              disabled={!verfuegbar}
              onChange={() => {
                setEigen(true);
              }}
            />
            {t("modellzugang.eigener")}
          </label>
        </div>

        {loeschenFragen && (
          <div className="einstellungen-loeschen-frage" role="group" aria-label={t("modellzugang.loeschen")}>
            <span>{t("modellzugang.loeschen_frage")}</span>
            <div className="einstellungen-loeschen-knoepfe">
              <button type="button" className="einstellungen-abbrechen" onClick={() => { setLoeschenFragen(false); }}>
                {t("einstellungen.abbrechen")}
              </button>
              <button type="button" className="einstellungen-loeschen-ja" disabled={laeuft} onClick={() => void loeschen()}>
                {t("modellzugang.loeschen")}
              </button>
            </div>
          </div>
        )}

        {gespeichert && !loeschenFragen && (
          <div className="einstellungen-zeile">
            <span className="wachsen">{t("modellzugang.gespeichert_endung", { endung: gespeichert.endung || "????" })}</span>
            <button type="button" className="einstellungen-loeschen" onClick={() => { setLoeschenFragen(true); }}>
              {t("modellzugang.loeschen")}
            </button>
          </div>
        )}

        {eigen && verfuegbar && (
          <form className="modellzugang-form" onSubmit={(e) => void speichern(e)}>
            <label>
              {t("modelle.anbieter")}
              <select
                value={anbieter}
                onChange={(e) => {
                  const neu = auswahl.gut.find((a) => a.anbieter === e.target.value);
                  if (!neu) return;
                  setAnbieter(neu.anbieter);
                  setGut(neu.modelle[0]?.id ?? "");
                  setGuenstig(null);
                }}
              >
                {auswahl.gut.map((a) => (
                  <option key={a.anbieter} value={a.anbieter}>
                    {a.anbieter}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("modelle.gut")}
              <select value={gut} onChange={(e) => { setGut(e.target.value); }}>
                {modelle("gut").map((m) => (
                  <option key={m.id} value={m.id}>
                    {`${m.name}: ${preis(m)}`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("modelle.guenstig")}
              <select value={guenstig ?? ""} onChange={(e) => { setGuenstig(e.target.value === "" ? null : e.target.value); }}>
                <option value="">{t("modellzugang.wie_gut")}</option>
                {modelle("guenstig").map((m) => (
                  <option key={m.id} value={m.id}>
                    {`${m.name}: ${preis(m)}`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("modellzugang.schluessel")}
              <input
                type="password"
                autoComplete="off"
                value={schluessel}
                placeholder={neuerAnbieter ? "" : t("modellzugang.schluessel_behalten")}
                onChange={(e) => { setSchluessel(e.target.value); }}
              />
            </label>
            <span className="klein leise">{t("modellzugang.hinweis", { anbieter })}</span>
            {meldung && <span className="klein">{meldung}</span>}
            <button type="submit" className="haupt" disabled={laeuft || gut === "" || (neuerAnbieter && schluessel.trim() === "")}>
              {laeuft ? t("modellzugang.prueft") : t("modellzugang.speichern")}
            </button>
          </form>
        )}
        {!eigen && meldung && <span className="klein">{meldung}</span>}
      </div>
    </>
  );
}

/** Textschlüssel im Wörterbuch pro Dienst: "jevschluessel." für Jev, "deepgramschluessel." für Deepgram. */
const TEXTE = { typesafe: "jevschluessel", deepgram: "deepgramschluessel" } as const;

/**
 * Bereiche "Entscheider Jev" (Ticket 202) und "Mikrofon" (Ticket 203) in den Einstellungen. Die Person kann einen eigenen
 * Schlüssel für Jev von TypeSafe oder für Deepgram speichern, ersetzen und löschen, unabhängig vom Modus im Bereich
 * "Modell". Vor dem Speichern sagt ein Hinweis, dass die Aufrufe dann unter ihrem Vertrag mit dem Anbieter laufen und
 * nicht zum Kostenlimit zählen. Ein gespeicherter Schlüssel erscheint nur mit den letzten vier Zeichen.
 */
export function Dienstschluesselbereich(props: {
  dienst: Dienst;
  stand: DienstschluesselStand;
  geaendert: (neu: DienstschluesselStand) => void;
}) {
  const t = useT();
  const text = (k: string) => t(`${TEXTE[props.dienst]}.${k}` as Parameters<typeof t>[0]);
  const gespeichert = props.stand[props.dienst];
  const verfuegbar = props.stand.verfuegbar[props.dienst];
  const [schluessel, setSchluessel] = useState("");
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [loeschenFragen, setLoeschenFragen] = useState(false);

  // Ohne Geheimnis, bei Jev auch ohne Jev auf dem Server, bietet turned den Schlüssel nicht an. Ein gespeicherter lässt sich löschen.
  if (!verfuegbar && !gespeichert) return null;

  async function speichern(e: SyntheticEvent) {
    e.preventDefault();
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await dienstschluesselSpeichern(props.dienst, schluessel.trim());
    setLaeuft(false);
    if (ergebnis.ok) {
      setSchluessel("");
      props.geaendert(ergebnis.wert);
      setMeldung(text("gespeichert"));
    } else {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
    }
  }

  async function loeschen() {
    setLaeuft(true);
    const ergebnis = await dienstschluesselLoeschen(props.dienst);
    setLaeuft(false);
    setLoeschenFragen(false);
    if (ergebnis.ok) {
      setMeldung(null);
      props.geaendert(ergebnis.wert);
    } else {
      setMeldung(t("fehler.allgemein"));
    }
  }

  return (
    <>
      <span className="einstellungen-bereich">{text("bereich")}</span>
      <div className="einstellungen-karte modellzugang">
        <span className="klein leise">{text("einleitung")}</span>
        {loeschenFragen && (
          <div className="einstellungen-loeschen-frage" role="group" aria-label={text("loeschen")}>
            <span>{text("loeschen_frage")}</span>
            <div className="einstellungen-loeschen-knoepfe">
              <button type="button" className="einstellungen-abbrechen" onClick={() => { setLoeschenFragen(false); }}>
                {t("einstellungen.abbrechen")}
              </button>
              <button type="button" className="einstellungen-loeschen-ja" disabled={laeuft} onClick={() => void loeschen()}>
                {text("loeschen")}
              </button>
            </div>
          </div>
        )}
        {gespeichert && !loeschenFragen && (
          <div className="einstellungen-zeile">
            <span className="wachsen">{t("modellzugang.gespeichert_endung", { endung: gespeichert.endung || "????" })}</span>
            <button type="button" className="einstellungen-loeschen" onClick={() => { setLoeschenFragen(true); }}>
              {text("loeschen")}
            </button>
          </div>
        )}
        {verfuegbar && (
          <form className="modellzugang-form" onSubmit={(e) => void speichern(e)}>
            <label>
              {gespeichert ? text("ersetzen") : text("schluessel")}
              <input type="password" autoComplete="off" value={schluessel} onChange={(e) => { setSchluessel(e.target.value); }} />
            </label>
            <span className="klein leise">{text("hinweis")}</span>
            {meldung && <span className="klein">{meldung}</span>}
            <button type="submit" className="haupt" disabled={laeuft || schluessel.trim() === ""}>
              {laeuft ? t("modellzugang.prueft") : t("modellzugang.speichern")}
            </button>
          </form>
        )}
        {!verfuegbar && meldung && <span className="klein">{meldung}</span>}
      </div>
    </>
  );
}
