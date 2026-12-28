import { Hono } from "hono";
import { html } from "hono/html";
import { uebersetzen } from "../shared/woerterbuch";
import { chatgptAnmeldenSchema, chatgptModelleSchema, claudeCodeAnmeldenSchema, claudeCodeSpeichernSchema, lokaleModelleSuchenSchema, lokalSpeichernSchema, modellzugangSpeichernSchema, type ClaudeCodeVorgang, type Fehler, type LokaleModelle, type Modellzugang } from "../shared/schemas";
import { SchluesselAbgelehnt, type EigenerSchluessel, type ZugangOhneStandard } from "./eigener-schluessel";
import { RUECKKEHR_PFAD, type ChatGptZugang } from "./chatgpt-zugang";
import type { LokalerZugang } from "./lokaler-zugang";
import type { ClaudeCodeDesktop } from "./claude-code-desktop";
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
 *
 * GET …/claude-code/vorgang, POST …/holen, …/anmelden, …/fenster und …/abbrechen: Claude Code holen und anmelden (Ticket 618), nur mit
 * der Rolle Administrator. Ausserhalb der Desktop-App gibt es diese Wege nicht.
 *
 * POST /api/modellzugang/chatgpt/anmelden, PUT …/modelle, POST …/pruefen und DELETE /api/modellzugang/chatgpt: "Sign in
 * with ChatGPT" (Ticket 584), nur wenn Turned lokal läuft. Abmelden geht immer.
 *
 * POST /api/modellzugang/lokal/modelle, PUT und DELETE /api/modellzugang/lokal: ein Modellserver unter eigener Adresse
 * (Ticket 634), nur wenn Turned lokal läuft. Ausschalten geht immer.
 */
export function modellzugangRouten(eigenerSchluessel: EigenerSchluessel, modellwahl?: Pick<Modellwahl, "seite">, claudeCode?: ClaudeCodeZugang, chatgpt?: ChatGptZugang, lokal?: LokalerZugang) {
  const routen = new Hono<Angemeldet>();
  const ergaenzt = async (personId: string, zugang: ZugangOhneStandard): Promise<Modellzugang> => {
    const { cli, stand } = (await claudeCode?.lesen(personId)) ?? { cli: null, stand: null };
    const abo = (await chatgpt?.lesen(personId)) ?? { chatgpt: null, stand: null };
    const server = (await lokal?.lesen(personId)) ?? { lokal: null, stand: null };
    return { ...zugang, stand: stand ?? abo.stand ?? server.stand ?? zugang.stand, chatgpt: abo.chatgpt, lokal: server.lokal, standard: modellwahl ? await standardLesen(modellwahl) : null, claudeCode: cli };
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

  if (claudeCode?.desktop) {
    const { desktop } = claudeCode;
    const wege = new Hono<Angemeldet & { Variables: { desktop: ClaudeCodeDesktop } }>();
    wege.use(async (c, next) => {
      const erlaubt = await desktop(c.var.personId);
      if (!erlaubt) return c.json<Fehler>({ code: "kein_administrator" }, 403);
      c.set("desktop", erlaubt);
      return next();
    });
    wege.get("/vorgang", (c) => c.json<ClaudeCodeVorgang>(c.var.desktop.vorgang()));
    wege.post("/holen", (c) => {
      c.var.desktop.holen();
      return c.json<ClaudeCodeVorgang>(c.var.desktop.vorgang());
    });
    wege.post("/anmelden", async (c) => {
      const { konsole } = await eingabeLesen(c, claudeCodeAnmeldenSchema);
      c.var.desktop.anmelden(konsole);
      return c.json<ClaudeCodeVorgang>(c.var.desktop.vorgang());
    });
    wege.post("/fenster", (c) => {
      c.var.desktop.imFenster();
      return c.json<ClaudeCodeVorgang>(c.var.desktop.vorgang());
    });
    wege.post("/abbrechen", (c) => {
      c.var.desktop.abbrechen();
      return c.json<ClaudeCodeVorgang>(c.var.desktop.vorgang());
    });
    routen.route("/modellzugang/claude-code", wege);
  }

  if (chatgpt) {
    const antwort = async (personId: string) => ergaenzt(personId, await eigenerSchluessel.lesen(personId));

    routen.post("/modellzugang/chatgpt/anmelden", async (c) => {
      const { neu } = await eingabeLesen(c, chatgptAnmeldenSchema);
      const adresse = await chatgpt.anmelden(c.var.personId, neu);
      if (adresse === null) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
      return c.json({ adresse }, 200, { "cache-control": "no-store" });
    });

    routen.put("/modellzugang/chatgpt/modelle", async (c) => {
      const eingabe = await eingabeLesen(c, chatgptModelleSchema);
      try {
        await chatgpt.modelleSpeichern(c.var.personId, eingabe);
      } catch (fehler) {
        if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
        throw fehler;
      }
      return c.json<Modellzugang>(await antwort(c.var.personId));
    });

    routen.post("/modellzugang/chatgpt/pruefen", async (c) => {
      await chatgpt.pruefen(c.var.personId);
      return c.json<Modellzugang>(await antwort(c.var.personId));
    });

    routen.delete("/modellzugang/chatgpt", async (c) => {
      await chatgpt.abmelden(c.var.personId);
      return c.json<Modellzugang>(await antwort(c.var.personId));
    });
  }

  if (lokal) {
    const antwort = async (personId: string) => ergaenzt(personId, await eigenerSchluessel.lesen(personId));

    routen.post("/modellzugang/lokal/modelle", async (c) => {
      const eingabe = await eingabeLesen(c, lokaleModelleSuchenSchema);
      try {
        return c.json<LokaleModelle>(await lokal.modelle(c.var.personId, eingabe));
      } catch (fehler) {
        if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
        throw fehler;
      }
    });

    routen.put("/modellzugang/lokal", async (c) => {
      const eingabe = await eingabeLesen(c, lokalSpeichernSchema);
      try {
        await lokal.speichern(c.var.personId, eingabe);
      } catch (fehler) {
        if (fehler instanceof SchluesselAbgelehnt) return c.json<Fehler>({ code: "schluessel_abgelehnt", meldung: fehler.message }, 400);
        throw fehler;
      }
      return c.json<Modellzugang>(await antwort(c.var.personId));
    });

    routen.delete("/modellzugang/lokal", async (c) => {
      await lokal.loeschen(c.var.personId);
      return c.json<Modellzugang>(await antwort(c.var.personId));
    });
  }

  return routen;
}

/**
 * GET /api/chatgpt/rueckkehr: Hierhin leitet OpenAI den Browser nach der Anmeldung (Ticket 584). Die Seite nennt das Konto
 * in Turned, für das die Anmeldung gilt: Öffnet jemand den Link einer anderen Person, fällt es hier auf.
 */
export function chatgptRueckkehrRoute(chatgpt: Pick<ChatGptZugang, "rueckkehr">) {
  return new Hono().get(RUECKKEHR_PFAD, async (c) => {
    const rueckkehr = await chatgpt.rueckkehr(new URL(c.req.url).searchParams);
    const sprache = c.req.header("accept-language")?.toLowerCase().startsWith("de") === false ? "en" : "de";
    const gelungen = rueckkehr.ergebnis === "angemeldet";
    const titel = uebersetzen(sprache, gelungen ? "chatgpt.rueckkehr_titel" : "chatgpt.rueckkehr_titel_nein");
    const text =
      rueckkehr.ergebnis === "angemeldet"
        ? uebersetzen(sprache, "chatgpt.rueckkehr", { konto: rueckkehr.konto })
        : rueckkehr.ergebnis === "ungueltig"
          ? uebersetzen(sprache, "chatgpt.rueckkehr_ungueltig")
          : uebersetzen(sprache, `chatgpt.hinweis.${rueckkehr.ergebnis}`);
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    c.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    return c.html(
      html`<!doctype html><html lang="${sprache}"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width" /><title>Turned</title></head><body><h1>${titel}</h1><p>${text}</p><p>${uebersetzen(sprache, "chatgpt.rueckkehr_schliessen")}</p></body></html>`,
      gelungen ? 200 : 400,
    );
  });
}
