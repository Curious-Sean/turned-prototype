import { useEffect, useState } from "react";
import type { MitschriftWeg } from "../shared/schemas";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * Ticket 186: die zwei Wege in die Mitschrift als zwei Knöpfe. "Wörtlich" hängt der Code unverändert unten an.
 * "Umformuliert" arbeitet das günstige Modell ein; ist die Mitschrift gesperrt, hängt auch es nur an.
 */
export function MitschriftWege(props: { laeuft: boolean; klasse: string; waehlen: (weg: MitschriftWeg) => void }) {
  const t = useT();
  return (
    <>
      {(["woertlich", "umformuliert"] as const).map((weg) => (
        <button
          key={weg}
          type="button"
          className={props.klasse}
          title={t(`mitschrift.weg.${weg}_hilfe`)}
          disabled={props.laeuft}
          onClick={() => {
            props.waehlen(weg);
          }}
        >
          {t(`mitschrift.weg.${weg}`)}
        </button>
      ))}
    </>
  );
}

/** Text von Turny in einer gespeicherten Antwort. Die laufende Antwort hat noch keine Nachricht und zählt nicht. */
const TURNY_TEXT = ".schritt-turny, .hinweiskarte, .widerspruch";

/** Die Antwort von Turny, in deren Text der Knoten liegt. Vor jeder Nachricht steht im Gespräch ein Anker `nachricht-<id>`. */
function nachrichtIdVon(knoten: Node | null): string | null {
  const element = knoten instanceof Element ? knoten : (knoten?.parentElement ?? null);
  const text = element?.closest(TURNY_TEXT);
  if (!text || text.closest("[aria-live]")) return null;
  for (let e = text.previousElementSibling; e; e = e.previousElementSibling) {
    if (e.id.startsWith("nachricht-")) return e.id.slice("nachricht-".length);
  }
  return null;
}

interface Auswahl {
  nachrichtId: string;
  text: string;
  /** Stelle für das Menü im Fenster, unter der Auswahl. */
  x: number;
  y: number;
}

/**
 * Ticket 186: das kleine Menü, nachdem die Person Text in einer Antwort von Turny markiert hat, wie das Menü nach dem
 * Markieren im PDF. Es bietet die zwei Wege in die Mitschrift. Die Auswahl muss in einer einzigen Antwort liegen.
 * `eintragen` meldet, ob der Text in der Mitschrift steht.
 */
export function MarkiertInMitschrift(props: { eintragen: (nachrichtId: string, weg: MitschriftWeg, auswahl: string) => Promise<boolean> }) {
  const t = useT();
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  const [stand, setStand] = useState<"offen" | "laeuft" | "drin" | "fehler">("offen");

  useEffect(() => {
    const imMenue = (e: Event) => e.target instanceof Element && e.target.closest(".mitschrift-auswahl") !== null;
    const runter = (e: PointerEvent) => {
      if (!imMenue(e)) setAuswahl(null);
    };
    const hoch = (e: PointerEvent) => {
      if (imMenue(e)) return;
      // Der Browser setzt die Auswahl erst nach dem Loslassen fertig.
      requestAnimationFrame(() => {
        const bereich = document.getSelection();
        const text = bereich?.toString().trim() ?? "";
        if (!bereich || bereich.rangeCount === 0 || bereich.isCollapsed || text === "") return;
        const stueck = bereich.getRangeAt(0);
        const von = nachrichtIdVon(stueck.startContainer);
        // Eine einzige Antwort: Die Auswahl beginnt in Turnys Text und reicht nicht über den Anker der nächsten Nachricht.
        // Ihr Ende darf hinter dem Text liegen, dort setzt es der Browser bei einem Dreifachklick hin.
        if (von === null || [...document.querySelectorAll('[id^="nachricht-"]')].some((anker) => stueck.intersectsNode(anker))) return;
        const ort = stueck.getBoundingClientRect();
        setAuswahl({ nachrichtId: von, text, x: Math.max(8, Math.min(ort.left, window.innerWidth - 320)), y: ort.bottom + 8 });
        setStand("offen");
      });
    };
    document.addEventListener("pointerdown", runter, true);
    document.addEventListener("pointerup", hoch, true);
    return () => {
      document.removeEventListener("pointerdown", runter, true);
      document.removeEventListener("pointerup", hoch, true);
    };
  }, []);

  if (!auswahl) return null;
  const { nachrichtId, text } = auswahl;
  return (
    <div
      className="markierungsmenue mitschrift-auswahl"
      role="toolbar"
      aria-label={t("mitschrift.hinein")}
      style={{ left: `${String(auswahl.x)}px`, top: `${String(auswahl.y)}px` }}
      // Ein Klick im Menü lässt die Markierung im Text stehen.
      onPointerDown={(e) => {
        e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setAuswahl(null);
      }}
    >
      {stand === "drin" ? (
        <span className="klein gruen">
          <Icon name="check" groesse={14} /> {t("mitschrift.drin")}
        </span>
      ) : (
        <div className="markierungsmenue-zeile">
          <span className="klein leise">{t(stand === "laeuft" ? "mitschrift.schreibt" : "mitschrift.hinein")}</span>
          <MitschriftWege
            klasse="neben klein-knopf"
            laeuft={stand === "laeuft"}
            waehlen={(weg) => {
              setStand("laeuft");
              void props.eintragen(nachrichtId, weg, text).then((ok) => {
                setStand(ok ? "drin" : "fehler");
              });
            }}
          />
        </div>
      )}
      {stand === "fehler" && <span className="klein fehler">{t("mitschrift.fehler")}</span>}
      <button
        type="button"
        className="symbol"
        title={t("markierung.schliessen")}
        aria-label={t("markierung.schliessen")}
        onClick={() => {
          setAuswahl(null);
        }}
      >
        <Icon name="close" groesse={18} />
      </button>
    </div>
  );
}
