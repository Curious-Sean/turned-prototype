import { useState, type SyntheticEvent } from "react";
import { passwortSchema, loginZustimmungSchema, type LoginZustimmung } from "../shared/schemas";
import { ersterLogin } from "./api";
import { useSprache, useT } from "./sprache";
import { Sprachwahl } from "./Sprachwahl";
import { mitAuswahl, Zustimmungsfelder } from "./Zustimmungsfelder";

/** Beim ersten Login: eigenes Passwort wählen und beiden Texten zustimmen. Ohne Zustimmung geht es nicht weiter. */
export function ErsterLogin(props: { erledigt: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [passwort, setPasswort] = useState("");
  const [wiederholung, setWiederholung] = useState("");
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<LoginZustimmung>>(new Set());
  const alleGewaehlt = loginZustimmungSchema.options.every((art) => gewaehlt.has(art));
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
        <h1>{t("erster_login.titel")}</h1>
        <p className="leise">{t("erster_login.einleitung")}</p>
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
          arten={loginZustimmungSchema.options}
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
