import { describe, expect, test } from "vitest";
import { kontrast, musterFarben, THEME_IDS, THEMES, themeVariablen } from "../src/shared/themes";

// Ticket 748: Lesbarkeit ist die eine Eigenschaft, die ein neues Theme leicht verletzt und niemand sofort sieht.
describe.each(THEME_IDS.filter((id) => id !== "turned"))("Theme %s", (id) => {
  const v = themeVariablen(THEMES[id]);
  const wert = (name: string) => v[name] ?? "";

  test("Schrift erreicht den Kontrast 4,5", () => {
    const paare: [string, string][] = [];
    for (const schrift of ["tinte", "tinte-leise", "kopf-schrift", "gruen", "warnung", "orange", "fehler", "blau"])
      for (const grund of ["grund", "flaeche", "weiss", "flaeche-tief"]) paare.push([schrift, grund]);
    for (const grund of ["gruen-flaeche", "gruen-marke", "gruen-hauch"]) paare.push(["gruen", grund], ["tinte", grund]);
    for (const farbe of ["warnung", "orange", "fehler", "blau"]) paare.push([farbe, `${farbe}-flaeche`], ["tinte", `${farbe}-flaeche`]);
    for (const grund of ["linie", "gruen-flaeche", "gruen-hauch", "warnung-hauch"]) paare.push(["tinte-leise", grund]);
    paare.push(["tinte", "rand-karte"], ["auf-tipp", "tipp"], ["kopf-text", "kopf-hell"], ["textfarbe-blue", "weiss"], ["textfarbe-red", "flaeche"]);
    paare.push(["tinte", "gelb-flaeche"], ["auf-kopf", "kopf"], ["kopf-text", "kopf"], ["kopf-leise", "kopf"], ["auf-gruen", "gruen-hell"], ["auf-kopf", "tipp"]);
    paare.push(["stand-told-schrift", "stand-told-flaeche"], ["stand-retained-schrift", "stand-retained-flaeche"]);
    const imMuster = musterFarben(THEMES[id].muster).flatMap((g) => ["tinte", "tinte-leise", "gruen", "fehler"].map((s) => `${s} auf Muster ${g}: ${kontrast(wert(s), g).toFixed(2)}`).filter((z) => Number(z.split(": ")[1]) < 4.5));
    expect(imMuster).toEqual([]);
    const schwach = paare.filter(([a, b]) => kontrast(wert(a), wert(b)) < 4.5).map(([a, b]) => `${a} auf ${b}: ${kontrast(wert(a), wert(b)).toFixed(2)}`);
    expect(schwach).toEqual([]);
  });

  test("der Akzent heisst auch richtig und ist nie rot oder orange", () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(THEMES[id].akzent.slice(i, i + 2), 16)) as [number, number, number];
    expect(r > g && r > b && !(b > g)).toBe(false);
  });
});
