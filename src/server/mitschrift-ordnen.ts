import { randomUUID } from "node:crypto";
import { z } from "zod";
import { anweisung, type Anweisungen } from "./anweisungen";
import { amEndeVon, ausMarkdown, eintraege, istLeer, mitPlatzhaltern, ohneStile, platzhalterErsetzen, platzhalterFreistellen, type Eintrag, type Schreiber } from "./mitschrift-inhalt";
import { TABELLE_VERKLEBT, tabelleVerklebt } from "./notiz-aus-antwort";
import { alleBloecke, inlineAusschnitt, inlineText, nurGanz, satzbereiche, zellenVon } from "../shared/mitschrift-auswahl";
import { abschnittVon } from "../shared/mitschrift-inhalt";
import { mitschriftAbschnittSchema, type Auswahlstelle, type MitschriftAbschnitt, type NotizBlock } from "../shared/schemas";

// "Neu ordnen", Ticket 201 (03-lernablauf.md, "Mitschrift", "Neu ordnen"). "Neu gruppieren" verschiebt ganze Einträge,
// das Modell liefert nur ihre Reihenfolge. "Neu schreiben" gibt dem Modell den gewählten Text in Stücken mit Marken und
// setzt seine Antwort an ihre Stelle. Beides ändert nur, was gewählt ist.

const ABSCHNITTE = mitschriftAbschnittSchema.options;

const LESER = `Wozu: Die Person liest die Mitschrift Wochen später ohne Gespräch, zum Nachlesen und vor der Prüfung.`;
const ABSCHNITTE_ERKLAERT = `Die Mitschrift hat drei Abschnitte:
- "faehigkeiten": was die Person tun kann, etwa ein Vorgehen oder eine Abwägung.
- "konzepte": ein Block pro Konzept, mit den Fakten, die es tragen.
- "fakten": einzelne Fakten, die zu keinem Konzept gehören.`;

/** Der Wunsch der Person im Auftrag. Er steht beim Material, nicht bei den Regeln. */
const wunsch = (text: string | undefined) => (text ? `\n\nWunsch der Person:\n${text}` : "");

/**
 * Regeln für "Neu gruppieren", Ticket 137 und 201. Das Modell liefert nur eine Reihenfolge der Marken, den Text der
 * Blöcke fasst es nicht an.
 */
export const REGELN_NEU_GRUPPIEREN = `Auftrag: die Blöcke einer Mitschrift neu ordnen.
${LESER} Sie findet sich schneller zurecht, wenn zusammengehörige Blöcke nebeneinander stehen und eine Grundlage vor dem steht, was auf ihr aufbaut.

${ABSCHNITTE_ERKLAERT}

Unter "Mitschrift bisher:" steht jeder Block hinter seiner Marke wie [B2], nach Abschnitten. Unter "Gewählt:" stehen die Marken, die du verschiebst, auch in einen anderen Abschnitt. Alle übrigen bleiben an ihrer Stelle und sind dein Bezug:
- Blöcke zum selben Thema stehen nebeneinander.
- Eine Grundlage steht vor dem Block, der auf ihr aufbaut.
- Fakten zum selben Thema folgen ihrer Fundstelle, die frühere Seite zuerst.
Steht unter "Wunsch der Person:" eine andere Ordnung, gilt für die gewählten Blöcke diese.
Der Code verschiebt nur ganze Blöcke, ihr Text bleibt Zeichen für Zeichen gleich.

Fertig bist du, wenn jede Marke der Mitschrift genau einmal in der Liste des Abschnitts steht, in den ihr Block gehört.`;

/** Die Form der Antwort als Beispiel, für Modelle ohne Schema (Ticket 530). */
export const NEU_GRUPPIEREN_FORM = `{"faehigkeiten":["B1"],"konzepte":["B3","B2"],"fakten":["B5","B4"]}`;

/** Was das Modell auf "Neu gruppieren" liefert: pro Abschnitt die Marken in der neuen Reihenfolge. */
export const gruppierSchema = z.object({
  faehigkeiten: z.array(z.string().trim()).max(500).default([]),
  konzepte: z.array(z.string().trim()).max(500).default([]),
  fakten: z.array(z.string().trim()).max(500).default([]),
});

export const gruppierAuftrag = (mitschrift: string, marken: string[], text: string | undefined) =>
  `${mitschrift}\n\nGewählt: ${marken.map((m) => `[${m}]`).join(", ")}${wunsch(text)}`;

/**
 * Regeln für "Neu schreiben", Ticket 201. Die gewählten Stücke stehen zwischen Marken im Text der ganzen Mitschrift, so
 * sieht das Modell, was darum herum bleibt.
 */
export const regelnNeuSchreiben = (anweisungen: Anweisungen) => `Auftrag: gewählte Stücke einer Mitschrift neu schreiben.
${LESER} Dafür fasst du zusammen, was zusammengehört, teilst, was zu lang ist, und formulierst klarer.

${ABSCHNITTE_ERKLAERT}

Unter "Mitschrift bisher:" steht die ganze Mitschrift. Ein gewähltes Stück steht zwischen seinen Marken, etwa [A1] und [/A1]. Es ist ein Satz, eine Zelle, ein Listenpunkt oder mehrere Blöcke. Der Rest ist Zusammenhang und bleibt, wie er ist.

Antworte für jedes gewählte Stück mit einem Element: "stelle" ist seine Marke, "inhalt" der neue Text, der genau an seine Stelle tritt.
- Passt der Text in den Satzbau, die Tabelle oder die Liste darum herum, bleibt er in dieser Form: für einen Satz Sätze, für eine Zelle eine Zeile, für einen Listenpunkt Listenpunkte.
- Ist ein Stück in ein anderes eingeflossen oder verschoben, bleibt sein "inhalt" leer.
- Gehört Text in einen anderen Abschnitt, schreib dafür ein Element mit "abschnitt" statt "stelle". Es kommt als neuer Block ans Ende des Abschnitts und beginnt mit einer Zeile "### " und dem Namen seines Themas.

${anweisung(anweisungen, "mitschrift")}

Der neue Text:
- sagt, was in den gewählten Stücken steht, in deren Sprache.
- nennt hinter jeder Aussage ihre Fundstelle in Klammern, so wie sie im Stück steht, etwa (skript.pdf S. 3). Eine Aussage ohne Fundstelle bleibt ohne Klammer.
- behält jeden Platzhalter wie [Bild 1] aus den Stücken unverändert auf einer eigenen Zeile, bei dem Text, zu dem er gehört. Ein Platzhalter steht für ein Bild, eine Skizze, ein Diagramm oder eine Einbettung.
- behält jeden Codeblock wie \`\`\`math, \`\`\`smiles, \`\`\`abc oder \`\`\`circuitikz wörtlich, bei der Aussage, die er zeigt.
Steht unter "Wunsch der Person:" etwas, richten sich Form, Länge und Aufteilung danach.

Fertig bist du, wenn jede Marke ein Element hat und jede Aussage der gewählten Stücke mit ihrer Fundstelle genau einmal im neuen Text steht.`;

export const NEU_SCHREIBEN_FORM = `{"bloecke":[{"stelle":"A1","inhalt":"..."},{"stelle":"A2","inhalt":""},{"abschnitt":"konzepte","inhalt":"### ..."}]}`;

const ohneKlammern = (marke: string) => marke.replace(/^\[|\]$/g, "");

/** Die Marke eines Elements der Antwort, "" bei einem neuen Block. */
const stelleVon = (b: { stelle?: string | undefined }) => ohneKlammern(b.stelle ?? "");

/** Die IDs der gewählten Blöcke, auch wo nur ein Teil gewählt ist. */
function gewaehlteIds(auswahl: Auswahlstelle[]): Set<string> {
  return new Set(auswahl.map((s) => s.blockId));
}

/** Pro Eintrag, ob er zur Auswahl gehört: Schon ein gewählter Satz darin nimmt den ganzen Eintrag. */
export function eintraegeGewaehlt(liste: Eintrag[], auswahl: Auswahlstelle[] | undefined): Eintrag[] {
  if (!auswahl) return liste;
  const ids = gewaehlteIds(auswahl);
  return liste.filter((e) => alleBloecke(e.bloecke).some((b) => ids.has(b.id)));
}

const idVon = (e: Eintrag) => e.bloecke[0]?.id ?? "";

/**
 * Setzt die Reihenfolge des Modells um. `reihenfolge` nennt pro Abschnitt die IDs der ersten Blöcke. Ein nicht gewählter
 * Eintrag behält Abschnitt und Reihenfolge. Ein gewählter kommt hinter den nicht gewählten, der in der Liste des Modells
 * zuletzt vor ihm steht, sonst an den Anfang des Abschnitts. Lässt das Modell einen gewählten aus, bleibt er bei seinem
 * bisherigen Vorgänger. `verschoben`: wie viele gewählte danach an anderer Stelle stehen.
 */
export function gruppiert(
  inhalt: NotizBlock[],
  anfaenge: ReadonlySet<string>,
  gewaehlt: ReadonlySet<string>,
  reihenfolge: Record<MitschriftAbschnitt, string[]>,
): { inhalt: NotizBlock[]; anfaenge: string[]; verschoben: number; erster: string | null } {
  const beginn = inhalt.findIndex((b) => abschnittVon(b) !== null);
  const vorne = inhalt.slice(0, Math.max(beginn, 0));
  const liste = eintraege(inhalt.slice(vorne.length), anfaenge);
  const nachId = new Map(liste.map((e) => [idVon(e), e]));
  const alt = (a: MitschriftAbschnitt) => liste.filter((e) => e.abschnitt === a);
  const fest = (e: Eintrag) => !gewaehlt.has(idVon(e));

  const gesetzt = new Set<Eintrag>();
  // Pro Abschnitt und festem Vorgänger, was dahinter kommt. null: am Anfang des Abschnitts.
  const dahinter = new Map<MitschriftAbschnitt, Map<Eintrag | null, Eintrag[]>>(ABSCHNITTE.map((a) => [a, new Map()]));
  const verteilen = (a: MitschriftAbschnitt, namen: Eintrag[]) => {
    let anker: Eintrag | null = null;
    for (const e of namen) {
      if (fest(e)) {
        if (e.abschnitt === a) anker = e;
      } else if (!gesetzt.has(e)) {
        gesetzt.add(e);
        const plaetze = dahinter.get(a);
        plaetze?.set(anker, [...(plaetze.get(anker) ?? []), e]);
      }
    }
  };
  for (const a of ABSCHNITTE) verteilen(a, reihenfolge[a].flatMap((id) => nachId.get(id) ?? []));
  for (const a of ABSCHNITTE) verteilen(a, alt(a));

  const neu = (a: MitschriftAbschnitt) => [null, ...alt(a).filter(fest)].flatMap((e) => [...(e ? [e] : []), ...(dahinter.get(a)?.get(e) ?? [])]);
  const verschoben = ABSCHNITTE.flatMap((a) => neu(a).filter((e, i) => !fest(e) && alt(a)[i] !== e));
  const inEintraegen = new Set(liste.flatMap((e) => e.bloecke.map((b) => b.id)));
  const ergebnis = [...vorne];
  // Leere Zeilen kommen ans Ende ihres Abschnitts.
  for (const b of inhalt.slice(vorne.length)) {
    const abschnitt = abschnittVon(b);
    if (abschnitt !== null) ergebnis.push(b, ...neu(abschnitt).flatMap((e) => e.bloecke));
    else if (!inEintraegen.has(b.id)) ergebnis.push(b);
  }
  return { inhalt: ergebnis, anfaenge: [...anfaenge, ...liste.map(idVon)], verschoben: verschoben.length, erster: verschoben[0] ? idVon(verschoben[0]) : null };
}

/** Ein gewähltes Stück: ganze Blöcke nebeneinander, Sätze nebeneinander in einem Absatz oder eine Zelle. */
type Stueck = { marke: string } & (
  | { art: "bloecke"; bloecke: NotizBlock[] }
  | { art: "saetze"; blockId: string; von: number; bis: number }
  | { art: "zelle"; blockId: string; nr: number }
);
type OhneMarke<T> = T extends unknown ? Omit<T, "marke"> : never;

/**
 * Zerlegt die Auswahl in Stücke, der Reihe nach. Ein Stück aus ganzen Blöcken endet am Ende seines Eintrags, damit das
 * Modell jeden Eintrag für sich sieht. Leere Zeilen zwischen gewählten Blöcken gehören dazu.
 */
export function stuecke(inhalt: NotizBlock[], anfaenge: ReadonlySet<string>, auswahl: Auswahlstelle[] | undefined): Stueck[] {
  const stellen = new Map((auswahl ?? []).map((s) => [s.blockId, s]));
  const beginnt = new Set(eintraege(inhalt, anfaenge).map(idVon));
  const ergebnis: Stueck[] = [];
  const hinzu = (s: OhneMarke<Stueck>) => ergebnis.push({ ...s, marke: `A${String(ergebnis.length + 1)}` });
  const teileVon = (b: NotizBlock): number[] => {
    const s = stellen.get(b.id);
    const anzahl = b.type === "table" ? zellenVon(b.content).length : satzbereiche(inlineText(b.content)).length;
    if (!s) return [];
    if (!s.teile) return Array.from({ length: anzahl }, (_, i) => i);
    return [...new Set(s.teile)].filter((i) => i < anzahl).sort((x, y) => x - y);
  };
  const ganz = (b: NotizBlock): boolean => {
    if (!auswahl) return true;
    if (nurGanz(b.type)) return stellen.has(b.id);
    const anzahl = b.type === "table" ? zellenVon(b.content).length : satzbereiche(inlineText(b.content)).length;
    return anzahl > 0 && teileVon(b).length === anzahl && b.children.every(ganz);
  };
  const gehen = (liste: NotizBlock[]) => {
    let lauf: NotizBlock[] = [];
    let leer: NotizBlock[] = [];
    const fertig = () => {
      if (lauf.length > 0) hinzu({ art: "bloecke", bloecke: lauf });
      lauf = [];
      leer = [];
    };
    for (const b of liste) {
      if (abschnittVon(b) !== null || beginnt.has(b.id)) fertig();
      if (abschnittVon(b) !== null) continue;
      if (istLeer(b)) {
        leer.push(b);
        continue;
      }
      if (ganz(b)) {
        lauf = lauf.length > 0 ? [...lauf, ...leer, b] : [b];
        leer = [];
        continue;
      }
      fertig();
      const teile = teileVon(b);
      if (b.type === "table") for (const nr of teile) hinzu({ art: "zelle", blockId: b.id, nr });
      else {
        const saetze = satzbereiche(inlineText(b.content));
        for (const [i, nr] of teile.entries()) {
          const satz = saetze[nr];
          if (!satz) continue;
          const letztes = ergebnis.at(-1);
          if (i > 0 && teile[i - 1] === nr - 1 && letztes?.art === "saetze") letztes.bis = satz.bis;
          else hinzu({ art: "saetze", blockId: b.id, ...satz });
        }
      }
      gehen(b.children);
    }
    fertig();
  };
  gehen(inhalt);
  return ergebnis;
}

const text = (t: string) => ({ type: "text", text: t, styles: {} });
const absatz = (content: unknown[]): NotizBlock => ({ id: randomUUID(), type: "paragraph", props: {}, content, children: [] });

/** Ändert den Inhalt einer Zelle, gezählt wie in `zellenVon`. */
function zellenAendern(tabelle: NotizBlock, aendern: (inhalt: unknown[], nr: number) => unknown[]): NotizBlock {
  const t = tabelle.content as { rows: { cells: unknown[] }[] };
  let nr = 0;
  const rows = t.rows.map((r) => ({
    ...r,
    cells: r.cells.map((c) => {
      const zelle = Array.isArray(c) ? c : ((c as { content?: unknown }).content ?? []);
      const neu = aendern(Array.isArray(zelle) ? zelle : [], nr++);
      return Array.isArray(c) ? neu : { ...(c as object), content: neu };
    }),
  }));
  return { ...tabelle, content: { ...t, rows } };
}

// Marken im Text, bis das Markdown steht: Zeichen aus dem privaten Bereich, damit der Schreiber keine Klammer maskiert.
const AUF = "\uE000";
const ZU = "\uE001";

/** Die ganze Mitschrift für das Modell, nach Abschnitten, die gewählten Stücke zwischen ihren Marken. */
export function stueckText(inhalt: NotizBlock[], liste: Stueck[], schreiben: Schreiber): string {
  const auf = (s: Stueck) => `${AUF}${s.marke}${ZU}`;
  const zu = (s: Stueck) => `${AUF}/${s.marke}${ZU}`;
  const teileIn = (id: string) => liste.filter((s) => s.art !== "bloecke").filter((s) => s.blockId === id);
  const beginnt = new Map(liste.flatMap((s) => (s.art === "bloecke" && s.bloecke[0] ? [[s.bloecke[0].id, s] as const] : [])));
  const endet = new Map(liste.flatMap((s) => (s.art === "bloecke" && s.bloecke.at(-1) ? [[s.bloecke.at(-1)?.id, s] as const] : [])));
  const markieren = (bloecke: NotizBlock[]): NotizBlock[] =>
    bloecke.flatMap((b) => {
      let neu: NotizBlock = { ...b, children: markieren(b.children) };
      for (const s of teileIn(b.id).toReversed()) {
        if (s.art === "zelle") neu = zellenAendern(neu, (z, nr) => (nr === s.nr ? [text(auf(s)), ...z, text(zu(s))] : z));
        else {
          const c = neu.content;
          neu.content = [...inlineAusschnitt(c, 0, s.von), text(auf(s)), ...inlineAusschnitt(c, s.von, s.bis), text(zu(s)), ...inlineAusschnitt(c, s.bis, Infinity)];
        }
      }
      const a = beginnt.get(b.id);
      const e = endet.get(b.id);
      if (!a && !e) return [neu];
      // Bei einem Block mit Text und ohne Eingerücktes steht die Marke im Text, so bleiben Listen zusammen.
      if (a && a === e && a.bloecke.length === 1 && Array.isArray(neu.content) && neu.children.length === 0)
        return [{ ...neu, content: [text(auf(a)), ...(neu.content as unknown[]), text(zu(a))] }];
      return [...(a ? [absatz([text(auf(a))])] : []), neu, ...(e ? [absatz([text(zu(e))])] : [])];
    });
  const ganze = markieren(mitPlatzhaltern(inhalt).bloecke);
  const teile = ABSCHNITTE.map((a) => {
    let abschnitt: MitschriftAbschnitt = "faehigkeiten";
    const drin = ganze.filter((b) => {
      const x = abschnittVon(b);
      if (x !== null) abschnitt = x;
      return x === null && abschnitt === a;
    });
    const markdown = schreiben(drin).trim();
    return `Abschnitt "${a}":\n${markdown === "" ? "(leer)" : markdown}`;
  });
  return `Mitschrift bisher:\n${teile.join("\n\n")}`.replaceAll(AUF, "[").replaceAll(ZU, "]");
}

export const schreibAuftrag = (mitschrift: string, text: string | undefined) => `${mitschrift}${wunsch(text)}`;

/**
 * Die Fundstellen in einem Text als "Datei S. 3" oder "Datei 12:30", jede Seite einzeln. In einer Klammer gilt der Name der Datei
 * auch für die Seiten danach: "(a.pdf S. 3, 5)" nennt zwei.
 */
export function fundstellen(markdown: string): Set<string> {
  const ergebnis = new Set<string>();
  // Der Schreiber maskiert Zeichen wie "_" im Namen einer Datei.
  const glatt = markdown.replace(/\\([^\w\s])/g, "$1").replace(/\s+/g, " ");
  for (const [klammer] of glatt.matchAll(/\((?:[^()]|\([^()]*\))*\)|\[[^[\]]*\]/g)) {
    let name = "";
    let seiten = false;
    for (const teil of klammer.slice(1, -1).split(/[,;]| und | and /)) {
      const seite = /^(.*?)\bS\. ?(\d+)(?: ?[-–] ?(\d+))?/.exec(teil.trim());
      const zeit = /^(.*?)\b(\d{1,2}:\d{2}(?::\d{2})?)/.exec(teil.trim());
      const nur = seiten ? /^()(\d+)(?: ?[-–] ?(\d+))?$/.exec(teil.trim()) : null;
      const s = seite ?? nur;
      if (s) {
        name = s[1]?.trim() || name;
        const von = Number(s[2]);
        const bis = Math.min(s[3] === undefined ? von : Number(s[3]), von + 200);
        for (let n = von; n <= bis; n++) ergebnis.add(`${name} S. ${String(n)}`);
        seiten = true;
      } else if (zeit) {
        name = zeit[1]?.trim() || name;
        ergebnis.add(`${name} ${zeit[2] ?? ""}`);
      }
    }
  }
  return ergebnis;
}

/** Der gewählte Text allein, um seine Fundstellen zu lesen. */
export function gewaehlterText(inhalt: NotizBlock[], liste: Stueck[], schreiben: Schreiber): string {
  const nachId = new Map(alleBloecke(inhalt).map((b) => [b.id, b]));
  return liste
    .map((s) => {
      if (s.art === "bloecke") return schreiben(s.bloecke);
      const content = nachId.get(s.blockId)?.content;
      return s.art === "zelle" ? inlineText(zellenVon(content)[s.nr]) : inlineText(content).slice(s.von, s.bis);
    })
    .join("\n\n");
}

/**
 * Was das Modell auf "Neu schreiben" liefert. Fehlt ein Stück oder eine Fundstelle des gewählten Textes, ist die Antwort
 * ungültig: Das Gateway fordert sie einmal neu an und scheitert dann, die Mitschrift bleibt unverändert.
 */
export function schreibSchema(liste: Stueck[], noetig: ReadonlySet<string>) {
  return z
    .object({
      bloecke: z
        .array(
          z.object({
            stelle: z.string().trim().optional(),
            abschnitt: mitschriftAbschnittSchema.optional(),
            inhalt: z.string().trim().max(50_000).refine((t) => !tabelleVerklebt(t), { error: TABELLE_VERKLEBT }),
          }),
        )
        .max(1000),
    })
    .superRefine(({ bloecke }, ctx) => {
      const melden = (message: string) => {
        ctx.addIssue({ code: "custom", path: ["bloecke"], message });
      };
      const fehlend = liste.filter((s) => !bloecke.some((b) => stelleVon(b) === s.marke)).map((s) => s.marke);
      if (fehlend.length > 0) melden(`Zu diesen Marken fehlt ein Element: ${fehlend.join(", ")}`);
      const da = fundstellen(bloecke.map((b) => b.inhalt).join("\n\n"));
      const weg = [...noetig].filter((f) => !da.has(f));
      if (weg.length > 0) melden(`Diese Fundstellen fehlen im neuen Text: ${weg.join("; ")}`);
      if (bloecke.every((b) => b.inhalt === "")) melden("Der neue Text ist leer");
    });
}
export type SchreibAntwort = z.infer<ReturnType<typeof schreibSchema>>;

const inline = (b: NotizBlock): unknown[] => (Array.isArray(b.content) ? (b.content as unknown[]) : []);
/** Ein einziger Absatz ohne Eingerücktes: Er passt in den Satz, die Zelle oder den Block, für den er steht. */
const einAbsatz = (bloecke: NotizBlock[]): NotizBlock | null => {
  const [b] = bloecke;
  return bloecke.length === 1 && b?.type === "paragraph" && b.children.length === 0 ? b : null;
};

/** Setzt die Antwort des Modells an die Stelle der Stücke. Alles andere bleibt dasselbe Objekt. */
export function neuGeschrieben(
  inhalt: NotizBlock[],
  anfaenge: ReadonlySet<string>,
  liste: Stueck[],
  antwort: SchreibAntwort,
): { inhalt: NotizBlock[]; anfaenge: string[]; erster: string | null } {
  const alle = mitPlatzhaltern(inhalt).platzhalter;
  const inStueck = new Map(liste.map((s) => [s.marke, new Set(s.art === "bloecke" ? alleBloecke(s.bloecke).map((b) => b.id) : [])]));
  const gewaehlt = new Map([...alle].filter(([, b]) => [...inStueck.values()].some((ids) => ids.has(b.id))));
  const fest = new Set([...gewaehlt.values()].map((b) => b.id));
  const benutzt = new Set<string>();
  const schlicht = (b: NotizBlock): NotizBlock => ({ ...b, content: ohneStile(b.content), children: b.children.map(schlicht) });
  const lesen = (markdown: string) => platzhalterErsetzen(ausMarkdown(platzhalterFreistellen(markdown)).map(schlicht), gewaehlt, benutzt);

  const neu = new Map(liste.map((s) => [s.marke, antwort.bloecke.filter((b) => stelleVon(b) === s.marke).flatMap((b) => lesen(b.inhalt))]));
  const dazu = antwort.bloecke.flatMap((b) => (!neu.has(stelleVon(b)) ? [{ abschnitt: b.abschnitt ?? ("fakten" as const), bloecke: lesen(b.inhalt) }] : []));
  // Ein Bild, das Turny ausliess, bleibt bei seinem Stück: Neu schreiben löscht kein Bild (ADR 0009).
  for (const [name, b] of gewaehlt) if (!benutzt.has(name)) for (const [marke, ids] of inStueck) if (ids.has(b.id)) neu.get(marke)?.push(b);

  const neueAnfaenge = new Set(anfaenge);
  let erster: string | null = null;
  const merken = (id: string | undefined) => {
    erster ??= id ?? null;
  };

  const ganzeBloecke = (s: Extract<Stueck, { art: "bloecke" }>): NotizBlock[] => {
    let ergebnis = neu.get(s.marke) ?? [];
    const [alt] = s.bloecke;
    if (!alt) return ergebnis;
    const allein = s.bloecke.length === 1 ? einAbsatz(ergebnis) : null;
    // Für einen einzelnen Listenpunkt oder eine Überschrift schreibt das Modell oft nur den Text.
    if (allein && Array.isArray(alt.content)) {
      const { level, checked } = alt.props;
      ergebnis = [{ ...allein, type: alt.type, props: { ...(level === undefined ? {} : { level }), ...(checked === undefined ? {} : { checked }) } }];
    }
    const [kopf, ...rest] = ergebnis;
    if (!kopf) return [];
    // Die ID des ersten Blocks bleibt: So führen Links und "In der Mitschrift" weiter hierher.
    const mitId = fest.has(alt.id) || fest.has(kopf.id) ? kopf : { ...kopf, id: alt.id };
    if (anfaenge.has(alt.id)) neueAnfaenge.add(mitId.id);
    merken(mitId.id);
    return [mitId, ...rest];
  };

  const saetze = (b: NotizBlock, teile: Extract<Stueck, { art: "saetze" }>[]): NotizBlock[] => {
    const ergebnis: NotizBlock[] = [];
    let lauf: unknown[] = [];
    let stelle = 0;
    const ganzer = inlineText(b.content);
    const absetzen = () => {
      const t = inlineText(lauf);
      const c = inlineAusschnitt(lauf, t.length - t.trimStart().length, t.trimEnd().length);
      if (c.length > 0) ergebnis.push({ ...absatz(c), props: b.props });
      lauf = [];
    };
    for (const s of teile) {
      lauf.push(...inlineAusschnitt(b.content, stelle, s.von));
      stelle = s.bis;
      const n = neu.get(s.marke) ?? [];
      const allein = einAbsatz(n);
      if (allein) lauf.push(...inline(allein));
      else if (n.length === 0) stelle += /^\s*/.exec(ganzer.slice(stelle))?.[0].length ?? 0;
      else {
        absetzen();
        ergebnis.push(...n);
      }
    }
    if (stelle < ganzer.length || ergebnis.length === 0) lauf.push(...inlineAusschnitt(b.content, stelle, ganzer.length));
    if (ergebnis.length === 0) {
      merken(b.id);
      // Kein Text mehr und nichts Eingerücktes: Der Absatz fällt weg.
      return inlineText(lauf).trim() === "" && b.children.length === 0 ? [] : [{ ...b, content: lauf, children: einsetzen(b.children) }];
    }
    absetzen();
    merken(b.id);
    const [kopf, ...rest] = ergebnis;
    if (!kopf) return [];
    const mitId = { ...kopf, id: b.id };
    return [...[mitId, ...rest], ...einsetzen(b.children)];
  };

  const einsetzen = (bloecke: NotizBlock[]): NotizBlock[] =>
    bloecke.flatMap((b): NotizBlock[] => {
      const ganz = liste.find((s) => s.art === "bloecke" && s.bloecke.some((x) => x.id === b.id));
      if (ganz?.art === "bloecke") return ganz.bloecke[0]?.id === b.id ? ganzeBloecke(ganz) : [];
      const imBlock = liste.filter((s) => s.art !== "bloecke").filter((s) => s.blockId === b.id);
      if (imBlock.length === 0) {
        if (b.children.length === 0) return [b];
        const children = einsetzen(b.children);
        return [children.every((c, i) => c === b.children[i]) && children.length === b.children.length ? b : { ...b, children }];
      }
      const zellen = new Map(imBlock.flatMap((s) => (s.art === "zelle" ? [[s.nr, neu.get(s.marke) ?? []] as const] : [])));
      if (zellen.size > 0) {
        merken(b.id);
        const flach = (n: NotizBlock[]) => alleBloecke(n).map(inline).filter((c) => c.length > 0).flatMap((c, i) => (i === 0 ? c : [text(" "), ...c]));
        return [zellenAendern(b, (z, nr) => (zellen.has(nr) ? flach(zellen.get(nr) ?? []) : z))];
      }
      return saetze(b, imBlock.filter((s) => s.art === "saetze"));
    });

  let ergebnis = einsetzen(inhalt);
  for (const d of dazu) {
    const [kopf] = d.bloecke;
    if (!kopf) continue;
    ergebnis = amEndeVon(ergebnis, d.abschnitt, d.bloecke);
    neueAnfaenge.add(kopf.id);
    merken(kopf.id);
  }
  return { inhalt: ergebnis, anfaenge: [...neueAnfaenge], erster };
}
