import type { Sprache } from "../shared/schemas";
import { einstellungenAendern } from "./api";
import { LERNORT_SPEICHER } from "./lernort";
import { spracheDesBrowsers } from "./sprache";
import { THEME_SPEICHER } from "./theme";

/** Was Turned im Browser speichert, beginnt mit diesem Wort. */
const TURNED = "turned";
/** Davon gehört zu den Inhalten: die Station der Demo und was sich auf gelöschte Sessions, Karten und Käufe bezieht. Der Rest ist eine Einstellung. */
const INHALTE = ["turned-demo", LERNORT_SPEICHER, "turned.viewer.zu.", THEME_SPEICHER];

/**
 * Ticket 623: Räumt auf, was "Turned zurücksetzen" auf dem Server nicht erreicht: den Speicher des Browsers und mit
 * `einstellungen` die Erinnerungen, auch die an die Sicherung, und die Suche nach Updates in der Desktop-App. Die Sprache folgt dann wieder dem Browser wie beim ersten Öffnen, der
 * Server kennt nur seinen Startwert Deutsch. Scheitert ein Schritt davon, ist der Rest trotzdem zurückgesetzt.
 */
export async function browserZuruecksetzen(einstellungen: boolean): Promise<void> {
  for (const name of Object.keys(localStorage)) {
    if (einstellungen ? name.startsWith(TURNED) : INHALTE.some((anfang) => name.startsWith(anfang))) localStorage.removeItem(name);
  }
  if (!einstellungen) return;
  const sprache: Sprache = spracheDesBrowsers();
  await Promise.allSettled([einstellungenAendern({ sprache }), erinnerungAus(), window.turnedAktualisierung?.setzen(true), window.turnedSicherung?.erinnern(true)]);
}

async function erinnerungAus(): Promise<void> {
  const zugang = window.turnedErinnerung;
  if (!zugang) return;
  const { an } = await zugang.lesen();
  if (an) await zugang.setzen(false, ERINNERUNG_START);
}

/** Startwert der Uhrzeit, wie in der Desktop-App (Ticket 611). */
const ERINNERUNG_START = "12:00";
