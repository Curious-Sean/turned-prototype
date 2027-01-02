import { createContext, useContext, useState, type ReactNode } from "react";
import type { InhaltArt, SessionLoeschenWahl } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { dokumentLoeschen, inPapierkorbLegen, karteLoeschen, lernzielLoeschen, sessionLoeschen, type Ergebnis } from "./api";
import { Loeschen } from "./Loeschen";
import { NICHTS_MITNEHMEN, SessionMitnehmen } from "./SessionLoeschen";
import { useT } from "./sprache";

/** Ticket 793: die angekreuzten Einträge einer Seite unter Inhalte. Null: Die Kästchen sind ausgeblendet. */
const Auswahl = createContext<{ gewaehlt: string[]; umschalten: (id: string) => void } | null>(null);

export function AuswahlBereich(props: { gewaehlt: string[] | null; setGewaehlt: (ids: string[]) => void; children: ReactNode }) {
  const { gewaehlt } = props;
  const wert = gewaehlt && {
    gewaehlt,
    umschalten: (id: string) => {
      props.setGewaehlt(gewaehlt.includes(id) ? gewaehlt.filter((x) => x !== id) : [...gewaehlt, id]);
    },
  };
  return <Auswahl.Provider value={wert}>{props.children}</Auswahl.Provider>;
}

/** Das Kästchen an einem Eintrag, nur sichtbar, solange die Person auswählt. */
export function Kaestchen(props: { id: string; name: string }) {
  const t = useT();
  const auswahl = useContext(Auswahl);
  if (!auswahl) return null;
  return (
    <input
      type="checkbox"
      className="auswahl-kaestchen"
      checked={auswahl.gewaehlt.includes(props.id)}
      aria-label={t("inhalte.auswahl.eintrag", { name: props.name })}
      onChange={() => {
        auswahl.umschalten(props.id);
      }}
    />
  );
}

const PAPIERKORB_ART = { notizen: "notiz", skizzen: "skizze", diagramme: "diagramm", todos: "todo", tagebuch: "tagebuch", mitschriften: "mitschrift" } as const;

const FRAGEN: Partial<Record<InhaltArt, Schluessel>> = {
  sessions: "inhalte.auswahl.frage_sessions",
  lernziele: "inhalte.auswahl.frage_lernziele",
  quellen: "inhalte.auswahl.frage_quellen",
  skizzen: "inhalte.auswahl.frage_skizzen",
};

function eintragLoeschen(art: InhaltArt, id: string, wahl: SessionLoeschenWahl): Promise<Ergebnis<null>> {
  if (art === "sessions") return sessionLoeschen(id, wahl);
  if (art === "karten") return karteLoeschen(id);
  if (art === "lernziele") return lernzielLoeschen(id);
  if (art === "quellen") return dokumentLoeschen(id);
  return inPapierkorbLegen(PAPIERKORB_ART[art], id);
}

/**
 * Zahl der angekreuzten Einträge und "Löschen" mit einer Rückfrage für alle. Was sich nicht löschen lässt, bleibt
 * angekreuzt. Bei Sessions gilt die Wahl, was mitgeht, für alle.
 */
export function Auswahlleiste(props: { art: InhaltArt; gewaehlt: string[]; setGewaehlt: (ids: string[]) => void; teilweise: () => void; geloescht: () => void }) {
  const t = useT();
  const { art, gewaehlt } = props;
  const [wahl, setWahl] = useState(NICHTS_MITNEHMEN);

  async function loeschen(): Promise<Ergebnis<null>> {
    const uebrig: string[] = [];
    let ergebnis: Ergebnis<null> = { ok: true, wert: null };
    // Nacheinander: Das Löschen eines Eintrags ändert auch andere Zeilen, etwa das Markdown verlinkender Notizen.
    for (const id of gewaehlt) {
      const e = await eintragLoeschen(art, id, wahl);
      if (e.ok) continue;
      uebrig.push(id);
      ergebnis = e;
    }
    if (uebrig.length > 0) {
      props.setGewaehlt(uebrig);
      props.teilweise();
    }
    return ergebnis;
  }

  return (
    <div className="auswahlleiste inhalte-auswahlleiste">
      <strong>{t("leiste.suche.ausgewaehlt", { n: String(gewaehlt.length) })}</strong>
      {gewaehlt.length > 0 && (
        <Loeschen frage={FRAGEN[art] ?? "inhalte.auswahl.frage"} fehler="inhalte.auswahl.fehler" loeschen={loeschen} geloescht={props.geloescht}>
          {art === "sessions" && <SessionMitnehmen ids={gewaehlt} wahl={wahl} setWahl={setWahl} />}
        </Loeschen>
      )}
    </div>
  );
}
