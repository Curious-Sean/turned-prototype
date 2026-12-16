import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Kontext, KontextAendern } from "../shared/schemas";
import { kontextAendern, kontextLaden } from "./api";
import { useT } from "./sprache";
import { Icon } from "./Icon";

/** So lange wartet die Suche nach dem letzten Tastendruck, bevor sie den Server fragt. Startwert ohne Evidenz. */
export const SUCHE_WARTET_MS = 250;

/**
 * Ticket 200: Die Suche öffnet aus einer Session im Vollbild. Dort trägt jeder Treffer, den die Session lesen kann, den
 * Knopf "Zur Session hinzufügen". `geaendert` bekommt den neuen Stand, damit der Reiter "Dokumente" ihn gleich zeigt.
 */
export interface ZurSession {
  sessionId: string;
  geaendert: (k: Kontext) => void;
}

/**
 * Öffnet die Seitenleiste mit einer Anfrage im Suchfeld und ihren Treffern. Start stellt die Funktion bereit, der
 * Reiter "Alle Dokumente" der Suchleiste im Viewer ruft sie auf (Ticket 124). Mit `zurSession` öffnet die Suche im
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
