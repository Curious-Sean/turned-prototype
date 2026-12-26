import { expect, test } from "vitest";
import { ATEM_START, atemlage, atemStellen } from "../src/web/atem";

test("eine Runde: 4 s ein, 2 s halten, 8 s aus, 2 s halten, dann von vorn", () => {
  const bei = (s: number) => atemlage(s, ATEM_START);
  expect(bei(0)).toEqual({ stueck: "ein", anteil: 0, pegel: 0, rest: 4 });
  expect(bei(5)).toEqual({ stueck: "voll", anteil: 0.5, pegel: 1, rest: 1 });
  expect(bei(6)).toMatchObject({ stueck: "aus", pegel: 1, rest: 8 });
  expect(bei(15)).toEqual({ stueck: "leer", anteil: 0.5, pegel: 0, rest: 1 });
  expect(bei(16)).toEqual(bei(0));
});

test("Halten mit 0 s fällt weg", () => {
  expect(atemlage(4, { ein: 4, voll: 0, aus: 8, leer: 0 }).stueck).toBe("aus");
  expect(atemlage(12, { ein: 4, voll: 0, aus: 8, leer: 0 }).stueck).toBe("ein");
});

test("das Ausatmen folgt dem Einatmen, bis die Person es selbst verstellt", () => {
  expect(atemStellen(ATEM_START, "ein", 1, false)).toEqual({ ein: 5, voll: 2, aus: 10, leer: 2 });
  expect(atemStellen(ATEM_START, "ein", 1, true)).toEqual({ ein: 5, voll: 2, aus: 8, leer: 2 });
  expect(atemStellen({ ...ATEM_START, leer: 0 }, "leer", -1, false).leer).toBe(0);
});
