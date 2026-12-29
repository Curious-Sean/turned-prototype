import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { seitenAlsText, seitenLesen } from "../shared/seitenbereich";
import { pdfAusDatei, seiteVonPdfZeichnen } from "./pdfjs";
import { useT } from "./sprache";

/** Breite einer Seite in der Vorschau, in Pixeln. */
const BREITE = 150;
/** So nah am Rand der Vorschau, in Pixeln, rollt sie beim Ziehen mit, und so weit pro Millisekunde. */
const ROLLRAND = 28;
const ROLLTEMPO = 0.55;

/**
 * Ticket 629, entschieden am 28.12.2026 vom Gründer: Beim Hochladen eines PDFs wählt die Person Seiten wie im Druckdialog,
 * als Text oder per Klick in der Vorschau. Beide zeigen dieselbe Auswahl, `text` ist ihr einziger Stand. Leer heisst das
 * ganze PDF. Mit Umschalt wählt ein Klick alle Seiten seit dem letzten Klick. Ticket 682, entschieden am 29.12.2026 vom
 * Gründer: Ziehen mit gedrückter Maustaste wählt alle Seiten zwischen Anfang und Zeiger dazu. Ticket 685, vom selben Tag:
 * Beginnt es auf einer gewählten Seite, wählt es sie ab.
 */
export function Seitenwahl(props: { datei: File; text: string; aendern: (text: string) => void }) {
  const t = useT();
  const { datei } = props;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const letzte = useRef<number | null>(null);
  const vorschau = useRef<HTMLDivElement>(null);
  /** Hält das laufende Ziehen an. */
  const ziehen = useRef<AbortController | null>(null);
  /** Nach dem Ziehen meldet der Browser auf der Anfangsseite noch einen Klick. Er darf sie nicht wieder abwählen. */
  const gezogen = useRef(false);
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
      ziehen.current?.abort();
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

  /** Nur für die Maus: Mit dem Finger rollt dieselbe Bewegung die Vorschau. */
  function ziehenAnfangen(e: PointerEvent, anfang: number) {
    gezogen.current = false;
    if (e.pointerType !== "mouse" || e.button !== 0 || e.shiftKey) return;
    ziehen.current?.abort();
    const ende = new AbortController();
    ziehen.current = ende;
    const vorher = [...gewaehlt];
    const abwaehlen = gewaehlt.has(anfang);
    let zeiger = { x: e.clientX, y: e.clientY };
    let bis = anfang;

    function nachziehen() {
      const kasten = vorschau.current?.getBoundingClientRect();
      if (!kasten) return;
      // Neben der Vorschau und in Lücken zählt die Seite, die in Leserichtung zuletzt vor dem Zeiger liegt.
      const x = Math.max(zeiger.x, kasten.left + ROLLRAND);
      const y = Math.min(Math.max(zeiger.y, kasten.top + 1), kasten.bottom - 1);
      let nr = 0;
      for (const seite of vorschau.current?.querySelectorAll<HTMLElement>("[data-seite]") ?? []) {
        const k = seite.getBoundingClientRect();
        if (k.bottom < y || (k.top <= y && k.left <= x)) nr = Number(seite.dataset.seite);
      }
      if (nr === 0 || nr === bis) return;
      bis = nr;
      gezogen.current = true;
      letzte.current = nr;
      const neu = new Set(vorher);
      for (let s = Math.min(anfang, nr); s <= Math.max(anfang, nr); s++) {
        if (abwaehlen) neu.delete(s);
        else neu.add(s);
      }
      props.aendern(seitenAlsText([...neu].sort((a, b) => a - b)));
    }
    let zuletzt = performance.now();
    function rollen() {
      const flaeche = vorschau.current;
      if (ende.signal.aborted || !flaeche) return;
      const kasten = flaeche.getBoundingClientRect();
      const jetzt = performance.now();
      // Nach einem langen Aussetzer soll die Vorschau nicht springen.
      const weite = ROLLTEMPO * Math.min(jetzt - zuletzt, 100);
      zuletzt = jetzt;
      const schritt = zeiger.y > kasten.bottom - ROLLRAND ? weite : zeiger.y < kasten.top + ROLLRAND ? -weite : 0;
      // Erst wenn der Bereich eine zweite Seite umfasst: Ein Klick nahe am Rand soll nichts verschieben.
      if (schritt !== 0 && gezogen.current) {
        flaeche.scrollTop += schritt;
        nachziehen();
      }
      requestAnimationFrame(rollen);
    }
    window.addEventListener(
      "pointermove",
      (m) => {
        // Ausserhalb des Fensters losgelassen: Das Ende kam hier nie an.
        if ((m.buttons & 1) === 0) {
          ende.abort();
          return;
        }
        zeiger = { x: m.clientX, y: m.clientY };
        nachziehen();
      },
      { signal: ende.signal },
    );
    for (const art of ["pointerup", "pointercancel"] as const) window.addEventListener(art, () => { ende.abort(); }, { signal: ende.signal });
    requestAnimationFrame(rollen);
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
        <div ref={vorschau} className="seitenwahl-vorschau" role="group" aria-label={t("upload.seiten_vorschau")}>
          {Array.from({ length: seitenzahl }, (_, i) => i + 1).map((nr) => (
            <button
              key={nr}
              type="button"
              data-seite={nr}
              aria-pressed={gewaehlt.has(nr)}
              aria-label={t("upload.seite", { n: String(nr) })}
              onPointerDown={(e) => {
                ziehenAnfangen(e, nr);
              }}
              onClick={(e) => {
                // `detail` ist 0 bei der Tastatur, die nie zieht.
                if (gezogen.current && e.detail !== 0) return;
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
