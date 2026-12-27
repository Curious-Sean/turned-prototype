import { useState, type SyntheticEvent } from "react";
import { passwortSchema, type LoginZustimmung } from "../shared/schemas";
import { ersterLogin } from "./api";
import { useSprache, useT } from "./sprache";
import { Sprachwahl } from "./Sprachwahl";
import { mitAuswahl, Zustimmungsfelder } from "./Zustimmungsfelder";

/**
 * Mit dem Startpasswort: eigenes Passwort wählen und den offenen Texten zustimmen, beim ersten Login beiden. Nach einem
 * zurückgesetzten Passwort (Ticket 538) ist meist keiner offen, die Zustimmungen von früher gelten weiter.
 */
export function ErsterLogin(props: { offen: readonly LoginZustimmung[]; zurueckgesetztAm?: string | undefined; erledigt: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [passwort, setPasswort] = useState("");
  const [wiederholung, setWiederholung] = useState("");
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<LoginZustimmung>>(new Set());
  const alleGewaehlt = props.offen.every((art) => gewaehlt.has(art));
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function absenden(e: SyntheticEvent) {
    e.preventDefault();
    setFehler(null);
    if (!passwortSchema.safeParse(passwort).success) {
      setFehler(t("erster_login.fehler.zu_kurz"));
      return;
    }
    if (passwort !== wiederholung) {
      setFehler(t("erster_login.fehler.ungleich"));
      return;
    }
    if (!alleGewaehlt) return;
    setLaeuft(true);
    const ergebnis = await ersterLogin({
      neuesPasswort: passwort,
      sprache,
      zustimmungen: { nutzungsbedingungen: true, datenschutz: true },
    });
    setLaeuft(false);
    if (ergebnis.ok) {
      props.erledigt();
      return;
    }
    setFehler(ergebnis.code === "gleiches_passwort" ? t("erster_login.fehler.gleiches_passwort") : t("fehler.allgemein"));
  }

  return (
    <div className="mitte">
      <form className="karte breit" onSubmit={(e) => void absenden(e)}>
        <Sprachwahl />
        <h1>{t(props.offen.length > 0 ? "erster_login.titel" : "neues_passwort.titel")}</h1>
        <p className="leise">{t(props.offen.length > 0 ? "erster_login.einleitung" : "neues_passwort.einleitung")}</p>
        {/* Ticket 540: Der Administrator könnte sich mit dem Startpasswort selbst anmelden. Darum sieht die Person den Zeitpunkt. */}
        {props.zurueckgesetztAm === undefined ? null : (
          <p>
            {t("neues_passwort.durch_administrator", {
              zeit: new Intl.DateTimeFormat(sprache, { dateStyle: "medium", timeStyle: "short" }).format(new Date(props.zurueckgesetztAm)),
            })}
          </p>
        )}
        <label className="feld">
          {t("erster_login.neues_passwort")}
          <input
            type="password"
            autoComplete="new-password"
            required
            value={passwort}
            onChange={(e) => {
              setPasswort(e.target.value);
            }}
          />
        </label>
        <label className="feld">
          {t("erster_login.wiederholen")}
          <input
            type="password"
            autoComplete="new-password"
            required
            value={wiederholung}
            onChange={(e) => {
              setWiederholung(e.target.value);
            }}
          />
        </label>
        <Zustimmungsfelder
          arten={props.offen}
          gewaehlt={gewaehlt}
          aendern={(art, an) => {
            setGewaehlt(mitAuswahl(gewaehlt, art, an));
          }}
        />
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button className="haupt" type="submit" disabled={laeuft || !alleGewaehlt}>
          {t("erster_login.senden")}
        </button>
      </form>
    </div>
  );
}
