/**
 * Was nur in der Desktop-App gilt (Ticket 618). `desktop/dienst/dienst.ts` setzt die Werte, bevor es den Server lädt. Eine
 * Einstellung aus `.env` oder der Umgebung kann sie nicht setzen: Auf einem Server und in Docker bleiben sie leer.
 */
export const desktopApp: {
  /** Ordner für das Claude Code, das Turned selbst geholt hat. null: keine Desktop-App. */
  claudeCodeOrdner: string | null;
} = { claudeCodeOrdner: null };
