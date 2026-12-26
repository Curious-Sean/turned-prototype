import { Hono } from "hono";
import { claudeCodeSpeichernSchema, modellzugangSpeichernSchema, type Fehler, type Modellzugang } from "../shared/schemas";
import { SchluesselAbgelehnt, type EigenerSchluessel, type ZugangOhneStandard } from "./eigener-schluessel";
import type { ClaudeCodeZugang } from "./claude-code-zugang";
import type { Angemeldet } from "./http";
import type { Modellwahl } from "./modellwahl";
import { eingabeLesen } from "./http";

/**
 * Ticket 332: die Wahl der Verwaltung als Standard der Person, mit Name und Preis aus der Seite "Verwaltung". Die Person
 * erfährt Anbieter und Modell, nie den Schlüssel von turned, nur ob es ihn gibt.
 */
export async function standardLesen(modellwahl: Pick<Modellwahl, "seite">): Promise<Modellzugang["standard"]> {
  // Besteht die Wahl die Prüfung nicht mehr, etwa ohne Preis im Katalog, zeigen die Einstellungen keinen Standard.
  const seite = await modellwahl.seite().catch(() => null);
  if (!seite) return null;
  const modell = (art: "gut" | "guenstig") => {
    const { anbieter, modell: id } = seite.wahl[art];
    const eintrag = seite.modelle.find((m) => m.anbieter === anbieter)?.[art].find((m) => m.id === id);
    return { anbieter, modell: id, name: eintrag?.name ?? id, eingabe: eintrag?.eingabe ?? null, ausgabe: eintrag?.ausgabe ?? null };
  };
  const schluessel = seite.schluessel.some((s) => s.anbieter === seite.wahl.gut.anbieter && s.gilt !== null);
  return { gut: modell("gut"), guenstig: modell("guenstig"), schluessel };
}

/**
 * GET, PUT und DELETE /api/modellzugang: der Modellzugang der Person in den Einstellungen (ADR 0007, Ticket 51).
 * PUT speichert einen eigenen Schlüssel erst nach einem erfolgreichen Prüfaufruf, DELETE schaltet zurück auf "Modell von
 * turned". Seit Ticket 332 steht in jeder Antwort die Wahl der Verwaltung, der Standard der Person.
 *
 * PUT und DELETE /api/modellzugang/claude-code: Claude Code ein- und ausschalten (Ticket 466), nur mit der Rolle
 * Administrator. Ausschalten geht immer.
 */
export function modellzugangRouten(eigenerSchluessel: EigenerSchluessel, modellwahl?: Pick<Modellwahl, "seite">, claudeCode?: ClaudeCodeZugang) {
  const routen = new Hono<Angemeldet>();
  const ergaenzt = async (personId: string, zugang: ZugangOhneStandard): Promise<Modellzugang> => {
    const { cli, stand } = (await claudeCode?.lesen(personId)) ?? { cli: null, stand: null };
    return { ...zugang, stand: stand ?? zugang.stand, standard: modellwahl ? await standardLesen(modellwahl) : null, claudeCode: cli };
  };

  routen.get("/modellzugang", async (c) => c.json<Modellzugang>(await ergaenzt(c.var.personId, await eigenerSchluessel.lesen(c.var.personId))));

  routen.put("/modellzugang", async (c) => {
    const eingabe = await eingabeLesen(c, modellzugangSpeichernSchema);
    try {
      return c.json<Modellzugang>(await ergaenzt(c.var.personId, await eigenerSchluessel.speichern(c.var.personId, eingabe)));
    } catch (fehler) {
      if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
      throw fehler;
    }
  });

  routen.delete("/modellzugang", async (c) => c.json<Modellzugang>(await ergaenzt(c.var.personId, await eigenerSchluessel.loeschen(c.var.personId))));

  if (claudeCode) {
    routen.put("/modellzugang/claude-code", async (c) => {
      const { personId } = c.var;
      const eingabe = await eingabeLesen(c, claudeCodeSpeichernSchema);
      if ((await claudeCode.lesen(personId)).cli === null) return c.json<Fehler>({ code: "kein_administrator" }, 403);
      try {
        await claudeCode.speichern(personId, eingabe);
      } catch (fehler) {
        if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
        throw fehler;
      }
      return c.json<Modellzugang>(await ergaenzt(personId, await eigenerSchluessel.lesen(personId)));
    });

    routen.delete("/modellzugang/claude-code", async (c) => {
      const { personId } = c.var;
      await claudeCode.loeschen(personId);
      return c.json<Modellzugang>(await ergaenzt(personId, await eigenerSchluessel.lesen(personId)));
    });
  }

  return routen;
}
