import { expect, test } from "vitest";
import { escapeAnmelden, escapeVerteilen } from "../src/web/escape";

test("nur das zuletzt Geöffnete bekommt Escape, Turnys Antwort liegt zuunterst, auch wenn sie später dazukommt", () => {
  const getan: string[] = [];
  const melden = (name: string) => () => getan.push(name);
  const listeZu = escapeAnmelden(melden("Liste"));
  const antwortZu = escapeAnmelden(melden("Antwort"), true);
  const dialogZu = escapeAnmelden(melden("Dialog"));

  escapeVerteilen();
  dialogZu();
  escapeVerteilen();
  listeZu();
  escapeVerteilen();
  antwortZu();
  expect(getan).toEqual(["Dialog", "Liste", "Antwort"]);
  expect(escapeVerteilen()).toBe(false);
});

test("wer nichts zu tun hat, reicht Escape nach unten weiter", () => {
  const getan: string[] = [];
  const unten = escapeAnmelden(() => getan.push("unten"));
  const oben = escapeAnmelden(() => false);
  expect(escapeVerteilen()).toBe(true);
  expect(getan).toEqual(["unten"]);
  unten();
  expect(escapeVerteilen()).toBe(false);
  oben();
});
