import { useRef, useState } from "react";
import type { Schluessel } from "../shared/woerterbuch";
import { useSchliessenDaneben } from "./escape";
import { arbeitAusblenden, EVIDENZ_WEG, evidenzauftrag, istAbbrechbar, istHochladen, istVorschlag, useHintergrundarbeit, vorgangAbbrechen, type Arbeit, type Evidenzort } from "./hintergrund";
import { Icon } from "./Icon";
import { useT } from "./sprache";

const STAND: Record<Arbeit["stand"], Schluessel> = {
  laeuft: "hintergrund.arbeit.laeuft",
  fertig: "hintergrund.arbeit.fertig",
  fehler: "hintergrund.arbeit.fehler",
};

/**
 * Ticket 681, gewünscht am 29.12.2026 vom Gründer: Arbeitet Turny ohne offenes Fenster an Lernzielen, Karten oder einem
 * Plan, steht das in der Kopfleiste, danach auch, dass es fertig ist. Ein Klick zeigt die Liste, dort öffnet die Person
 * das Ergebnis, bricht Lernziele ab oder blendet Beendetes aus. Ohne Hintergrundarbeit steht nichts da.
 */
export function Hintergrundarbeit(props: {
  themen: { id: string; name: string }[];
  /** Null: der Vorschlag zu "Neue Session" ohne Thema. */
  lernzieleOeffnen: (themaId: string | null) => void;
  themaOeffnen: (id: string) => void;
  sessionOeffnen: (id: string) => void;
  /** Ticket 709: öffnet den Reiter "Aus dem Web" dort, wo die Person die Suche begann. */
  evidenzOeffnen: (ort: Evidenzort) => void;
}) {
  const t = useT();
  const arbeiten = useHintergrundarbeit();
  const [menue, setMenue] = useState<{ rechts: number; oben: number } | null>(null);
  const offen = menue !== null && arbeiten.length > 0;
  const schliessen = () => {
    setMenue(null);
  };
  // Ticket 704: Die Kopfleiste staucht eine Fläche hinter der Liste auf Höhe 0, ein Klick daneben ginge ins Leere.
  const rahmen = useRef<HTMLDivElement>(null);
  useSchliessenDaneben(offen, () => rahmen.current, schliessen);
  if (arbeiten.length === 0) return null;
  const laeuft = arbeiten.some((a) => a.stand === "laeuft");
  /** Es läuft nur ein Upload, Turny selbst tut nichts. */
  const nurHochladen = laeuft && arbeiten.every((a) => a.stand !== "laeuft" || istHochladen(a.weg));
  const gesamt = laeuft ? "laeuft" : arbeiten.some((a) => a.stand === "fehler") ? "fehler" : "fertig";

  /** Name und Ziel einer Arbeit aus ihrem Weg, etwa "/themen/<id>/karten". */
  function deuten(a: Arbeit): { name: string; oeffnen: () => void } {
    if (a.weg === EVIDENZ_WEG) {
      return {
        name: t("hintergrund.arbeit.evidenz"),
        oeffnen: () => {
          props.evidenzOeffnen(evidenzauftrag()?.ort ?? { themaId: null });
        },
      };
    }
    const [, art, id = "", ziel = ""] = a.weg.split("/");
    if (art === "hochladen") {
      return {
        name: ziel === "" ? t("hintergrund.arbeit.hochladen") : t("hintergrund.arbeit.hochladen_thema", { thema: props.themen.find((x) => x.id === ziel)?.name ?? "" }),
        oeffnen: () => {
          if (a.stand !== "laeuft") arbeitAusblenden(a);
          if (ziel !== "") props.themaOeffnen(ziel);
        },
      };
    }
    if (art === "sessions") return { name: t("hintergrund.arbeit.plan"), oeffnen: () => { props.sessionOeffnen(id); } };
    if (art !== "themen") return { name: t("hintergrund.arbeit.lernziele_session"), oeffnen: () => { props.lernzieleOeffnen(null); } };
    const thema = props.themen.find((x) => x.id === id)?.name ?? "";
    if (istVorschlag(a.weg)) return { name: t("hintergrund.arbeit.lernziele", { thema }), oeffnen: () => { props.lernzieleOeffnen(id); } };
    return {
      name: t("hintergrund.arbeit.karten", { thema }),
      oeffnen: () => {
        if (a.stand !== "laeuft") arbeitAusblenden(a);
        props.themaOeffnen(id);
      },
    };
  }

  const gesamttext = t(nurHochladen ? "hintergrund.arbeit.laedt_hoch" : STAND[gesamt]);

  return (
    <div className="hintergrundarbeit-rahmen" ref={rahmen}>
      <button
        type="button"
        className="hintergrundarbeit"
        data-stand={gesamt}
        aria-haspopup="dialog"
        aria-expanded={offen}
        title={gesamttext}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenue(offen ? null : { // 348: Breite der Liste samt Rand. Am Handy ragte sie sonst links hinaus.
            rechts: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 348)), oben: r.bottom + 4 });
        }}
      >
        <Zeichen stand={gesamt} />
        <span className="hintergrundarbeit-text" role="status">{gesamttext}</span>
      </button>
      {offen && (
        <div className="hintergrundarbeit-liste" role="dialog" aria-label={t("hintergrund.arbeit.titel")} style={{ right: menue.rechts, top: menue.oben }}>
          {arbeiten.map((a) => {
            const { name, oeffnen } = deuten(a);
            return (
              <div key={a.weg} data-stand={a.stand}>
                <Zeichen stand={a.stand} />
                <button
                  type="button"
                  className="hintergrundarbeit-name"
                  onClick={() => {
                    schliessen();
                    oeffnen();
                  }}
                >
                  <span>{name}</span>
                  <span className="leise klein">{a.zahl ? t("upload.ordner.fertig", { n: String(a.zahl.n), von: String(a.zahl.von) }) : t(STAND[a.stand])}</span>
                </button>
                {a.stand === "laeuft" && istAbbrechbar(a.weg) && (
                  <button type="button" className="neben klein-knopf" onClick={() => { vorgangAbbrechen(a.weg); }}>
                    {t("hintergrund.abbrechen")}
                  </button>
                )}
                {a.stand !== "laeuft" && (
                  <button
                    type="button"
                    className="symbol"
                    title={t("hintergrund.ausblenden")}
                    aria-label={t("hintergrund.ausblenden")}
                    onClick={() => { arbeitAusblenden(a); }}
                  >
                    <Icon name="close" groesse={16} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Zeichen({ stand }: { stand: Arbeit["stand"] }) {
  if (stand === "laeuft") return <span className="hintergrundarbeit-kreis" aria-hidden="true" />;
  return <Icon name={stand === "fertig" ? "check" : "error"} groesse={16} />;
}
