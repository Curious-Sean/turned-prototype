import { describe, expect, test } from "vitest";
import { abrechnungErstellen, type Posten } from "../src/server/abrechnung";
import { KostenlimitErreicht, type Verbrauch } from "../src/server/gateway";
import type { Kostenlimit } from "../src/server/gateway/kostenlimit";

// Ticket 426: Die Dienste ausserhalb des Gateways rechnen über ein Modul ab. Über den Schlüssel von turned prüft es das
// Kostenlimit und schreibt Modus "turned", über den eigenen Schlüssel der Person prüft es nicht und schreibt
// "eigenerSchluessel" (01-architektur.md, "Eigener Schlüssel").

const JETZT = new Date("2026-12-23T10:00:00Z");
const BIS = new Date("2026-12-28T00:00:00Z");
const POSTEN: Posten = { anbieter: "deepgram", modell: "nova-3", zweck: "umschrift", sessionId: null, kostenDollar: 0.01 };

function aufbau(erreicht: boolean) {
  const geschrieben: { personId: string; verbrauch: Verbrauch }[] = [];
  const geprueft: string[] = [];
  const kostenlimit: Kostenlimit = {
    pruefen: (personId) => {
      geprueft.push(personId);
      return Promise.resolve(erreicht ? { erreicht: true, bis: BIS } : { erreicht: false });
    },
  };
  const abrechnung = abrechnungErstellen({
    kostenlimit,
    jetzt: () => JETZT,
    protokoll: (personId, verbrauch) => {
      geschrieben.push({ personId, verbrauch });
      return Promise.resolve();
    },
  });
  return { abrechnung, geschrieben, geprueft };
}

describe("Abrechnung der Dienste", () => {
  test("über turned: Aufruf läuft und steht mit Modus turned im Verbrauch", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    const antwort = await abrechnung.aufrufen({ personId: "p1", eigen: false }, () => Promise.resolve("text"), () => POSTEN);
    expect(antwort).toBe("text");
    expect(geschrieben).toEqual([
      {
        personId: "p1",
        verbrauch: { ...POSTEN, eingabeTokens: null, cacheGelesenTokens: null, cacheGeschriebenTokens: null, ausgabeTokens: null, modus: "turned", zeitpunkt: JETZT },
      },
    ]);
  });

  test("Limit erreicht: wirft, ohne den Dienst zu rufen und ohne Eintrag", async () => {
    const { abrechnung, geschrieben } = aufbau(true);
    let gerufen = false;
    const lauf = abrechnung.aufrufen(
      { personId: "p1", eigen: false },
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

  test("eigener Schlüssel: kein Limit, Modus eigenerSchluessel", async () => {
    const { abrechnung, geschrieben, geprueft } = aufbau(true);
    await abrechnung.aufrufen({ personId: "p1", eigen: true }, () => Promise.resolve("text"), () => POSTEN);
    expect(geprueft).toEqual([]);
    expect(geschrieben.map((g) => g.verbrauch.modus)).toEqual(["eigenerSchluessel"]);
  });

  test("scheitert der Dienst, steht nichts im Verbrauch", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    await expect(abrechnung.aufrufen({ personId: "p1", eigen: false }, () => Promise.reject(new Error("aus")), () => POSTEN)).rejects.toThrow("aus");
    expect(geschrieben).toEqual([]);
  });

  test("mehrere Posten eines Aufrufs stehen einzeln im Verbrauch", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    await abrechnung.aufrufen({ personId: "p1", eigen: false }, () => Promise.resolve(null), () => [POSTEN, POSTEN, POSTEN]);
    expect(geschrieben).toHaveLength(3);
  });

  test("pruefen und festhalten getrennt, für einen Dienst mit mehreren Aufrufen", async () => {
    const { abrechnung, geschrieben } = aufbau(false);
    const wer = { personId: "p1", eigen: false };
    await abrechnung.pruefen(wer);
    await abrechnung.festhalten(wer, POSTEN);
    await abrechnung.festhalten(wer, POSTEN);
    expect(geschrieben).toHaveLength(2);
    await expect(aufbau(true).abrechnung.pruefen(wer)).rejects.toBeInstanceOf(KostenlimitErreicht);
  });
});
