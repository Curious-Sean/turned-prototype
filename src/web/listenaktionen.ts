import type { Filterwerte, ThemaKurz, Weitermachen, WiederholSession } from "../shared/schemas";
import type { UebersichtDaten } from "../shared/wiederhol-filter";
import { sessionUnterbrechen, wiederholenLaden } from "./api";
import { useEinstellungen } from "./Einstellungen";
import { kartenwahl } from "./Filterwahl";
import { useT } from "./sprache";
import { angepassteMinuten } from "./themenstand";
import type { Listenaktionen } from "./Uebersichtsliste";
import { planAus, type Durchgangsplan } from "./Wiederholen";

// Was die Zeilen der Liste tun, auf der Übersicht und in der grossen Ansicht gleich (Ticket 498).

/** Wie im Mockup: geschätzte 10 Minuten je offenen Schritt einer Session. Eine Annahme des Mockups, nicht gemessen. */
const MINUTEN_JE_SCHRITT = 10;

export interface Listenwege {
  themen: ThemaKurz[];
  sessionOeffnen: (id: string) => void;
  starten: (plan: Durchgangsplan) => void;
  nacherzaehlen: (s: WiederholSession) => void;
  melden: (text: string, stoerung?: boolean) => void;
}

interface Umfang {
  /** Karten, die der Filter ausblendet. */
  ungefiltert?: boolean;
  /** Auch noch nicht fällige Karten. */
  auchSpaeter?: boolean;
  /** Nur Karten mit "?". */
  markiert?: boolean;
}

export function useListenaktionen(wege: Listenwege, werte: Filterwerte) {
  const t = useT();
  const { zeitfaktor } = useEinstellungen();
  // Ticket 27 und 431: geschätzte Restzeit, mit dem Faktor des Kontos.
  const rest = (s: Weitermachen[number]) => angepassteMinuten(Math.max(0, s.schritte - s.schritteErledigt) * MINUTEN_JE_SCHRITT, null, zeitfaktor);
  const themaName = (s: Weitermachen[number]) => wege.themen.find((x) => x.id === s.themaId)?.name ?? null;
  return {
    rest,
    themaName,
    mitThema: (sessions: Weitermachen): UebersichtDaten["sessions"] => sessions.map((s) => ({ ...s, thema: themaName(s), minuten: rest(s) })),
    /** Setzt die Session wieder auf "läuft" und öffnet sie an derselben Stelle. */
    fortfahren: (id: string) => {
      void sessionUnterbrechen(id, true).then((ergebnis) => {
        if (ergebnis.ok) wege.sessionOeffnen(id);
      });
    },
    nacherzaehlen: (({ session }) => {
      // Eine übersprungene Nacherzählung holt die Person in der Session nach, wie bisher.
      if (session.nacherzaehlungOffen) wege.sessionOeffnen(session.id);
      else wege.nacherzaehlen(session);
    }) satisfies Listenaktionen["nacherzaehlen"],
    /** Startet einen Durchgang mit den Karten dieser Stapel, null: aller Stapel. Der Server ordnet und begrenzt nach der Zeit. */
    wiederholen: async (stapel: string[] | null, { ungefiltert = false, auchSpaeter = false, markiert = false }: Umfang = {}) => {
      const wahl = { ...kartenwahl(werte), ...(ungefiltert ? { tiefe: null, fokus: null } : {}), markiert };
      const ergebnis = await wiederholenLaden(wahl, werte.zeit, !auchSpaeter, stapel ? { themen: stapel } : {});
      if (ergebnis.ok) wege.starten(planAus(ergebnis.wert, wahl));
      else wege.melden(t("fehler.allgemein"), true);
    },
  };
}
