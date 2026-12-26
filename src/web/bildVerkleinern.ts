// Ohne Bausteine der App, denn auch die kleine Seite am Handy lädt diese Datei (Ticket 513).

/** Längste Kante des Bilds in Pixeln, wie LAENGSTE_KANTE auf dem Server. */
const LAENGSTE_KANTE = 1568;

/** JPEG-Qualität des Bilds in der Szene, wie beim Seitenbild in seitenskizze.ts. */
export const JPEG_QUALITAET = 0.85;

/** Zeichnet das Bild auf weissen Grund und verkleinert es auf die längste Kante, die der Server annimmt. */
export async function zeichnen(datei: Blob): Promise<HTMLCanvasElement> {
  const quelle = await createImageBitmap(datei);
  const massstab = Math.min(1, LAENGSTE_KANTE / Math.max(quelle.width, quelle.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(quelle.width * massstab));
  canvas.height = Math.max(1, Math.round(quelle.height * massstab));
  const stift = canvas.getContext("2d");
  if (!stift) throw new Error("Kein Canvas");
  stift.fillStyle = "#ffffff";
  stift.fillRect(0, 0, canvas.width, canvas.height);
  stift.drawImage(quelle, 0, 0, canvas.width, canvas.height);
  quelle.close();
  return canvas;
}

/** Ticket 505: ein Foto auf dem Handy, neu gezeichnet als JPEG. Aufnahmeort und Gerät gehen dabei verloren. */
export async function fotoVerkleinern(datei: Blob): Promise<{ jpeg: Blob; dataURL: string }> {
  const canvas = await zeichnen(datei);
  const jpeg = await new Promise<Blob | null>((fertig) => {
    canvas.toBlob(fertig, "image/jpeg", JPEG_QUALITAET);
  });
  if (!jpeg) throw new Error("Kein JPEG");
  return { jpeg, dataURL: canvas.toDataURL("image/jpeg", JPEG_QUALITAET) };
}
