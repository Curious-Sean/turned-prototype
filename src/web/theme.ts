import { THEME_IDS, THEMES, themeVariablen, type ThemeId } from "../shared/themes";

/** Das Theme vom letzten Mal, damit die Seite beim Laden nicht zuerst in "Turned" aufblitzt. */
export const THEME_SPEICHER = "turned.theme";

const NAMEN = Object.keys(themeVariablen(THEMES.turned));

/** Ticket 748: schaltet die Farben der ganzen Seite um. "Turned" sind die Farben aus `stil.css`. */
export function themeAnwenden(id: ThemeId): void {
  const wurzel = document.documentElement;
  const werte = id === "turned" ? {} : themeVariablen(THEMES[id]);
  for (const name of NAMEN) wurzel.style.setProperty(`--${name}`, werte[name] ?? null);
  wurzel.dataset.theme = id;
  wurzel.toggleAttribute("data-dunkel", THEMES[id].dunkel === true);
  wurzel.toggleAttribute("data-bild", THEMES[id].bild === true);
  wurzel.toggleAttribute("data-form", THEMES[id].form !== undefined);
}

export function themeMerken(id: ThemeId): void {
  localStorage.setItem(THEME_SPEICHER, id);
}

export function gemerktesTheme(): ThemeId {
  const id = localStorage.getItem(THEME_SPEICHER);
  return THEME_IDS.find((x) => x === id) ?? "turned";
}
