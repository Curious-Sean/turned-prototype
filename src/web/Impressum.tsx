import type { Schluessel } from "../shared/woerterbuch";
import { BuchAngaben } from "./ProbePdfs";
import { LIZENZEN, SOFTWARE } from "./software";
import { useT } from "./sprache";

/** Ticket 41: das Foto aus dem Impressum des Mockups, von turned selbst ausgeliefert (src/web/public/impressum/). */
const FOTO = "/impressum/sean-oppliger.jpg";

/**
 * Ticket 41: das Impressum aus dem Mockup, mit Foto, Betreiber, Kontakt, Haftungsausschluss und Urheberrecht im Wortlaut
 * dort. Entschieden vom Gründer am 14.12.2026: "Hinweis zum Inhalt" mit Fables Text statt "Beispieldaten", die
 * Softwareliste aus den ausgelieferten Paketen (`SOFTWARE`), keine Postadresse.
 */
export function Impressum() {
  const t = useT();
  const liste = LIZENZEN.map((lizenz) => {
    const pakete = SOFTWARE.filter((s) => s.lizenz === lizenz).map((s) => s.paket);
    return `${pakete.join(", ")} (${t(`impressum.lizenz.${lizenz}` as Schluessel)})`;
  }).join(", ");
  return (
    <main className="textseite">
      <h1>{t("impressum.titel")}</h1>
      <img className="impressum-foto" src={FOTO} alt={t("impressum.betreiber")} />
      <p>
        {t("impressum.betreiber")}
        <br />
        {t("impressum.email")}: <a href={`mailto:${t("impressum.email_adresse")}`}>{t("impressum.email_adresse")}</a>
        <br />
        {t("impressum.linkedin")}:{" "}
        <a href={`https://${t("impressum.linkedin_adresse")}`} target="_blank" rel="noopener noreferrer">
          {t("impressum.linkedin_adresse")}
        </a>
      </p>
      <h2>{t("impressum.hinweis.titel")}</h2>
      <p>{t("impressum.hinweis.text")}</p>
      <h2>{t("impressum.haftung.titel")}</h2>
      <p>{t("impressum.haftung.text")}</p>
      <p>{t("impressum.haftung.links")}</p>
      <h2>{t("impressum.urheberrecht.titel")}</h2>
      <p>{t("impressum.urheberrecht.text")}</p>
      <section aria-label={t("impressum.software.titel")}>
        <p>{t("impressum.software.text", { liste })}</p>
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
