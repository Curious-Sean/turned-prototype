// Baut kleine PDFs für die Tests, ohne fremde Inhalte und ohne Bibliothek.
// Jede Seite hat Textzeilen in Helvetica und auf Wunsch ein Bild. Eine Gliederung (Lesezeichen) ist möglich.
// Aufbau nach ISO 32000-1: Katalog, Seitenbaum, Seiten, Inhaltsströme, Schrift, Bild, Gliederung, Querverweise.

export interface TestSeite {
  /** Textzeilen von oben nach unten. Leer heisst: Seite ohne Text, etwa ein Scan. */
  zeilen?: string[];
  /**
   * Ein Bild auf der Seite. `true`: ein eigenes Bild von 300 × 300 Pixeln, wie ein Foto auf einer Folie oder ein
   * gescanntes Blatt, auf jeder Seite ein anderes. `"klein"`: ein eigenes Bild von 100 × 100 Pixeln, etwa ein Symbol.
   * `"gemeinsam"`: dasselbe Bild von 300 × 300 Pixeln auf jeder Seite, die es hat, wie ein Logo.
   */
  bild?: boolean | "klein" | "gemeinsam";
}

export interface TestGliederung {
  titel: string;
  /** Seitennummer ab 1. */
  seite: number;
  kinder?: TestGliederung[];
}

/** Text in einer PDF-Zeichenkette: Klammern und Rückstriche maskiert, Umlaute in WinAnsi (Latin-1). */
function zeichenkette(text: string): string {
  return `(${text.replace(/[\\()]/g, (z) => `\\${z}`)})`;
}

export function pdfBauen(seiten: TestSeite[], gliederung: TestGliederung[] = []): Uint8Array {
  const objekte: string[] = [];
  /** Reserviert eine Objektnummer. Inhalt folgt mit `setzen`. */
  const neu = () => objekte.push("");
  const setzen = (nr: number, inhalt: string) => {
    objekte[nr - 1] = inhalt;
  };

  const katalog = neu();
  const seitenbaum = neu();
  const schrift = neu();
  setzen(schrift, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  /** Ein Bild aus Graupunkten. `ton` färbt es, damit zwei Bilder gleicher Grösse verschiedene Daten haben. */
  const bildObjekt = (breite: number, hoehe: number, ton: number) => {
    const nr = neu();
    const punkte = String.fromCharCode(ton % 256).repeat(breite * hoehe);
    setzen(
      nr,
      `<< /Type /XObject /Subtype /Image /Width ${String(breite)} /Height ${String(hoehe)} /ColorSpace /DeviceGray ` +
        `/BitsPerComponent 8 /Length ${String(punkte.length)} >>\nstream\n${punkte}\nendstream`,
    );
    return nr;
  };
  const gemeinsam = bildObjekt(300, 300, 7);

  const seitenNr: number[] = [];
  seiten.forEach((seite, i) => {
    let bild = gemeinsam;
    if (seite.bild === "klein") bild = bildObjekt(100, 100, 100 + i);
    else if (seite.bild === true) bild = bildObjekt(300, 300, 20 + i);
    const s = neu();
    const inhalt = neu();
    seitenNr.push(s);
    const teile: string[] = [];
    if (seite.bild) teile.push("q 300 0 0 200 150 300 cm /Bild Do Q");
    const zeilen = seite.zeilen ?? [];
    if (zeilen.length > 0) {
      teile.push("BT /F1 12 Tf 14 TL 72 720 Td");
      zeilen.forEach((zeile, i) => teile.push(`${i === 0 ? "" : "T* "}${zeichenkette(zeile)} Tj`));
      teile.push("ET");
    }
    const strom = teile.join("\n");
    setzen(inhalt, `<< /Length ${String(Buffer.byteLength(strom, "latin1"))} >>\nstream\n${strom}\nendstream`);
    setzen(
      s,
      `<< /Type /Page /Parent ${String(seitenbaum)} 0 R /MediaBox [0 0 612 792] /Contents ${String(inhalt)} 0 R ` +
        `/Resources << /Font << /F1 ${String(schrift)} 0 R >> /XObject << /Bild ${String(bild)} 0 R >> >> >>`,
    );
  });
  setzen(
    seitenbaum,
    `<< /Type /Pages /Kids [${seitenNr.map((n) => `${String(n)} 0 R`).join(" ")}] /Count ${String(seitenNr.length)} >>`,
  );

  let gliederungsEintrag = "";
  if (gliederung.length > 0) {
    const wurzel = neu();
    const ebeneBauen = (eintraege: TestGliederung[], eltern: number): { erster: number; letzter: number } => {
      const nummern = eintraege.map(() => neu());
      eintraege.forEach((e, i) => {
        const nr = nummern[i] ?? 0;
        const ziel = seitenNr[e.seite - 1];
        if (ziel === undefined) throw new Error(`Gliederung zeigt auf fehlende Seite ${String(e.seite)}`);
        const teile = [`/Title ${zeichenkette(e.titel)}`, `/Parent ${String(eltern)} 0 R`, `/Dest [${String(ziel)} 0 R /Fit]`];
        if (i > 0) teile.push(`/Prev ${String(nummern[i - 1])} 0 R`);
        if (i < nummern.length - 1) teile.push(`/Next ${String(nummern[i + 1])} 0 R`);
        if (e.kinder && e.kinder.length > 0) {
          const k = ebeneBauen(e.kinder, nr);
          teile.push(`/First ${String(k.erster)} 0 R /Last ${String(k.letzter)} 0 R /Count ${String(e.kinder.length)}`);
        }
        setzen(nr, `<< ${teile.join(" ")} >>`);
      });
      return { erster: nummern[0] ?? 0, letzter: nummern[nummern.length - 1] ?? 0 };
    };
    const { erster, letzter } = ebeneBauen(gliederung, wurzel);
    setzen(wurzel, `<< /Type /Outlines /First ${String(erster)} 0 R /Last ${String(letzter)} 0 R /Count ${String(gliederung.length)} >>`);
    gliederungsEintrag = ` /Outlines ${String(wurzel)} 0 R`;
  }
  setzen(katalog, `<< /Type /Catalog /Pages ${String(seitenbaum)} 0 R${gliederungsEintrag} >>`);

  // Datei schreiben: Kopf, Objekte, Querverweistabelle mit Byte-Positionen, Anhang.
  let pdf = "%PDF-1.7\n%\xe2\xe3\xcf\xd3\n";
  const positionen: number[] = [];
  objekte.forEach((inhalt, i) => {
    positionen.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${String(i + 1)} 0 obj\n${inhalt}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${String(objekte.length + 1)}\n0000000000 65535 f \n`;
  for (const p of positionen) pdf += `${String(p).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${String(objekte.length + 1)} /Root ${String(katalog)} 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}
