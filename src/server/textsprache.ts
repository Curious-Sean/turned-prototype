// In welcher Sprache ein Text steht, für die Quellenprüfung (Ticket 507). Der Vergleich von Kernwörtern gilt nur, wenn
// Aussage und Seite dieselbe Sprache haben. Gezählt werden kurze Wörter, die in fast jedem Satz einer Sprache stehen.
// Steht ein Wort in zwei Listen, zählt es für keine. Es fehlen Wörter, die anderswo etwas heissen: "die" gibt es auf
// Englisch, "des" und "du" auf Deutsch und Französisch, "in" fast überall.

const WOERTER = {
  de: "der das den dem und ist nicht ein eine einen einem einer mit für auf von zu zum zur im sich auch wird werden wurde bei sind oder als wie je desto aus nach über durch wenn dass aber nur noch kann mehr sehr vom beim diese dieser dieses",
  en: "the of and to is it that for with are as by this from or not be been which when their they its has have can than into these those you your more but if while does were",
  fr: "le les et est une dans pour que qui sur par avec sont au aux ce cette ces ou pas il elle être ont leur",
  it: "il gli di che è della delle nel nella dal alla anche più questo questa si ha del le",
  es: "el los las y del por para una con se su más pero como lo este esta son también que",
} as const;
export type Textsprache = keyof typeof WOERTER;

const SPRACHE_ZU = new Map<string, Textsprache | null>();
for (const [sprache, liste] of Object.entries(WOERTER) as [Textsprache, string][]) {
  for (const wort of liste.split(" ")) SPRACHE_ZU.set(wort, SPRACHE_ZU.has(wort) ? null : sprache);
}

/** So viele Wörter einer Sprache braucht es mindestens, und doppelt so viele wie von jeder anderen. Startwerte ohne Evidenz. */
const MINDESTENS = 2;

/** Die Sprache eines Textes. null: zu kurz, gemischt oder in einer Sprache, die die Liste nicht kennt. */
export function textsprache(text: string): Textsprache | null {
  const zahl = new Map<Textsprache, number>();
  for (const wort of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    const sprache = SPRACHE_ZU.get(wort);
    if (sprache) zahl.set(sprache, (zahl.get(sprache) ?? 0) + 1);
  }
  const [erste, zweite] = [...zahl].sort((a, b) => b[1] - a[1]);
  if (!erste || erste[1] < MINDESTENS || erste[1] < 2 * (zweite?.[1] ?? 0)) return null;
  return erste[0];
}

/**
 * Haben Aussage und Seite verschiedene Sprachen? `umfeld` springt ein, wenn der Text selbst zu kurz ist: bei der Aussage
 * Turnys ganze Antwort, bei der Seite ihr Dokument. Bleibt eine Sprache unklar, gilt sie als gleich.
 */
export function andereSprache(aussage: { text: string; umfeld: string }, stelle: { text: string; umfeld: string }): boolean {
  const a = textsprache(aussage.text) ?? textsprache(aussage.umfeld);
  const s = textsprache(stelle.text) ?? textsprache(stelle.umfeld);
  return a !== null && s !== null && a !== s;
}
