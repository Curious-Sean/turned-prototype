import { Hono } from "hono";
import type { Auth } from "./auth";
import { abbrechen, eingabeLesen, type Angemeldet } from "./http";
import { kontoAnlegen, passwortZuruecksetzen, startpasswortErzeugen } from "./konto";
import { kontoAendernSchema, kontoAnlegenSchema, type Konten, type Startpasswort } from "../shared/schemas";

/** Was Better Auth von `person` liest, soweit die Verwaltung es braucht. */
interface Zeile {
  id: string;
  username: string;
  administrator: boolean;
  gesperrt: boolean;
}

/** Better Auth liest ohne Grenze nur 100 Zeilen. */
const HOECHSTENS = 100_000;

/**
 * Ticket 540: Konten in der Verwaltung. Nur für Administratoren, das prüft `administratorRouten` für alle Wege unter
 * /admin. Fremde Zeilen von `person` sieht turned_app nicht, darum läuft hier alles über Better Auth (turned_auth).
 *
 * GET /api/admin/konten: die Liste. POST: Konto anlegen.
 * PATCH /api/admin/konten/:id: sperren, entsperren, Rolle vergeben oder entziehen.
 * POST /api/admin/konten/:id/passwort: Passwort zurücksetzen.
 */
export function kontenRouten({
  auth,
  abgemeldet,
  rolleEntzogen,
  jetzt,
}: {
  auth: Auth;
  /** Läuft, nachdem eine Person gesperrt oder ihr Passwort zurückgesetzt ist, und schliesst offene Wege ohne Sitzung. */
  abgemeldet: (personId: string) => void;
  /** Läuft, nachdem eine Person die Rolle verloren hat. */
  rolleEntzogen: (personId: string) => Promise<void>;
  jetzt: () => Date;
}) {
  const routen = new Hono<Angemeldet>();

  async function finden(id: string): Promise<Zeile | null> {
    return (await auth.$context).adapter.findOne<Zeile>({ model: "user", where: [{ field: "id", value: id }] });
  }

  async function liste(eigene: string): Promise<Konten> {
    const zeilen = await (await auth.$context).adapter.findMany<Zeile>({
      model: "user",
      sortBy: { field: "username", direction: "asc" },
      limit: HOECHSTENS,
    });
    return {
      konten: zeilen.map((z) => ({ id: z.id, benutzername: z.username, administrator: z.administrator, gesperrt: z.gesperrt, eigenes: z.id === eigene })),
    };
  }

  /**
   * Führt Änderungen nacheinander aus und prüft die Rolle erst, wenn die vorige fertig ist. Weil niemand sein eigenes Konto
   * ändert, bleibt so immer ein nicht gesperrter Administrator, auch wenn zwei sich gleichzeitig sperren. Der
   * Arbeitsspeicher reicht dafür: turned läuft als ein Prozess, wie bei der Login-Bremse.
   */
  let vorige: Promise<unknown> = Promise.resolve();
  function nacheinander<T>(administratorId: string, arbeit: () => Promise<T>): Promise<T> {
    const lauf = vorige.then(async () => {
      const administrator = await finden(administratorId);
      if (!administrator?.administrator || administrator.gesperrt) abbrechen("kein_administrator", 403);
      return arbeit();
    });
    vorige = lauf.catch(() => undefined);
    return lauf;
  }

  async function fremdesKonto(id: string, eigene: string): Promise<Zeile> {
    if (id === eigene) abbrechen("eigenes_konto", 409);
    return (await finden(id)) ?? abbrechen("nicht_gefunden", 404);
  }

  routen.get("/admin/konten", async (c) => c.json<Konten>(await liste(c.var.personId)));

  routen.post("/admin/konten", async (c) => {
    const { benutzername, administrator } = await eingabeLesen(c, kontoAnlegenSchema);
    const startpasswort = startpasswortErzeugen();
    await nacheinander(c.var.personId, async () => {
      const bestehend = await (await auth.$context).adapter.findOne({ model: "user", where: [{ field: "username", value: benutzername }] });
      if (bestehend) abbrechen("benutzername_vergeben", 409);
      await kontoAnlegen(auth, { benutzername, startpasswort, administrator });
    });
    return c.json<Startpasswort>({ ...(await liste(c.var.personId)), benutzername, startpasswort }, 201);
  });

  routen.patch("/admin/konten/:id", async (c) => {
    const aenderung = await eingabeLesen(c, kontoAendernSchema);
    await nacheinander(c.var.personId, async () => {
      const { id } = await fremdesKonto(c.req.param("id"), c.var.personId);
      const ctx = await auth.$context;
      await ctx.adapter.update({ model: "user", where: [{ field: "id", value: id }], update: { ...aenderung, updatedAt: new Date() } });
      if ("gesperrt" in aenderung && aenderung.gesperrt) {
        await ctx.internalAdapter.deleteUserSessions(id);
        abgemeldet(id);
      }
      if ("administrator" in aenderung && !aenderung.administrator) await rolleEntzogen(id);
    });
    return c.json<Konten>(await liste(c.var.personId));
  });

  routen.post("/admin/konten/:id/passwort", async (c) => {
    const neu = await nacheinander(c.var.personId, async () => {
      const { id, username } = await fremdesKonto(c.req.param("id"), c.var.personId);
      const ergebnis = await passwortZuruecksetzen(auth, username, jetzt());
      abgemeldet(id);
      return ergebnis;
    });
    return c.json<Startpasswort>({ ...(await liste(c.var.personId)), benutzername: neu.name, startpasswort: neu.startpasswort });
  });

  return routen;
}
