import type { Sprache } from "../shared/schemas";
import type { Nachbau } from "./nachbau";
import { TEXTE } from "./texte";

/**
 * Was das Schaufenster an der Oberfläche der App tut: die vorbereitete Antwort ins Eingabefeld legen, Hinweise am Rand
 * zeigen und nach dem Abschliessen zur Übersicht führen. Die App selbst bleibt unverändert.
 */

const ANTWORTFORM = ".zug-form:not(.abschluss):has(.sicher-regler)";

let uhr = 0;
/** Zeigt einen kurzen Hinweis unten im Fenster. */
export function melden(text: string): void {
  let feld = document.querySelector<HTMLElement>(".schaufenster-meldung");
  if (!feld) {
    feld = document.createElement("div");
    feld.className = "schaufenster-meldung";
    feld.setAttribute("role", "status");
    document.body.append(feld);
  }
  feld.textContent = text;
  feld.hidden = false;
  window.clearTimeout(uhr);
  uhr = window.setTimeout(() => {
    feld.hidden = true;
  }, 5000);
}

/**
 * Ticket 515 und 527, entschieden am 26.12.2026 vom Gründer: Die Person antwortet wie in der Session, genau zweimal. Auf
 * die erste Frage tippt sie "Weiss nicht", auf die zweite steht eine halb richtige Antwort fest im Eingabefeld, die Turny
 * berichtigt. Den Regler stellt die Person selbst. Nach "Abschliessen" führt das Schaufenster gleich zur Übersicht.
 */
export function helferStarten(nachbau: Nachbau, sprache: Sprache): void {
  const t = TEXTE[sprache];

  /** Legt die vorbereitete Antwort ins Feld. Ändert sich der Stand, kommt die nächste. */
  function vorbereiten(form: Element): void {
    const feld = form.querySelector<HTMLElement>(".eingabe-rahmen .zitatfeld");
    if (!feld || feld.dataset.stand === nachbau.stand) return;
    feld.contentEditable = "false";
    feld.setAttribute("aria-readonly", "true");
    feld.dataset.stand = nachbau.stand;
    if (!nachbau.bereit) return;
    feld.textContent = nachbau.bereit;
    feld.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
  }

  let fuehrt = 0;
  // Nach dem Neuladen steht die Übersicht schon da, dann führt nichts mehr dorthin.
  let angekommen = nachbau.abgeschlossen;
  /**
   * Nach dem Abschliessen einmal zur Übersicht, wie "Zur Übersicht". Solange die Demo den Klick abfängt, versucht es
   * erneut. Ticket 527: Danach bewegt sich die Person frei, sonst ginge jede andere Ansicht gleich wieder zu.
   */
  function zurUebersicht(): void {
    if (!nachbau.abgeschlossen) angekommen = false;
    if (!nachbau.abgeschlossen || angekommen || Date.now() - fuehrt < 400) return;
    if (document.querySelector("main:not(.themenseite) > .start-spalten")) {
      angekommen = true;
      return;
    }
    fuehrt = Date.now();
    document.querySelector<HTMLElement>(".kopf .marke")?.click();
  }

  let schlussSeit = 0;
  /**
   * Die App zählt "Abschliessen" als Abbruch und öffnet das Pomodoro-Fenster gleich wieder (Ticket 338). Hier läge es
   * über der Karte, in der es weitergeht. Danach darf die Person es öffnen.
   */
  function pomodoroSchliessen(): void {
    if (!nachbau.stand.endsWith("!")) {
      schlussSeit = 0;
      return;
    }
    schlussSeit ||= Date.now();
    if (Date.now() - schlussSeit < 2000) document.querySelector<HTMLElement>(".pomodoro-fenster .pomodoro-turny > button:last-of-type")?.click();
  }

  function zeichnen(): void {
    pomodoroSchliessen();
    zurUebersicht();
    for (const form of document.querySelectorAll(ANTWORTFORM)) vorbereiten(form);
  }
  new MutationObserver(zeichnen).observe(document.body, { childList: true, subtree: true });
  // Der Klick zur Übersicht braucht Wiederholung, auch wenn sich auf der Seite nichts ändert.
  window.setInterval(zurUebersicht, 500);

  /** Steht keine Antwort bereit, sagt ein Hinweis, wie es weitergeht. */
  function pruefen(e: Event): void {
    const form = e.target instanceof Element ? e.target.closest(ANTWORTFORM) : null;
    if (!form || nachbau.bereit) return;
    e.preventDefault();
    e.stopPropagation();
    melden(nachbau.nurWeissNicht ? t.weissNicht : t.ende);
  }
  document.addEventListener("submit", pruefen, true);
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Enter" && !e.shiftKey && e.target instanceof Element && e.target.matches(".zitatfeld")) pruefen(e);
    },
    true,
  );

  // Eigene Dateien nimmt das Schaufenster gar nicht erst an.
  document.addEventListener(
    "click",
    (e) => {
      if (!(e.target instanceof Element) || !e.target.closest("input[type=file], label:has(input[type=file])")) return;
      e.preventDefault();
      melden(t.keineDateien);
    },
    true,
  );
  for (const art of ["dragover", "drop"] as const) {
    document.addEventListener(
      art,
      (e) => {
        if (!e.dataTransfer?.types.includes("Files")) return;
        e.preventDefault();
        e.stopPropagation();
        if (art === "drop") melden(t.keineDateien);
      },
      true,
    );
  }
}
