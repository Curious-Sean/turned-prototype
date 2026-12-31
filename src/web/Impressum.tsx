import { useEffect, useState } from "react";
import { URHEBER, type Betreiber } from "../shared/betreiber";
import type { Schluessel } from "../shared/woerterbuch";
import { BuchAngaben } from "./ProbePdfs";
import { betreiberLaden } from "./api";
import { LIZENZEN, SOFTWARE, VORLAGEN } from "./software";
import { useT } from "./sprache";

/** Ticket 41: das Foto aus dem Impressum des Mockups, von turned selbst ausgeliefert (src/web/public/impressum/). */
const FOTO = "/impressum/sean-oppliger.jpg";

/**
 * Ticket 41: das Impressum aus dem Mockup, mit Foto, Betreiber, Kontakt, Haftungsausschluss und Urheberrecht im Wortlaut
 * dort. Entschieden vom Gründer am 14.12.2026: "Hinweis zum Inhalt" mit Fables Text statt "Beispieldaten", die
 * Softwareliste aus den ausgelieferten Paketen (`SOFTWARE`), keine Postadresse. Ticket 542: Der Betreiber kommt vom Server.
 */
export function Impressum() {
  const t = useT();
  const liste = LIZENZEN.map((lizenz) => {
    const pakete = [...SOFTWARE, ...VORLAGEN].filter((s) => s.lizenz === lizenz).map((s) => s.paket);
    return `${pakete.join(", ")} (${t(`impressum.lizenz.${lizenz}` as Schluessel)})`;
  }).join(", ");
  const [stand, setStand] = useState<{ betreiber: Betreiber | null } | "laedt" | "fehler">("laedt");
  useEffect(() => {
    void betreiberLaden().then((ergebnis) => {
      setStand(ergebnis.ok ? ergebnis.wert : "fehler");
    });
  }, []);
  return (
    <main className="textseite">
      <h1>{t("impressum.titel")}</h1>
      {stand === "laedt" && <p className="leise">{t("app.laedt")}</p>}
      {stand === "fehler" && <p className="fehler">{t("fehler.allgemein")}</p>}
      {typeof stand === "object" && <Betreiberangaben betreiber={stand.betreiber} />}
      <h2>{t("impressum.hinweis.titel")}</h2>
      <p>{t("impressum.hinweis.text")}</p>
      <h2>{t("impressum.haftung.titel")}</h2>
      <p>{t("impressum.haftung.text")}</p>
      <p>{t("impressum.haftung.links")}</p>
      <h2>{t("impressum.urheberrecht.titel")}</h2>
      <p>{t("impressum.urheberrecht.text", { name: URHEBER.name })}</p>
      <section aria-label={t("impressum.software.titel")}>
        <p>{t("impressum.software.text", { liste })}</p>
        <p>{t("impressum.schaltplaene")}</p>
        <p>{t("impressum.themes")}</p>
      </section>
      <section aria-label={t("impressum.probe.titel")}>
        <p>
          {t("impressum.probe.titel")}. <BuchAngaben /> {t("impressum.probe.text")}
        </p>
      </section>
      <p>{t("impressum.stand")}</p>
    </main>
  );
}

/** Name und Kontakt des Betreibers. Betreibt ein anderer die Instanz oder ist keiner eingetragen, steht der Urheber dabei. */
function Betreiberangaben({ betreiber }: { betreiber: Betreiber | null }) {
  const t = useT();
  const istUrheber = betreiber?.name === URHEBER.name && betreiber.kontakt === URHEBER.kontakt;
  const kontakt = betreiber?.kontakt ?? null;
  const istWebadresse = kontakt !== null && /^https?:\/\//.test(kontakt);
  return (
    <>
      {istUrheber && <img className="impressum-foto" src={FOTO} alt={URHEBER.name} />}
      <p>
        {betreiber ? betreiber.name : t("impressum.kein_betreiber")}
        {kontakt !== null && (
          <>
            <br />
            {t(istWebadresse ? "impressum.website" : "impressum.email")}:{" "}
            {istWebadresse ? (
              <a href={kontakt} target="_blank" rel="noopener noreferrer">
                {kontakt}
              </a>
            ) : (
              <a href={`mailto:${kontakt}`}>{kontakt}</a>
            )}
          </>
        )}
        {istUrheber && (
          <>
            <br />
            {t("impressum.linkedin")}:{" "}
            <a href={`https://${t("impressum.linkedin_adresse")}`} target="_blank" rel="noopener noreferrer">
              {t("impressum.linkedin_adresse")}
            </a>
          </>
        )}
      </p>
      {!istUrheber && <p>{t("impressum.urheber", { name: URHEBER.name })}</p>}
    </>
  );
}
