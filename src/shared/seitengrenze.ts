// Die Grenze von 200 Seiten, siehe 02-datenmodell.md, "Dokumente in einer Session" (Ticket 74). Sie gilt pro Dokument
// und pro Session, summiert über das gewählte Material. Ein Thema hat keine Grenze. Upload, Start der Session und der
// Dialog "Neue Session" fragen nur hier.

/** Höchstens so viele Seiten pro Dokument und pro Session. */
export const SEITENGRENZE = 200;

/** Ob ein Dokument mit so vielen Seiten hochgeladen werden darf. */
export function dokumentPasst(seitenzahl: number): boolean {
  return seitenzahl <= SEITENGRENZE;
}

/** Die Seiten des gewählten Materials einer Session zusammen, und ob sie in eine Session passen. */
export function sessionUmfang(gewaehlt: readonly { seitenzahl: number }[]): { seiten: number; passt: boolean } {
  const seiten = gewaehlt.reduce((summe, d) => summe + d.seitenzahl, 0);
  return { seiten, passt: seiten <= SEITENGRENZE };
}
