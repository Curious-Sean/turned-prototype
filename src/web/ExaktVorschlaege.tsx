import { useState } from "react";
import type { ExaktVorschlag, Thema } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { exaktWerteVorschlagen, exaktWertStreichen, type Ergebnis } from "./api";
import { useT } from "./sprache";

/**
 * Ticket 420: unter dem Feld Exakt-Werte auf der Themenseite. Steht dort eine Umschreibung, sucht Turny auf Knopfdruck
 * die passenden Zahlen im Material. Die Person streicht, was sie nicht will; die übrigen gelten als Exakt-Werte.
 * `vorher` speichert ein noch offenes Feld, damit Turny die aktuelle Umschreibung liest.
 */
export function ExaktVorschlaege(props: {
  thema: Thema;
  umschreibung: string;
  vorher: () => Promise<void>;
  geaendert: (thema: Thema) => void;
}) {
  const { thema, geaendert } = props;
  async function mitThema(anfrage: Promise<Ergebnis<Thema>>): Promise<Ergebnis<ExaktVorschlag[]>> {
    const ergebnis = await anfrage;
    if (!ergebnis.ok) return ergebnis;
    geaendert(ergebnis.wert);
    return { ok: true, wert: ergebnis.wert.exaktVorschlaege };
  }
  return (
    <ExaktListe
      liste={thema.exaktVorschlaege}
      umschreibung={props.umschreibung}
      suchen={async () => {
        await props.vorher();
        return mitThema(exaktWerteVorschlagen(thema.id));
      }}
      streichen={(wert, gestrichen) => mitThema(exaktWertStreichen(thema.id, wert, gestrichen))}
    />
  );
}

/**
 * Die Liste der vorgeschlagenen Zahlen mit Knopf zum Suchen, für ein Thema und, seit Ticket 422, für "Neue Session" ohne
 * Thema. `suchen` und `streichen` geben bei Erfolg die neue Liste zurück, der Aufrufer hält sie.
 */
export function ExaktListe(props: {
  liste: ExaktVorschlag[];
  umschreibung: string;
  suchen: () => Promise<Ergebnis<ExaktVorschlag[]>>;
  streichen: (wert: string, gestrichen: boolean) => Promise<Ergebnis<ExaktVorschlag[]>>;
}) {
  const t = useT();
  const [sucht, setSucht] = useState(false);
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const liste = props.liste;

  async function suchen() {
    setSucht(true);
    setMeldung(null);
    const ergebnis = await props.suchen();
    setSucht(false);
    if (ergebnis.ok) {
      if (ergebnis.wert.length === liste.length) setMeldung("rahmen.exakt_keine");
      return;
    }
    setMeldung(
      ergebnis.code === "ungueltige_eingabe"
        ? "rahmen.exakt_ohne_material"
        : ergebnis.code === "material_wird_eingelesen"
          ? "rahmen.exakt_wird_eingelesen"
          : ergebnis.code === "kostenlimit_erreicht"
            ? "rahmen.exakt_kostenlimit"
            : ergebnis.code === "kein_schluessel"
              ? "lernziele.kein_schluessel"
              : "rahmen.exakt_fehler",
    );
  }

  async function streichen(wert: string, gestrichen: boolean) {
    const ergebnis = await props.streichen(wert, gestrichen);
    if (!ergebnis.ok) setMeldung("rahmen.exakt_fehler");
  }

  if (props.umschreibung.trim() === "" && liste.length === 0) return null;
  return (
    <div className="exakt-vorschlaege">
      {liste.length > 0 && (
        <>
          <p className="klein leise">{t("rahmen.exakt_liste")}</p>
          <ul>
            {liste.map((v) => (
              <li key={v.wert} className={v.gestrichen ? "gestrichen" : ""}>
                <span className="exakt-wert">{v.wert}</span> <span>{v.bedeutung}</span>{" "}
                <span className="klein leise" title={v.dokument}>
                  {v.fundstelle}
                </span>{" "}
                <button type="button" className="neben klein-knopf" onClick={() => void streichen(v.wert, !v.gestrichen)}>
                  {t(v.gestrichen ? "rahmen.exakt_zurueck" : "rahmen.exakt_streichen")}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {liste.length === 0 && !/\d/.test(props.umschreibung) && <p className="klein leise">{t("rahmen.exakt_ohne_zahl")}</p>}
      {props.umschreibung.trim() !== "" && (
        <button type="button" className="neben klein-knopf" disabled={sucht} onClick={() => void suchen()}>
          {t(sucht ? "rahmen.exakt_sucht" : liste.length > 0 ? "rahmen.exakt_neu_suchen" : "rahmen.exakt_suchen")}
        </button>
      )}
      {meldung && <p className="klein warnung">{t(meldung)}</p>}
    </div>
  );
}
