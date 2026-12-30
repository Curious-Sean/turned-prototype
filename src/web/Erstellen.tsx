import { useState } from "react";
import { diagrammAnlegen } from "./api";
import { hochgeladen, HochladenDialog, hochladenMeldungen } from "./Dokumente";
import { useEvidenzZugang, useHinzufuegenName } from "./ExterneEvidenz";
import { Icon, type IconName } from "./Icon";
import { Skizzeneditor } from "./Skizzeneditor";
import { useT } from "./sprache";
import type { Schluessel } from "../shared/woerterbuch";

/** Was gerade offen ist: das Menü oder eines der Fenster, die ein Eintrag öffnet. */
type Offen = null | { art: "menue"; links: number; oben: number } | { art: "dokument" } | { art: "skizze" };

/**
 * Ticket 290, entschieden am 20.12.2026 vom Gründer: das Dokument-Symbol in der obersten Reihe der Übersicht, links neben
 * "Gemeinsam lernen". Ein Klick öffnet ein Menü mit allem, was die Person für später festhält oder hochlädt. Thema und
 * Session bleiben beim Plus der Kopfleiste, der Termin im Kasten "Termine". Ticket 306, entschieden am 21.12.2026 vom
 * Gründer: Das Todo hat sein Plus im Kasten "Todos" und fehlt hier. "Dokument hochladen" steht zuoberst (entschieden am
 * 22.12.2026 vom Gründer, Ticket 395).
 */
export function Erstellen(props: {
  notizNeu: () => void;
  diagrammOeffnen: (id: string) => void;
  melden: (text: string, fehler?: boolean) => void;
  /** Nach einem Upload, der Ordner in der Seitenleiste angelegt haben kann (Ticket 395). */
  hochgeladen: () => void;
}) {
  const t = useT();
  const [offen, setOffen] = useState<Offen>(null);
  const zugang = useEvidenzZugang();
  const hinzufuegenName = useHinzufuegenName("start.erstellen.dokument");
  const schliessen = () => {
    setOffen(null);
  };
  const eintraege: { name: Schluessel; symbol: IconName; tun: () => void }[] = [
    {
      name: hinzufuegenName,
      symbol: zugang ? "add" : "upload",
      tun: () => {
        setOffen({ art: "dokument" });
      },
    },
    { name: "start.erstellen.notiz", symbol: "edit_note", tun: props.notizNeu },
    {
      name: "start.erstellen.diagramm",
      symbol: "account_tree",
      tun: () => {
        void diagrammAnlegen().then((e) => {
          if (e.ok) props.diagrammOeffnen(e.wert.id);
          else props.melden(t("fehler.allgemein"), true);
        });
      },
    },
    {
      name: "start.erstellen.skizze",
      symbol: "draw",
      tun: () => {
        setOffen({ art: "skizze" });
      },
    },
  ];
  return (
    <>
      <button
        type="button"
        className="gemeinsam-knopf"
        title={t("start.erstellen")}
        aria-label={t("start.erstellen")}
        aria-haspopup="menu"
        aria-expanded={offen?.art === "menue"}
        onClick={(e) => {
          // Das Menü öffnet unter dem Symbol und bleibt im Fenster, wie das Menü am + der Kopfleiste.
          const r = e.currentTarget.getBoundingClientRect();
          setOffen(offen?.art === "menue" ? null : { art: "menue", links: Math.max(8, Math.min(window.innerWidth - 250, r.right - 240)), oben: r.bottom + 4 });
        }}
      >
        <Icon name="description" groesse={24} />
      </button>
      {offen?.art === "menue" && (
        <>
          <div className="menue-hintergrund" onClick={schliessen} />
          <div className="menue" role="menu" aria-label={t("start.erstellen")} style={{ left: offen.links, top: offen.oben }}>
            {eintraege.map((e) => (
              <button
                key={e.name}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOffen(null);
                  e.tun();
                }}
              >
                <Icon name={e.symbol} groesse={19} className="menue-symbol" />
                {t(e.name)}
              </button>
            ))}
          </div>
        </>
      )}
      {offen?.art === "dokument" && (
        <HochladenDialog
          themaId={null}
          ordnerstruktur
          schliessen={schliessen}
          fertig={(ergebnisse) => {
            const meldung = hochladenMeldungen(ergebnisse, t);
            props.melden(meldung.text, meldung.stoerung);
            if (hochgeladen(ergebnisse).length > 0) props.hochgeladen();
          }}
        />
      )}
      {offen?.art === "skizze" && (
        <Skizzeneditor
          vorlage={null}
          ablage={{ unterSkizzen: true }}
          knopf="skizze.speichern"
          gesendet={schliessen}
          abbrechen={schliessen}
        />
      )}
    </>
  );
}
