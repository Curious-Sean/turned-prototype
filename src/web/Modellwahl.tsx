import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { anbieterSchema, type Anbieter } from "../shared/schemas";
import { Icon } from "./Icon";
import { useT } from "./sprache";

/** Eigennamen der Anbieter, in jeder Sprache gleich. */
export const ANBIETERNAME: Record<Anbieter, string> = { anthropic: "Anthropic", openai: "OpenAI", mistral: "Mistral", google: "Google", openrouter: "OpenRouter" };

/** Der Name eines Anbieters. Eine gespeicherte Wahl kann einen Anbieter nennen, den `anbieterSchema` nicht mehr kennt. */
export function anbietername(anbieter: string): string {
  const bekannt = anbieterSchema.safeParse(anbieter);
  return bekannt.success ? ANBIETERNAME[bekannt.data] : anbieter;
}

/** Ein wählbarer Eintrag. `preis` ist der fertige Text, `null`, wenn der Preis unbekannt ist. */
export type Modellwahleintrag = { wert: string; name: string; preis: string | null };
/** Die Einträge eines Anbieters. Ohne `name` steht die Gruppe ohne Überschrift da. */
export type Modellwahlgruppe = { name?: string; eintraege: Modellwahleintrag[] };

/**
 * Behält die Einträge, deren Name oder Kennung jedes Wort der Suche als Teilwort enthält, gross und klein gleich
 * (Ticket 331). Die Kennung zählt mit, weil Anbieter ihre Modelle in der Doku so nennen, etwa "codestral-2508".
 * Gruppen ohne Treffer fallen weg.
 */
export function modelleFiltern(gruppen: Modellwahlgruppe[], suche: string): Modellwahlgruppe[] {
  const woerter = suche.toLowerCase().split(/\s+/).filter((w) => w !== "");
  if (woerter.length === 0) return gruppen;
  return gruppen
    .map((g) => ({ ...g, eintraege: g.eintraege.filter((e) => woerter.every((w) => `${e.name} ${e.wert}`.toLowerCase().includes(w))) }))
    .filter((g) => g.eintraege.length > 0);
}

/**
 * Ticket 331, entschieden am 21.12.2026 vom Gründer: Modellwahl mit Suchfenster, gleich für die Verwaltung und den eigenen
 * Schlüssel in den Einstellungen. Ein Klick auf das Feld öffnet ein kleines Fenster mit Suchfeld und Liste. Pfeiltasten
 * bewegen die Markierung, Enter wählt, Escape schliesst. Unter dem Feld steht der Preis des gewählten Modells, wenn er
 * bekannt ist. `fremd` zeigt eine gespeicherte Wahl, die in keiner Gruppe mehr steht. `gesperrt` zeigt die Wahl, ohne dass
 * sie sich ändern lässt (Ticket 332: die Wahl der Verwaltung, solange die Person keinen eigenen Schlüssel hat).
 */
export function Modellwahl(props: {
  bezeichnung: string;
  gruppen: Modellwahlgruppe[];
  wert: string;
  waehlen: (wert: string) => void;
  fremd?: Modellwahleintrag;
  gesperrt?: boolean;
}) {
  const t = useT();
  const id = useId();
  const [offen, setOffen] = useState(false);
  const [suche, setSuche] = useState("");
  const [markiert, setMarkiert] = useState(0);
  const feld = useRef<HTMLButtonElement>(null);
  const rahmen = useRef<HTMLDivElement>(null);
  const liste = useRef<HTMLUListElement>(null);

  const gefiltert = modelleFiltern(props.gruppen, suche);
  const flach = gefiltert.flatMap((g) => g.eintraege);
  const gewaehlt = props.gruppen.flatMap((g) => g.eintraege).find((e) => e.wert === props.wert) ?? props.fremd;

  // Ein Klick ausserhalb schliesst das Fenster, ohne zu wählen.
  useEffect(() => {
    if (!offen) return;
    const weg = (e: PointerEvent) => {
      if (rahmen.current && !rahmen.current.contains(e.target as Node)) setOffen(false);
    };
    document.addEventListener("pointerdown", weg);
    return () => { document.removeEventListener("pointerdown", weg); };
  }, [offen]);

  // Die markierte Zeile bleibt beim Blättern mit den Pfeiltasten sichtbar.
  useEffect(() => {
    liste.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [markiert, offen]);

  function oeffnen() {
    setSuche("");
    setMarkiert(Math.max(0, props.gruppen.flatMap((g) => g.eintraege).findIndex((e) => e.wert === props.wert)));
    setOffen(true);
  }

  function schliessen() {
    setOffen(false);
    feld.current?.focus();
  }

  function nehmen(e: Modellwahleintrag) {
    props.waehlen(e.wert);
    schliessen();
  }

  function taste(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flach.length === 0) return;
      const schritt = e.key === "ArrowDown" ? 1 : -1;
      setMarkiert((m) => (m + schritt + flach.length) % flach.length);
    } else if (e.key === "Enter") {
      // Enter wählt, schickt aber das Formular darum herum nicht ab.
      e.preventDefault();
      const eintrag = flach[markiert];
      if (eintrag) nehmen(eintrag);
    } else if (e.key === "Escape") {
      // Escape schliesst nur das Suchfenster, nicht das Fenster "Einstellungen" darum herum.
      e.preventDefault();
      e.stopPropagation();
      schliessen();
    }
  }

  let nummer = -1;
  return (
    <div className="modellwahl" ref={rahmen}>
      <span id={`${id}-name`}>{props.bezeichnung}</span>
      <button
        type="button"
        ref={feld}
        className="modellwahl-feld"
        aria-haspopup="listbox"
        aria-expanded={offen}
        aria-labelledby={`${id}-name ${id}-wert`}
        disabled={props.gesperrt}
        onClick={() => { if (offen) schliessen(); else oeffnen(); }}
      >
        <span id={`${id}-wert`} className="modellwahl-wert">{gewaehlt?.name ?? ""}</span>
        <Icon name="expand_more" groesse={18} />
      </button>
      {gewaehlt?.preis ? <span className="leise">{gewaehlt.preis}</span> : null}
      {offen ? (
        <div className="modellwahl-fenster">
          <input
            type="search"
            role="combobox"
            autoFocus
            aria-label={t("modellwahl.suchen")}
            aria-expanded="true"
            aria-controls={`${id}-liste`}
            aria-activedescendant={flach[markiert] ? `${id}-${markiert}` : undefined}
            placeholder={t("modellwahl.suchen")}
            value={suche}
            onChange={(e) => { setSuche(e.target.value); setMarkiert(0); }}
            onKeyDown={taste}
          />
          <ul id={`${id}-liste`} role="listbox" aria-label={props.bezeichnung} ref={liste}>
            {gefiltert.map((g, gi) => (
              <li key={g.name ?? gi} role="presentation">
                {g.name ? <span className="modellwahl-gruppe" role="presentation">{g.name}</span> : null}
                <ul role="group" aria-label={g.name}>
                  {g.eintraege.map((e) => {
                    nummer += 1;
                    const n = nummer;
                    return (
                      <li
                        key={e.wert}
                        id={`${id}-${n}`}
                        role="option"
                        aria-selected={n === markiert}
                        className={e.wert === props.wert ? "gewaehlt" : undefined}
                        onPointerMove={() => { setMarkiert(n); }}
                        onClick={() => { nehmen(e); }}
                      >
                        <span>{e.name}</span>
                        {e.preis ? <span className="klein leise">{e.preis}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          {flach.length === 0 ? <p className="klein leise">{t("modellwahl.keine")}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
