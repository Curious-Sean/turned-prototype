import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { createReactBlockSpec } from "@blocknote/react";
import type { SkizzeKurz } from "../shared/schemas";
import { skizzeBildAdresse, skizzeLaden, skizzenLaden } from "./api";
import { Skizzeneditor, type Vorlage } from "./Skizzeneditor";
import { useT } from "./sprache";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/**
 * Block "Skizze" in der eigenen Notiz (Ticket 102). Der Block nennt nur die ID der Skizze, Szene und PNG liegen in der
 * Tabelle `skizze`. Ein Klick aufs Vorschaubild öffnet die Zeichenfläche. Ticket 131: Speichern überschreibt die
 * Skizze, die ID im Block bleibt, und jede Notiz mit ihr zeigt die neue Fassung.
 */
export const skizzeBlock = createReactBlockSpec(
  { type: "skizze", propSchema: { skizzeId: { default: "" } }, content: "none" },
  { render: (props) => <SkizzeImText skizzeId={props.block.props.skizzeId} /> },
);

function SkizzeImText(props: { skizzeId: string }) {
  const t = useT();
  const [vorlage, setVorlage] = useState<Vorlage | null>(null);
  if (props.skizzeId === "") return null;

  async function oeffnen() {
    const ergebnis = await skizzeLaden(props.skizzeId);
    if (ergebnis.ok) setVorlage(ergebnis.wert);
  }

  return (
    <>
      <button type="button" className="skizze-bild" title={t("skizze.klicken")} onClick={() => void oeffnen()}>
        <img src={skizzeBildAdresse(props.skizzeId)} alt={t("skizze.bild")} />
      </button>
      {/* Der Dialog hängt am Dokument, ausserhalb des Editors: Tasten und Klicks darin gehören nicht zum Text. */}
      {vorlage &&
        createPortal(
          <Skizzeneditor
            vorlage={vorlage}
            ablage={{ unterSkizzen: true, ueberschreibt: props.skizzeId }}
            knopf="skizze.speichern"
            gesendet={() => {
              setVorlage(null);
            }}
            abbrechen={() => {
              setVorlage(null);
            }}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * Auswahl nach "/" und "Skizze" (Ticket 102): eine neue Skizze zeichnen oder eine unter Inhalte, Skizzen wählen.
 * `gewaehlt` bekommt die ID der Skizze, die in die Notiz kommt.
 */
export function Skizzenwahl(props: { gewaehlt: (skizzeId: string) => void; abbrechen: () => void }) {
  const t = useT();
  const [neu, setNeu] = useState(false);
  const [skizzen, setSkizzen] = useState<SkizzeKurz[] | null>(null);

  useEffect(() => {
    let aktuell = true;
    void skizzenLaden().then((ergebnis) => {
      if (aktuell) setSkizzen(ergebnis.ok ? ergebnis.wert : []);
    });
    return () => {
      aktuell = false;
    };
  }, []);

  const inhalt = neu ? (
    <Skizzeneditor vorlage={null} ablage={{ unterSkizzen: true }} knopf="skizze.speichern" gesendet={props.gewaehlt} abbrechen={props.abbrechen} />
  ) : (
    <DialogHintergrund>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="skizzenwahl-titel">
        <div className="dialog-kopf">
          <h3 id="skizzenwahl-titel">{t("skizze.einfuegen")}</h3>
          <button type="button" className="symbol" onClick={props.abbrechen} aria-label={t("skizze.abbrechen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <button
          type="button"
          className="haupt skizzenwahl-neu"
          onClick={() => {
            setNeu(true);
          }}
        >
          {t("skizze.neu")}
        </button>
        <section className="skizzenwahl" aria-labelledby="skizzenwahl-vorhandene">
          <span id="skizzenwahl-vorhandene" className="feldname">
            {t("skizze.vorhandene")}
          </span>
          {skizzen === null ? null : skizzen.length === 0 ? (
            <p className="leise">{t("skizze.keine")}</p>
          ) : (
            <ul>
              {skizzen.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className="skizzenwahl-karte"
                    onClick={() => {
                      props.gewaehlt(s.id);
                    }}
                  >
                    <span className="skizzenwahl-name">{s.titel || t("skizze.unbenannt")}</span>
                    <img src={skizzeBildAdresse(s.id)} alt="" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </DialogHintergrund>
  );
  return createPortal(inhalt, document.body);
}
