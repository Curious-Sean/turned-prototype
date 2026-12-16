import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ichSchema } from "../src/shared/schemas";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// "Dein Hintergrund" gilt für alle Themen einer Person, siehe 02-datenmodell.md, Tabelle person.
// Die Person gibt ihn einmal ein, danach steht er in "Neues Thema" und auf jeder Themenseite.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

async function ich(cookie: string) {
  return ichSchema.parse(await (await u.anfrage("/api/ich", { cookie })).json());
}

describe("Dein Hintergrund", () => {
  test("ist leer, bis die Person ihn eingibt, und gilt danach bei jedem Laden", async () => {
    const cookie = await personAnmelden(u, "theo");
    expect((await ich(cookie)).hintergrund).toBe("");

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { hintergrund: "  Medizinstudent, 5. Semester " } });

    expect(antwort.status).toBe(200);
    expect((await ich(cookie)).hintergrund).toBe("Medizinstudent, 5. Semester");
  });

  test("einer Person bleibt bei ihr, eine andere sieht ihren eigenen", async () => {
    const uma = await personAnmelden(u, "uma");
    const vito = await personAnmelden(u, "vito");

    await u.anfrage("/api/ich", { cookie: uma, methode: "PATCH", body: { hintergrund: "Pflegefachfrau" } });

    expect((await ich(vito)).hintergrund).toBe("");
    expect((await ich(uma)).hintergrund).toBe("Pflegefachfrau");
  });

  test("mit mehr als 2000 Zeichen lehnt der Server ab", async () => {
    const cookie = await personAnmelden(u, "wanda");

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { hintergrund: "x".repeat(2001) } });

    expect(antwort.status).toBe(400);
    expect((await ich(cookie)).hintergrund).toBe("");
  });
});

describe("Ablenkungs-Hinweis", () => {
  // 03-lernablauf.md, "Session starten": Der Hinweis lässt sich überspringen und in den Einstellungen abschalten.
  test("ist an, bis die Person ihn abschaltet, und ändert dabei den Hintergrund nicht", async () => {
    const cookie = await personAnmelden(u, "xenia");
    await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { hintergrund: "Ärztin" } });
    expect((await ich(cookie)).ablenkungsHinweis).toBe(true);

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { ablenkungsHinweis: false } });

    expect(antwort.status).toBe(200);
    expect(await ich(cookie)).toMatchObject({ ablenkungsHinweis: false, hintergrund: "Ärztin" });
  });
});

describe("Pomodoro-Pause und Countdown, Ticket 37", () => {
  // 04-oberflaeche.md, "Timer und Energie" und "Einstellungen": Pausenlänge des Pomodoro, Countdown an oder aus und Dauer.
  // Der Countdown ist standardmässig aus. Startwerte wie im Mockup: 5 Minuten Pause, 90 Sekunden Countdown.
  test("Startwerte: Pause 5 Minuten, Countdown aus mit 90 Sekunden", async () => {
    const cookie = await personAnmelden(u, "yara");

    expect(await ich(cookie)).toMatchObject({ pomodoroPause: 5, countdown: false, countdownSekunden: 90 });
  });

  test("die Person ändert sie, sie gelten bei jedem Laden, und der Hintergrund bleibt", async () => {
    const cookie = await personAnmelden(u, "zeno");
    await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { hintergrund: "Arzt" } });

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body: { pomodoroPause: 8, countdown: true, countdownSekunden: 120 } });

    expect(antwort.status).toBe(200);
    expect(await ich(cookie)).toMatchObject({ pomodoroPause: 8, countdown: true, countdownSekunden: 120, hintergrund: "Arzt" });
  });

  test.each([
    { pomodoroPause: 0 },
    { pomodoroPause: 61 },
    { pomodoroPause: 2.5 },
    { countdownSekunden: 9 },
    { countdownSekunden: 601 },
  ])("ausserhalb von 1 bis 60 Minuten Pause und 10 bis 600 Sekunden Countdown lehnt der Server ab: %o", async (body) => {
    const cookie = await personAnmelden(u, `w${String(Object.values(body)[0]).replace(".", "")}${Object.keys(body)[0]?.slice(0, 3) ?? ""}`);

    const antwort = await u.anfrage("/api/ich", { cookie, methode: "PATCH", body });

    expect(antwort.status).toBe(400);
    expect(await ich(cookie)).toMatchObject({ pomodoroPause: 5, countdownSekunden: 90 });
  });
});
