import { useEffect, useMemo, useRef } from "react";

/** So lange nach der letzten Änderung wird gespeichert. Kurz genug, dass beim Neuladen kaum etwas fehlt. */
export const SPEICHERN_NACH_MS = 500;

/**
 * Speichert eine Änderung. `verlassen`: Die Person verlässt die Ansicht oder die Seite, die Anfrage muss das überstehen.
 * Antwortet mit false, wenn die Änderung offen bleibt und beim nächsten Speichern noch einmal geht.
 */
type Senden<A> = (aenderung: A, verlassen: boolean) => Promise<boolean>;

export interface Selbstspeicher<A> {
  /** Merkt eine Änderung vor. Felder einer neueren Änderung ersetzen die der älteren. */
  vormerken: (aenderung: A) => void;
  /** Speichert das Offene sofort und wartet, bis nichts mehr unterwegs ist. */
  speichern: () => Promise<void>;
  /** Ob etwas vorgemerkt ist, das noch nicht unterwegs ist. */
  istOffen: () => boolean;
}

/**
 * Speichert ohne eigenen Knopf, kurz nach der letzten Änderung. Es ist höchstens eine Anfrage unterwegs, so überholt
 * keine die andere. Nur `seiteSchliesst` wartet nicht, denn danach läuft kein Code mehr. `zumSchluss` geht beim
 * Verlassen mit, auch wenn sonst nichts offen ist.
 */
export function selbstspeicher<A extends object>(
  senden: Senden<A>,
  zumSchluss?: () => A | undefined,
): Selbstspeicher<A> & { ansichtSchliesst: () => Promise<void>; seiteSchliesst: () => void } {
  let offen: A | null = null;
  let uhr: ReturnType<typeof setTimeout> | undefined;
  let unterwegs: Promise<void> | null = null;

  const abschicken = async (verlassen: boolean): Promise<void> => {
    clearTimeout(uhr);
    const schluss = verlassen ? zumSchluss?.() : undefined;
    if (offen === null && schluss === undefined) return;
    const aenderung = offen;
    offen = null;
    let gespeichert = false;
    try {
      gespeichert = await senden({ ...aenderung, ...schluss } as A, verlassen);
    } finally {
      if (!gespeichert && aenderung !== null) offen = { ...aenderung, ...(offen as A | null) };
    }
  };
  const nacheinander = (verlassen: boolean): Promise<void> => {
    clearTimeout(uhr);
    // Ohne laufende Anfrage geht diese sofort ab, nicht erst nach dem nächsten Takt.
    const gesendet = unterwegs === null ? abschicken(verlassen) : unterwegs.catch(() => undefined).then(() => abschicken(verlassen));
    const lauf = gesendet.finally(() => {
      if (unterwegs === lauf) unterwegs = null;
    });
    unterwegs = lauf;
    return lauf;
  };

  return {
    vormerken: (aenderung) => {
      offen = { ...offen, ...aenderung };
      clearTimeout(uhr);
      uhr = setTimeout(() => void nacheinander(false), SPEICHERN_NACH_MS);
    },
    speichern: () => nacheinander(false),
    istOffen: () => offen !== null,
    ansichtSchliesst: () => nacheinander(true),
    seiteSchliesst: () => void abschicken(true),
  };
}

/** Ein `selbstspeicher` für die Lebenszeit der Ansicht. Verlässt die Person sie oder die Seite, geht das Offene sofort weg. */
export function useSelbstspeicher<A extends object>(senden: Senden<A>, zumSchluss?: A): Selbstspeicher<A> {
  const aktuell = useRef({ senden, zumSchluss });
  aktuell.current = { senden, zumSchluss };
  const speicher = useMemo(
    () => selbstspeicher<A>((a, verlassen) => aktuell.current.senden(a, verlassen), () => aktuell.current.zumSchluss),
    [],
  );
  useEffect(() => {
    window.addEventListener("pagehide", speicher.seiteSchliesst);
    return () => {
      window.removeEventListener("pagehide", speicher.seiteSchliesst);
      void speicher.ansichtSchliesst();
    };
  }, [speicher]);
  return speicher;
}
