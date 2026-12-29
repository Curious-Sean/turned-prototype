import { useState, type SyntheticEvent } from "react";
import { anmelden } from "./api";
import { useT } from "./sprache";
import { Sprachwahl } from "./Sprachwahl";
import { Turny } from "./Turny";

/** `startpasswort`: Die Person meldet sich zum ersten Mal oder nach dem Zurücksetzen an, das Feld nennt das Startpasswort (Ticket 678). */
export function Login(props: { startpasswort: boolean; angemeldet: () => void }) {
  const t = useT();
  const [benutzername, setBenutzername] = useState("");
  const [passwort, setPasswort] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function absenden(e: SyntheticEvent) {
    e.preventDefault();
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await anmelden(benutzername.trim(), passwort);
    setLaeuft(false);
    if (ergebnis.ok) {
      props.angemeldet();
      return;
    }
    setFehler(ergebnis.status === 429 ? t("login.fehler.zu_viele") : ergebnis.code === "konto_gesperrt" ? t("login.fehler.gesperrt") : t("login.fehler.falsch"));
  }

  return (
    <div className="mitte">
      <form className="karte" onSubmit={(e) => void absenden(e)}>
        <Sprachwahl />
        <div className="turny">
          <Turny />
        </div>
        <h1>{t("login.titel")}</h1>
        <p className="leise">{t(props.startpasswort ? "login.einleitung_startpasswort" : "login.einleitung")}</p>
        <label className="feld">
          {t("login.benutzername")}
          <input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            required
            value={benutzername}
            onChange={(e) => {
              setBenutzername(e.target.value);
            }}
          />
        </label>
        <label className="feld">
          {t(props.startpasswort ? "login.startpasswort" : "login.passwort")}
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={passwort}
            onChange={(e) => {
              setPasswort(e.target.value);
            }}
          />
        </label>
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button className="haupt" type="submit" disabled={laeuft}>
          {t("login.senden")}
        </button>
      </form>
    </div>
  );
}
