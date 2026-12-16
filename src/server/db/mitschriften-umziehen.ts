import { createHash } from "node:crypto";
import type pg from "pg";
import { ausMarkdown } from "../mitschrift-inhalt";
import { markdownAusBloecken } from "../notiz-markdown";
import { ABSCHNITT_BLOCK } from "../../shared/mitschrift-inhalt";
import { mitschriftAbschnittSchema, type MitschriftAbschnitt, type NotizBlock } from "../../shared/schemas";

/**
 * Ticket 204, ADR 0009: zieht jede Mitschrift ohne Notiz in eine Notiz um. Läuft nach den Migrationen als Eigentümer der
 * Datenbank, jede Mitschrift in einer eigenen Transaktion. Eine Mitschrift mit Notiz bleibt, wie sie ist; so schadet ein
 * zweiter Lauf nicht.
 *
 * Jeder Block aus `mitschrift_block` wird ein Eintrag. Sein Markdown wird Blöcke wie bei "Speichern", der erste trägt die
 * ID des alten Blocks, die weiteren eine ID aus alter ID, Stelle und Text. So finden frühere Änderungen ihren Eintrag,
 * und dieselbe Fassung bekommt bei jeder Änderung dieselben IDs: Rückgängig über mehrere Änderungen erkennt sie wieder.
 * `mitschrift_block` bleibt als Sicherung stehen.
 */
export async function mitschriftenUmziehen(client: pg.Client): Promise<number> {
  const { rows: offen } = await client.query<{ id: string; person_id: string }>(
    `SELECT m.id, m.person_id FROM mitschrift m WHERE NOT EXISTS (SELECT 1 FROM notiz n WHERE n.mitschrift_id = m.id)`,
  );
  for (const m of offen) {
    await client.query("BEGIN");
    try {
      await umziehen(client, m.id, m.person_id);
      await client.query("COMMIT");
    } catch (fehler) {
      await client.query("ROLLBACK");
      throw fehler;
    }
  }
  return offen.length;
}

/** Die Blöcke eines alten Eintrags mit festen IDs, siehe oben. */
function alsBloecke(blockId: string, markdown: string): NotizBlock[] {
  return ausMarkdown(markdown).map((b, i) => ({ ...b, id: i === 0 ? blockId : abgeleitet(blockId, i, markdown) }));
}

function abgeleitet(blockId: string, stelle: number, markdown: string): string {
  const h = createHash("sha256").update(`${blockId}\n${String(stelle)}\n${markdown}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function umziehen(client: pg.Client, mitschriftId: string, personId: string): Promise<void> {
  const { rows: alt } = await client.query<{ id: string; abschnitt: MitschriftAbschnitt; inhalt: string; angehaengt: boolean }>(
    `SELECT id, abschnitt, inhalt, angehaengt FROM mitschrift_block WHERE mitschrift_id = $1 ORDER BY reihenfolge, id`,
    [mitschriftId],
  );
  const inhalt: NotizBlock[] = [];
  const anfaenge: string[] = [];
  const angehaengt: string[] = [];
  const jetzt = new Map<string, { inhalt: string; bloecke: NotizBlock[] }>();
  for (const abschnitt of mitschriftAbschnittSchema.options) {
    inhalt.push({ id: abgeleitet(mitschriftId, 0, abschnitt), type: ABSCHNITT_BLOCK, props: { abschnitt }, children: [] });
    for (const b of alt.filter((x) => x.abschnitt === abschnitt)) {
      const bloecke = alsBloecke(b.id, b.inhalt);
      if (bloecke.length === 0) continue;
      jetzt.set(b.id, { inhalt: b.inhalt, bloecke });
      inhalt.push(...bloecke);
      anfaenge.push(b.id);
      if (b.angehaengt) angehaengt.push(...bloecke.map((x) => x.id));
    }
  }
  await client.query(`INSERT INTO notiz (person_id, mitschrift_id, inhalt, markdown) VALUES ($1, $2, $3, $4)`, [
    personId,
    mitschriftId,
    JSON.stringify(inhalt),
    markdownAusBloecken(inhalt),
  ]);
  await client.query(`UPDATE mitschrift SET anfaenge = $2, angehaengt = $3 WHERE id = $1`, [mitschriftId, JSON.stringify(anfaenge), JSON.stringify(angehaengt)]);
  // Änderungen, die sich noch rückgängig machen lassen. Eine Verschiebung braucht nur ihren Anker.
  const { rows: aenderungen } = await client.query<{ id: string; block_id: string; vorher: string | null; nachher: string; stelle_vorher: number | null }>(
    `SELECT id, block_id, vorher, nachher, stelle_vorher FROM aenderung
     WHERE mitschrift_id = $1 AND block_id IS NOT NULL AND NOT rueckgaengig AND anker IS NULL`,
    [mitschriftId],
  );
  for (const a of aenderungen) {
    const da = jetzt.get(a.block_id);
    const nachher = a.stelle_vorher !== null ? null : da && da.inhalt === a.nachher ? da.bloecke : alsBloecke(a.block_id, a.nachher);
    const vorher = a.stelle_vorher !== null || a.vorher === null ? null : alsBloecke(a.block_id, a.vorher);
    await client.query(`UPDATE aenderung SET anker = $2, bloecke_vorher = $3, bloecke_nachher = $4 WHERE id = $1`, [
      a.id,
      a.block_id,
      vorher && JSON.stringify(vorher),
      nachher && JSON.stringify(nachher),
    ]);
  }
}
