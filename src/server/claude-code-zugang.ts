import { streamText } from "ai";
import { eq, sql } from "drizzle-orm";
import type { ClaudeCodeDesktop } from "./claude-code-desktop";
import type { ClaudeCodeCli, ClaudeCodeSpeichern, ModellzugangStand } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { claudeCodeZugang as tabelle } from "./db/schema";
import { SchluesselAbgelehnt, type EigenerZugang } from "./eigener-schluessel";
import { AnbieterFehler, grundAus } from "./fehlergrund";
import { sprachmodell } from "./gateway/anbieter";
import { cliSuchen, MINDESTVERSION, type GefundeneCli } from "./gateway/claude-code-cli";
import type { Modellart } from "./gateway/katalog";

// Claude Code als Modellzugang, Ticket 466, ADR 0012. Turny läuft über das Programm `claude` auf dem Rechner, auf dem
// turned läuft, und damit über das Abo, mit dem es dort angemeldet ist. Das Abo gehört dem, der turned betreibt. Darum
// gibt es den Zugang nur, wenn Turned lokal läuft, dort für jedes Konto (Tickets 684 und 693).

type Stand = Extract<ModellzugangStand, { modus: "claudeCode" }>;

export interface ClaudeCodeZugang {
  /** Ticket 618: Holen und Anmelden in der Desktop-App. Sonst null. */
  desktop: ClaudeCodeDesktop | null;
  /** Die CLI und die Wahl der Person. Sucht die CLI jedes Mal neu. Läuft Turned nicht lokal, beides null, ausser die Person hat es noch eingeschaltet. */
  lesen: (personId: string) => Promise<{ cli: ClaudeCodeCli | null; stand: Stand | null }>;
  /** Schickt jedem Modell einen festen Satz und speichert erst dann. Wirft `SchluesselAbgelehnt`, ohne etwas zu ändern. */
  speichern: (personId: string, wahl: ClaudeCodeSpeichern) => Promise<void>;
  /** Schaltet Claude Code aus. Danach gilt wieder der eigene Schlüssel, sonst "Modell von turned". */
  loeschen: (personId: string) => Promise<void>;
  /**
   * Der Zugang für einen Aufruf, oder `null`, wenn Claude Code aus ist. Fehlt die CLI oder läuft Turned nicht lokal, wirft es: Turny
   * wechselt nicht still auf einen anderen Anbieter.
   */
  zugang: (personId: string, art: Modellart) => Promise<EigenerZugang | null>;
}

const NUR_LOKAL = "Claude Code geht nur, wenn Turned lokal läuft.";

const MELDUNG: Record<ClaudeCodeCli["stand"], (cli: ClaudeCodeCli) => string> = {
  bereit: () => "",
  nicht_lokal: () => NUR_LOKAL,
  fehlt: () => "Claude Code ist auf dem Rechner, auf dem Turned läuft, nicht installiert.",
  unklar: () => "Claude Code nennt keine Version.",
  zu_alt: ({ version, mindestens }) => `Claude Code ${version ?? ""} ist zu alt, nötig ist ${mindestens}.`,
};

export function claudeCodeZugangErstellen({
  db,
  nutzbar,
  desktop = null,
  suchen = desktop?.suchen ?? (() => cliSuchen()),
}: {
  db: Datenbank;
  /** Ob Turned nur auf diesem Rechner läuft. */
  nutzbar: boolean;
  /** Ticket 618: nur in der Desktop-App. */
  desktop?: ClaudeCodeDesktop | null;
  /** Ohne Angabe die Suche auf diesem Rechner. Tests geben eine nachgestellte CLI. */
  suchen?: () => Promise<GefundeneCli>;
}): ClaudeCodeZugang {
  /** Das zuletzt gefundene Programm, damit nicht jeder Aufruf nach der Version fragt. */
  let bekannt: string | null = null;

  async function programmFinden(): Promise<{ cli: ClaudeCodeCli; programm: string | null }> {
    const { stand: cli, programm } = await suchen();
    bekannt = cli.stand === "bereit" ? programm : null;
    return { cli, programm: bekannt };
  }

  async function zeile(personId: string) {
    const [z] = await alsPerson(db, personId, (tx) => tx.select().from(tabelle).where(eq(tabelle.personId, personId)));
    return z;
  }

  return {
    desktop,

    lesen: async (personId) => {
      const z = await zeile(personId);
      const stand: Stand | null = z ? { modus: "claudeCode", gut: z.modellGut, guenstig: z.modellGuenstig } : null;
      // Ticket 741: Ist es noch eingeschaltet, scheitert jeder Aufruf. Die Person muss das sehen und es ausschalten können.
      if (!nutzbar) return { cli: stand && { stand: "nicht_lokal", version: null, mindestens: MINDESTVERSION, desktop: null }, stand };
      const gefunden = await programmFinden();
      const { programm } = gefunden;
      const cli = desktop
        ? { ...gefunden.cli, desktop: { angemeldet: programm !== null && (await desktop.angemeldet(programm)), mb: desktop.mb, vorgang: desktop.vorgang() } }
        : gefunden.cli;
      return { cli, stand };
    },

    speichern: async (personId, wahl) => {
      const { cli, programm } = await programmFinden();
      if (programm === null) throw new SchluesselAbgelehnt(MELDUNG[cli.stand](cli));
      for (const modell of new Set([wahl.gut, wahl.guenstig])) {
        const ergebnis = streamText({
          model: sprachmodell({ anbieter: "anthropic", modell, schluessel: "", claudeCode: programm }),
          prompt: "Antworte nur mit OK.",
          maxRetries: 0,
        });
        for await (const teil of ergebnis.stream) {
          if (teil.type === "error") throw new SchluesselAbgelehnt(grundAus(teil.error).wortlaut);
        }
      }
      const werte = { modellGut: wahl.gut, modellGuenstig: wahl.guenstig };
      await alsPerson(db, personId, (tx) =>
        tx
          .insert(tabelle)
          .values({ personId, ...werte })
          .onConflictDoUpdate({ target: tabelle.personId, set: { ...werte, geaendertAm: sql`now()` } }),
      );
    },

    loeschen: async (personId) => {
      await alsPerson(db, personId, (tx) => tx.delete(tabelle).where(eq(tabelle.personId, personId)));
    },

    zugang: async (personId, art) => {
      const z = await zeile(personId);
      if (!z) return null;
      const modell = art === "guenstig" ? z.modellGuenstig : z.modellGut;
      if (!nutzbar) throw new AnbieterFehler("anthropic", modell, undefined, NUR_LOKAL);
      let programm = bekannt;
      if (programm === null) {
        const gefunden = await programmFinden();
        programm = gefunden.programm;
        if (programm === null) throw new AnbieterFehler("anthropic", modell, undefined, MELDUNG[gefunden.cli.stand](gefunden.cli));
      }
      return { anbieter: "anthropic", modell, schluessel: "", claudeCode: programm };
    },
  };
}
