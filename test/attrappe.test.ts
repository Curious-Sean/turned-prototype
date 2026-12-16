import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

// Eine Attrappe ist ein Knopf für eine Funktion, die es noch nicht gibt (00-ueberblick.md, Abschnitt Attrappen).
// Gespeichert wird pro Person und Attrappe höchstens ein Klick: 201 heisst gezählt, 204 schon gezählt.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

describe("Klick auf eine Attrappe", () => {
  test("der Reiter Bedeutung im Viewer ist keine Attrappe mehr, er sucht in allen Dokumenten (Ticket 124)", async () => {
    const cookie = await personAnmelden(u, "ada");

    const antwort = await u.anfrage("/api/attrappen/suche_bedeutung", { cookie, methode: "POST" });

    expect(antwort.status).toBe(404);
  });

  test("eine unbekannte Attrappe gibt es nicht", async () => {
    const cookie = await personAnmelden(u, "dan");

    const antwort = await u.anfrage("/api/attrappen/gibt_es_nicht", { cookie, methode: "POST" });

    expect(antwort.status).toBe(404);
  });

  test("ohne Anmeldung zählt nichts", async () => {
    const antwort = await u.anfrage("/api/attrappen/gibt_es_nicht", { methode: "POST" });

    expect(antwort.status).toBe(401);
  });

  test("Externe Evidenz suchen ist eine Attrappe und zählt wie jede (Ticket 22)", async () => {
    const cookie = await personAnmelden(u, "eva");

    const erster = await u.anfrage("/api/attrappen/externe_evidenz", { cookie, methode: "POST" });
    const zweiter = await u.anfrage("/api/attrappen/externe_evidenz", { cookie, methode: "POST" });

    expect(erster.status).toBe(201);
    expect(zweiter.status).toBe(204);
  });

  test("einer Person zählt unabhängig vom Klick einer anderen", async () => {
    const bea = await personAnmelden(u, "bea");
    const cem = await personAnmelden(u, "cem");

    await u.anfrage("/api/attrappen/externe_evidenz", { cookie: bea, methode: "POST" });
    const antwort = await u.anfrage("/api/attrappen/externe_evidenz", { cookie: cem, methode: "POST" });

    expect(antwort.status).toBe(201);
  });
});
