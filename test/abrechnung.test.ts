import { describe, expect, test } from "vitest";
import { abrechnungErstellen, type Posten } from "../src/server/abrechnung";
import { KostenlimitErreicht, type Verbrauch } from "../src/server/gateway";
import type { Kostenlimit } from "../src/server/gateway/kostenlimit";

// Ticket 426: Die Dienste ausserhalb des Gateways rechnen über ein Modul ab. Es prüft das
// Wochenlimit der Person und schreibt Modus "eigenerSchluessel" (01-architektur.md, "Eigener Schlüssel").

const JETZT = new Date("2026-12-23T10:00:00Z");
const BIS = new Date("2026-12-28T00:00:00Z");
const POSTEN: Posten = { anbieter: "deepgram", modell: "nova-3", zweck: "umschrift", sessionId: null, kostenDollar: 0.01 };

function aufbau(erreicht: boolean) {
  const geschrieben: { personId: string; verbrauch: Verbrauch }[] = [];
  const kostenlimit: Kostenlimit = {
    pruefen: () => Promise.resolve(erreicht ? { erreicht: true, bis: BIS } : { erreicht: false }),
  };
  const abrechnung = abrechnungErstellen({
    kostenlimit,
    jetzt: () => JETZT,
    protokoll: (personId, verbrauch) => {
      geschrieben.push({ personId, verbrauch });
      return Promise.resolve();
    },
  });
  return { abrechnung, geschrieben };
}

describe("Abrechnung der Dienste", () => {
  test("der Aufruf läuft und steht mit Modus eigenerSchluessel im Verbrauch", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    const antwort = await abrechnung.aufrufen("p1", () => Promise.resolve("text"), () => POSTEN);
    expect(antwort).toBe("text");
    expect(geschrieben).toEqual([
      {
        personId: "p1",
        verbrauch: { ...POSTEN, eingabeTokens: null, cacheGelesenTokens: null, cacheGeschriebenTokens: null, ausgabeTokens: null, modus: "eigenerSchluessel", zeitpunkt: JETZT },
      },
    ]);
  });

  test("Limit erreicht: wirft, ohne den Dienst zu rufen und ohne Eintrag", async () => {
    const { abrechnung, geschrieben } = aufbau(true);
    let gerufen = false;
    const lauf = abrechnung.aufrufen(
      "p1",
      () => {
        gerufen = true;
        return Promise.resolve("text");
      },
      () => POSTEN,
    );
    await expect(lauf).rejects.toBeInstanceOf(KostenlimitErreicht);
    await expect(lauf).rejects.toMatchObject({ bis: BIS });
    expect(gerufen).toBe(false);
    expect(geschrieben).toEqual([]);
  });

  test("scheitert der Dienst, steht nichts im Verbrauch", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    await expect(abrechnung.aufrufen("p1", () => Promise.reject(new Error("aus")), () => POSTEN)).rejects.toThrow("aus");
    expect(geschrieben).toEqual([]);
  });

  test("mehrere Posten eines Aufrufs stehen einzeln im Verbrauch", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    await abrechnung.aufrufen("p1", () => Promise.resolve(null), () => [POSTEN, POSTEN, POSTEN]);
    expect(geschrieben).toHaveLength(3);
  });

  test("pruefen und festhalten getrennt, für einen Dienst mit mehreren Aufrufen", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    const wer = "p1";
    await abrechnung.pruefen(wer);
    await abrechnung.festhalten(wer, POSTEN);
    await abrechnung.festhalten(wer, POSTEN);
    expect(geschrieben).toHaveLength(2);
    await expect(aufbau(true).abrechnung.pruefen(wer)).rejects.toBeInstanceOf(KostenlimitErreicht);
  });
});
