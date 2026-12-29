import { useEffect, useState } from "react";
import type { ThemaKurz, Vorbild } from "../shared/schemas";
import { vorbildAnlegen, vorbildEntfernen, vorbilderLaden } from "./api";
import { useT } from "./sprache";
import { Icon } from "./Icon";

// Seit dem 29.12.2026 ausgeblendet, entschieden vom Gründer: Keine Ansicht zeigt den Abschnitt. Zum Einschalten steht
// <Vorbilder themen melden /> wieder unter dem Schach in Profil.tsx, dazu die Sätze auf Transparenzseite und Impressum.
// Ticket 38: der Abschnitt "Vorbilder" der Ansicht "Streak" wie im Mockup. "Echt" ist nur eine Markierung: kein
// Benutzername, keine Einladung, keine Nachrichten, darum fehlen die Texte des Mockups dazu (00-ueberblick.md,
// "Echte Vorbilder"). Erfundene Vorbilder tragen in der Liste "· erfunden".

interface Entwurf {
  echt: boolean;
  name: string;
  themaId: string;
  text: string;
}

const LEER: Entwurf = { echt: true, name: "", themaId: "", text: "" };

export function Vorbilder(props: { themen: ThemaKurz[]; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const [liste, setListe] = useState<Vorbild[]>([]);
  const [offen, setOffen] = useState(false);
  const [entwurf, setEntwurf] = useState<Entwurf>(LEER);

  async function laden() {
    const ergebnis = await vorbilderLaden();
    if (ergebnis.ok) setListe(ergebnis.wert);
  }
  useEffect(() => {
    void laden();
  }, []);

  async function anlegen() {
    if (!entwurf.name.trim()) {
      props.melden(t("vorbilder.name_fehlt"));
      return;
    }
    const ergebnis = await vorbildAnlegen({
      name: entwurf.name,
      echt: entwurf.echt,
      themaId: entwurf.themaId || null,
      text: entwurf.text,
    });
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setEntwurf(LEER);
    setOffen(false);
    await laden();
  }

  async function entfernen(id: string) {
    const ergebnis = await vorbildEntfernen(id);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setListe((l) => l.filter((v) => v.id !== id));
  }

  const themaName = (id: string | null) =>
    id === null ? t("vorbilder.alle_themen") : (props.themen.find((th) => th.id === id)?.name ?? t("vorbilder.alle_themen"));

  return (
    <section className="streak-karte vorbilder" aria-labelledby="vorbilder-titel">
      <div className="vorbilder-kopf">
        <h2 id="vorbilder-titel">{t("vorbilder.titel")}</h2>
        <button
          type="button"
          className="symbol gruen-symbol"
          aria-expanded={offen}
          onClick={() => { setOffen(!offen); }}
          title={t("vorbilder.hinzufuegen")}
          aria-label={t("vorbilder.hinzufuegen")}
        >
          <Icon name="person_add" groesse={22} />
        </button>
      </div>
      <span className="klein">{t("vorbilder.beschreibung")}</span>
      {offen && (
        <div className="vorbild-formular">
          <div className="vorbild-art" role="group" aria-label={t("vorbilder.art")}>
            <button type="button" aria-pressed={entwurf.echt} onClick={() => { setEntwurf({ ...entwurf, echt: true }); }}>
              {t("vorbilder.echt")}
            </button>
            <button type="button" aria-pressed={!entwurf.echt} onClick={() => { setEntwurf({ ...entwurf, echt: false }); }}>
              {t("vorbilder.erfunden")}
            </button>
          </div>
          <div className="vorbild-felder">
            <input
              value={entwurf.name}
              placeholder={t("vorbilder.name")}
              aria-label={t("vorbilder.name")}
              maxLength={120}
              onChange={(e) => { setEntwurf({ ...entwurf, name: e.target.value }); }}
            />
            <select
              value={entwurf.themaId}
              aria-label={t("vorbilder.thema")}
              onChange={(e) => { setEntwurf({ ...entwurf, themaId: e.target.value }); }}
            >
              <option value="">{t("vorbilder.alle_themen")}</option>
              {props.themen.map((th) => (
                <option key={th.id} value={th.id}>
                  {th.name}
                </option>
              ))}
            </select>
          </div>
          <input
            value={entwurf.text}
            placeholder={t("vorbilder.warum")}
            aria-label={t("vorbilder.warum")}
            maxLength={500}
            onChange={(e) => { setEntwurf({ ...entwurf, text: e.target.value }); }}
          />
          <button type="button" className="haupt vorbild-anlegen" onClick={() => void anlegen()}>
            {t("vorbilder.anlegen")}
          </button>
        </div>
      )}
      {liste.length === 0 ? (
        <span className="klein leise">{t("vorbilder.leer")}</span>
      ) : (
        <ul className="vorbild-liste">
          {liste.map((v) => (
            <li key={v.id}>
              <span className="vorbild-initiale" aria-hidden="true">
                {v.name.charAt(0).toUpperCase()}
              </span>
              <div className="vorbild-inhalt">
                <div>
                  <span className="vorbild-name">{v.name}</span>{" "}
                  <span className="klein leise">
                    {themaName(v.themaId)}
                    {v.echt ? "" : ` · ${t("vorbilder.erfunden_marke")}`}
                  </span>
                </div>
                {v.text && <span className="klein">{v.text}</span>}
              </div>
              <button
                type="button"
                className="symbol"
                onClick={() => void entfernen(v.id)}
                title={t("vorbilder.entfernen")}
                aria-label={t("vorbilder.entfernen")}
              >
                <Icon name="close" groesse={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
