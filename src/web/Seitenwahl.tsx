import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useEffect, useRef, useState } from "react";
import { seitenAlsText, seitenLesen } from "../shared/seitenbereich";
import { pdfAusDatei, seiteVonPdfZeichnen } from "./pdfjs";
import { useT } from "./sprache";

/** Breite einer Seite in der Vorschau, in Pixeln. */
const BREITE = 150;

/**
 * Ticket 629, entschieden am 28.12.2026 vom Gründer: Beim Hochladen eines PDFs wählt die Person Seiten wie im Druckdialog,
 * als Text oder per Klick in der Vorschau. Beide zeigen dieselbe Auswahl, `text` ist ihr einziger Stand. Leer heisst das
 * ganze PDF. Mit Umschalt wählt ein Klick alle Seiten seit dem letzten Klick.
 */
export function Seitenwahl(props: { datei: File; text: string; aendern: (text: string) => void }) {
  const t = useT();
  const { datei } = props;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const letzte = useRef<number | null>(null);
  useEffect(() => {
    let aktuell = true;
    let geoeffnet: PDFDocumentProxy | null = null;
    letzte.current = null;
    pdfAusDatei(datei).then(
      (neu) => {
        geoeffnet = neu;
        if (aktuell) setPdf(neu);
        else void neu.destroy();
      },
      // Ein unlesbares PDF hat keine Vorschau. Den Grund nennt der Dialog beim Hochladen.
      () => undefined,
    );
    return () => {
      aktuell = false;
      setPdf(null);
      void geoeffnet?.destroy();
    };
  }, [datei]);

  const seitenzahl = pdf?.numPages ?? 0;
  const gelesen = pdf === null ? [] : seitenLesen(props.text, seitenzahl);
  const gewaehlt = new Set(gelesen);

  function klicken(nr: number, umschalt: boolean) {
    const neu = new Set(gewaehlt);
    const von = letzte.current;
    if (umschalt && von !== null) for (let s = Math.min(von, nr); s <= Math.max(von, nr); s++) neu.add(s);
    else if (!neu.delete(nr)) neu.add(nr);
    letzte.current = nr;
    props.aendern(seitenAlsText([...neu].sort((a, b) => a - b)));
  }

  return (
    <div className="seitenwahl">
      <label className="feld">
        <span className="feldname">{t("upload.seiten")}</span>
        <input
          type="text"
          value={props.text}
          placeholder={t("upload.seiten_beispiel")}
          aria-invalid={gelesen === null}
          onChange={(e) => {
            props.aendern(e.target.value);
          }}
        />
      </label>
      {gelesen === null && (
        <span className="klein fehler" role="status">
          {t("upload.fehler.seiten", { n: String(seitenzahl) })}
        </span>
      )}
      {pdf && (
        <div className="seitenwahl-vorschau" role="group" aria-label={t("upload.seiten_vorschau")}>
          {Array.from({ length: seitenzahl }, (_, i) => i + 1).map((nr) => (
            <button
              key={nr}
              type="button"
              aria-pressed={gewaehlt.has(nr)}
              aria-label={t("upload.seite", { n: String(nr) })}
              onClick={(e) => {
                klicken(nr, e.shiftKey);
              }}
            >
              <Seitenbild pdf={pdf} nr={nr} />
              <span>{nr}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Eine Seite als Bild. Sie entsteht erst, wenn sie in Sicht kommt, und gibt ihren Speicher ausser Sicht wieder frei. */
function Seitenbild({ pdf, nr }: { pdf: PDFDocumentProxy; nr: number }) {
  const flaeche = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ziel = flaeche.current;
    if (!ziel) return;
    let abbruch: AbortController | null = null;
    const beobachter = new IntersectionObserver(
      (eintraege) => {
        const sichtbar = eintraege.at(-1)?.isIntersecting ?? false;
        if (sichtbar && abbruch === null) {
          abbruch = new AbortController();
          // Scheitert eine Seite, bleibt ihr Feld leer. Wählen lässt sie sich trotzdem.
          seiteVonPdfZeichnen(ziel, pdf, nr, BREITE, abbruch.signal).catch(() => undefined);
        } else if (!sichtbar && abbruch !== null) {
          abbruch.abort();
          abbruch = null;
          ziel.width = 0;
        }
      },
      { rootMargin: "200px" },
    );
    beobachter.observe(ziel);
    return () => {
      beobachter.disconnect();
      abbruch?.abort();
    };
  }, [pdf, nr]);
  return <canvas ref={flaeche} aria-hidden="true" />;
}
