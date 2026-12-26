import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Kontext, KontextAendern } from "../shared/schemas";
import { kontextAendern, kontextLaden } from "./api";
import type { EvidenzVorgabe } from "./ExterneEvidenz";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/**
 * Ticket 425 (vorher 323): Ein kleines "i" am Suchfeld, wie man sucht. Überfahren zeigt den Text als `title`, Tastaturfokus
 * über CSS. Auf der Übersicht und in der Suche im Vollbild gleich. `id` verbindet es über `aria-describedby` mit dem Feld.
 */
export function SuchHinweis(props: { id: string; text: "suche.hinweis" | "lernsuche.hinweis" }) {
  const t = useT();
  const text = t(props.text);
  return (
    <span id={props.id} className="info hilfe such-info" title={text} aria-label={text} role="img" tabIndex={0} />
  );
}

/** So lange wartet die Suche nach dem letzten Tastendruck, bevor sie den Server fragt. Startwert ohne Evidenz. */
export const SUCHE_WARTET_MS = 250;

/**
 * Ticket 200: Die Suche öffnet aus einer Session im Vollbild. Dort trägt jeder Treffer, den die Session lesen kann, den
 * Knopf "Zur Session hinzufügen". `geaendert` bekommt den neuen Stand, damit der Reiter "Dokumente" ihn gleich zeigt.
 */
export interface ZurSession {
  sessionId: string;
  geaendert: (k: Kontext) => void;
  /** Ticket 303: Mit Vorgabe geht "Externe Evidenz suchen" aufgeklappt und ausgefüllt auf. */
  evidenz?: EvidenzVorgabe;
}

/** Ticket 483: ein Stück Material für ein E-Learning. Bei einer Mitschrift ist `id` die Id ihrer Session. */
export interface ELearningMaterial {
  art: "dokument" | "notiz" | "mitschrift";
  id: string;
  titel: string;
}

/**
 * Ticket 483: Die Suche öffnet aus "Aus der Suche" im Assistenten zum E-Learning im Vollbild, wie `elPick` im Mockup.
 * Dort trägt jeder Treffer, der Material sein kann, einen Knopf zum Hinzufügen und Entfernen. `geaendert` bekommt nach
 * jedem Klick die ganze Auswahl.
 */
export interface ZumELearning {
  gewaehlt: ELearningMaterial[];
  geaendert: (liste: ELearningMaterial[]) => void;
}

/**
 * Öffnet die Seitenleiste mit einer Anfrage im Suchfeld und ihren Treffern. Start stellt die Funktion bereit. Der
 * Reiter "Alle Dokumente" im Viewer nutzt sie seit Ticket 396 nicht mehr, er zeigt seine Treffer selbst. Mit `zurSession` öffnet die Suche im
 * Vollbild für diese Session, so ruft "Dokument hinzufügen" sie auf (Ticket 200).
 */
export const LeistensucheKontext = createContext<((anfrage: string, zurSession?: ZurSession) => void) | null>(null);

export function useLeistensuche(): (anfrage: string, zurSession?: ZurSession) => void {
  const suchen = useContext(LeistensucheKontext);
  if (!suchen) throw new Error("useLeistensuche braucht LeistensucheKontext, Start stellt ihn bereit");
  return suchen;
}

/**
 * Ticket 200: der Knopf "Zur Session hinzufügen" an einem Treffer der Suche im Vollbild. Was die Session schon liest,
 * trägt statt des Knopfs "In der Session". Ohne Session oder ohne Änderung gibt `hinzufuegen` nichts zurück.
 * Ticket 207: Die Liste des Filters "Nicht zugeordnet" nutzt denselben Knopf.
 */
export function useZurSession(
  zurSession: ZurSession | undefined,
  melden: (text: string, stoerung?: boolean) => void,
): (aenderung: (KontextAendern & { id: string }) | null, name: string) => ReactNode {
  const t = useT();
  const [kontext, setKontext] = useState<Kontext | null>(null);
  useEffect(() => {
    if (!zurSession) return;
    void kontextLaden(zurSession.sessionId).then((e) => {
      if (e.ok) setKontext(e.wert);
    });
  }, [zurSession]);
  const drin = new Set([...(kontext?.dokumente ?? []), ...(kontext?.notizen ?? []), ...(kontext?.mitschriften ?? [])].map((x) => x.id));

  return (aenderung, name) => {
    if (!zurSession || !kontext || !aenderung) return null;
    if (drin.has(aenderung.id)) return <span className="treffer-drin">{t("leiste.suche.in_der_session")}</span>;
    return (
      <button
        type="button"
        className="treffer-hinzu"
        aria-label={`${t("leiste.suche.zur_session")}: ${name}`}
        onClick={() => {
          void kontextAendern(zurSession.sessionId, aenderung).then((e) => {
            if (e.ok) {
              setKontext(e.wert);
              zurSession.geaendert(e.wert);
            } else melden(t("kontext.auswahl.fehler", { name }));
          });
        }}
      >
        <Icon name="add" groesse={17} />
        {t("leiste.suche.zur_session")}
      </button>
    );
  };
}
