// Ticket 602: Diagramme, die Turny als SVG schreibt. Das SVG eines Modells ist fremder Inhalt, auch weil Uploads das
// Modell beeinflussen. Darum filtert der Code es nicht, er liest es und schreibt es aus einer festen Liste von Elementen
// und Attributen neu. Der Server tut das vor dem Speichern, der Browser noch einmal vor dem Zeichnen.

/** Beschreibt, was eine Zeichenkette ist: SVG oder, wie vor Ticket 602, Mermaid. Beide stehen im selben Feld `mermaid`. */
export function istSvgDiagramm(quelltext: string): boolean {
  return /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/.test(quelltext);
}

/** Längstes SVG in Zeichen, meiste Elemente und tiefste Schachtelung. Startwerte ohne Evidenz. */
const LAENGE_MAX = 80_000;
const ELEMENTE_MAX = 1_500;
const TIEFE_MAX = 30;
/** Grösste Seite der Zeichenfläche. */
const SEITE_MAX = 5_000;

const ZAHL = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?`;
const muster = (text: string) => new RegExp(`^${text}$`, "i");

type Pruefung = (wert: string) => boolean;
const passt =
  (regel: RegExp): Pruefung =>
  (wert) =>
    regel.test(wert);

const zahl = passt(muster(`${ZAHL}(?:px|%)?`));
const zahlen = passt(/^[-+0-9.,e\s]{1,20000}$/i);
const pfad = passt(/^[mlhvcsqtaz0-9e+\-.,\s]{1,20000}$/i);
const wort = passt(/^[a-z-]{1,40}$/i);
const farbe = passt(/^(?:#[0-9a-f]{3,8}|[a-z]{1,30}|(?:rgb|hsl)a?\([0-9.,%\s/]{1,60}\))$/i);
const umformung = passt(/^(?:\s*(?:translate|rotate|scale|matrix|skewX|skewY)\([-+0-9.,e\s]{1,200}\)[\s,]*){1,10}$/i);
const richtung = passt(muster(`auto|auto-start-reverse|${ZAHL}`));

/** Darstellung, an jedem gezeichneten Element erlaubt. */
const DARSTELLUNG: Record<string, Pruefung> = {
  fill: farbe,
  stroke: farbe,
  opacity: zahl,
  "fill-opacity": zahl,
  "stroke-opacity": zahl,
  "fill-rule": wort,
  "stroke-width": zahl,
  "stroke-dasharray": passt(/^(?:none|[-+0-9.,e\s]{1,200})$/i),
  "stroke-dashoffset": zahl,
  "stroke-linecap": wort,
  "stroke-linejoin": wort,
  "font-size": zahl,
  "font-weight": passt(/^(?:[a-z]{1,10}|\d{3})$/i),
  "font-style": wort,
  "text-anchor": wort,
  "dominant-baseline": wort,
  "letter-spacing": passt(muster(`normal|${ZAHL}(?:px|em)?`)),
  "text-decoration": wort,
  transform: umformung,
};

const felder = (namen: string, pruefung: Pruefung = zahl) => Object.fromEntries(namen.split(" ").map((n) => [n, pruefung]));

/** Jedes erlaubte Element mit seinen eigenen Attributen. Was hier fehlt, fällt samt Inhalt weg. */
const ELEMENTE: Record<string, Record<string, Pruefung>> = {
  svg: {},
  title: {},
  desc: {},
  g: DARSTELLUNG,
  defs: {},
  marker: { ...felder("markerWidth markerHeight refX refY"), orient: richtung, markerUnits: wort, viewBox: zahlen },
  clipPath: { transform: umformung },
  rect: { ...DARSTELLUNG, ...felder("x y width height rx ry") },
  circle: { ...DARSTELLUNG, ...felder("cx cy r") },
  ellipse: { ...DARSTELLUNG, ...felder("cx cy rx ry") },
  line: { ...DARSTELLUNG, ...felder("x1 y1 x2 y2") },
  polyline: { ...DARSTELLUNG, points: zahlen },
  polygon: { ...DARSTELLUNG, points: zahlen },
  path: { ...DARSTELLUNG, d: pfad },
  text: { ...DARSTELLUNG, ...felder("x y dx dy", zahlen) },
  tspan: { ...DARSTELLUNG, ...felder("x y dx dy", passt(/^[-+0-9.,\sem]{1,200}$/i)) },
};

/** Die Attribute, die auf eine eigene Id zeigen, und das Element, auf das sie zeigen dürfen. */
const VERWEISE: Record<string, "marker" | "clipPath"> = {
  "marker-start": "marker",
  "marker-mid": "marker",
  "marker-end": "marker",
  "clip-path": "clipPath",
};
const VERWEISENDE = new Set(["g", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text"]);

interface Element {
  name: string;
  attribute: Map<string, string>;
  kinder: (Element | string)[];
}

const ENTITAETEN: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

function entziffern(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (ganz, dezimal?: string, hex?: string, name?: string) => {
    if (name !== undefined) return ENTITAETEN[name.toLowerCase()] ?? ganz;
    const nr = dezimal !== undefined ? Number(dezimal) : parseInt(hex ?? "", 16);
    return nr >= 32 && nr <= 0x10ffff && !(nr >= 0xd800 && nr <= 0xdfff) ? String.fromCodePoint(nr) : "";
  });
}

/** Text für das neue SVG. Auch Backticks werden Zeichen, sonst endete der Codeblock um das SVG zu früh. */
function maskieren(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex -- Steuerzeichen sind in XML nicht erlaubt.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("`", "&#96;");
}

class Unlesbar extends Error {}

const TAG = /<(\/?)([a-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/iy;
const ATTRIBUT = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Liest das SVG streng: Jeder Tag ist wohlgeformt und geschlossen. DTD und CDATA gibt es nicht. */
function lesen(roh: string): Element {
  const quelle = roh.replace(/<\?xml[^>]*\?>/, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  if (quelle.length > LAENGE_MAX) throw new Unlesbar("Es ist zu lang");
  const wurzel: Element = { name: "", attribute: new Map(), kinder: [] };
  const offen = [wurzel];
  let anzahl = 0;
  let stelle = 0;
  while (stelle < quelle.length) {
    const hier = offen.at(-1) ?? wurzel;
    const naechste = quelle.indexOf("<", stelle);
    const bis = naechste < 0 ? quelle.length : naechste;
    if (bis > stelle) hier.kinder.push(entziffern(quelle.slice(stelle, bis)));
    if (naechste < 0) break;
    if (!/[a-z/!?]/i.test(quelle[naechste + 1] ?? "")) {
      // Ein "<" im Text, etwa in "pH < 7".
      hier.kinder.push("<");
      stelle = naechste + 1;
      continue;
    }
    TAG.lastIndex = naechste;
    const tag = TAG.exec(quelle);
    if (!tag) throw new Unlesbar(`Kein gültiges XML bei „${quelle.slice(naechste, naechste + 40)}“`);
    stelle = TAG.lastIndex;
    const name = tag[2] ?? "";
    if (tag[1] === "/") {
      if (offen.length < 2 || hier.name !== name) throw new Unlesbar(`</${name}> schliesst kein offenes Element`);
      offen.pop();
      continue;
    }
    if (++anzahl > ELEMENTE_MAX) throw new Unlesbar("Es hat zu viele Elemente");
    const attribute = new Map([...(tag[3] ?? "").matchAll(ATTRIBUT)].map((a) => [a[1] ?? "", entziffern(a[2] ?? a[3] ?? "").trim()] as const));
    const neu: Element = { name, attribute, kinder: [] };
    hier.kinder.push(neu);
    if (tag[4] !== "/") offen.push(neu);
    if (offen.length > TIEFE_MAX) throw new Unlesbar("Es ist zu tief geschachtelt");
  }
  if (offen.length > 1) throw new Unlesbar(`<${offen.at(-1)?.name ?? ""}> ist nicht geschlossen`);
  const [svg, ...weitere] = wurzel.kinder.filter((k) => typeof k !== "string" || k.trim() !== "");
  if (!svg || typeof svg === "string" || svg.name !== "svg" || weitere.length > 0) throw new Unlesbar("Es ist nicht genau ein <svg>");
  return svg;
}

/** Ein Attribut `style` als einzelne Attribute. Was nicht zur Darstellung gehört, fällt danach durch die Liste. */
function mitStil(attribute: Map<string, string>): Map<string, string> {
  const stil = attribute.get("style");
  if (stil === undefined) return attribute;
  const alle = new Map(attribute);
  for (const teil of stil.split(";")) {
    const [name, wert] = [teil.slice(0, teil.indexOf(":")).trim().toLowerCase(), teil.slice(teil.indexOf(":") + 1).trim()];
    if (name in DARSTELLUNG || name in VERWEISE) alle.set(name, wert);
  }
  return alle;
}

function flaeche(svg: Element): [number, number, number, number] {
  const werte = (svg.attribute.get("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const [x, y, breite, hoehe] = werte;
  if (werte.length !== 4 || x === undefined || y === undefined || breite === undefined || hoehe === undefined || !werte.every(Number.isFinite)) {
    throw new Unlesbar("viewBox fehlt oder hat nicht vier Zahlen");
  }
  if (breite <= 0 || hoehe <= 0 || breite > SEITE_MAX || hoehe > SEITE_MAX) throw new Unlesbar("Die viewBox ist leer oder zu gross");
  return [x, y, breite, hoehe];
}

/** Die Ids der Marker und Ausschnitte, auf die das SVG verweisen darf, mit ihrem neuen Namen. */
function idsSammeln(svg: Element, vorsilbe: string): Map<string, { art: string; id: string }> {
  const ids = new Map<string, { art: string; id: string }>();
  const suchen = (e: Element) => {
    const id = e.attribute.get("id");
    if ((e.name === "marker" || e.name === "clipPath") && id && !ids.has(id)) ids.set(id, { art: e.name, id: `${vorsilbe}${String(ids.size + 1)}` });
    for (const k of e.kinder) if (typeof k !== "string" && k.name in ELEMENTE) suchen(k);
  };
  suchen(svg);
  return ids;
}

export type SvgErgebnis = { ok: true; svg: string } | { ok: false; grund: string };

/**
 * Schreibt ein SVG neu, nur mit erlaubten Elementen und Attributen. `vorsilbe` steht vor jeder Id. Wer mehrere
 * Diagramme auf einer Seite zeigt, gibt jedem eine eigene. Ein geschriebenes SVG ergibt noch einmal dasselbe.
 * `grund` sagt dem Modell, was zu beheben ist, die Person sieht ihn nicht.
 */
export function svgBereinigen(roh: string, vorsilbe = "d"): SvgErgebnis {
  try {
    const svg = lesen(roh);
    const [x, y, breite, hoehe] = flaeche(svg);
    const ids = idsSammeln(svg, vorsilbe);
    let gezeichnet = 0;
    const kinder = (e: Element): string => e.kinder.map((k) => (typeof k === "string" ? textIn(e, k) : schreiben(k))).join("");
    // Ausserhalb von Texten ist Text nur Einzug.
    const textIn = (e: Element, text: string) => (["text", "tspan", "title", "desc"].includes(e.name) ? maskieren(text.replace(/\s+/g, " ")) : "");
    const schreiben = (e: Element): string => {
      const erlaubt = Object.hasOwn(ELEMENTE, e.name) && e.name !== "svg" ? ELEMENTE[e.name] : undefined;
      if (!erlaubt) return "";
      let attribute = "";
      const eigene = ids.get(e.attribute.get("id") ?? "");
      if (eigene?.art === e.name) attribute += ` id="${eigene.id}"`;
      for (const [name, wert] of mitStil(e.attribute)) {
        const verweis = Object.hasOwn(VERWEISE, name) ? VERWEISE[name] : undefined;
        if (verweis && VERWEISENDE.has(e.name)) {
          const ziel = ids.get(/^url\(\s*["']?#([^"')\s]+)["']?\s*\)$/.exec(wert)?.[1] ?? "");
          if (ziel?.art === verweis) attribute += ` ${name}="url(#${ziel.id})"`;
        } else if (Object.hasOwn(erlaubt, name) && erlaubt[name]?.(wert)) attribute += ` ${name}="${maskieren(wert)}"`;
      }
      const inhalt = kinder(e);
      if (!["g", "defs", "marker", "clipPath", "title", "desc"].includes(e.name)) gezeichnet++;
      return inhalt === "" ? `<${e.name}${attribute}/>` : `<${e.name}${attribute}>${inhalt}</${e.name}>`;
    };
    const inhalt = kinder(svg);
    if (gezeichnet < 3 || !inhalt.includes("<text")) throw new Unlesbar("Es zeigt keine Formen mit Text");
    // Die Schrift setzt der Code, das Modell nennt keine. Ohne Plus Jakarta Sans, etwa im PNG, gilt die nächste.
    return {
      ok: true,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[x, y, breite, hoehe].join(" ")}" width="${String(breite)}" height="${String(hoehe)}" font-family="Plus Jakarta Sans, Liberation Sans, Arial, sans-serif">${inhalt}</svg>`,
    };
  } catch (fehler) {
    if (fehler instanceof Unlesbar) return { ok: false, grund: fehler.message };
    throw fehler;
  }
}

const klartext = (xml: string) => entziffern(xml.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const inhaltVon = (svg: string, name: "title" | "desc") => klartext(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(svg)?.[1] ?? "");

/** Titel, Beschreibung und Beschriftungen eines SVG als Text, für die Suche und den Verlauf. */
export function svgTexte(svg: string): { titel: string; beschreibung: string; beschriftungen: string } {
  return {
    titel: inhaltVon(svg, "title"),
    beschreibung: inhaltVon(svg, "desc"),
    beschriftungen: [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((t) => klartext(t[1] ?? "")).filter((t) => t !== "").join(", "),
  };
}

/** Ein Codeblock mit SVG, fertig oder am Ende des Texts noch offen. */
export const SVG_BLOCK = /```svg[^\S\n]*\n([\s\S]*?)(```|$(?![\s\S]))/gi;

/** Ein Diagramm als Codeblock in Markdown, SVG oder Mermaid. */
export function diagrammMarkdown(quelltext: string): string {
  return `\`\`\`${istSvgDiagramm(quelltext) ? "svg" : "mermaid"}\n${quelltext}\n\`\`\``;
}

/** Turnys Text zum Speichern: jedes SVG neu geschrieben. Ein unlesbares und ein offenes, etwa nach einem Abbruch, fallen weg. */
export function svgBloeckeBereinigen(text: string): string {
  return text.replace(SVG_BLOCK, (_ganz, roh: string, ende: string) => {
    const ergebnis = ende === "" ? null : svgBereinigen(roh);
    return ergebnis?.ok ? diagrammMarkdown(ergebnis.svg) : "";
  });
}

/** Längste Beschreibung eines Diagramms für das Modell, in Zeichen. */
const KURZ_MAX = 600;

/**
 * Text ohne SVG: Statt jedem steht, was es zeigt. Für das Modell in einem Satz, so kostet ein altes Diagramm im nächsten
 * Durchgang wenig. Für die Suche mit `svgSuchtext`.
 */
export function svgBloeckeKuerzen(text: string, kurz: (svg: string) => string = svgKurz): string {
  return text.includes("```svg") ? text.replace(SVG_BLOCK, (_ganz, svg: string) => kurz(svg)) : text;
}

/** Alles Lesbare eines SVG, für die Suche. Mermaid bleibt, wie es ist. */
export function svgSuchtext(quelltext: string): string {
  return istSvgDiagramm(quelltext) ? Object.values(svgTexte(quelltext)).filter((t) => t !== "").join(" ") : quelltext;
}

/** Ein SVG in einem Satz: Titel, dann Beschreibung oder, wo sie fehlt, die Beschriftungen. */
function svgKurz(svg: string): string {
  const { titel, beschreibung, beschriftungen } = svgTexte(svg);
  const inhalt = [titel, beschreibung || beschriftungen].filter((t) => t !== "").join(": ").slice(0, KURZ_MAX);
  return `(Gezeigtes Diagramm${inhalt === "" ? "" : ` „${inhalt}“`})`;
}
