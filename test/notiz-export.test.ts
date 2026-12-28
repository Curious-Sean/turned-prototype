import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { notizBildSchema, notizSchema, ordnerSchema, skizzeSchema } from "../src/shared/schemas";
import { pngBauen } from "./png";
import { personAnmelden, skizzeFormular, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 107: "Als MD und PNG" (Name aus Ticket 153) lädt eine eigene Notiz als ZIP herunter. Darin liegt die Notiz als
// Markdown-Datei mit dem Titel als Namen und jede eingebettete Skizze als PNG. Im Markdown steht die Skizze als
// `![[Name.png]]`, so findet Obsidian die Datei daneben.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const SZENE = { elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 100, height: 50 }], files: {} };
const text = (daten: Uint8Array | undefined) => new TextDecoder().decode(daten);

async function skizze(cookie: string, titel: string, bild = pngBauen(4, 4)) {
  const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, bild, titel, { unterSkizzen: true }) });
  return skizzeSchema.pick({ id: true }).parse(await antwort.json()).id;
}

async function notizMit(cookie: string, titel: string, inhalt: unknown[]) {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  const antwort = await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel, inhalt } });
  expect(antwort.status).toBe(200);
  return id;
}

async function exportieren(cookie: string, id: string) {
  return u.anfrage(`/api/notizen/${id}/obsidian`, { cookie });
}

describe("Notiz für Obsidian", () => {
  test("das ZIP enthält die Notiz als Titel.md und jede Skizze als PNG, im Markdown als ![[Name.png]]", async () => {
    const cookie = await personAnmelden(u, "lou");
    const bild = pngBauen(8, 5);
    const skizzeId = await skizze(cookie, "Herzzyklus", bild);
    const id = await notizMit(cookie, "Herz", [absatz("a", "Systole"), skizzenblock("s", skizzeId)]);

    const antwort = await exportieren(cookie, id);

    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toBe("application/zip");
    expect(antwort.headers.get("content-disposition")).toContain("filename*=UTF-8''Herz.zip");
    const dateien = zipLesen(new Uint8Array(await antwort.arrayBuffer()));
    expect([...dateien.keys()]).toEqual(["Herz.md", "Herzzyklus.png"]);
    expect(text(dateien.get("Herz.md"))).toBe("Systole\n\n![[Herzzyklus.png]]\n");
    expect(dateien.get("Herzzyklus.png")).toEqual(bild);
  });

  test("Zeichen, die ein Dateiname nicht tragen darf, werden Leerzeichen; eine noch offene Notiz ohne Titel heisst Unbenannt (Ticket 153)", async () => {
    const cookie = await personAnmelden(u, "ben");
    const skizzeId = await skizze(cookie, "Druck/Volumen: Schleife?");
    const mitZeichen = await notizMit(cookie, "Herz: Systole/Diastole", [skizzenblock("s", skizzeId)]);
    const ohneTitel = await notizMit(cookie, "", [absatz("a", "Notiz")]);

    const erste = zipLesen(new Uint8Array(await (await exportieren(cookie, mitZeichen)).arrayBuffer()));
    const zweite = await exportieren(cookie, ohneTitel);

    expect([...erste.keys()]).toEqual(["Herz Systole Diastole.md", "Druck Volumen Schleife.png"]);
    expect(text(erste.get("Herz Systole Diastole.md"))).toBe("![[Druck Volumen Schleife.png]]\n");
    expect(zweite.headers.get("content-disposition")).toContain(`filename*=UTF-8''${encodeURIComponent("Unbenannt.zip")}`);
    expect([...zipLesen(new Uint8Array(await zweite.arrayBuffer())).keys()]).toEqual(["Unbenannt.md"]);
  });

  // Entscheid vom 14.12.2026 (Fable): Hochgeladene Bilder kommen wie Skizzen als Datei mit, sonst zeigte das Markdown
  // auf Adressen in turned. Sie heissen "Bild 1", "Bild 2" mit der Endung ihrer Art, die Beschriftung steht darunter.
  test("hochgeladene Bilder liegen als Bild 1, Bild 2 im ZIP, die Beschriftung bleibt als Zeile darunter", async () => {
    const cookie = await personAnmelden(u, "kim");
    const foto = pngBauen(3, 3);
    const roentgen = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const skizzeId = await skizze(cookie, "Bild 1");
    const id = await notizMit(cookie, "Lunge", []);
    const fotoUrl = await hochladen(cookie, id, foto, "foto.png", "image/png");
    const roentgenUrl = await hochladen(cookie, id, roentgen, "thorax.jpg", "image/jpeg");
    const fremd = "https://example.org/lunge.png";
    await u.anfrage(`/api/notizen/${id}`, {
      cookie,
      methode: "PATCH",
      body: { inhalt: [skizzenblock("s", skizzeId), bildblock("b1", fotoUrl), bildblock("b2", roentgenUrl, "Thorax pa"), bildblock("b3", fotoUrl), bildblock("b4", fremd)] },
    });

    const dateien = zipLesen(new Uint8Array(await (await exportieren(cookie, id)).arrayBuffer()));

    expect([...dateien.keys()]).toEqual(["Lunge.md", "Bild 1.png", "Bild 2.png", "Bild 3.jpg"]);
    expect(text(dateien.get("Lunge.md"))).toBe(
      `![[Bild 1.png]]\n\n![[Bild 2.png]]\n\n![[Bild 3.jpg]]\nThorax pa\n\n![[Bild 2.png]]\n\n![](${fremd})\n`,
    );
    expect(dateien.get("Bild 2.png")).toEqual(foto);
    expect(dateien.get("Bild 3.jpg")).toEqual(roentgen);
  });

  // Ticket 100: Ein Link auf eine eigene Notiz trifft im Export deren Datei, auch bei Zeichen, die ein Dateiname nicht trägt.
  test("ein Link steht als [[Titel]] und [[Titel#Überschrift]] und trifft die exportierte Datei der Zielnotiz", async () => {
    const cookie = await personAnmelden(u, "ria");
    const ziel = await notizMit(cookie, "Herz: Systole/Diastole", [ueberschriftblock("h1", "Phase #1")]);
    const quelle = await notizMit(cookie, "Plan", [linkabsatz("a", ziel), linkabsatz("b", ziel, "h1")]);

    const zielDateien = zipLesen(new Uint8Array(await (await exportieren(cookie, ziel)).arrayBuffer()));
    const dateien = zipLesen(new Uint8Array(await (await exportieren(cookie, quelle)).arrayBuffer()));

    expect([...zielDateien.keys()]).toEqual(["Herz Systole Diastole.md"]);
    expect(text(dateien.get("Plan.md"))).toBe("Siehe [[Herz Systole Diastole]]\n\nSiehe [[Herz Systole Diastole#Phase 1]]\n");
  });

  test("eine fremde Notiz gibt es nicht", async () => {
    const eva = await personAnmelden(u, "eva");
    const tim = await personAnmelden(u, "tim");
    const id = await notizMit(eva, "Evas Notiz", [absatz("a", "Geheim")]);

    expect((await exportieren(tim, id)).status).toBe(404);
  });
});

// Ticket 98: "Für Obsidian" für einen ganzen Ordner. Unterordner und Themen werden Unterordner im ZIP, jede Notiz liegt
// darin so, wie "Als MD und PNG" sie liefert. Gleichnamige Dateien zweier Notizen im selben Ordner bekommen eine Nummer.
describe("Ordner für Obsidian", () => {
  async function ordner(cookie: string, name: string, oberordnerId: string | null = null) {
    const antwort = await u.anfrage("/api/ordner", { cookie, body: { name, oberordnerId } });
    return ordnerSchema.parse(await antwort.json()).id;
  }
  async function ablegen(cookie: string, notizId: string, ort: { ordnerId: string } | { themaId: string }) {
    expect((await u.anfrage(`/api/notizen/${notizId}`, { cookie, methode: "PATCH", body: ort })).status).toBe(200);
  }

  test("das ZIP enthält Unterordner, Themen und Notizen; gleichnamige Skizzen im selben Ordner kollidieren nicht", async () => {
    const cookie = await personAnmelden(u, "olga");
    const kardiologie = await ordner(cookie, "Kardiologie");
    const ekg = await ordner(cookie, "EKG", kardiologie);
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    expect((await u.anfrage(`/api/themen/${themaId}`, { cookie, methode: "PATCH", body: { ordnerId: kardiologie } })).status).toBe(200);
    const bildA = pngBauen(3, 3);
    const bildB = pngBauen(5, 5);
    const herz = await notizMit(cookie, "Herz", [skizzenblock("s", await skizze(cookie, "Zyklus", bildA))]);
    const puls = await notizMit(cookie, "Puls", [skizzenblock("s", await skizze(cookie, "Zyklus", bildB))]);
    const ableitungen = await notizMit(cookie, "Ableitungen", [absatz("a", "Einthoven")]);
    const nyha = await notizMit(cookie, "NYHA", [absatz("a", "Stadien")]);
    await notizMit(cookie, "Draussen", [absatz("a", "Nicht im Ordner")]);
    await ablegen(cookie, herz, { ordnerId: kardiologie });
    await ablegen(cookie, puls, { ordnerId: kardiologie });
    await ablegen(cookie, ableitungen, { ordnerId: ekg });
    await ablegen(cookie, nyha, { themaId });

    const antwort = await u.anfrage(`/api/ordner/${kardiologie}/obsidian`, { cookie });

    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toBe("application/zip");
    expect(antwort.headers.get("content-disposition")).toContain("filename*=UTF-8''Kardiologie.zip");
    const dateien = zipLesen(new Uint8Array(await antwort.arrayBuffer()));
    expect([...dateien.keys()].sort()).toEqual(
      ["EKG/Ableitungen.md", "Herz.md", "Herzinsuffizienz/NYHA.md", "Puls.md", "Zyklus 2.png", "Zyklus.png"].sort(),
    );
    expect(text(dateien.get("Herz.md"))).toBe("![[Zyklus.png]]\n");
    expect(text(dateien.get("Puls.md"))).toBe("![[Zyklus 2.png]]\n");
    expect(dateien.get("Zyklus.png")).toEqual(bildA);
    expect(dateien.get("Zyklus 2.png")).toEqual(bildB);
  });

  test("einen fremden Ordner gibt es nicht", async () => {
    const eva = await personAnmelden(u, "eva_ordner");
    const tim = await personAnmelden(u, "tim_ordner");
    const id = await ordner(eva, "Evas Ordner");

    expect((await u.anfrage(`/api/ordner/${id}/obsidian`, { cookie: tim })).status).toBe(404);
  });
});

/** Ein Block mit einer Skizze, wie der Editor ihn speichert. */
function skizzenblock(id: string, skizzeId: string) {
  return { id, type: "skizze", props: { skizzeId }, children: [] };
}

/** Lädt ein Bild in die Notiz und gibt die Adresse, die der Editor im Block speichert. */
async function hochladen(cookie: string, notizId: string, daten: Uint8Array<ArrayBuffer>, name: string, typ: string) {
  const formular = new FormData();
  formular.set("datei", new File([daten], name, { type: typ }));
  const antwort = await u.anfrage(`/api/notizen/${notizId}/bilder`, { cookie, body: formular });
  return notizBildSchema.parse(await antwort.json()).url;
}

/** Ein Bild, wie BlockNote es speichert. */
function bildblock(id: string, url: string, caption = "") {
  return { id, type: "image", props: { url, caption, name: "" }, children: [] };
}

/** Ein Absatz, wie BlockNote ihn speichert. */
function absatz(id: string, inhalt: string) {
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text: inhalt, styles: {} }], children: [] };
}

function ueberschriftblock(id: string, text: string) {
  return { id, type: "heading", props: { level: 2 }, content: [{ type: "text", text, styles: {} }], children: [] };
}

function linkabsatz(id: string, notizId: string, ueberschriftId = "") {
  const link = { type: "notizLink", props: { notizId, ueberschriftId } };
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text: "Siehe ", styles: {} }, link], children: [] };
}

// Ticket 220: Eine eingebettete Mitschrift oder ein Abschnitt daraus und ein eingebettetes Diagramm stehen im ZIP mit
// ihrem Inhalt, denn die Datei des Ziels liegt nicht daneben. Eine fette Zeile nennt die Herkunft. Ein Ziel im
// Papierkorb fällt weg.
describe("Eingebettete Mitschrift und Diagramm für Obsidian", () => {
  // Ticket 602: Obsidian zeigt kein SVG im Codeblock, darum liegt es als PNG daneben.
  test("ein SVG-Diagramm liegt als PNG im ZIP, die Datei zeigt darauf", async () => {
    const cookie = await personAnmelden(u, "ida602");
    const { id: diagrammId } = (await (await u.anfrage("/api/diagramme", { cookie, body: { titel: "Druck" } })).json()) as { id: string };
    const svg = `<svg viewBox="0 0 720 88" width="720" height="88"><rect width="99" height="40"/><rect x="200" width="99" height="40"/><text x="9" y="20">Vorlast</text></svg>`;
    await u.alsVerwaltung(`UPDATE diagramm SET mermaid = '${svg}', titel = 'Druck' WHERE id = '${diagrammId}'`);
    const id = await notizMit(cookie, "Mit SVG", [{ id: "a", type: "diagrammEinbettung", props: { diagrammId }, children: [] }]);

    const dateien = zipLesen(new Uint8Array(await (await exportieren(cookie, id)).arrayBuffer()));

    const bild = [...dateien.keys()].find((n) => n.endsWith("Diagramm 1.png")) ?? "";
    expect(Buffer.from(dateien.get(bild) ?? []).subarray(1, 4).toString()).toBe("PNG");
    expect(text(dateien.get("Mit SVG.md"))).toMatch(/^\*\*Druck\*\*\n\n!\[.*Diagramm 1\.png/);
  });

  test("stehen mit ihrem Inhalt in der Datei, das Diagramm als Mermaid-Block; ein Ziel im Papierkorb fehlt", async () => {
    const cookie = await personAnmelden(u, "ida220");
    const session = (await (await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Nachlast" } })).json()) as { id: string };
    const patch = await u.anfrage(`/api/sessions/${session.id}/mitschrift`, {
      cookie,
      methode: "PATCH",
      body: { markdown: "## Konzepte\nDruck, gegen den das Herz pumpt\n\n## Fakten\nKammer wirft 70 ml aus" },
    });
    expect(patch.status).toBe(200);
    const mitschrift = (await patch.json()) as { inhalt: { id: string; type: string; props: Record<string, unknown> }[] };
    const fakten = mitschrift.inhalt.find((b) => b.props.abschnitt === "fakten")?.id ?? "";
    const ziele = (await (await u.anfrage("/api/links/ziele", { cookie })).json()) as { mitschriften: { id: string }[] };
    const mitschriftId = ziele.mitschriften[0]?.id ?? "";
    const diagramm = (await (await u.anfrage("/api/diagramme", { cookie, body: {} })).json()) as { id: string };
    await u.anfrage(`/api/diagramme/${diagramm.id}`, { cookie, methode: "PATCH", body: { titel: "Frank-Starling", mermaid: "flowchart LR\n  A --> B" } });
    const weg = (await (await u.anfrage("/api/diagramme", { cookie, body: {} })).json()) as { id: string };
    expect((await u.anfrage(`/api/diagramme/${weg.id}`, { cookie, methode: "DELETE" })).status).toBe(204);
    const id = await notizMit(cookie, "Zusammenfassung", [
      { id: "a", type: "mitschriftEinbettung", props: { mitschriftId, ueberschriftId: "" }, children: [] },
      { id: "b", type: "mitschriftEinbettung", props: { mitschriftId, ueberschriftId: fakten }, children: [] },
      { id: "c", type: "diagrammEinbettung", props: { diagrammId: diagramm.id }, children: [] },
      { id: "d", type: "diagrammEinbettung", props: { diagrammId: weg.id }, children: [] },
    ]);

    const dateien = zipLesen(new Uint8Array(await (await exportieren(cookie, id)).arrayBuffer()));

    expect(text(dateien.get("Zusammenfassung.md"))).toBe(
      [
        "**Mitschrift Nachlast**",
        "## Konzepte",
        "Druck, gegen den das Herz pumpt",
        "## Fakten",
        "Kammer wirft 70 ml aus",
        "**Mitschrift Nachlast**",
        "## Fakten",
        "Kammer wirft 70 ml aus",
        "**Frank-Starling**",
        "```mermaid\nflowchart LR\n  A --> B\n```",
      ].join("\n\n") + "\n",
    );
  });
});
