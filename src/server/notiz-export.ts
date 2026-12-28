import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { AppDb } from "./db/client";
import { diagramm, mitschrift, NOTIZ_BILD_ARTEN, notiz, notizBild, ordner, person, session, skizze, thema } from "./db/schema";
import type { Ablage } from "./dokumente/ablage";
import { abschnitteAlsUeberschriften } from "./mitschrift-inhalt";
import { linkNamenLesen, zielNamenLesen } from "./notiz-links";
import { bilderIn, markdownAusBloecken, skizzenIn, skizzenNamen } from "./notiz-markdown";
import { mitPapierkorb } from "./papierkorb";
import type { ZipEintrag } from "./zip";
import { svgAlsPng } from "./svg-png";
import { ABSCHNITT_NAMEN, DIAGRAMM_BLOCK } from "../shared/mitschrift-inhalt";
import { istSvgDiagramm, svgBereinigen } from "../shared/svg-diagramm";
import { abschnittAus, alsDiagrammEinbettung, alsMitschriftEinbettung } from "../shared/notiz-links";
import { uebersetzen } from "../shared/woerterbuch";
import type { NotizBlock } from "../shared/schemas";

/** Eine eigene Notiz als Dateien für Obsidian (Ticket 107). `name` ist der Dateiname der Notiz ohne ".md". */
export interface NotizFuerObsidian {
  name: string;
  /**
   * Zuerst die Markdown-Datei, dann jede Skizze als PNG, dann jedes hochgeladene Bild, beide in der Reihenfolge der
   * Notiz und jede Datei einmal. Alle Pfade ohne Ordner, eindeutig innerhalb der Notiz und gegenüber `belegt`.
   */
  dateien: ZipEintrag[];
}

/**
 * Die Notiz so, wie "Als MD und PNG" sie ins ZIP legt. Liest als die Person in `tx`, eine fremde Notiz gibt null. Das
 * Markdown entsteht hier neu aus dem Inhalt, nicht aus der Spalte `markdown`: Für Turny heisst eine Skizze `![[Name]]`,
 * Obsidian findet die Datei aber nur mit Endung, also `![[Name.png]]`. Namen von Notiz und Skizzen verlieren die Zeichen,
 * die Windows, macOS oder Obsidian in Dateinamen nicht erlauben. Ticket 40 (alle Daten) und Ticket 98 (ganzer Ordner)
 * bauen ihren Export aus dieser Funktion. `belegt` sind die Dateinamen, die im selben Ordner schon vergeben sind, klein
 * geschrieben wie bei `eindeutig`. Ein belegter Name bekommt eine Nummer, und die Funktion trägt ihre Namen dort ein.
 */
export async function notizFuerObsidian(
  tx: AppDb,
  ablage: Ablage,
  personId: string,
  notizId: string,
  unbenannt: string,
  belegt = new Set<string>(),
): Promise<NotizFuerObsidian | null> {
  const [gelesen] = await tx.select({ titel: notiz.titel, inhalt: notiz.inhalt, mitschriftId: notiz.mitschriftId }).from(notiz).where(eq(notiz.id, notizId));
  if (!gelesen) return null;
  const gelesenOderMitschrift = gelesen.mitschriftId === null ? gelesen : await alsMitschrift(tx, gelesen.mitschriftId, gelesen.inhalt);
  const n = { ...gelesenOderMitschrift, inhalt: await einbettungenEinsetzen(tx, gelesenOderMitschrift.inhalt) };
  const ids = skizzenIn(n.inhalt);
  const zeilen =
    ids.length === 0
      ? []
      : await tx.select({ id: skizze.id, titel: skizze.titel, png: skizze.vorschau }).from(skizze).where(inArray(skizze.id, ids));
  const namen = skizzenNamen(ids, new Map(zeilen.map((z) => [z.id, dateiname(z.titel)])));
  const mitEndung = new Map([...namen].map(([id, name]) => [id, `${eindeutig(name, belegt, ".png")}.png`]));
  const nachId = new Map(zeilen.map((z) => [z.id, z.png]));
  const skizzen = ids.flatMap((id) => {
    const pfad = mitEndung.get(id);
    const png = nachId.get(id);
    return pfad !== undefined && png ? [{ pfad, daten: png }] : [];
  });
  // Hochgeladene Bilder heissen "Bild 1", "Bild 2" in der Reihenfolge der Notiz, mit der Endung ihrer Art. Ein Name,
  // den eine Skizze schon trägt, wird übersprungen. Fehlt eine Zeile, gehört das Bild nicht der Person.
  const bildIds = bilderIn(n.inhalt);
  const bildZeilen =
    bildIds.length === 0 ? [] : await tx.select({ id: notizBild.id, art: notizBild.art }).from(notizBild).where(inArray(notizBild.id, bildIds));
  const artNachId = new Map(bildZeilen.map((b) => [b.id, b.art]));
  const vergeben = new Set(skizzen.map((s) => s.pfad));
  const bildPfade = new Map<string, string>();
  const bilder: ZipEintrag[] = [];
  let nummer = 0;
  for (const id of bildIds) {
    const art = artNachId.get(id);
    if (!art) continue;
    let pfad: string;
    do pfad = `Bild ${String(++nummer)}.${ENDUNG[art]}`;
    while (vergeben.has(pfad) || belegt.has(pfad.toLowerCase()));
    vergeben.add(pfad);
    belegt.add(pfad.toLowerCase());
    bildPfade.set(`/api/notiz-bilder/${id}`, pfad);
    bilder.push({ pfad, daten: await ablage.lesen(personId, id) });
  }

  const mitDiagrammen = await diagrammeAlsBilder(n.inhalt, belegt);
  for (const [url, pfad] of mitDiagrammen.pfade) bildPfade.set(url, pfad);
  bilder.push(...mitDiagrammen.bilder);

  const name = eindeutig(dateiname(n.titel) || unbenannt, belegt, ".md");
  // Ticket 100: Ein Link auf eine eigene Notiz nennt den Dateinamen, unter dem ihr Export sie ablegt.
  const links = await linkNamenLesen(tx, n.inhalt, (titel) => dateiname(titel) || unbenannt);
  // Ticket 101: Links auf Lernziele, Mitschriften und Dokumentseiten in derselben Form wie für Turny.
  const markdown = markdownAusBloecken(mitDiagrammen.inhalt, mitEndung, bildPfade, links, await zielNamenLesen(tx, n.inhalt));
  return { name, dateien: [{ pfad: `${name}.md`, daten: new TextEncoder().encode(`${markdown}\n`) }, ...skizzen, ...bilder] };
}

/**
 * Ticket 602: Ein Diagramm, das Turny als SVG zeichnete, liegt als "Diagramm 1.png" neben der Notiz, denn Markdown zeigt
 * kein SVG im Text. Lässt es sich nicht umwandeln, bleibt sein Codeblock. Mermaid bleibt immer Code, Obsidian zeichnet es.
 */
async function diagrammeAlsBilder(inhalt: NotizBlock[], belegt: Set<string>): Promise<{ inhalt: NotizBlock[]; pfade: Map<string, string>; bilder: ZipEintrag[] }> {
  const pfade = new Map<string, string>();
  const bilder: ZipEintrag[] = [];
  let nummer = 0;
  const umwandeln = async (bloecke: NotizBlock[]): Promise<NotizBlock[]> => {
    const neu: NotizBlock[] = [];
    // Nacheinander: Jede Umwandlung startet einen Worker.
    for (const b of bloecke) {
      const quelltext = b.type === DIAGRAMM_BLOCK && typeof b.props.mermaid === "string" && istSvgDiagramm(b.props.mermaid) ? b.props.mermaid : null;
      const svg = quelltext === null ? null : svgBereinigen(quelltext);
      const png = svg?.ok ? await svgAlsPng(new TextEncoder().encode(svg.svg)) : null;
      if (!png?.ok) {
        neu.push({ ...b, children: await umwandeln(b.children) });
        continue;
      }
      let pfad: string;
      do pfad = `Diagramm ${String(++nummer)}.png`;
      while (belegt.has(pfad.toLowerCase()));
      belegt.add(pfad.toLowerCase());
      const url = `diagramm:${pfad}`;
      pfade.set(url, pfad);
      bilder.push({ pfad, daten: png.png });
      neu.push({ id: b.id, type: "image", props: { url }, children: [] });
    }
    return neu;
  };
  return { inhalt: await umwandeln(inhalt), pfade, bilder };
}

/**
 * Ticket 204: Eine Mitschrift heisst im Export wie ihre Session. Ihre Abschnitte werden Überschriften in der Sprache der
 * Person, wie im Markdown, das Turny liest.
 */
async function alsMitschrift(tx: AppDb, mitschriftId: string, inhalt: NotizBlock[]): Promise<{ titel: string; inhalt: NotizBlock[] }> {
  const [m] = await mitPapierkorb(tx, () =>
    tx
      .select({ name: session.name, sprache: person.sprache })
      .from(mitschrift)
      .innerJoin(person, eq(person.id, mitschrift.personId))
      .leftJoin(session, eq(session.id, mitschrift.sessionId))
      .where(eq(mitschrift.id, mitschriftId)),
  );
  return { titel: m?.name ?? "", inhalt: abschnitteAlsUeberschriften(inhalt, ABSCHNITT_NAMEN[m?.sprache ?? "de"]) };
}

/**
 * Ticket 220: setzt für jede eingebettete Mitschrift, jeden Abschnitt daraus und jedes eingebettete Diagramm den Inhalt
 * ein, denn die Datei des Ziels liegt nicht im ZIP. Davor nennt eine fette Zeile die Herkunft. Die Abschnitte der
 * Mitschrift werden Überschriften wie in ihrem eigenen Export. Ein Ziel, das die Person nicht hat oder das im
 * Papierkorb liegt, fällt weg. Einbettungen im eingesetzten Inhalt bleiben Verweise, so endet das Einsetzen.
 */
async function einbettungenEinsetzen(tx: AppDb, inhalt: NotizBlock[]): Promise<NotizBlock[]> {
  const mitschriftIds = new Set<string>();
  const diagrammIds = new Set<string>();
  const sammeln = (bs: NotizBlock[]) => {
    for (const b of bs) {
      const m = alsMitschriftEinbettung(b);
      if (m) mitschriftIds.add(m.mitschriftId);
      const d = alsDiagrammEinbettung(b);
      if (d) diagrammIds.add(d);
      sammeln(b.children);
    }
  };
  sammeln(inhalt);
  if (mitschriftIds.size === 0 && diagrammIds.size === 0) return inhalt;
  const [p] = await tx.select({ sprache: person.sprache }).from(person).where(sql`${person.id} = aktuelle_person()`);
  const sprache = p?.sprache ?? "de";
  const mitschriften = new Map(
    (mitschriftIds.size === 0
      ? []
      : await tx
          .select({ id: mitschrift.id, name: session.name, inhalt: notiz.inhalt })
          .from(mitschrift)
          .innerJoin(session, eq(session.id, mitschrift.sessionId))
          .innerJoin(notiz, eq(notiz.mitschriftId, mitschrift.id))
          .where(inArray(mitschrift.id, [...mitschriftIds]))
    ).map((m) => [m.id, m]),
  );
  const diagramme = new Map(
    (diagrammIds.size === 0
      ? []
      : await tx.select({ id: diagramm.id, titel: diagramm.titel, mermaid: diagramm.mermaid }).from(diagramm).where(inArray(diagramm.id, [...diagrammIds]))
    ).map((d) => [d.id, d]),
  );
  const herkunft = (id: string, text: string): NotizBlock => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: { bold: true } }], children: [] });
  const einsetzen = (bs: NotizBlock[]): NotizBlock[] =>
    bs.flatMap((b): NotizBlock[] => {
      const m = alsMitschriftEinbettung(b);
      if (m) {
        const ziel = mitschriften.get(m.mitschriftId);
        if (!ziel) return [];
        const teil = m.ueberschriftId === "" ? ziel.inhalt : (abschnittAus(ziel.inhalt, m.ueberschriftId) ?? []);
        return [herkunft(b.id, uebersetzen(sprache, "link.mitschrift", { name: ziel.name })), ...abschnitteAlsUeberschriften(teil, ABSCHNITT_NAMEN[sprache])];
      }
      const d = alsDiagrammEinbettung(b);
      if (d) {
        const ziel = diagramme.get(d);
        if (!ziel) return [];
        const kopf = herkunft(b.id, ziel.titel || uebersetzen(sprache, "diagramm.unbenannt"));
        return [kopf, { id: `${b.id}-diagramm`, type: DIAGRAMM_BLOCK, props: { mermaid: ziel.mermaid }, children: [] }];
      }
      return [{ ...b, children: einsetzen(b.children) }];
    });
  return einsetzen(inhalt);
}

/** Eine Datei im ZIP, mit `quelle`, der ID der Zeile, aus der sie stammt, wo der Aufrufer sie braucht. */
export type MitQuelle = ZipEintrag & { quelle?: string };

/**
 * Ticket 193: die Bilder, die die Person aus dem Text der Notiz gelöscht hat (Ticket 192), als "<Notiz> Bild 1.png" usw.
 * in der Reihenfolge des Löschens. Ausserhalb des Papierkorbs liegt ein Bild als "Bild 1.png" neben seiner Notiz; hier
 * nennt der Name die Notiz, denn die liegt womöglich nicht im Papierkorb. Trägt die Namen in `belegt` ein.
 */
export async function entfernteBilder(
  tx: AppDb,
  ablage: Ablage,
  personId: string,
  notizId: string,
  unbenannt: string,
  belegt: Set<string>,
): Promise<MitQuelle[]> {
  const [n] = await tx.select({ titel: notiz.titel }).from(notiz).where(eq(notiz.id, notizId));
  if (!n) return [];
  const zeilen = await tx
    .select({ id: notizBild.id, art: notizBild.art })
    .from(notizBild)
    .where(and(eq(notizBild.notizId, notizId), isNotNull(notizBild.entferntAm)))
    .orderBy(asc(notizBild.entferntAm), asc(notizBild.id));
  const stamm = `${dateiname(n.titel) || unbenannt} Bild`;
  const bilder: MitQuelle[] = [];
  for (const b of zeilen) {
    const endung = `.${ENDUNG[b.art]}`;
    let nummer = 0;
    let name: string;
    do name = `${stamm} ${String(++nummer)}`;
    while (belegt.has(`${name}${endung}`.toLowerCase()));
    belegt.add(`${name}${endung}`.toLowerCase());
    bilder.push({ quelle: b.id, pfad: `${name}${endung}`, daten: await ablage.lesen(personId, b.id) });
  }
  return bilder;
}

const ENDUNG: Record<(typeof NOTIZ_BILD_ARTEN)[number], string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

/**
 * Ein Text als Dateiname. Fort fallen `\ / : * ? " < > |`, die Windows verbietet, `[ ] # ^ |`, die in Obsidian einen Link
 * teilen, und Steuerzeichen. Punkte und Leerzeichen am Ende fallen weg, Windows entfernt sie sonst selbst.
 */
export function dateiname(text: string): string {
  // eslint-disable-next-line no-control-regex -- Steuerzeichen sind genau das, was hier fort soll.
  return text.replace(/[\\/:*?"<>|[\]#^\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
}

/**
 * `name`, oder bei einem schon vergebenen Namen "name 2", "name 3" usw. vor der Endung. Ohne Rücksicht auf Gross- und
 * Kleinschreibung, denn Windows und macOS unterscheiden sie in Dateinamen nicht. Trägt den Namen in `vergeben` ein.
 */
export function eindeutig(name: string, vergeben: Set<string>, endung = ""): string {
  let kandidat = name;
  for (let n = 2; vergeben.has(`${kandidat}${endung}`.toLowerCase()); n++) kandidat = `${name} ${String(n)}`;
  vergeben.add(`${kandidat}${endung}`.toLowerCase());
  return kandidat;
}

/**
 * Eigene Notizen als Ordnerbaum für Obsidian (Ticket 98). Ab `wurzel`, einem Ordner der Person, oder bei null ab der
 * obersten Ebene, wo die Notizen unter "Nicht zugeordnet" liegen. Jeder Unterordner wird ein Ordner, jedes Thema darin
 * mit eigenen Notizen ebenso, mit seinem Namen. Jede Notiz liegt mit ihren Skizzen und Bildern darin, wie
 * `notizFuerObsidian` sie liefert. Pfade ohne führenden Schrägstrich. Ist `wurzel` kein Ordner der Person, gibt es null.
 * `ablegen` ersetzt `notizFuerObsidian` für jede Notiz, etwa für den Papierkorb im Datenexport (Ticket 193); `belegt`
 * sind die im selben Ordner vergebenen Namen wie bei `notizFuerObsidian`. Ticket 577: Ordner innerhalb eines Themas
 * gliedern nur die Seitenleiste, die Notizen eines Themas stehen hier ohne sie. Ein solcher Ordner als `wurzel` geht.
 */
export async function notizenAlsBaum(
  tx: AppDb,
  ablage: Ablage,
  personId: string,
  wurzel: string | null,
  unbenannt: string,
  ablegenAls: (notizId: string, belegt: Set<string>) => Promise<MitQuelle[]> = async (id, belegt) =>
    (await notizFuerObsidian(tx, ablage, personId, id, unbenannt, belegt))?.dateien ?? [],
): Promise<MitQuelle[] | null> {
  const alleOrdner = await tx
    .select({ id: ordner.id, name: ordner.name, oberordnerId: ordner.oberordnerId, themaId: ordner.themaId })
    .from(ordner)
    .orderBy(asc(ordner.reihenfolge), asc(ordner.angelegtAm), asc(ordner.id));
  if (wurzel !== null && !alleOrdner.some((o) => o.id === wurzel)) return null;
  const themen = await tx.select({ id: thema.id, name: thema.name, ordnerId: thema.ordnerId }).from(thema).orderBy(asc(thema.angelegtAm), asc(thema.id));
  const notizen = await tx
    .select({ id: notiz.id, ordnerId: notiz.ordnerId, themaId: notiz.themaId })
    .from(notiz)
    // Ticket 204: Die Mitschriften exportiert der Datenexport als eigene Dateien.
    .where(isNull(notiz.mitschriftId))
    .orderBy(asc(notiz.angelegtAm), asc(notiz.id));
  const eintraege: MitQuelle[] = [];

  async function ablegen(ids: string[], pfad: string) {
    const belegt = new Set<string>();
    for (const id of ids) {
      for (const d of await ablegenAls(id, belegt)) eintraege.push({ ...d, pfad: `${pfad}${d.pfad}` });
    }
    return belegt;
  }

  async function verzeichnis(ordnerId: string | null, pfad: string) {
    const belegt = await ablegen(
      notizen.filter((n) => n.ordnerId === ordnerId && (ordnerId !== null || n.themaId === null)).map((n) => n.id),
      pfad,
    );
    for (const th of themen.filter((x) => x.ordnerId === ordnerId)) {
      const ids = notizen.filter((n) => n.themaId === th.id).map((n) => n.id);
      if (ids.length === 0) continue;
      await ablegen(ids, `${pfad}${eindeutig(dateiname(th.name) || unbenannt, belegt)}/`);
    }
    for (const o of alleOrdner.filter((x) => x.oberordnerId === ordnerId && (ordnerId !== null || x.themaId === null))) {
      await verzeichnis(o.id, `${pfad}${eindeutig(dateiname(o.name) || unbenannt, belegt)}/`);
    }
  }

  await verzeichnis(wurzel, "");
  return eintraege;
}
