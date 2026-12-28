import { useEffect, useRef, useState } from "react";
import { chatgptPunktSchema, type ChatGpt as ChatGptStand, type Modellzugang } from "../shared/schemas";
import { chatgptAbmelden, chatgptAnmelden, chatgptModelleSpeichern, chatgptPruefen, modellzugangLaden } from "./api";
import { Icon } from "./Icon";
import { Modellwahl } from "./Modellwahl";
import { useT } from "./sprache";

/** Abstand, in dem die Seite nachfragt, solange eine Anmeldung offen ist oder der Selbsttest läuft. */
const NACHFRAGEN_MS = 2500;

/**
 * Ticket 584, ADR 0014: "Sign in with ChatGPT". Die Anmeldung läuft in einem neuen Tab bei OpenAI, diese Seite fragt nach,
 * bis sie gilt. Danach zeigt sie das Konto, die Modelle und je Punkt das Ergebnis des Selbsttests mit der Meldung von
 * OpenAI, damit eine Testperson sie weitergeben kann. `kurz`: beim Einrichten nur zwei Sätze vor dem Knopf, entschieden am
 * 28.12.2026 vom Gründer (Ticket 614).
 */
export function ChatGpt(props: { chatgpt: ChatGptStand; zugang: Modellzugang; kurz?: boolean; geaendert: (neu: Modellzugang) => void }) {
  const t = useT();
  const { chatgpt } = props;
  const wahl = props.zugang.stand.modus === "chatgpt" ? props.zugang.stand : null;
  const [gut, setGut] = useState<string | null>(null);
  const [guenstig, setGuenstig] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  /** Der Browser hat den neuen Tab blockiert: Die Person öffnet die Seite von OpenAI selbst. */
  const [adresse, setAdresse] = useState<string | null>(null);

  const { geaendert } = props;
  const weitergeben = useRef(geaendert);
  useEffect(() => {
    weitergeben.current = geaendert;
  }, [geaendert]);
  const nachfragen = chatgpt.anmeldungOffen || chatgpt.test.laeuft;
  useEffect(() => {
    if (!nachfragen) return;
    let aktiv = true;
    const uhr = setInterval(() => {
      void modellzugangLaden().then((ergebnis) => {
        if (aktiv && ergebnis.ok) weitergeben.current(ergebnis.wert);
      });
    }, NACHFRAGEN_MS);
    return () => {
      aktiv = false;
      clearInterval(uhr);
    };
  }, [nachfragen]);

  async function ausfuehren(aufruf: () => ReturnType<typeof modellzugangLaden>) {
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await aufruf();
    setLaeuft(false);
    if (!ergebnis.ok) {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
      return;
    }
    setAdresse(null);
    setGut(null);
    setGuenstig(null);
    geaendert(ergebnis.wert);
  }

  async function anmelden(neu: boolean) {
    // Der Tab muss beim Klick aufgehen, später hält ihn der Browser für Werbung. Er bekommt die Adresse, sobald sie da ist.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await chatgptAnmelden(neu);
    if (!ergebnis.ok) {
      tab?.close();
      setLaeuft(false);
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
      return;
    }
    const seite = ergebnis.wert.adresse;
    if (tab) tab.location.replace(seite);
    await ausfuehren(modellzugangLaden);
    if (!tab) {
      // Ticket 585: Die Windows-App öffnet keinen leeren Tab, sie gibt die fertige Adresse an den Browser weiter. Der Link
      // bleibt für den Fall, dass auch das nicht geht.
      window.open(seite, "_blank", "noopener");
      setAdresse(seite);
    }
  }

  const modellwahl = (art: "gut" | "guenstig", wert: string, waehlen: (id: string) => void) => (
    <Modellwahl
      bezeichnung={t(`modelle.sprach.${art}`)}
      gruppen={[{ name: "ChatGPT", eintraege: chatgpt.modelle.map((m) => ({ wert: m.id, name: m.name, preis: null })) }]}
      wert={wert}
      waehlen={waehlen}
    />
  );
  const gewaehlt = { gut: gut ?? wahl?.gut ?? "", guenstig: guenstig ?? wahl?.guenstig ?? "" };
  const getestet = [...new Set(chatgpt.test.ergebnisse.map((e) => e.modell))];

  return (
    <form
      className="modellzugang-form"
      aria-label={t("chatgpt.titel")}
      onSubmit={(e) => {
        e.preventDefault();
        void ausfuehren(() => chatgptModelleSpeichern(gewaehlt));
      }}
    >
      <h3>
        <Icon name="key" groesse={20} />
        {t("chatgpt.titel")}
      </h3>
      {props.kurz ? (
        <span className="klein" role="note">{t("chatgpt.kurz")}</span>
      ) : (
        <>
          <span className="klein leise">{t("chatgpt.einleitung")}</span>
          <span className="klein" role="note">{t("chatgpt.unerprobt")}</span>
          <span className="klein leise">{t("chatgpt.hinweis")}</span>
          <span className="klein leise">{t("chatgpt.nicht_im_abo")}</span>
        </>
      )}
      {!chatgpt.nutzbar && <span className="klein" role="alert">{t("chatgpt.nicht_lokal")}</span>}
      {chatgpt.hinweis && (
        <span className="klein" role="alert">
          {t(`chatgpt.hinweis.${chatgpt.hinweis.art}`)}
          {chatgpt.hinweis.wortlaut && ` ${t("chatgpt.wortlaut", { wortlaut: chatgpt.hinweis.wortlaut })}`}
        </span>
      )}

      {chatgpt.stand !== "abgemeldet" && (
        <div className="einstellungen-zeile">
          <span className="wachsen klein schluessel-gilt" role="status">
            {t(chatgpt.stand === "angemeldet" ? "chatgpt.angemeldet" : "chatgpt.abgelaufen", { email: chatgpt.email ?? "ChatGPT" })}
          </span>
          <a className="klein" href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
            {t("chatgpt.verbrauch")}
          </a>
        </div>
      )}
      {chatgpt.nutzbar && chatgpt.stand !== "angemeldet" && (
        <>
          <button type="button" className="haupt" disabled={laeuft} onClick={() => void anmelden(false)}>
            {t("chatgpt.anmelden")}
          </button>
          {chatgpt.bekannt && (
            <button type="button" className="einstellungen-abbrechen" disabled={laeuft} onClick={() => void anmelden(true)}>
              {t("chatgpt.anderes_konto")}
            </button>
          )}
        </>
      )}
      {chatgpt.anmeldungOffen && (
        <span className="klein" role="status">
          {t("chatgpt.wartet")}{" "}
          {adresse && (
            <a href={adresse} target="_blank" rel="noreferrer">
              {t("chatgpt.oeffnen")}
            </a>
          )}
        </span>
      )}

      {chatgpt.stand === "angemeldet" && (
        <>
          {chatgpt.modelle.length > 0 && (
            <>
              <div className="admin-zwei">
                {modellwahl("gut", gewaehlt.gut, setGut)}
                {modellwahl("guenstig", gewaehlt.guenstig, setGuenstig)}
              </div>
              <button type="submit" className="haupt" disabled={laeuft || (gewaehlt.gut === wahl?.gut && gewaehlt.guenstig === wahl.guenstig)}>
                {t("modellzugang.speichern")}
              </button>
            </>
          )}
          <div className="einstellungen-zeile">
            <span className="wachsen klein" role="status">
              {t(chatgpt.test.laeuft ? "chatgpt.test_laeuft" : getestet.length > 0 ? "chatgpt.test" : "chatgpt.test_fehlt")}
            </span>
            <button type="button" className="einstellungen-abbrechen" disabled={laeuft || chatgpt.test.laeuft} onClick={() => void ausfuehren(chatgptPruefen)}>
              {t("claudecode.erneut")}
            </button>
          </div>
          {!chatgpt.test.laeuft &&
            getestet.map((modell) => (
              <div key={modell} className="klein">
                <strong>{chatgpt.modelle.find((m) => m.id === modell)?.name ?? modell}</strong>
                <ul>
                  {chatgptPunktSchema.options.map((punkt) => {
                    const e = chatgpt.test.ergebnisse.find((x) => x.modell === modell && x.punkt === punkt);
                    if (!e) return null;
                    return (
                      <li key={punkt}>
                        {t(`chatgpt.punkt.${punkt}`)}: {t(`chatgpt.geht.${e.geht}`)}
                        {e.geht === "nein" && punkt !== "text" && ` ${t(`chatgpt.folge.${punkt}`)}`}
                        {e.meldung && ` ${t("chatgpt.wortlaut", { wortlaut: e.meldung })}`}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
        </>
      )}
      {meldung && <span className="klein" role="alert">{meldung}</span>}
      {chatgpt.stand !== "abgemeldet" && (
        <>
          <span className="klein leise">{t("chatgpt.abmelden_folge")}</span>
          <button type="button" className="einstellungen-loeschen" disabled={laeuft} onClick={() => void ausfuehren(chatgptAbmelden)}>
            {t("chatgpt.abmelden")}
          </button>
        </>
      )}
    </form>
  );
}
