import { useEffect, useState, type SyntheticEvent } from "react";
import { kontoAnlegenSchema } from "../shared/schemas";
import type { Konto, Konten as Liste, Startpasswort } from "../shared/schemas";
import { kontenLaden, kontoAendern, kontoAnlegen, kontoPasswortZuruecksetzen, type Ergebnis } from "./api";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/** Was ein Knopf in der Zeile eines Kontos tut. Alles ausser dem Entsperren fragt vorher nach. */
type Handlung = "sperren" | "entsperren" | "zuruecksetzen" | "rolle_geben" | "rolle_nehmen";

/**
 * Ticket 540: der Bereich "Konten" der Verwaltung. Der Administrator legt Konten an, sperrt sie, setzt Passwörter zurück
 * und vergibt die Rolle. Sein eigenes Konto ändert er hier nicht, so bleibt immer ein Administrator.
 */
export function Konten() {
  const t = useT();
  const [konten, setKonten] = useState<Konto[] | null>(null);
  const [startpasswort, setStartpasswort] = useState<Startpasswort | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState<{ id: string; handlung: Exclude<Handlung, "entsperren"> } | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  // Nur einmal laden, wie die übrige Verwaltung.
  useEffect(() => {
    void kontenLaden().then((ergebnis) => {
      if (ergebnis.ok) setKonten(ergebnis.wert.konten);
      else setFehler("");
    });
  }, []);

  /** Führt eine Anfrage aus und übernimmt die neue Liste. Ein früheres Startpasswort verschwindet dabei. */
  async function ausfuehren(anfrage: () => Promise<Ergebnis<Liste | Startpasswort>>): Promise<boolean> {
    setLaeuft(true);
    setFehler(null);
    setStartpasswort(null);
    const ergebnis = await anfrage();
    setLaeuft(false);
    if (!ergebnis.ok) {
      setFehler(ergebnis.code === "benutzername_vergeben" ? t("konten.fehler.vergeben") : "");
      return false;
    }
    setFrage(null);
    setKonten(ergebnis.wert.konten);
    if ("startpasswort" in ergebnis.wert) setStartpasswort(ergebnis.wert);
    return true;
  }

  const handeln = (id: string, handlung: Handlung) =>
    ausfuehren(() => {
      switch (handlung) {
        case "sperren":
          return kontoAendern(id, { gesperrt: true });
        case "entsperren":
          return kontoAendern(id, { gesperrt: false });
        case "rolle_geben":
          return kontoAendern(id, { administrator: true });
        case "rolle_nehmen":
          return kontoAendern(id, { administrator: false });
        case "zuruecksetzen":
          return kontoPasswortZuruecksetzen(id);
      }
    });

  return (
    <>
      <div className="admin-kopf">
        <h1>{t("modelle.menue.konten")}</h1>
        <p className="leise">{t("konten.einleitung")}</p>
      </div>
      <Anlegen laeuft={laeuft} anlegen={(eingabe) => ausfuehren(() => kontoAnlegen(eingabe))} />
      {fehler !== null ? (
        <p className="fehler" role="alert">
          {fehler || t("fehler.allgemein")}
        </p>
      ) : null}
      {startpasswort ? (
        <div className="admin-einbetten" role="status">
          <span>{t("konten.startpasswort", { name: startpasswort.benutzername })}</span>
          <code className="konten-startpasswort">{startpasswort.startpasswort}</code>
          <span className="leise">{t("konten.startpasswort_hinweis")}</span>
        </div>
      ) : null}
      {konten ? (
        <section className="admin-tafel" aria-label={t("konten.liste")}>
          <h2>
            <Icon name="person" groesse={20} />
            {t("konten.liste")}
          </h2>
          <ul className="konten-liste">
            {konten.map((konto) => (
              <li key={konto.id}>
                <div className="konten-zeile">
                  <span className="konten-name">{konto.benutzername}</span>
                  <span className="leise">
                    {[konto.eigenes && t("konten.eigenes"), konto.administrator && t("konten.administrator"), konto.gesperrt && t("konten.gesperrt")]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                  {konto.eigenes ? null : (
                    <span className="konten-knoepfe" role="group" aria-label={konto.benutzername}>
                      {handlungen(konto).map((handlung) => (
                        <button
                          key={handlung}
                          type="button"
                          className="admin-link"
                          disabled={laeuft}
                          onClick={() => {
                            if (handlung === "entsperren") void handeln(konto.id, handlung);
                            else setFrage({ id: konto.id, handlung });
                          }}
                        >
                          {t(`konten.${handlung}`)}
                        </button>
                      ))}
                    </span>
                  )}
                </div>
                {frage?.id === konto.id ? (
                  <div className="einstellungen-loeschen-frage" role="group" aria-label={t(`konten.${frage.handlung}`)}>
                    <span>{t(`konten.frage.${frage.handlung}`, { name: konto.benutzername })}</span>
                    <div className="einstellungen-loeschen-knoepfe">
                      <button type="button" className="einstellungen-abbrechen" onClick={() => { setFrage(null); }}>
                        {t("einstellungen.abbrechen")}
                      </button>
                      <button type="button" className="einstellungen-loeschen-ja" disabled={laeuft} onClick={() => void handeln(konto.id, frage.handlung)}>
                        {t(`konten.${frage.handlung}`)}
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function handlungen(konto: Konto): Handlung[] {
  return ["zuruecksetzen", konto.administrator ? "rolle_nehmen" : "rolle_geben", konto.gesperrt ? "entsperren" : "sperren"];
}

function Anlegen(props: { laeuft: boolean; anlegen: (eingabe: { benutzername: string; administrator: boolean }) => Promise<boolean> }) {
  const t = useT();
  const [benutzername, setBenutzername] = useState("");
  const [administrator, setAdministrator] = useState(false);
  const [ungueltig, setUngueltig] = useState(false);

  async function absenden(e: SyntheticEvent) {
    e.preventDefault();
    const gueltig = kontoAnlegenSchema.safeParse({ benutzername, administrator }).success;
    setUngueltig(!gueltig);
    if (!gueltig || !(await props.anlegen({ benutzername, administrator }))) return;
    setBenutzername("");
    setAdministrator(false);
  }

  return (
    <form className="admin-tafel" aria-label={t("konten.anlegen")} onSubmit={(e) => void absenden(e)}>
      <h2>
        <Icon name="person_add" groesse={20} />
        {t("konten.anlegen")}
      </h2>
      <div className="adminseite-eingabe">
        <label>
          {t("login.benutzername")}
          <input autoCapitalize="none" autoComplete="off" required value={benutzername} onChange={(e) => { setBenutzername(e.target.value); }} />
        </label>
        <button type="submit" className="haupt" disabled={props.laeuft}>
          {t("konten.anlegen")}
        </button>
      </div>
      {ungueltig ? (
        <p className="fehler" role="alert">
          {t("konten.fehler.name")}
        </p>
      ) : null}
      <label className="konten-rolle">
        <input type="checkbox" checked={administrator} onChange={(e) => { setAdministrator(e.target.checked); }} />
        {t("konten.als_administrator")}
      </label>
      {administrator ? <p className="leise">{t("konten.rechte")}</p> : null}
    </form>
  );
}
