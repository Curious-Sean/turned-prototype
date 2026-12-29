import { beforeEach, expect, test } from "vitest";
import { lernortErstellen, type LetzteKarten } from "../src/web/lernort";

// Ticket 666: wohin "Weiter" im Pomodoro führt, samt Vergessen und Neustart, ohne Browser.

type Server = NonNullable<Parameters<typeof lernortErstellen>[1]>;
type Sessionantwort = Awaited<ReturnType<Server["sessionLaden"]>>;

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const KARTE = "00000000-0000-4000-8000-0000000000c1";
const WEITERE = "00000000-0000-4000-8000-0000000000c2";

let ablage: Map<string, string>;
let sessions: Record<string, "laeuft" | "abgeschlossen" | "offline">;
let karten: string[];
beforeEach(() => {
  ablage = new Map();
  sessions = { [A]: "laeuft", [B]: "laeuft" };
  karten = [KARTE, WEITERE];
});

const server = {
  sessionLaden: (id: string) => {
    const status = sessions[id];
    const antwort = status === undefined ? { ok: false, status: 404, code: null } : status === "offline" ? { ok: false, status: 599, code: null } : { ok: true, wert: { status } };
    return Promise.resolve(antwort as Sessionantwort);
  },
  listenkartenLaden: () => Promise.resolve({ ok: true, wert: karten.map((id) => ({ id })) }),
} as unknown as Server;

/** Jeder Aufruf ist ein Neustart der App mit demselben Speicher. */
function starten() {
  return lernortErstellen(
    {
      getItem: (name) => ablage.get(name) ?? null,
      setItem: (name, wert) => void ablage.set(name, wert),
      removeItem: (name) => void ablage.delete(name),
    },
    server,
  );
}
const durchgang = (stelle: number): LetzteKarten => ({ wahl: null, karten: [KARTE, WEITERE], stelle, zaehler: { richtig: stelle, teilweise: 0, falsch: 0 } });

test("„Weiter“ führt in die zuletzt geöffnete Session, auch nach dem Neustart (Tickets 327 und 388)", async () => {
  const vorher = starten();
  expect(vorher.stand()).toEqual({ session: null, karten: null, nachNeustart: false });
  vorher.sessionGeoeffnet(A);
  vorher.sessionGeoeffnet(B);
  expect(await vorher.ziel()).toEqual({ art: "session", id: B });
  expect(vorher.stand().nachNeustart).toBe(false);

  const nachher = starten();
  expect(nachher.stand()).toMatchObject({ session: B, nachNeustart: true });
  nachher.sessionGeoeffnet(A);
  expect(nachher.stand().nachNeustart).toBe(false);
});

test("nur die gemerkte Session wird vergessen", async () => {
  const l = starten();
  l.sessionGeoeffnet(A);
  l.sessionVergessen(B);
  expect(l.stand().session).toBe(A);
  l.sessionVergessen(A);
  expect(await l.ziel()).toBeNull();
  expect(ablage.size).toBe(0);
});

test.each([
  ["gelöscht", undefined, null],
  ["abgeschlossen", "abgeschlossen", null],
  ["noch da, etwa in einem anderen Thema", "laeuft", A],
  ["ohne Verbindung", "offline", A],
] as const)("die Prüfung nach dem Löschen eines Themas: Session %s", async (_, status, bleibt) => {
  const l = starten();
  l.sessionGeoeffnet(A);
  sessions = status === undefined ? {} : { [A]: status };
  void l.pruefen();
  // "Weiter" wartet auf die laufende Prüfung und führt darum nie in eine gelöschte Session.
  expect(await l.ziel()).toEqual(bleibt === null ? null : { art: "session", id: bleibt });
});

test("ein offener Durchgang geht vor, bis er endet oder eine Session öffnet (Ticket 631)", async () => {
  const l = starten();
  l.sessionGeoeffnet(A);
  l.kartenMerken(durchgang(1));
  expect(await starten().ziel()).toMatchObject({ art: "durchgang", plan: { karten: [{ id: KARTE }, { id: WEITERE }], beginn: { stelle: 1 } } });
  l.kartenMerken(null);
  expect(await l.ziel()).toEqual({ art: "session", id: A });
  l.kartenMerken(durchgang(0));
  l.sessionGeoeffnet(B);
  expect(l.stand().karten).toBeNull();
});

test("sind alle restlichen Karten gelöscht, führt „Weiter“ in die Session", async () => {
  const l = starten();
  l.sessionGeoeffnet(A);
  l.kartenMerken(durchgang(1));
  karten = [KARTE];
  expect(await l.ziel()).toEqual({ art: "session", id: A });
  expect(l.stand().karten).toBeNull();
});
