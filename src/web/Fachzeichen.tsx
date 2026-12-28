import { useEffect, useState } from "react";
import type { Fachzeichen } from "../shared/fachzeichen";
import { fachzeichenZeichnen, type Fachzeichnung } from "./fachzeichen-zeichnen";
import { useT } from "./sprache";

/**
 * Ticket 555: eine Formel, Strukturformel, Notenzeile oder ein Schaltplan von Turny, im Gespräch und in der Mitschrift.
 * Bis das Bild da ist und wenn es sich nicht zeichnen lässt, steht der Quelltext da, nie eine leere Fläche. Ein Schaltplan
 * braucht auf dem Server einige Sekunden (Ticket 560), so lange steht da, dass er kommt.
 */
export function Fachzeichenbild({ art, quelltext }: Fachzeichen) {
  const t = useT();
  const [zeichnung, setZeichnung] = useState<Fachzeichnung | "laedt" | null>("laedt");
  useEffect(() => {
    let gilt = true;
    setZeichnung("laedt");
    fachzeichenZeichnen(art, quelltext).then(
      (z) => {
        if (gilt) setZeichnung(z);
      },
      () => {
        if (gilt) setZeichnung(null);
      },
    );
    return () => {
      gilt = false;
    };
  }, [art, quelltext]);

  if (zeichnung === "laedt" && art === "schaltplaene") return <p className="leise klein">{t("fachzeichen.wird_gezeichnet")}</p>;
  if (!zeichnung || zeichnung === "laedt") return <pre className="diagramm-quelltext">{quelltext}</pre>;
  // KaTeX maskiert jeden Text und schreibt für Screenreader MathML dazu, siehe `Fachzeichnung`.
  if (zeichnung.art === "html") return <div className="fachzeichen" dangerouslySetInnerHTML={{ __html: zeichnung.html }} />;
  return (
    <div className="fachzeichen">
      <img
        src={zeichnung.adresse}
        alt={`${t(`fachzeichen.bild.${art === "formel" ? "strukturformeln" : art}`)}: ${art === "noten" ? (/^T:(.*)$/m.exec(quelltext)?.[1]?.trim() ?? quelltext) : quelltext}`}
        onError={() => {
          setZeichnung(null);
        }}
      />
    </div>
  );
}
