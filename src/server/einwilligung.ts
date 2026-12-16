import type { AppDb } from "./db/client";
import { einwilligung } from "./db/schema";
import type { Sprache, Zustimmungsart } from "../shared/schemas";
import { textfassung, zustimmungstext } from "../shared/zustimmungen";

/** Speichert Zustimmungen in der aktuellen Fassung. Eine schon gespeicherte Fassung bleibt einmal. */
export async function zustimmungenSpeichern(
  tx: AppDb,
  personId: string,
  arten: Zustimmungsart[],
  sprache: Sprache,
): Promise<void> {
  if (arten.length === 0) return;
  await tx
    .insert(einwilligung)
    .values(
      arten.map((art) => ({
        personId,
        art,
        textfassung: textfassung(art, sprache),
        wortlaut: zustimmungstext(art, sprache),
      })),
    )
    .onConflictDoNothing();
}
