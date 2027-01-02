import { useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { Zitat } from "../shared/schemas";
import { zitatmarke, zitatteile } from "../shared/zitat";
import { useQuellenname, type Zitatziel } from "./Anstreichen";
import { Icon } from "./Icon";
import { ICON_PFADE } from "./icon-pfade";

// Ticket 766, entschieden am 01.01.2027 vom Gründer: Ein Zitat steht wie bei LearnHarness als Kärtchen mitten im Text. Ein
// <textarea> kann das nicht, darum ist das Feld ein Element, das der Browser als reinen Text bearbeiten lässt.

/** Der Inhalt des Felds als Text, jedes Kärtchen als Marke. */
function lesen(feld: HTMLElement): string {
  return [...feld.childNodes]
    .map((k) => {
      if (!(k instanceof HTMLElement)) return k.textContent ?? "";
      if (k.dataset.zitat) return zitatmarke(Number(k.dataset.zitat));
      return k.tagName === "BR" ? "\n" : lesen(k);
    })
    .join("");
}

function kaertchen(nr: number, text: string, quelle: string): HTMLElement {
  const karte = document.createElement("span");
  karte.className = "zitat-chip";
  karte.contentEditable = "false";
  karte.dataset.zitat = String(nr);
  karte.title = `${text}\n${quelle}`;
  const bild = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  bild.setAttribute("class", "icon");
  bild.setAttribute("viewBox", "0 -960 960 960");
  bild.setAttribute("aria-hidden", "true");
  const pfad = document.createElementNS("http://www.w3.org/2000/svg", "path");
  pfad.setAttribute("d", ICON_PFADE.format_quote);
  bild.append(pfad);
  const name = document.createElement("span");
  name.textContent = text.replace(/\s+/g, " ");
  karte.append(bild, name);
  return karte;
}

function ansEnde(feld: HTMLElement) {
  const auswahl = window.getSelection();
  auswahl?.selectAllChildren(feld);
  auswahl?.collapseToEnd();
  feld.scrollTop = feld.scrollHeight;
}

/** Setzt den Cursor ans Ende des Felds, das gerade zu sehen ist. */
export function zitatfeldFokussieren(ziel: Zitatziel) {
  const feld = document.querySelector<HTMLElement>(`[data-zitatfeld="${ziel}"]`);
  if (!feld) return;
  feld.focus();
  ansEnde(feld);
}

/** Das Eingabefeld der Session. `text` enthält die Zitate als Marken, `zitate` ihren Wortlaut. */
export function Zitatfeld(props: {
  ziel: Zitatziel;
  text: string;
  setzen: (text: string) => void;
  zitate: Zitat[];
  name: string;
  platzhalter: string;
  gesperrt?: boolean;
  onPaste: (e: ClipboardEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const feld = useRef<HTMLDivElement>(null);
  const quellenname = useQuellenname();
  const { text, zitate } = props;

  // Was die Person tippt, steht schon im Feld. Neu gezeichnet wird nur, wenn der Text von aussen kommt.
  useLayoutEffect(() => {
    const f = feld.current;
    if (!f || lesen(f) === text) return;
    f.replaceChildren(
      ...zitatteile(text, zitate).map((teil) => {
        const zitat = typeof teil === "number" ? zitate[teil - 1] : undefined;
        return zitat ? kaertchen(Number(teil), zitat.text, quellenname(zitat.quelle)) : String(teil);
      }),
    );
    if (document.activeElement === f) ansEnde(f);
  }, [text, zitate, quellenname]);

  return (
    <div
      ref={feld}
      className="zitatfeld"
      data-zitatfeld={props.ziel}
      role="textbox"
      tabIndex={0}
      aria-multiline
      aria-label={props.name}
      aria-placeholder={props.platzhalter}
      aria-disabled={props.gesperrt === true}
      contentEditable={props.gesperrt ? false : "plaintext-only"}
      suppressContentEditableWarning
      onPaste={props.onPaste}
      onKeyDown={props.onKeyDown}
      onInput={(e) => {
        const f = e.currentTarget;
        // Nach dem Löschen lässt der Browser einen Umbruch zurück, das Feld wäre nie mehr leer.
        if ((e.nativeEvent).inputType.startsWith("delete") && lesen(f) === "\n") f.replaceChildren();
        props.setzen(lesen(f));
      }}
    />
  );
}

/** Eine gesendete Nachricht mit ihren Zitaten als Kärtchen. Ein Klick klappt den ganzen Wortlaut mit der Quelle auf. */
export function Zitattext(props: { text: string; zitate: Zitat[] | undefined }) {
  const zitate = props.zitate ?? [];
  return zitatteile(props.text, zitate).map((teil, i) => {
    const zitat = typeof teil === "number" ? zitate[teil - 1] : undefined;
    return zitat ? <Zitatkaertchen key={i} zitat={zitat} /> : teil;
  });
}

function Zitatkaertchen(props: { zitat: Zitat }) {
  const quellenname = useQuellenname();
  const [offen, setOffen] = useState(false);
  const { text, quelle } = props.zitat;
  return (
    <button
      type="button"
      className={offen ? "zitat-chip offen" : "zitat-chip"}
      title={`${text}\n${quellenname(quelle)}`}
      aria-expanded={offen}
      onClick={() => {
        setOffen(!offen);
      }}
    >
      <Icon name="format_quote" />
      <span>{offen ? `${text} (${quellenname(quelle)})` : text.replace(/\s+/g, " ")}</span>
    </button>
  );
}
