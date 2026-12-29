import { useCallback, useContext, useEffect, useRef, useState, type DragEvent, type HTMLAttributes, type ReactNode } from "react";
import { einfuegen, nachPlatz, type Nachbar } from "../shared/leiste";
import { LEISTENNAME_MAX } from "../shared/schemas";
import type { Dokument, InhaltEintrag, LeisteReihenfolge, NotizKurz, Ordner, SkizzeImBaum, ThemaKurz, ThemenOrdner, ThemenUebersicht } from "../shared/schemas";
import {
  dokumentEinordnen,
  inhalteLaden,
  leisteOrdnen,
  leisteReihenfolgeLaden,
  notizenLaden,
  notizVerschieben,
  sessionUmbenennen as sessionUmbenennenAnfrage,
  ordnerAendern,
  ordnerAnlegen,
  ordnerDokumenteLaden,
  ordnerLoeschen,
  ordnerObsidianPfad,
  ordnerOrdnen,
  skizzeEinordnen,
  skizzenLaden,
  sessionZuordnen,
  themaAendern,
} from "./api";
import { aenderungMelden, type Gegenstand } from "./aenderungen";
import { Laufname } from "./Laufname";
import { SessionLoeschenFrage } from "./SessionLoeschen";
import { ThemaLoeschenFrage } from "./ThemaLoeschen";
import { SessionUmzugFrage } from "./SessionUmzugFrage";
import { DokumentZeile, NotizKnopf, SkizzeKnopf } from "./NichtZugeordnet";
import { VerlinktKontext } from "./Verlinkt";
import { useLeistenzustand } from "./leistenzustand";
import { useSprache, useT } from "./sprache";
import { Icon, type IconName } from "./Icon";
import { SESSION_SYMBOL, THEMA_SYMBOL } from "./inhalt-symbole";
import { useSchliessenDaneben } from "./escape";

type Richtung = "hoch" | "runter";

/** Ticket 187: was die Person gerade mit der Maus zieht. */
interface Gezogen {
  /** "skizze": die Skizze einer Seite, nur innerhalb ihres Themas (Ticket 577). */
  art: "thema" | "ordner" | "notiz" | "dokument" | "session" | "skizze";
  id: string;
}

/**
 * Ticket 187: worauf sie es ablegt. "oben": die oberste Ebene, für Notizen und Dokumente "Nicht zugeordnet". Dort findet
 * die Person sie über den Filter der Suche (Ticket 207).
 */
type Ablageziel = { art: "ordner"; id: string } | { art: "thema"; id: string } | { art: "oben" };

/** Ein Ordner der Leiste. `themaId` null: ein gewöhnlicher, sonst ein Ordner innerhalb dieses Themas (Ticket 577). */
type OrdnerInLeiste = Ordner & { themaId: ThemenOrdner["themaId"] | null };

/** Der Umzug einer Session, der auf die Bestätigung wartet. `themaId` null heisst ohne Thema (Ticket 268). */
interface Umzug {
  id: string;
  themaId: string | null;
  ordnerId: string | null;
  nachbar: Nachbar | null;
}

/**
 * Ticket 667: was die Leiste meldet, wenn ein Eintrag den Ort wechselt. Eine Session oder ein Thema wechselt hier nur den
 * Ordner. Das zeigen allein die Seiten unter "Inhalte", Übersicht und Themenseite sollen sich dafür nicht neu aufbauen.
 */
const GEMELDET: Record<Gezogen["art"], Gegenstand> = { thema: "ordner", ordner: "ordner", session: "ordner", notiz: "notizen", dokument: "quellen", skizze: "skizzen" };

const zielSchluessel = (z: Ablageziel) => (z.art === "oben" ? "oben" : `${z.art}:${z.id}`);

/** Die Klassen der Markierung unter der Maus (Tickets 187 und 251). */
const MARKEN: Record<string, string> = { ja: "ablageziel", nein: "ablage-nein", vor: "ablage-vor", nach: "ablage-nach" };

/** Ticket 187: So viele Tage zurück reicht der Abschnitt "Verlauf". Vom Gründer am 15.12.2026 gewünscht. */
const VERLAUF_TAGE = 30;

/** Ob "Verlauf" aufgeklappt ist, merkt sich der Browser: Die Seitenleiste entsteht bei jedem Öffnen neu. */
const VERLAUF_SPEICHER = "turned.leiste.verlauf";

/** Ein Ziel in der Auswahl "Verschieben nach". */
interface Ziel {
  schluessel: string;
  symbol: IconName;
  name: string;
  waehlen: () => void;
}

/**
 * Reiter "Ordner" der Seitenleiste (Ticket 98, 04-oberflaeche.md, GLOSSARY "Ordner"): alles nach Ort. Ordner beliebig
 * tief, darin Unterordner, Themen, eigene Notizen und Dokumente; Sessions mit ihrer Mitschrift unter ihrem Thema;
 * Sessions ohne Thema wie im Mockup auf oberster Ebene. "Nicht zugeordnet" steht seit Ticket 207 nicht mehr hier, die
 * Suche hat dafür einen Filter. Im Mockup heisst der Reiter
 * "Sessions" und kennt nur Themen in Ordnern; Ordner, Themen, Sessions und der Pfeil zum Verschieben sehen aus wie dort.
 * Jede Zeile hat den Pfeil: Sessions wandern in ein Thema oder auf die oberste Ebene, Ordner wandern in einen anderen Ordner oder auf die oberste Ebene, nie in
 * sich selbst; Notizen in einen Ordner, ein Thema oder unter "Nicht zugeordnet". Ein Unterordner entsteht so: anlegen
 * mit + und mit dem Pfeil hineinschieben, wie das Mockup Themen in Ordner bringt.
 * Umbenennen zeigt das Mockup nicht. Es steht als Stift am Ordner, so unauffällig wie der Pfeil am Thema. Ebenso
 * unauffällig rücken ↑ und ↓ einen Ordner um eine Stelle unter seinen Geschwistern.
 * Tickets 187 und 251: Themen, Ordner, eigene Notizen und Dokumente lassen sich auch mit der Maus ziehen: auf einen
 * Ordner, Notizen und Dokumente auch auf ein Thema, auf die freie Fläche für die oberste Ebene, dazu zwischen zwei
 * Einträge gleicher Art. Sessions gehen nach einer Rückfrage in ein anderes Thema (Ticket 221) oder auf die oberste Ebene (Ticket 268). Für Pfeil und Maus gelten dieselben Regeln, siehe
 * `kannNach`. Ticket 577, entschieden am 27.12.2026 vom Gründer: Auch ein Thema hat Ordner, für seine Sessions, eigenen
 * Notizen und Skizzen. Unter Ordnern und Themen steht der aufklappbare Abschnitt "Verlauf" mit den Sessions der letzten 30 Tage.
 */
export function Ordnerreiter(props: {
  uebersicht: ThemenUebersicht;
  /** Ordner oder Themen haben sich auf dem Server geändert. */
  geaendert: () => void;
  oeffnen: (themaId: string) => void;
  /** Ticket 516: Die Session liegt im Papierkorb. */
  sessionGeloescht: (id: string, name: string) => void;
  /** Ticket 576: Das Thema liegt im Papierkorb. */
  themaGeloescht: (id: string, name: string) => void;
  /** Öffnet eine Session, mit `mitschrift` gleich ihre Mitschrift. */
  sessionOeffnen: (id: string, mitschrift: boolean) => void;
  dokumentOeffnen: (d: Dokument) => void;
  notizOeffnen: (id: string) => void;
  /** Ticket 309: das Plus an einem Thema. Öffnet "Neues Thema" mit dem Ordner des Themas, null oberste Ebene. */
  neuesThema: (ordnerId: string | null) => void;
  /** Ticket 309: das Plus an einer Session. Öffnet "Neue Session" mit ihrem Thema, null "Keine". */
  neueSession: (themaId: string | null) => void;
  /** `zurueck`: nimmt den gemeldeten Schritt zurück, die Meldung zeigt dann "Rückgängig" (Ticket 251). */
  melden: (text: string, stoerung?: boolean, zurueck?: () => void) => void;
}) {
  const t = useT();
  const { ordner, themen } = props.uebersicht;
  const { melden, geaendert } = props;
  /** Ticket 577: die gewöhnlichen Ordner und die innerhalb der Themen. */
  const alleOrdner: OrdnerInLeiste[] = [...ordner.map((o) => ({ ...o, themaId: null })), ...(props.uebersicht.themenOrdner ?? [])];
  const [notizen, setNotizen] = useState<NotizKurz[]>([]);
  const [inOrdnern, setInOrdnern] = useState<Dokument[]>([]);
  const [sessions, setSessions] = useState<InhaltEintrag[]>([]);
  /** Ticket 105: Skizzen aus "Seite skizzieren" mit dem Ort ihres Dokuments. */
  const [skizzen, setSkizzen] = useState<(SkizzeImBaum & { ort: NonNullable<SkizzeImBaum["ort"]> })[]>([]);
  const { skizzeOeffnen } = useContext(VerlinktKontext);
  // Ticket 350: Auf- und Zugeklapptes gilt beim nächsten Öffnen der Seitenleiste wieder.
  const [zugeklappteOrdner, setZugeklappteOrdner] = useLeistenzustand<ReadonlySet<string>>("ordner.zu", new Set());
  const [offeneThemen, setOffeneThemen] = useLeistenzustand<ReadonlySet<string>>("themen.offen", new Set());
  /** Ticket 309: die Sessions, deren Mitschrift aufgeklappt ist. Zu Beginn sind alle zu. */
  const [offeneSessions, setOffeneSessions] = useLeistenzustand<ReadonlySet<string>>("sessions.offen", new Set());
  /**
   * Ticket 309: Wo das Feld für einen neuen Ordner steht und in welchen Oberordner er kommt. `bei` ist der Schlüssel der
   * Zeile, unter der das Feld erscheint, etwa "ordner:<id>". Mit `imThema` entsteht er in diesem Thema (Ticket 577).
   */
  const [neuerOrdner, setNeuerOrdner] = useState<{
    bei: string;
    oberordnerId: string | null;
    imThema: string | null;
  } | null>(null);
  /** Die Zeile, deren Auswahl "Verschieben nach" offen ist, etwa "thema:<id>". */
  const [verschiebenOffenFuer, setVerschiebenOffenFuer] = useState<string | null>(null);
  /** Der Ordner, den die Person zuletzt verschoben hat. Sein Knopf behält den Fokus, damit sie weiterschieben kann. */
  const [verschobenerOrdner, setVerschobenerOrdner] = useState<{ id: string; richtung: Richtung } | null>(null);
  const [gezogen, setGezogen] = useState<Gezogen | null>(null);
  /** Was unter der Maus markiert ist: "ja", "nein", "vor" oder "nach" und der Schlüssel des Elements, etwa "vor notiz:<id>". */
  const [marke, setMarke] = useState<string | null>(null);
  /** Ticket 221: die Session, deren Umzug auf die Bestätigung wartet, und wohin sie soll. */
  const [umzug, setUmzug] = useState<Umzug | null>(null);
  /** Ticket 407: die Session, deren Name gerade von Hand geändert wird. */
  const [sessionUmbenennenId, setSessionUmbenennenId] = useState<string | null>(null);
  /** Ticket 516: die Session, deren Rückfrage zum Löschen offen ist. */
  const [sessionLoeschenId, setSessionLoeschenId] = useState<string | null>(null);
  /** Ticket 576: das Thema, dessen Name gerade geändert wird, und das, dessen Rückfrage zum Löschen offen ist. */
  const [themaUmbenennenId, setThemaUmbenennenId] = useState<string | null>(null);
  const [themaLoeschenId, setThemaLoeschenId] = useState<string | null>(null);
  /** Ticket 251: die Plätze, die die Person ihren Einträgen gab. */
  const [plaetze, setPlaetze] = useState<LeisteReihenfolge>({});

  // Die Seitenleiste entsteht bei jedem Öffnen neu und liest dann frisch, was in den Ordnern liegt.
  const laden = useCallback(async () => {
    const [n, imOrdner, s, sk, p] = await Promise.all([
      notizenLaden(),
      ordnerDokumenteLaden(),
      inhalteLaden("sessions"),
      skizzenLaden(),
      leisteReihenfolgeLaden(),
    ]);
    if (p.ok) setPlaetze(p.wert);
    if (n.ok) setNotizen(n.wert);
    if (sk.ok) setSkizzen(sk.wert.flatMap((x) => (x.ort ? [{ ...x, ort: x.ort }] : [])));
    if (imOrdner.ok) setInOrdnern(imOrdner.wert);
    if (s.ok) setSessions(s.wert);
  }, []);
  useEffect(() => {
    void laden();
  }, [laden]);

  /** Nach jedem Verschieben: Fehler melden und neu lesen. */
  async function nachher(ergebnis: { ok: boolean }) {
    setVerschiebenOffenFuer(null);
    if (!ergebnis.ok) melden(t("fehler.allgemein"), true);
    geaendert();
    await laden();
  }

  const geordnet = <T extends { id: string }>(liste: T[]) => nachPlatz(liste, plaetze, "ende");
  const geordneteSessions = nachPlatz(sessions, plaetze, "anfang");
  /** Die Ordner in einem Ordner. Mit `id` null die obersten, ausserhalb der Themen oder im Thema `themaId`. */
  const unterordner = (id: string | null, themaId: string | null = null) =>
    alleOrdner.filter((o) => o.oberordnerId === id && (id !== null || o.themaId === themaId));

  /** Ticket 577: das Thema, in dem ein Ort liegt, null ausserhalb der Themen. */
  function themaVon(ort: Ablageziel): string | null {
    if (ort.art === "thema") return ort.id;
    return ort.art === "ordner" ? (alleOrdner.find((o) => o.id === ort.id)?.themaId ?? null) : null;
  }

  /** Der Ordner und alle darunter: Dorthin kann er nicht. */
  function teilbaum(id: string): Set<string> {
    const drin = new Set([id]);
    for (let neu = true; neu; ) {
      neu = false;
      for (const o of alleOrdner) {
        if (o.oberordnerId !== null && drin.has(o.oberordnerId) && !drin.has(o.id)) {
          drin.add(o.id);
          neu = true;
        }
      }
    }
    return drin;
  }

  async function ordnerVerschieben(o: OrdnerInLeiste, richtung: Richtung) {
    const geschwister = unterordner(o.oberordnerId, o.themaId);
    const stelle = geschwister.findIndex((g) => g.id === o.id);
    const nachbar = geschwister[richtung === "hoch" ? stelle - 1 : stelle + 1];
    if (!nachbar) return;
    // Die Reihenfolge gilt für alle gewöhnlichen Ordner oder alle des Themas; getauscht werden nur die beiden Geschwister.
    const ids = alleOrdner.filter((x) => x.themaId === o.themaId).map((x) => x.id);
    const a = ids.indexOf(o.id);
    const b = ids.indexOf(nachbar.id);
    ids[a] = nachbar.id;
    ids[b] = o.id;
    setVerschobenerOrdner({ id: o.id, richtung });
    const ergebnis = await ordnerOrdnen(ids);
    if (!ergebnis.ok) melden(t("fehler.allgemein"), true);
    geaendert();
  }

  /** Wo der Eintrag jetzt liegt. Null, wenn es ihn nicht mehr gibt. */
  function ortVon(g: Gezogen): Ablageziel | null {
    const ort = (ordnerId: string | null, themaId: string | null = null): Ablageziel =>
      ordnerId !== null ? { art: "ordner", id: ordnerId } : themaId !== null ? { art: "thema", id: themaId } : { art: "oben" };
    switch (g.art) {
      case "thema": {
        const th = themen.find((x) => x.id === g.id);
        return th ? ort(th.ordnerId) : null;
      }
      case "ordner": {
        const o = alleOrdner.find((x) => x.id === g.id);
        return o ? ort(o.oberordnerId, o.themaId) : null;
      }
      case "notiz": {
        const n = notizen.find((x) => x.id === g.id);
        return n ? ort(n.ordnerId, n.themaId) : null;
      }
      case "dokument": {
        const d = inOrdnern.find((x) => x.id === g.id);
        return d ? ort(d.ordnerId) : null;
      }
      case "session": {
        const s = sessions.find((x) => x.id === g.id);
        return s ? ort(s.ordnerId ?? null, s.themaId) : null;
      }
      case "skizze": {
        const s = skizzen.find((x) => x.id === g.id);
        return s ? ort(s.ort.ordnerId, s.ort.themaId) : null;
      }
    }
  }

  /** Die Einträge einer Art an einem Ort, in der Reihenfolge der Leiste. */
  function reihe(art: Gezogen["art"], ort: Ablageziel): string[] {
    const ordnerId = ort.art === "ordner" ? ort.id : null;
    const themaId = themaVon(ort);
    const ids = (liste: { id: string }[]) => liste.map((x) => x.id);
    if (art === "ordner") return ids(unterordner(ordnerId, themaId));
    if (art === "thema") return ids(geordnet(themen).filter((x) => x.ordnerId === ordnerId));
    if (art === "notiz") return ids(geordnet(notizen).filter((x) => x.ordnerId === ordnerId && x.themaId === themaId));
    if (art === "dokument") return ids(geordnet(inOrdnern).filter((x) => x.ordnerId === ordnerId));
    // Skizzen haben keine eigene Reihenfolge.
    if (art === "skizze") return [];
    return ids(geordneteSessions.filter((x) => x.themaId === themaId && (x.ordnerId ?? null) === ordnerId));
  }

  /**
   * Ob das Gezogene auf dieses Ziel darf, für Maus und Pfeil ➜ (Tickets 187 und 251). "hier": Es liegt schon dort. Die
   * Tabelle aller Arten und Ziele steht im Kommentar von Ticket 251.
   */
  function kannNach(g: Gezogen, ziel: Ablageziel): "ja" | "hier" | "nein" {
    const ort = ortVon(g);
    if (!ort) return "nein";
    if (zielSchluessel(ort) === zielSchluessel(ziel)) return "hier";
    const bleibtImThema = themaVon(ort) === themaVon(ziel);
    if (g.art === "thema") return bleibtImThema ? "ja" : "nein";
    // Ticket 577: Dokumente eines Themas zeigt die Leiste nicht, darum nimmt ein Ordner im Thema keine auf.
    if (g.art === "dokument") return ziel.art === "ordner" && !bleibtImThema ? "nein" : "ja";
    // Ein Ordner geht nie in sich selbst oder einen seiner Unterordner und bleibt in seinem Thema (Ticket 577).
    if (g.art === "ordner") return !bleibtImThema || (ziel.art === "ordner" && teilbaum(g.id).has(ziel.id)) ? "nein" : "ja";
    // Den Ort einer Skizze bestimmt ihr Dokument. Die Person ordnet sie nur innerhalb des Themas.
    if (g.art === "skizze") return bleibtImThema && themaVon(ort) !== null ? "ja" : "nein";
    // Eine Session geht in ein Thema, in einen Ordner oder auf die oberste Ebene, ausserhalb eines Themas mit ihren
    // Lernzielen (Tickets 268 und 340).
    return "ja";
  }

  async function verschieben(g: Gezogen, ziel: Ablageziel): Promise<{ ok: boolean }> {
    const ordnerId = ziel.art === "ordner" ? ziel.id : null;
    const ort = ziel.art === "thema" ? { themaId: ziel.id } : { ordnerId };
    switch (g.art) {
      case "thema":
        return themaAendern(g.id, { ordnerId });
      case "ordner":
        return ordnerAendern(g.id, { oberordnerId: ordnerId });
      case "notiz":
        return notizVerschieben(g.id, ort);
      case "dokument":
        return dokumentEinordnen(g.id, ort);
      case "session":
        return sessionZuordnen(g.id, themaVon(ziel), true, ordnerId);
      case "skizze":
        return skizzeEinordnen(g.id, ordnerId);
    }
  }

  /**
   * Speichert die Reihenfolge von Geschwistern. Bei Ordnern gilt sie für alle gewöhnlichen Ordner oder alle des Themas, die
   * übrigen bleiben.
   */
  function reiheSpeichern(art: Gezogen["art"], ids: string[]): Promise<{ ok: boolean }> {
    if (ids.length === 0 || art === "skizze") return Promise.resolve({ ok: true });
    if (art !== "ordner") return leisteOrdnen(ids);
    const themaId = alleOrdner.find((o) => o.id === ids[0])?.themaId ?? null;
    return ordnerOrdnen([...alleOrdner.filter((o) => o.themaId === themaId).map((o) => o.id).filter((id) => !ids.includes(id)), ...ids]);
  }

  function nameVon(g: Gezogen): string {
    if (g.art === "thema") return themen.find((x) => x.id === g.id)?.name ?? "";
    if (g.art === "ordner") return alleOrdner.find((x) => x.id === g.id)?.name ?? "";
    if (g.art === "dokument") return inOrdnern.find((x) => x.id === g.id)?.dateiname ?? "";
    if (g.art === "session") return sessions.find((x) => x.id === g.id)?.titel ?? "";
    if (g.art === "skizze") return skizzen.find((x) => x.id === g.id)?.titel ?? "";
    return notizen.find((x) => x.id === g.id)?.titel.trim() || t("notiz.unbenannt");
  }

  function abgelegtText(g: Gezogen, ziel: Ablageziel): string {
    const name = nameVon(g);
    if (ziel.art === "ordner") return t("leiste.abgelegt", { name, ziel: alleOrdner.find((x) => x.id === ziel.id)?.name ?? "" });
    if (ziel.art === "thema") return t("leiste.abgelegt", { name, ziel: themen.find((x) => x.id === ziel.id)?.name ?? "" });
    if (g.art === "notiz" || g.art === "dokument") return t("leiste.abgelegt", { name, ziel: t("leiste.nicht_zugeordnet") });
    return t("leiste.abgelegt.oben", { name });
  }

  /**
   * Ticket 221: Die Person hat in der Rückfrage "Verschieben" gewählt. Ohne "Rückgängig": Kopierte Lernziele und neue
   * Kurznummern liessen sich nicht sauber zurücknehmen, darum steht vorher, was geschieht. False, wenn es nicht ging.
   */
  async function sessionUmziehen(u: Umzug): Promise<boolean> {
    const g: Gezogen = { art: "session", id: u.id };
    const ziel: Ablageziel =
      u.ordnerId !== null ? { art: "ordner", id: u.ordnerId } : u.themaId !== null ? { art: "thema", id: u.themaId } : { art: "oben" };
    const alle = reihe("session", ziel);
    // Ohne Nachbar steht sie oben, wie die neueste Session.
    const ids = u.nachbar ? einfuegen(alle, u.id, u.nachbar) : [u.id, ...alle];
    if (!(await verschieben(g, ziel)).ok) return false;
    setUmzug(null);
    melden(abgelegtText(g, ziel));
    const themaId = u.themaId;
    if (themaId !== null) setOffeneThemen((bisher) => new Set([...bisher, themaId]));
    aenderungMelden("sessions");
    await nachher(await reiheSpeichern("session", ids));
    return true;
  }

  /**
   * Legt einen Eintrag an einen Ort, mit `nachbar` neben diesen, sonst ans Ende. Maus und Pfeil ➜ gehen beide hier durch.
   * "Rückgängig" in der Meldung stellt Ort und Reihenfolge von vorher wieder her (Ticket 251).
   */
  async function ablegen(g: Gezogen, ziel: Ablageziel, nachbar: Nachbar | null = null) {
    const vorher = ortVon(g);
    if (!vorher) return;
    const alteReihe = reihe(g.art, vorher);
    const neueReihe = einfuegen(reihe(g.art, ziel), g.id, nachbar);
    const gleicherOrt = zielSchluessel(vorher) === zielSchluessel(ziel);
    if (gleicherOrt && neueReihe.join() === alteReihe.join()) return;
    // Verlässt eine Session ein Thema oder geht sie in eines, fragt erst die Meldung (Tickets 221, 268 und 340). Zwischen
    // Ordnern und oberster Ebene und innerhalb eines Themas (Ticket 577) ändert sich an den Lernzielen nichts, das geht
    // direkt und mit "Rückgängig".
    if (g.art === "session" && themaVon(vorher) !== themaVon(ziel)) {
      setUmzug({
        id: g.id,
        themaId: themaVon(ziel),
        ordnerId: ziel.art === "ordner" ? ziel.id : null,
        nachbar,
      });
      return;
    }
    const setzen = async (ort: Ablageziel, ids: string[]) => {
      const verschoben = gleicherOrt ? { ok: true } : await verschieben(g, ort);
      if (verschoben.ok && !gleicherOrt) aenderungMelden(GEMELDET[g.art]);
      return verschoben.ok ? reiheSpeichern(g.art, ids) : verschoben;
    };
    const ergebnis = await setzen(ziel, neueReihe);
    if (ergebnis.ok) {
      melden(gleicherOrt ? t("leiste.abgelegt.reihenfolge") : abgelegtText(g, ziel), false, () => {
        void setzen(vorher, alteReihe).then(async (zurueck) => {
          if (zurueck.ok) melden(t("leiste.abgelegt.zurueckgenommen"));
          await nachher(zurueck);
        });
      });
    }
    await nachher(ergebnis);
  }

  function ziehenBeenden() {
    setGezogen(null);
    setMarke(null);
  }

  /** Auf welcher Hälfte einer Zeile die Maus steht. Nimmt die Zeile das Gezogene auch auf, zählen nur die Ränder. */
  function stelleUnterMaus(e: DragEvent, nimmtAuf: boolean): Nachbar["stelle"] | null {
    const { top, height } = e.currentTarget.getBoundingClientRect();
    const anteil = (e.clientY - top) / height;
    if (!nimmtAuf) return anteil < 0.5 ? "vor" : "nach";
    return anteil < 0.25 ? "vor" : anteil > 0.75 ? "nach" : null;
  }

  /**
   * Macht eine Zeile ziehbar und zum Platz für Einträge gleicher Art: Die obere Hälfte heisst davor, die untere dahinter
   * (Ticket 251). Ein Ordner nimmt in der Mitte einen anderen Ordner auf, dort zählen nur seine Ränder.
   */
  const ziehbar = (g: Gezogen) => {
    const platz = (e: DragEvent): { ort: Ablageziel; nachbar: Nachbar } | null => {
      if (gezogen?.art !== g.art || gezogen.id === g.id || g.art === "skizze") return null;
      const ort = ortVon(g);
      const stelle = stelleUnterMaus(e, g.art === "ordner");
      return ort && stelle && kannNach(gezogen, ort) !== "nein" ? { ort, nachbar: { id: g.id, stelle } } : null;
    };
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        // Firefox zieht nur, wenn Daten gesetzt sind.
        e.dataTransfer.setData("text/plain", g.id);
        setGezogen(g);
      },
      onDragEnd: ziehenBeenden,
      onDragOver: (e: DragEvent) => {
        const p = platz(e);
        if (!p) return;
        e.stopPropagation();
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setMarke(`${p.nachbar.stelle} ${g.art}:${g.id}`);
      },
      onDrop: (e: DragEvent) => {
        const p = platz(e);
        if (!p || !gezogen) return;
        e.stopPropagation();
        e.preventDefault();
        ziehenBeenden();
        void ablegen(gezogen, p.ort, p.nachbar);
      },
    };
  };

  /** Macht ein Element zum Ziel. Darf das Gezogene nicht dorthin, nimmt das Element es nicht an und reicht es nicht weiter. */
  const ablage = (ziel: Ablageziel) => ({
    onDragOver: (e: DragEvent) => {
      if (!gezogen) return;
      e.stopPropagation();
      const erlaubt = kannNach(gezogen, ziel);
      setMarke(erlaubt === "hier" ? null : `${erlaubt} ${zielSchluessel(ziel)}`);
      if (erlaubt !== "ja") return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    onDrop: (e: DragEvent) => {
      if (!gezogen) return;
      e.stopPropagation();
      e.preventDefault();
      ziehenBeenden();
      if (kannNach(gezogen, ziel) === "ja") void ablegen(gezogen, ziel);
    },
  });

  /** Die Klasse eines Elements, mit der Markierung, wenn das Gezogene gerade darauf, davor oder dahinter läge. */
  const mitMarke = (klasse: string, schluessel: string) => {
    const [wie, wo] = marke?.split(" ") ?? [];
    return wie !== undefined && wo === schluessel ? `${klasse} ${MARKEN[wie] ?? ""}` : klasse;
  };

  function umschalten(menge: ReadonlySet<string>, id: string): Set<string> {
    const neu = new Set(menge);
    if (neu.has(id)) neu.delete(id);
    else neu.add(id);
    return neu;
  }

  /** Ticket 309: "Verschieben" ist ein Punkt im Menü hinter den drei Punkten. Ohne mögliches Ziel fehlt er. */
  function verschiebenPunkt(schluessel: string, label: string, ziele: Ziel[]): MenuePunkt[] {
    if (ziele.length === 0) return [];
    return [
      {
        name: label,
        symbol: "drive_file_move",
        tun: () => {
          setVerschiebenOffenFuer(schluessel);
        },
      },
    ];
  }

  /** Ticket 309: das Feld für einen neuen Ordner, unter der Zeile `bei`. */
  function neuerOrdnerFeld(bei: string) {
    if (neuerOrdner?.bei !== bei) return null;
    const { oberordnerId: ziel, imThema } = neuerOrdner;
    return (
      <NameFeld
        name=""
        label={t("leiste.ordnername")}
        fertigLabel={t("leiste.ordner_anlegen")}
        abbrechen={() => {
          setNeuerOrdner(null);
        }}
        fertig={async (name) => {
          setNeuerOrdner(null);
          const ergebnis = await ordnerAnlegen(name, ziel, imThema);
          if (!ergebnis.ok) {
            melden(t("fehler.allgemein"), true);
            return;
          }
          if (imThema !== null) setOffeneThemen((bisher) => new Set([...bisher, imThema]));
          melden(t(imThema === null ? "leiste.ordner_angelegt" : "leiste.ordner_im_thema_angelegt", { name }));
          if (ziel !== null) setZugeklappteOrdner((bisher) => { const neu = new Set(bisher); neu.delete(ziel); return neu; });
          aenderungMelden("ordner");
          geaendert();
        }}
      />
    );
  }

  function verschiebenAuswahl(schluessel: string, ziele: Ziel[]) {
    if (verschiebenOffenFuer !== schluessel) return null;
    return (
      <div className="auswahl">
        <span className="klein leise">{t("leiste.verschieben_nach")}</span>
        {ziele.map((z) => (
          <button
            key={z.schluessel}
            type="button"
            onClick={() => {
              setVerschiebenOffenFuer(null);
              z.waehlen();
            }}
          >
            <Icon name={z.symbol} groesse={16} className="leise-symbol" /> {z.name}
          </button>
        ))}
      </div>
    );
  }

  /**
   * Die Ziele des Pfeils ➜: dieselben Orte wie mit der Maus, von den Ordnern innerhalb der Themen nur die des eigenen
   * Themas (Ticket 577). `obenName`: wie die oberste Ebene bei dieser Art heisst.
   */
  function zieleVon(g: Gezogen, obenName: string): Ziel[] {
    const ort = ortVon(g);
    const eigenesThema = ort && themaVon(ort);
    const orte: (Omit<Ziel, "waehlen"> & { ziel: Ablageziel })[] = [
      ...[...alleOrdner.filter((o) => o.themaId !== null && o.themaId === eigenesThema), ...alleOrdner.filter((o) => o.themaId === null)].map((o) => ({ schluessel: o.id, symbol: "folder" as const, name: o.name, ziel: { art: "ordner" as const, id: o.id } })),
      ...geordnet(themen).map((th) => ({ schluessel: th.id, symbol: THEMA_SYMBOL, name: th.name, ziel: { art: "thema" as const, id: th.id } })),
      { schluessel: "oben", symbol: "folder_off", name: obenName, ziel: { art: "oben" } },
    ];
    return orte
      .filter(({ ziel }) => kannNach(g, ziel) === "ja")
      .map(({ ziel, ...rest }) => ({ ...rest, waehlen: () => void ablegen(g, ziel) }));
  }

  function notizZeile(n: NotizKurz) {
    const schluessel = `notiz:${n.id}`;
    const ziele = zieleVon({ art: "notiz", id: n.id }, t("leiste.nicht_zugeordnet"));
    return (
      <div key={n.id} className="leiste-notiz">
        <div className={mitMarke("zeile", schluessel)} {...ziehbar({ art: "notiz", id: n.id })}>
          <NotizKnopf notiz={n} oeffnen={props.notizOeffnen} />
          <ZeilenAktionen name={n.titel} punkte={verschiebenPunkt(schluessel, t("leiste.notiz_verschieben"), ziele)} />
        </div>
        {verschiebenAuswahl(schluessel, ziele)}
      </div>
    );
  }

  /** Ticket 577: Die Skizze einer Seite lässt sich in die Ordner ihres Themas legen. Ohne Thema steht sie beim Dokument. */
  function skizzeZeile(s: { id: string; titel: string; ort: { themaId: string | null } }) {
    const schluessel = `skizze:${s.id}`;
    const ziele = zieleVon({ art: "skizze", id: s.id }, "");
    return (
      <div key={s.id} className="leiste-notiz">
        <div className="zeile" {...(s.ort.themaId === null ? {} : ziehbar({ art: "skizze", id: s.id }))}>
          <SkizzeKnopf skizze={s} oeffnen={skizzeOeffnen} />
          <ZeilenAktionen name={s.titel} punkte={verschiebenPunkt(schluessel, t("leiste.skizze_verschieben"), ziele)} />
        </div>
        {verschiebenAuswahl(schluessel, ziele)}
      </div>
    );
  }

  function dokumentZeile(d: Dokument) {
    return (
      <div key={d.id} className={mitMarke("", `dokument:${d.id}`)} {...ziehbar({ art: "dokument", id: d.id })}>
        <DokumentZeile
          dokument={d}
          themen={themen}
          ordner={ordner}
          oeffnen={props.dokumentOeffnen}
          geaendert={() => {
            geaendert();
            void laden();
          }}
          melden={melden}
        />
      </div>
    );
  }

  /** Ticket 407: speichert den Namen von Hand. Die offene Session liest ihn danach neu. */
  async function sessionUmbenennen(s: InhaltEintrag, eingabe: string) {
    setSessionUmbenennenId(null);
    const neu = eingabe.trim();
    if (neu === "" || neu === s.titel) return;
    const ergebnis = await sessionUmbenennenAnfrage(s.id, neu);
    if (!ergebnis.ok) melden(t("fehler.allgemein"), true);
    await laden();
    aenderungMelden("sessions");
  }

  function sessionZeilen(s: InhaltEintrag, ohneThema: boolean) {
    const schluessel = `session:${s.id}`;
    const ziele = zieleVon({ art: "session", id: s.id }, t("leiste.oberste_ebene"));
    const themaName = (id: string | null) => themen.find((x) => x.id === id)?.name ?? "";
    const offen = offeneSessions.has(s.id);
    return (
      <div
        key={s.id}
        className={mitMarke("leiste-session", schluessel)}
        title={ohneThema ? t("leiste.session_ohne_thema") : undefined}
        {...ziehbar({ art: "session", id: s.id })}
      >
        {sessionUmbenennenId === s.id ? (
          <NameFeld
            name={s.titel}
            label={t("leiste.session_umbenennen")}
            fertigLabel={t("leiste.ordner_umbenennen_fertig")}
            abbrechen={() => {
              setSessionUmbenennenId(null);
            }}
            fertig={(neu) => sessionUmbenennen(s, neu)}
          />
        ) : (
        <div className="zeile mit-pfeil">
          <button
            type="button"
            className="session-name"
            onClick={() => {
              props.sessionOeffnen(s.id, false);
            }}
          >
            <Icon name={SESSION_SYMBOL} groesse={15} className="leise-symbol" />
            <span className="text"><Laufname>{s.titel}</Laufname></span>
          </button>
          <Pfeil
            offen={offen}
            label={t("leiste.session_aufklappen", { name: s.titel })}
            umschalten={() => {
              setOffeneSessions((bisher) => umschalten(bisher, s.id));
            }}
          />
          <ZeilenAktionen
            name={s.titel}
            punkte={[
              {
                name: t("leiste.session_umbenennen"),
                symbol: "edit",
                tun: () => {
                  setSessionUmbenennenId(s.id);
                },
              },
              ...verschiebenPunkt(schluessel, t("leiste.session_ort"), ziele),
              {
                name: t("leiste.session_loeschen"),
                symbol: "delete",
                tun: () => {
                  setSessionLoeschenId(s.id);
                },
              },
            ]}
            plus={{
              name: t("leiste.plus_session"),
              tun: () => {
                props.neueSession(s.themaId);
              },
            }}
          />
        </div>
        )}
        {neuerOrdnerFeld(schluessel)}
        {sessionLoeschenId === s.id && (
          <SessionLoeschenFrage
            id={s.id}
            abbrechen={() => {
              setSessionLoeschenId(null);
            }}
            geloescht={() => {
              setSessionLoeschenId(null);
              props.sessionGeloescht(s.id, s.titel);
              void laden();
            }}
          />
        )}
        {verschiebenAuswahl(schluessel, ziele)}
        {umzug?.id === s.id && (
          <SessionUmzugFrage
            key={umzug.ordnerId ?? umzug.themaId ?? "oben"}
            session={{ id: s.id, name: s.titel }}
            thema={themaName(s.themaId)}
            ziel={
              umzug.themaId !== null
                ? themaName(umzug.themaId)
                : umzug.ordnerId !== null
                  ? (ordner.find((o) => o.id === umzug.ordnerId)?.name ?? "")
                  : t("leiste.oberste_ebene")
            }
            nachOben={umzug.themaId === null}
            inOrdner={umzug.themaId === null && umzug.ordnerId !== null}
            abbrechen={() => {
              setUmzug(null);
            }}
            bestaetigen={() => sessionUmziehen(umzug)}
          />
        )}
        {offen && (
        <div className="zeile leiste-mitschrift">
          <button
            type="button"
            aria-label={t("leiste.mitschrift_oeffnen", { name: s.titel })}
            onClick={() => {
              props.sessionOeffnen(s.id, true);
            }}
          >
            <Icon name="description" groesse={15} className="leise-symbol" />
            <span className="text">{t("mitschrift.name")}</span>
          </button>
        </div>
        )}
      </div>
    );
  }

  /** Ticket 576: Die offene Themenseite liest den Namen danach neu. */
  async function themaUmbenennen(thema: ThemaKurz, eingabe: string) {
    setThemaUmbenennenId(null);
    const neu = eingabe.trim();
    if (neu === "" || neu === thema.name) return;
    const ergebnis = await themaAendern(thema.id, { name: neu });
    await nachher(ergebnis);
    if (ergebnis.ok) aenderungMelden("themen");
  }

  function themaKnoten(thema: ThemaKurz) {
    const schluessel = `thema:${thema.id}`;
    const offen = offeneThemen.has(thema.id);
    const ziele = zieleVon({ art: "thema", id: thema.id }, t("leiste.ohne_ordner"));
    // Ticket 577: zuerst die Ordner des Themas, dann was in keinem davon liegt.
    const inhalt = [
      ...unterordner(null, thema.id).map(ordnerKnoten),
      ...geordneteSessions.filter((s) => s.themaId === thema.id && !s.ordnerId).map((s) => sessionZeilen(s, false)),
      ...geordnet(notizen).filter((n) => n.themaId === thema.id && n.ordnerId === null).map(notizZeile),
      ...skizzen.filter((s) => s.ort.themaId === thema.id && s.ort.ordnerId === null).map(skizzeZeile),
    ];
    return (
      <div key={thema.id} className={mitMarke("leiste-thema", schluessel)} {...ablage({ art: "thema", id: thema.id })}>
        {themaUmbenennenId === thema.id ? (
          <NameFeld
            name={thema.name}
            label={t("thema.umbenennen")}
            fertigLabel={t("leiste.ordner_umbenennen_fertig")}
            abbrechen={() => {
              setThemaUmbenennenId(null);
            }}
            fertig={(neu) => themaUmbenennen(thema, neu)}
          />
        ) : (
        <div className="zeile mit-pfeil" {...ziehbar({ art: "thema", id: thema.id })}>
          <button type="button" className="thema-name" onClick={() => { props.oeffnen(thema.id); }}>
            <Icon name={THEMA_SYMBOL} groesse={15} className="leise-symbol" />
            <span className="text"><Laufname>{thema.name}</Laufname></span>
          </button>
          {inhalt.length > 0 && (
            <Pfeil
              offen={offen}
              label={t("leiste.sessions_zeigen")}
              umschalten={() => {
                setOffeneThemen((bisher) => umschalten(bisher, thema.id));
              }}
            />
          )}
          <ZeilenAktionen
            name={thema.name}
            punkte={[
              {
                name: t("thema.umbenennen"),
                symbol: "edit",
                tun: () => {
                  setThemaUmbenennenId(thema.id);
                },
              },
              ...verschiebenPunkt(schluessel, t("leiste.verschieben"), ziele),
              {
                name: t("leiste.ordner_im_thema"),
                symbol: "create_new_folder",
                tun: () => {
                  setNeuerOrdner({ bei: schluessel, oberordnerId: null, imThema: thema.id });
                },
              },
              {
                name: t("leiste.thema_loeschen"),
                symbol: "delete",
                tun: () => {
                  setThemaLoeschenId(thema.id);
                },
              },
            ]}
            plus={{
              name: t("leiste.plus_thema"),
              tun: () => {
                props.neuesThema(thema.ordnerId);
              },
            }}
          />
        </div>
        )}
        {neuerOrdnerFeld(schluessel)}
        {themaLoeschenId === thema.id && (
          <ThemaLoeschenFrage
            id={thema.id}
            abbrechen={() => {
              setThemaLoeschenId(null);
            }}
            geloescht={() => {
              setThemaLoeschenId(null);
              props.themaGeloescht(thema.id, thema.name);
              void laden();
            }}
          />
        )}
        {verschiebenAuswahl(schluessel, ziele)}
        {offen && (
          <div className="ordner-inhalt">{inhalt}</div>
        )}
      </div>
    );
  }

  function ordnerKnoten(o: OrdnerInLeiste): ReactNode {
    const schluessel = `ordner:${o.id}`;
    const ziele = zieleVon({ art: "ordner", id: o.id }, t("leiste.oberste_ebene"));
    const geschwister = unterordner(o.oberordnerId, o.themaId);
    const stelle = geschwister.findIndex((g) => g.id === o.id);
    const inhalt = [
      ...unterordner(o.id).map(ordnerKnoten),
      ...geordnet(themen).filter((th) => th.ordnerId === o.id).map(themaKnoten),
      // Ticket 340: Sessions ohne Thema neben den Themen des Ordners. Ticket 577: im Thema dessen Sessions.
      ...geordneteSessions.filter((s) => s.ordnerId === o.id).map((s) => sessionZeilen(s, o.themaId === null)),
      ...geordnet(notizen).filter((n) => n.ordnerId === o.id).map(notizZeile),
      ...skizzen.filter((s) => s.ort.ordnerId === o.id).map(skizzeZeile),
      ...geordnet(inOrdnern)
        .filter((d) => d.ordnerId === o.id)
        .map((d) => (
          <div key={d.id} className="leiste-dokument">
            {dokumentZeile(d)}
          </div>
        )),
    ];
    return (
      <OrdnerZeile
        key={o.id}
        ordner={o}
        imThema={o.themaId !== null}
        stelle={stelle}
        hoch={stelle > 0 ? () => void ordnerVerschieben(o, "hoch") : null}
        runter={stelle < geschwister.length - 1 ? () => void ordnerVerschieben(o, "runter") : null}
        fokus={verschobenerOrdner?.id === o.id ? verschobenerOrdner.richtung : null}
        offen={!zugeklappteOrdner.has(o.id)}
        umschalten={() => {
          setZugeklappteOrdner((bisher) => umschalten(bisher, o.id));
        }}
        verschieben={verschiebenPunkt(schluessel, t("leiste.ordner_verschieben"), ziele)}
        verschiebenAuswahl={verschiebenAuswahl(schluessel, ziele)}
        unterordner={() => {
          setNeuerOrdner({ bei: `${schluessel} innen`, oberordnerId: o.id, imThema: o.themaId });
        }}
        neuerOrdner={() => {
          setNeuerOrdner({ bei: schluessel, oberordnerId: o.oberordnerId, imThema: o.themaId });
        }}
        neuerOrdnerFeld={neuerOrdnerFeld(schluessel)}
        neuerUnterordnerFeld={neuerOrdnerFeld(`${schluessel} innen`)}
        umbenannt={() => {
          aenderungMelden("ordner");
          geaendert();
        }}
        geloescht={() => {
          aenderungMelden("ordner");
          geaendert();
          void laden();
        }}
        melden={melden}
        klasse={mitMarke("leiste-ordner", schluessel)}
        ziehen={ziehbar({ art: "ordner", id: o.id })}
        ablage={ablage({ art: "ordner", id: o.id })}
      >
        {inhalt}
      </OrdnerZeile>
    );
  }

  return (
    <div className={mitMarke("ordner-baum", "oben")} {...ablage({ art: "oben" })}>
      {unterordner(null).map(ordnerKnoten)}
      {geordnet(themen).filter((th) => th.ordnerId === null).map(themaKnoten)}
      {geordneteSessions.filter((s) => s.themaId === null && !s.ordnerId).map((s) => sessionZeilen(s, true))}
      {/* Ticket 309: Ohne Ordner und Themen gibt es keine Zeile mit Plus. Dann legen zwei Links das Erste an.
          Ticket 480, entschieden am 24.12.2026 vom Gründer: "Ersten Ordner oder erstes Thema erstellen". */}
      {themen.length === 0 && ordner.length === 0 && (
        <p className="klein leise leer">
          {t("leiste.leer.anfang")}{" "}
          <button type="button" className="link leer-link" onClick={() => { setNeuerOrdner({ bei: "leer", oberordnerId: null, imThema: null }); }}>
            {t("leiste.neu.ordner")}
          </button>{" "}
          {t("leiste.leer.mitte")}{" "}
          <button type="button" className="link leer-link" onClick={() => { props.neuesThema(null); }}>
            {t("leiste.neu.thema")}
          </button>
          {t("leiste.leer.ende") && ` ${t("leiste.leer.ende")}`}
        </p>
      )}
      {/* Ticket 494: Das Plus für Ordner steht an einem Ordner. Den ersten legt dieser Link an, auch wenn es schon Themen gibt. */}
      {themen.length > 0 && ordner.length === 0 && (
        <p className="klein leise leer">
          <button type="button" className="link leer-link" onClick={() => { setNeuerOrdner({ bei: "leer", oberordnerId: null, imThema: null }); }}>
            {t("leiste.erster_ordner")}
          </button>
        </p>
      )}
      {neuerOrdnerFeld("leer")}
      <Verlauf sessions={sessions} oeffnen={(id) => { props.sessionOeffnen(id, false); }} />
    </div>
  );
}

/**
 * Ticket 187: der Abschnitt "Verlauf" unter Ordnern und Themen. Aufgeklappt zeigt er die Sessions, die in den letzten
 * 30 Tagen angelegt wurden, neueste zuerst, mit Thema und Tag. Ein Klick öffnet die Session. Ohne solche Sessions fehlt er.
 */
function Verlauf(props: { sessions: InhaltEintrag[]; oeffnen: (id: string) => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [offen, setOffen] = useState(() => localStorage.getItem(VERLAUF_SPEICHER) === "offen");
  // Die Grenze steht beim Öffnen der Seitenleiste fest. So bleibt die Liste ruhig, solange die Leiste offen ist.
  const [ab] = useState(() => Date.now() - VERLAUF_TAGE * 24 * 60 * 60 * 1000);
  const letzte = props.sessions
    .flatMap((s) => (s.session && Date.parse(s.session.datum) >= ab ? [{ id: s.id, titel: s.titel, ort: s.ort, datum: s.session.datum }] : []))
    .sort((a, b) => b.datum.localeCompare(a.datum));
  if (letzte.length === 0) return null;
  const tag = new Intl.DateTimeFormat(sprache, { day: "numeric", month: "short" });
  return (
    <section className="inhalte-gruppe leiste-verlauf" aria-label={t("leiste.verlauf")}>
      <button
        type="button"
        className="leiste-titel leiste-fehler-kopf"
        aria-expanded={offen}
        title={t("leiste.verlauf.hilfe")}
        onClick={() => {
          localStorage.setItem(VERLAUF_SPEICHER, offen ? "zu" : "offen");
          setOffen(!offen);
        }}
      >
        <span>{t("leiste.verlauf")}</span>
        <span className="anzahl">{String(letzte.length)}</span>
        <Icon name={offen ? "expand_more" : "chevron_right"} groesse={18} />
      </button>
      {offen && (
        <ul>
          {letzte.map((s) => (
            <li key={s.id} className="zeile">
              <button
                type="button"
                className="verlauf-eintrag"
                onClick={() => {
                  props.oeffnen(s.id);
                }}
              >
                <span className="verlauf-name">
                  <Icon name={SESSION_SYMBOL} groesse={15} className="leise-symbol" />
                  <span className="text"><Laufname>{s.titel}</Laufname></span>
                </span>
                <span className="klein leise">{[s.ort, tag.format(new Date(s.datum))].filter((x) => x !== "").join(" · ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Ein Ordner mit seinem Inhalt, auf- und zuklappbar, mit Stift zum Umbenennen, ↑ ↓ zum Umsortieren, dem Pfeil und ⤓,
 * das ihn "Als MD und PNG" als ZIP herunterlädt, wie "Als MD und PNG" an einer Notiz. Ticket 190: × legt ihn nach einer
 * Rückfrage samt Inhalt in den Papierkorb, wie × an einem Dokument (Ticket 189).
 */
function OrdnerZeile(props: {
  ordner: Ordner;
  /** Ticket 577: ein Ordner innerhalb eines Themas. Er enthält Sessions, Notizen und Skizzen, keine Themen. */
  imThema: boolean;
  stelle: number;
  /** Rückt den Ordner eine Stelle nach oben. Null beim ersten Ordner. */
  hoch: (() => void) | null;
  /** Rückt den Ordner eine Stelle nach unten. Null beim letzten Ordner. */
  runter: (() => void) | null;
  /** Gerade verschoben: Dieser Knopf bekommt den Fokus zurück, oder der andere, wenn der Ordner am Rand ankam. */
  fokus: Richtung | null;
  offen: boolean;
  umschalten: () => void;
  /** Ticket 309: der Punkt "Verschieben" im Menü, leer ohne Ziel. */
  verschieben: MenuePunkt[];
  verschiebenAuswahl: ReactNode;
  /** Ticket 309: öffnet das Feld für einen Unterordner, ein Punkt im Menü. */
  unterordner: () => void;
  /** Ticket 309: das Plus, ein neuer Ordner neben diesem. */
  neuerOrdner: () => void;
  neuerOrdnerFeld: ReactNode;
  neuerUnterordnerFeld: ReactNode;
  umbenannt: () => void;
  /** Ticket 190: Der Ordner liegt jetzt im Papierkorb. */
  geloescht: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  /** Die Klasse des Ordners, beim Ziehen mit der Markierung (Tickets 187 und 251). */
  klasse: string;
  /** Macht die Zeile des Ordners ziehbar und zum Platz für andere Ordner (Tickets 187 und 251). */
  ziehen: HTMLAttributes<HTMLDivElement>;
  /** Ticket 187: macht den Ordner samt Inhalt zum Ziel. */
  ablage: { onDragOver: (e: DragEvent) => void; onDrop: (e: DragEvent) => void };
  children: ReactNode[];
}) {
  const t = useT();
  const [name, setName] = useState<string | null>(null);
  const [loeschenOffen, setLoeschenOffen] = useState(false);

  async function umbenennen(eingabe: string) {
    const neu = eingabe.trim();
    setName(null);
    if (neu === "" || neu === props.ordner.name) return;
    const ergebnis = await ordnerAendern(props.ordner.id, { name: neu });
    if (!ergebnis.ok) props.melden(t("fehler.allgemein"), true);
    props.umbenannt();
  }

  async function loeschen() {
    setLoeschenOffen(false);
    const ergebnis = await ordnerLoeschen(props.ordner.id);
    if (!ergebnis.ok) {
      props.melden(t("loeschen.fehler"), true);
      return;
    }
    props.melden(t("leiste.ordner_geloescht", { name: props.ordner.name }));
    props.geloescht();
  }

  const punkte: MenuePunkt[] = [
    {
      name: t("leiste.ordner_umbenennen"),
      symbol: "edit",
      tun: () => {
        setName(props.ordner.name);
      },
    },
    { name: t("leiste.unterordner"), symbol: "create_new_folder", tun: props.unterordner },
    ...(props.hoch ? [{ name: t("leiste.ordner_nach_oben"), symbol: "arrow_upward" as const, tun: props.hoch }] : []),
    ...(props.runter ? [{ name: t("leiste.ordner_nach_unten"), symbol: "arrow_downward" as const, tun: props.runter }] : []),
    ...props.verschieben,
    { name: t("leiste.ordner_md_png"), symbol: "download", href: ordnerObsidianPfad(props.ordner.id) },
    {
      name: t("leiste.ordner_loeschen"),
      symbol: "delete",
      tun: () => {
        setLoeschenOffen(true);
      },
    },
  ];

  return (
    <div className={props.klasse} {...props.ablage}>
      {name === null ? (
        <div className="zeile" {...props.ziehen}>
          {/* Ticket 309: Der Pfeil steht direkt rechts vom Namen, wie in den Seitenleisten von Claude und ChatGPT. */}
          <button type="button" className="ordner-name" aria-expanded={props.offen} onClick={props.umschalten}>
            <Icon name={props.offen ? "folder_open" : "folder"} groesse={17} className="leise-symbol" />
            <span className="text"><Laufname>{props.ordner.name}</Laufname></span>
            <Icon name={props.offen ? "expand_more" : "chevron_right"} groesse={16} className="leise-symbol" />
            <span className="anzahl">{String(props.children.length)}</span>
          </button>
          <ZeilenAktionen
            name={props.ordner.name}
            punkte={punkte}
            plus={{ name: t("leiste.plus_ordner"), tun: props.neuerOrdner }}
          />
        </div>
      ) : (
        <NameFeld
          name={name}
          label={t("leiste.ordner_umbenennen")}
          fertigLabel={t("leiste.ordner_umbenennen_fertig")}
          abbrechen={() => {
            setName(null);
          }}
          fertig={async (neu) => {
            setName(neu);
            await umbenennen(neu);
          }}
        />
      )}
      {loeschenOffen && (
        <div className="rueckfrage" role="alertdialog" aria-label={t("leiste.ordner_loeschen")}>
          <span className="klein">{t(props.imThema ? "leiste.ordner_im_thema_loeschen_frage" : "leiste.ordner_loeschen_frage", { name: props.ordner.name })}</span>
          <div className="rueckfrage-knoepfe">
            <button
              type="button"
              className="neben"
              onClick={() => {
                setLoeschenOffen(false);
              }}
            >
              {t("loeschen.abbrechen")}
            </button>
            <button type="button" className="loeschen" onClick={() => void loeschen()}>
              {t("loeschen")}
            </button>
          </div>
        </div>
      )}
      {props.verschiebenAuswahl}
      {props.offen && (
        <div className="ordner-inhalt">
          {props.neuerUnterordnerFeld}
          {props.children.length === 0 ? <span className="klein leise">{t(props.imThema ? "leiste.ordner_im_thema_leer" : "leiste.ordner_leer")}</span> : props.children}
        </div>
      )}
      {props.neuerOrdnerFeld}
    </div>
  );
}

/** Ticket 309: ein Punkt im Menü hinter den drei Punkten, eine Aktion oder ein Download. */
type MenuePunkt = { name: string; symbol: IconName } & ({ tun: () => void } | { href: string });

/** Ticket 309: der Pfeil zum Auf- und Zuklappen, direkt rechts vom Namen. */
function Pfeil(props: { offen: boolean; label: string; umschalten: () => void }) {
  return (
    <button
      type="button"
      className="symbol leise-symbol pfeil"
      title={props.label}
      aria-label={props.label}
      aria-expanded={props.offen}
      onClick={props.umschalten}
    >
      <Icon name={props.offen ? "expand_more" : "chevron_right"} groesse={16} />
    </button>
  );
}

/**
 * Ticket 309, entschieden am 21.12.2026 vom Gründer, wie in den Seitenleisten von Claude und ChatGPT: rechts in der Zeile
 * drei Punkte mit den Aktionen der Zeile und rechts davon ein Plus, das etwas derselben Art an derselben Stelle anlegt.
 * Beide erscheinen erst, wenn die Maus über der Zeile ist oder ein Knopf darin den Fokus hat (stil.css).
 */
export function ZeilenAktionen(props: { name: string; punkte: MenuePunkt[]; plus?: { name: string; tun: () => void } }) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const huelle = useRef<HTMLDivElement>(null);
  useSchliessenDaneben(
    offen,
    () => huelle.current,
    () => {
      setOffen(false);
    },
  );
  if (props.punkte.length === 0 && !props.plus) return null;
  return (
    <div ref={huelle} className={offen ? "zeilen-aktionen offen" : "zeilen-aktionen"}>
      {props.punkte.length > 0 && (
        <button
          type="button"
          className="symbol leise-symbol"
          title={t("leiste.mehr")}
          aria-label={t("leiste.mehr_fuer", { name: props.name })}
          aria-haspopup="menu"
          aria-expanded={offen}
          onClick={() => {
            setOffen(!offen);
          }}
        >
          <Icon name="more_horiz" groesse={18} />
        </button>
      )}
      {props.plus && (
        <button type="button" className="symbol leise-symbol" title={props.plus.name} aria-label={props.plus.name} onClick={props.plus.tun}>
          <Icon name="add" groesse={18} />
        </button>
      )}
      {offen && (
        <div className="zeilen-menue" role="menu" aria-label={props.name}>
          {props.punkte.map((p) =>
            "href" in p ? (
              <a key={p.name} role="menuitem" href={p.href} download onClick={() => { setOffen(false); }}>
                <Icon name={p.symbol} groesse={16} className="leise-symbol" /> {p.name}
              </a>
            ) : (
              <button
                key={p.name}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOffen(false);
                  p.tun();
                }}
              >
                <Icon name={p.symbol} groesse={16} className="leise-symbol" /> {p.name}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** Ticket 309: Feld für den Namen eines Ordners, höchstens 50 Zeichen. Enter legt an oder benennt um, Escape bricht ab. */
function NameFeld(props: { name: string; label: string; fertigLabel: string; fertig: (name: string) => Promise<void> | void; abbrechen: () => void }) {
  const t = useT();
  const [name, setName] = useState(props.name);
  const voll = name.length >= LEISTENNAME_MAX;
  return (
    <form
      className="ordner-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() === "") {
          props.abbrechen();
          return;
        }
        void props.fertig(name.trim());
      }}
    >
      <input
        autoFocus
        value={name}
        maxLength={LEISTENNAME_MAX}
        placeholder={props.label}
        aria-label={props.label}
        aria-describedby={voll ? "leistenname-voll" : undefined}
        onChange={(e) => {
          setName(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          props.abbrechen();
        }}
      />
      <button type="submit" className="dunkel" title={props.fertigLabel} aria-label={props.fertigLabel}>
        <Icon name="check" groesse={18} />
      </button>
      {voll && (
        <span id="leistenname-voll" className="klein leise leistenname-voll">
          {t("leiste.name_max", { n: String(LEISTENNAME_MAX) })}
        </span>
      )}
    </form>
  );
}
