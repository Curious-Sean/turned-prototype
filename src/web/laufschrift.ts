// Ticket 337, entschieden am 21.12.2026 vom Gründer: Lange Namen in der Seitenleiste blenden am abgeschnittenen Rand aus,
// statt mit drei Punkten zu enden. Mit der Maus darüber oder mit dem Fokus laufen sie nach kurzem Warten langsam nach
// links, bis das Ende zu sehen ist. Die Bewegung macht CSS (`.laufschrift` in stil.css), hier steht nur, wie weit.
// Ticket 516: CSS verschiebt nur den Text im Namen (`Laufname`) mit `transform`. Vorher lief `text-indent`, das bei jedem
// Bild die Breite der Zeile änderte, Name und Pfeil zitterten.

/** Die Namen der Seitenleiste, die abgeschnitten sein können. */
const NAMEN = [
  ".leiste .thema-name .text",
  ".leiste .ordner-name .text",
  ".leiste .session-name .text",
  ".leiste .notiz-name",
  ".leiste .dokument-name",
  ".leiste .verlauf-eintrag .text",
].join(", ");

/** Pixel pro Sekunde beim Durchlaufen. */
const TEMPO = 40;

function messen(el: HTMLElement) {
  const text = el.querySelector<HTMLElement>(":scope > .lauf");
  if (!text) return;
  el.classList.add("laufschrift");
  // `offsetWidth` und `offsetLeft` zählen `transform` nicht mit, die Messung stimmt also auch mitten im Lauf.
  const stil = getComputedStyle(el);
  const rand = el.getBoundingClientRect();
  const anfang = text.offsetParent === el ? text.offsetLeft : text.offsetLeft - el.offsetLeft;
  const platz = rand.width - parseFloat(stil.paddingRight) - anfang;
  const weg = Math.ceil(text.offsetWidth - platz);
  el.classList.toggle("abgeschnitten", weg > 1);
  if (weg > 1) {
    el.style.setProperty("--lauf-weg", `${String(-weg)}px`);
    el.style.setProperty("--lauf-dauer", `${String(Math.max(0.6, weg / TEMPO))}s`);
  }
}

function zeile(ziel: EventTarget | null): HTMLElement[] {
  if (!(ziel instanceof Element)) return [];
  const eintrag = ziel.closest(".leiste .zeile, .leiste .verlauf-eintrag, .leiste li, .leiste [draggable]");
  if (!eintrag) return [];
  return [...eintrag.querySelectorAll<HTMLElement>(NAMEN)].filter((el) => el.closest(".zeile, .verlauf-eintrag, li, [draggable]") === eintrag);
}

/** Einmal beim Start: misst die Namen bei jeder Änderung der Seitenleiste und lässt sie beim Darüberfahren laufen. */
export function laufschriftBeobachten() {
  let geplant = false;
  const alleMessen = () => {
    if (geplant) return;
    geplant = true;
    requestAnimationFrame(() => {
      geplant = false;
      for (const el of document.querySelectorAll<HTMLElement>(NAMEN)) messen(el);
    });
  };
  new MutationObserver(alleMessen).observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener("resize", alleMessen);
  const an = (e: Event) => {
    for (const el of zeile(e.target)) {
      messen(el);
      if (el.classList.contains("abgeschnitten")) el.classList.add("laeuft");
    }
  };
  const aus = (e: Event) => {
    const nach = (e as MouseEvent | FocusEvent).relatedTarget;
    for (const el of zeile(e.target)) {
      const eintrag = el.closest(".zeile, .verlauf-eintrag, li, [draggable]");
      if (nach instanceof Node && eintrag?.contains(nach)) continue;
      el.classList.remove("laeuft");
    }
  };
  document.addEventListener("mouseover", an);
  document.addEventListener("mouseout", aus);
  document.addEventListener("focusin", an);
  document.addEventListener("focusout", aus);
}
