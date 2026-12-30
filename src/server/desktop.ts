/**
 * Was nur in der Desktop-App gilt (Ticket 618). `desktop/dienst/dienst.ts` setzt die Werte, bevor es den Server lädt. Eine
 * Einstellung aus `.env` oder der Umgebung kann sie nicht setzen: Auf einem Server bleiben sie leer.
 */
export const desktopApp: {
  /** Ordner für das Claude Code, das Turned selbst geholt hat. null: keine Desktop-App. */
  claudeCodeOrdner: string | null;
  /** Ticket 694: das mitgelieferte `cloudflared` für "Foto vom Handy" und seine leere Einstellungsdatei. null: keine Desktop-App. */
  cloudflared: { programm: string; einstellungen: string } | null;
  /** Ticket 696: das Merkmal, an dem der Server das Fenster der App erkennt (zugang.ts). null: Es kommt aus `APP_MERKMAL`. */
  merkmal: string | null;
  /** Ticket 696: wessen Daten eine Anfrage sieht. Nur `browser/server.ts` setzt es. null: das eine Konto (`kontoOeffnen`). */
  konto: ((kopf: Headers) => Promise<string | null>) | null;
} = { claudeCodeOrdner: null, cloudflared: null, merkmal: null, konto: null };
