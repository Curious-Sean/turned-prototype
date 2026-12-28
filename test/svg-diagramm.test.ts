import { describe, expect, test } from "vitest";
import { antwortZerlegen } from "../src/shared/antwort";
import { svgBereinigen, svgBloeckeBereinigen, svgBloeckeKuerzen, svgTexte } from "../src/shared/svg-diagramm";

const KERN = `<rect x="10" y="10" width="100" height="40" rx="6" fill="#ffffff" stroke="#1f1d18"/><rect x="200" y="10" width="100" height="40"/><text x="60" y="34" text-anchor="middle">Teig &amp; Gare</text>`;
const svg = (inhalt: string, kopf = `viewBox="0 0 720 300"`) => `<svg xmlns="http://www.w3.org/2000/svg" ${kopf}>${inhalt}</svg>`;
const sauber = (roh: string, vorsilbe?: string) => {
  const e = svgBereinigen(roh, vorsilbe);
  if (!e.ok) throw new Error(e.grund);
  return e.svg;
};

describe("SVG von Turny ist fremder Inhalt (Ticket 602)", () => {
  // Jedes Beispiel steckt in einem sonst gültigen Diagramm. Was gefährlich ist, fehlt danach, der Rest bleibt.
  test.each<[string, string]>([
    ["Skript", `<script>alert(1)</script>`],
    ["Skript in Gross- und Kleinschreibung", `<ScRiPt>alert(1)</ScRiPt>`],
    ["Skript im Namensraum", `<svg:script>alert(1)</svg:script>`],
    ["foreignObject mit HTML", `<foreignObject width="10" height="10"><div onclick="alert(1)">x</div></foreignObject>`],
    ["Stil-Block", `<style>@import url(https://boese.example/x.css); * { fill: url(https://boese.example/) }</style>`],
    ["Ereignis", `<rect x="1" y="1" width="5" height="5" onload="alert(1)" onclick='alert(1)'/>`],
    ["Animation, die ein Ziel setzt", `<animate attributeName="href" values="javascript:alert(1)"/><set attributeName="onmouseover" to="alert(1)"/>`],
    ["fremdes Bild", `<image href="https://boese.example/pixel.png" width="1" height="1"/>`],
    ["eingebettetes Bild", `<image href="data:image/svg+xml;base64,PHN2Zy8+" width="1" height="1"/>`],
    ["Link", `<a href="javascript:alert(1)"><text x="1" y="1">alert(1)</text></a>`],
    ["use nach aussen", `<use href="https://boese.example/x.svg#a"/><use xlink:href="#a"/>`],
    ["fremde Adresse in url()", `<rect x="1" y="1" width="5" height="5" fill="url(https://boese.example/a#b)" clip-path="url(//boese.example/#c)"/>`],
    ["fremde Adresse im Stil", `<rect x="1" y="1" width="5" height="5" style="fill:url('https://boese.example/a'); background:url(//boese.example)"/>`],
    ["maskierte Adresse", `<rect x="1" y="1" width="5" height="5" fill="&#117;rl(&#104;ttps://boese.example/)"/>`],
    ["Filter und Maske", `<filter id="f"><feImage href="https://boese.example/"/></filter><rect x="1" y="1" width="5" height="5" filter="url(#f)"/>`],
    ["inneres svg", `<svg onload="alert(1)"><script>alert(1)</script></svg>`],
  ])("%s fällt weg", (_name, boese) => {
    const ergebnis = sauber(svg(`${KERN}${boese}`));
    expect(ergebnis).not.toMatch(/boese|alert|script|javascript|foreignObject|<style|style=|\son\w+=|href|<image|<use|<a[\s>]|data:|filter|animate|<set/i);
    expect(ergebnis).toContain("Teig &amp; Gare");
  });

  test.each<[string, string]>([
    ["DTD mit Entitäten", `<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>${svg(KERN)}`],
    ["CDATA", svg(`${KERN}<text x="1" y="1"><![CDATA[<script>alert(1)</script>]]></text>`)],
    ["Attribut ohne Anführungszeichen", svg(`${KERN}<rect x=1 onload=alert(1)>`)],
    ["offenes Element", `<svg viewBox="0 0 10 10">${KERN}`],
    ["falsch geschlossen", svg(`${KERN}<g><text x="1" y="1">a</g></text>`)],
    ["ohne viewBox", svg(KERN, `width="100"`)],
    ["riesige Fläche", svg(KERN, `viewBox="0 0 1e9 10"`)],
    ["HTML statt SVG", `<div><svg viewBox="0 0 10 10"></svg></div>`],
    ["HTML hinter dem SVG", `${svg(KERN)}<img src=x onerror=alert(1)>`],
    ["leer", svg("")],
    ["zu viele Elemente", svg(KERN + "<g/>".repeat(2_000))],
    ["zu tief", svg(KERN + "<g>".repeat(60) + "</g>".repeat(60))],
    ["zu lang", svg(`${KERN}<text x="1" y="1">${"a".repeat(90_000)}</text>`)],
  ])("%s ist unbrauchbar", (_name, roh) => {
    expect(svgBereinigen(roh).ok).toBe(false);
  });

  test("Text aus Entitäten wird kein Element, und ein Codeblock endet nicht zu früh", () => {
    const ergebnis = sauber(svg(`${KERN}<text x="1" y="1">&lt;script&gt;alert(1)&lt;/script&gt; \`\`\` pH < 7 &quot;</text>`));
    expect(ergebnis).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &#96;&#96;&#96; pH &lt; 7 &quot;</text>");
  });

  test("Ids sind je Diagramm eigen, Verweise zeigen nur auf Eigenes", () => {
    const roh = svg(
      `<defs><marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="#6b665a"/></marker></defs>${KERN}<line id="login" x1="110" y1="30" x2="200" y2="30" stroke="#6b665a" marker-end="url(#arrow)" marker-start="url(#fremd)"/>`,
    );
    const [a, b] = [sauber(roh, "a-"), sauber(roh, "b-")];
    expect(a).toContain(`<marker id="a-1"`);
    expect(a).toContain(`marker-end="url(#a-1)"`);
    expect(b).toContain(`marker-end="url(#b-1)"`);
    expect(a).not.toMatch(/fremd|login|marker-start/);
  });

  test("Bereinigt ergibt noch einmal dasselbe", () => {
    const einmal = sauber(svg(`<title>Vom Teig zum Brot</title><desc>Erst Gare, dann Ofen.</desc>${KERN}<text x="1" y="90" style="font-size:14px;fill:#006c4b">a &lt; b</text>`));
    expect(einmal).toContain(`font-size="14px" fill="#006c4b"`);
    expect(sauber(einmal)).toBe(einmal);
  });
});

describe("SVG in Turnys Text", () => {
  const block = (inhalt: string) => `\`\`\`svg\n${inhalt}\n\`\`\``;
  const gut = svg(`<title>Vom Teig zum Brot</title><desc>Erst Gare, dann Ofen.</desc>${KERN}`);

  test("Gespeichert wird nur das neu geschriebene SVG, Unlesbares und Offenes fällt weg", () => {
    const text = svgBloeckeBereinigen(`Davor\n\n${block(gut.replace("</svg>", "<script>alert(1)</script></svg>"))}\n\n${block("<svg>kaputt")}\n\nDanach [D1 S. 3 Z1]\n\n\`\`\`svg\n<svg viewBox="0 0 1 1"><rect`);
    expect(text).not.toMatch(/alert|kaputt|<rect$/);
    expect(antwortZerlegen(text).diagramme).toHaveLength(1);
    expect(antwortZerlegen(text).abschnitte.map((a) => a.text).join(" ")).toMatch(/Davor[\s\S]*Danach/);
  });

  test("Mitten im Stream steht nie Rohtext, die Karte weiss, dass Turny zeichnet", () => {
    const ganz = `${block(gut)}\n\n[D1 S. 3 Z1] Die Gare entscheidet.`;
    for (let i = 1; i <= ganz.length; i += 7) {
      const z = antwortZerlegen(ganz.slice(0, i));
      expect(z.abschnitte.map((a) => a.text).join("")).not.toMatch(/<|viewBox|svg/);
    }
    expect(antwortZerlegen(ganz.slice(0, 80)).zeichnet).toBe(true);
    expect(antwortZerlegen(ganz).zeichnet).toBeUndefined();
    expect(antwortZerlegen(ganz).diagramme).toHaveLength(1);
  });

  test("Das Modell liest später eine kurze Beschreibung statt des SVG", () => {
    expect(svgBloeckeKuerzen(`${block(gut)}\n\nSatz.`)).toBe("(Gezeigtes Diagramm „Vom Teig zum Brot: Erst Gare, dann Ofen.“)\n\nSatz.");
    expect(svgTexte(gut).beschriftungen).toBe("Teig & Gare");
  });
});
