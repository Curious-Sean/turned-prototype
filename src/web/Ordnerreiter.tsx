import { useCallback, useContext, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import type { Dokument, InhaltEintrag, NotizKurz, Ordner, SkizzeImBaum, ThemaKurz, ThemenUebersicht } from "../shared/schemas";
import {
  dokumentEinordnen,
  inhalteLaden,
  notizenLaden,
  notizVerschieben,
  ordnerAendern,
  ordnerDokumenteLaden,
  ordnerLoeschen,
  ordnerObsidianPfad,
  ordnerOrdnen,
  skizzenLaden,
  themaAendern,
} from "./api";
import { DokumentZeile, NotizKnopf, SkizzeKnopf } from "./NichtZugeordnet";
import { VerlinktKontext } from "./Verlinkt";
import { useSprache, useT } from "./sprache";
import { Icon, type IconName } from "./Icon";

type Richtung = "hoch" | "runter";

/** Ticket 187: was die Person gerade mit der Maus zieht. */
interface Gezogen {
  art: "thema" | "ordner" | "notiz" | "dokument";
  id: string;
}

/**
 * Ticket 187: worauf sie es ablegt. "oben": die oberste Ebene, für Notizen und Dokumente "Nicht zugeordnet". Dort findet
 * die Person sie über den Filter der Suche (Ticket 207).
 */
type Ablageziel = { art: "ordner"; id: string } | { art: "thema"; id: string } | { art: "oben" };

const zielSchluessel = (z: Ablageziel) => (z.art === "oben" ? "oben" : `${z.art}:${z.id}`);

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
 * Jede Zeile ausser Sessions hat den Pfeil: Ordner wandern in einen anderen Ordner oder auf die oberste Ebene, nie in
 * sich selbst; Notizen in einen Ordner, ein Thema oder unter "Nicht zugeordnet". Ein Unterordner entsteht so: anlegen
 * mit + und mit dem Pfeil hineinschieben, wie das Mockup Themen in Ordner bringt.
 * Umbenennen zeigt das Mockup nicht. Es steht als Stift am Ordner, so unauffällig wie der Pfeil am Thema. Ebenso
 * unauffällig rücken ↑ und ↓ einen Ordner um eine Stelle unter seinen Geschwistern.
 * Ticket 187: Themen, Ordner, eigene Notizen und lose Dokumente lassen sich auch mit der Maus ziehen: auf einen Ordner,
 * Notizen auch auf ein Thema, auf die freie Fläche für die oberste Ebene. Es gelten die Regeln des Pfeils, siehe
 * `kannNach`. Unter Ordnern und Themen steht der aufklappbare Abschnitt "Verlauf" mit den Sessions der letzten 30 Tage.
 */
export function Ordnerreiter(props: {
  uebersicht: ThemenUebersicht;
  /** Ordner oder Themen haben sich auf dem Server geändert. */
  geaendert: () => void;
  oeffnen: (themaId: string) => void;
  /** Öffnet eine Session, mit `mitschrift` gleich ihre Mitschrift. */
  sessionOeffnen: (id: string, mitschrift: boolean) => void;
  dokumentOeffnen: (d: Dokument) => void;
  notizOeffnen: (id: string) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { ordner, themen } = props.uebersicht;
  const { melden, geaendert } = props;
  const [notizen, setNotizen] = useState<NotizKurz[]>([]);
  const [inOrdnern, setInOrdnern] = useState<Dokument[]>([]);
  const [sessions, setSessions] = useState<InhaltEintrag[]>([]);
  /** Ticket 105: Skizzen aus "Seite skizzieren" mit dem Ort ihres Dokuments. */
  const [skizzen, setSkizzen] = useState<(SkizzeImBaum & { ort: NonNullable<SkizzeImBaum["ort"]> })[]>([]);
  const { skizzeOeffnen } = useContext(VerlinktKontext);
  const [zugeklappteOrdner, setZugeklappteOrdner] = useState<ReadonlySet<string>>(new Set());
  const [offeneThemen, setOffeneThemen] = useState<ReadonlySet<string>>(new Set());
  /** Die Zeile, deren Auswahl "Verschieben nach" offen ist, etwa "thema:<id>". */
  const [verschiebenOffenFuer, setVerschiebenOffenFuer] = useState<string | null>(null);
  /** Der Ordner, den die Person zuletzt verschoben hat. Sein Knopf behält den Fokus, damit sie weiterschieben kann. */
  const [verschobenerOrdner, setVerschobenerOrdner] = useState<{ id: string; richtung: Richtung } | null>(null);
  const [gezogen, setGezogen] = useState<Gezogen | null>(null);
  /** Das Ziel unter der Maus, wenn das Gezogene dorthin darf. Es ist hervorgehoben. */
  const [zielUnterMaus, setZielUnterMaus] = useState<string | null>(null);

  // Die Seitenleiste entsteht bei jedem Öffnen neu und liest dann frisch, was in den Ordnern liegt.
  const laden = useCallback(async () => {
    const [n, imOrdner, s, sk] = await Promise.all([
      notizenLaden(),
      ordnerDokumenteLaden(),
      inhalteLaden("sessions"),
      skizzenLaden(),
    ]);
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

  const unterordner = (id: string | null) => ordner.filter((o) => o.oberordnerId === id);

  /** Der Ordner und alle darunter: Dorthin kann er nicht. */
  function teilbaum(id: string): Set<string> {
    const drin = new Set([id]);
    for (let neu = true; neu; ) {
      neu = false;
      for (const o of ordner) {
        if (o.oberordnerId !== null && drin.has(o.oberordnerId) && !drin.has(o.id)) {
          drin.add(o.id);
          neu = true;
        }
      }
    }
    return drin;
  }

  async function ordnerVerschieben(o: Ordner, richtung: Richtung) {
    const geschwister = unterordner(o.oberordnerId);
    const stelle = geschwister.findIndex((g) => g.id === o.id);
    const nachbar = geschwister[richtung === "hoch" ? stelle - 1 : stelle + 1];
    if (!nachbar) return;
    // Die Reihenfolge gilt für alle Ordner der Person; getauscht werden nur die beiden Geschwister.
    const ids = ordner.map((x) => x.id);
    const a = ids.indexOf(o.id);
    const b = ids.indexOf(nachbar.id);
    ids[a] = nachbar.id;
    ids[b] = o.id;
    setVerschobenerOrdner({ id: o.id, richtung });
    const ergebnis = await ordnerOrdnen(ids);
    if (!ergebnis.ok) melden(t("fehler.allgemein"), true);
    geaendert();
  }

  /** Ticket 187: ob das Gezogene auf dieses Ziel darf. Dieselben Regeln wie die Ziele des Pfeils ➜. */
  function kannNach(g: Gezogen, ziel: Ablageziel): boolean {
    const zielOrdner = ziel.art === "ordner" ? ziel.id : null;
    if (g.art === "thema") {
      const th = themen.find((x) => x.id === g.id);
      return th !== undefined && ziel.art !== "thema" && th.ordnerId !== zielOrdner;
    }
    if (g.art === "ordner") {
      const o = ordner.find((x) => x.id === g.id);
      // Ein Ordner geht nie in sich selbst oder einen seiner Unterordner.
      return o !== undefined && ziel.art !== "thema" && o.oberordnerId !== zielOrdner && (zielOrdner === null || !teilbaum(o.id).has(zielOrdner));
    }
    if (g.art === "notiz") {
      const n = notizen.find((x) => x.id === g.id);
      if (!n) return false;
      if (ziel.art === "thema") return n.themaId !== ziel.id;
      return ziel.art === "ordner" ? n.ordnerId !== ziel.id : n.ordnerId !== null || n.themaId !== null;
    }
    // Lose Dokumente wandern nur zwischen Ordnern und "Nicht zugeordnet". In ein Thema geht es über "Hinzufügen zu".
    const d = inOrdnern.find((x) => x.id === g.id);
    return d !== undefined && ziel.art !== "thema" && d.ordnerId !== zielOrdner;
  }

  async function ablegen(g: Gezogen, ziel: Ablageziel) {
    const zielOrdner = ziel.art === "ordner" ? ziel.id : null;
    if (g.art === "thema") await nachher(await themaAendern(g.id, { ordnerId: zielOrdner }));
    else if (g.art === "ordner") await nachher(await ordnerAendern(g.id, { oberordnerId: zielOrdner }));
    else if (g.art === "notiz") await nachher(await notizVerschieben(g.id, ziel.art === "thema" ? { themaId: ziel.id } : { ordnerId: zielOrdner }));
    else await nachher(await dokumentEinordnen(g.id, { ordnerId: zielOrdner }));
  }

  /** Macht eine Zeile ziehbar. */
  const ziehbar = (g: Gezogen) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.effectAllowed = "move";
      // Firefox zieht nur, wenn Daten gesetzt sind.
      e.dataTransfer.setData("text/plain", g.id);
      setGezogen(g);
    },
    onDragEnd: () => {
      setGezogen(null);
      setZielUnterMaus(null);
    },
  });

  /** Macht ein Element zum Ziel. Darf das Gezogene nicht dorthin, nimmt das Element es nicht an und reicht es nicht weiter. */
  const ablage = (ziel: Ablageziel) => ({
    onDragOver: (e: DragEvent) => {
      if (!gezogen) return;
      e.stopPropagation();
      const erlaubt = kannNach(gezogen, ziel);
      setZielUnterMaus(erlaubt ? zielSchluessel(ziel) : null);
      if (!erlaubt) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    onDrop: (e: DragEvent) => {
      if (!gezogen) return;
      e.stopPropagation();
      e.preventDefault();
      const g = gezogen;
      setGezogen(null);
      setZielUnterMaus(null);
      if (kannNach(g, ziel)) void ablegen(g, ziel);
    },
  });

  const zielKlasse = (klasse: string, ziel: Ablageziel) => (zielUnterMaus === zielSchluessel(ziel) ? `${klasse} ablageziel` : klasse);

  function umschalten(menge: ReadonlySet<string>, id: string): Set<string> {
    const neu = new Set(menge);
    if (neu.has(id)) neu.delete(id);
    else neu.add(id);
    return neu;
  }

  function verschiebenKnopf(schluessel: string, label: string, ziele: Ziel[]) {
    if (ziele.length === 0) return null;
    return (
      <button
        type="button"
        className="symbol leise-symbol"
        title={label}
        aria-label={label}
        aria-expanded={verschiebenOffenFuer === schluessel}
        onClick={() => {
          setVerschiebenOffenFuer(verschiebenOffenFuer === schluessel ? null : schluessel);
        }}
      >
        <Icon name="drive_file_move" groesse={16} />
      </button>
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

  const ordnerZiel = (o: Ordner, waehlen: (id: string) => Promise<{ ok: boolean }>): Ziel => ({
    schluessel: o.id,
    symbol: "folder",
    name: o.name,
    waehlen: () => void waehlen(o.id).then(nachher),
  });

  function notizZeile(n: NotizKurz) {
    const schluessel = `notiz:${n.id}`;
    const ziele: Ziel[] = [
      ...ordner.filter((o) => o.id !== n.ordnerId).map((o) => ordnerZiel(o, (ordnerId) => notizVerschieben(n.id, { ordnerId }))),
      ...themen
        .filter((th) => th.id !== n.themaId)
        .map((th) => ({
          schluessel: th.id,
          symbol: "book_2" as const,
          name: th.name,
          waehlen: () => void notizVerschieben(n.id, { themaId: th.id }).then(nachher),
        })),
      ...(n.ordnerId !== null || n.themaId !== null
        ? [
            {
              schluessel: "nicht-zugeordnet",
              symbol: "folder_off" as const,
              name: t("leiste.nicht_zugeordnet"),
              waehlen: () => void notizVerschieben(n.id, { ordnerId: null }).then(nachher),
            },
          ]
        : []),
    ];
    return (
      <div key={n.id} className="leiste-notiz">
        <div className="zeile" {...ziehbar({ art: "notiz", id: n.id })}>
          <NotizKnopf notiz={n} oeffnen={props.notizOeffnen} />
          {verschiebenKnopf(schluessel, t("leiste.notiz_verschieben"), ziele)}
        </div>
        {verschiebenAuswahl(schluessel, ziele)}
      </div>
    );
  }

  function skizzeZeile(s: { id: string; titel: string }) {
    return (
      <div key={s.id} className="leiste-notiz">
        <div className="zeile">
          <SkizzeKnopf skizze={s} oeffnen={skizzeOeffnen} />
        </div>
      </div>
    );
  }

  function dokumentZeile(d: Dokument) {
    return (
      <div key={d.id} {...ziehbar({ art: "dokument", id: d.id })}>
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

  function sessionZeilen(s: InhaltEintrag, ohneThema: boolean) {
    return (
      <div key={s.id} className="leiste-session" title={ohneThema ? t("leiste.session_ohne_thema") : undefined}>
        <div className="zeile">
          <button
            type="button"
            className="session-name"
            onClick={() => {
              props.sessionOeffnen(s.id, false);
            }}
          >
            {ohneThema && (
              <Icon name="forum" groesse={15} className="leise-symbol" />
            )}
            <span className="text">{s.titel}</span>
          </button>
        </div>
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
      </div>
    );
  }

  function themaKnoten(thema: ThemaKurz) {
    const schluessel = `thema:${thema.id}`;
    const offen = offeneThemen.has(thema.id);
    const ziele: Ziel[] = [
      ...ordner.filter((o) => o.id !== thema.ordnerId).map((o) => ordnerZiel(o, (ordnerId) => themaAendern(thema.id, { ordnerId }))),
      ...(thema.ordnerId
        ? [
            {
              schluessel: "ohne",
              symbol: "folder_off" as const,
              name: t("leiste.ohne_ordner"),
              waehlen: () => void themaAendern(thema.id, { ordnerId: null }).then(nachher),
            },
          ]
        : []),
    ];
    const eigeneNotizen = notizen.filter((n) => n.themaId === thema.id);
    const eigeneSessions = sessions.filter((s) => s.themaId === thema.id);
    const eigeneSkizzen = skizzen.filter((s) => s.ort.themaId === thema.id);
    return (
      <div key={thema.id} className={zielKlasse("leiste-thema", { art: "thema", id: thema.id })} {...ablage({ art: "thema", id: thema.id })}>
        <div className="zeile" {...ziehbar({ art: "thema", id: thema.id })}>
          <button type="button" className="thema-name" onClick={() => { props.oeffnen(thema.id); }}>
            {thema.name}
          </button>
          {(eigeneNotizen.length > 0 || eigeneSessions.length > 0 || eigeneSkizzen.length > 0) && (
            <button
              type="button"
              className="symbol leise-symbol"
              title={t("leiste.sessions_zeigen")}
              aria-label={t("leiste.sessions_zeigen")}
              aria-expanded={offen}
              onClick={() => {
                setOffeneThemen((bisher) => umschalten(bisher, thema.id));
              }}
            >
              <Icon name={offen ? "expand_more" : "chevron_right"} groesse={18} />
            </button>
          )}
          {verschiebenKnopf(schluessel, t("leiste.verschieben"), ziele)}
        </div>
        {verschiebenAuswahl(schluessel, ziele)}
        {offen && (
          <div className="ordner-inhalt">
            {eigeneSessions.map((s) => sessionZeilen(s, false))}
            {eigeneNotizen.map(notizZeile)}
            {eigeneSkizzen.map(skizzeZeile)}
          </div>
        )}
      </div>
    );
  }

  function ordnerKnoten(o: Ordner): ReactNode {
    const schluessel = `ordner:${o.id}`;
    const gesperrt = teilbaum(o.id);
    const ziele: Ziel[] = [
      ...ordner
        .filter((z) => !gesperrt.has(z.id) && z.id !== o.oberordnerId)
        .map((z) => ordnerZiel(z, (oberordnerId) => ordnerAendern(o.id, { oberordnerId }))),
      ...(o.oberordnerId
        ? [
            {
              schluessel: "oben",
              symbol: "folder_off" as const,
              name: t("leiste.oberste_ebene"),
              waehlen: () => void ordnerAendern(o.id, { oberordnerId: null }).then(nachher),
            },
          ]
        : []),
    ];
    const geschwister = unterordner(o.oberordnerId);
    const stelle = geschwister.findIndex((g) => g.id === o.id);
    const inhalt = [
      ...unterordner(o.id).map(ordnerKnoten),
      ...themen.filter((th) => th.ordnerId === o.id).map(themaKnoten),
      ...notizen.filter((n) => n.ordnerId === o.id).map(notizZeile),
      ...skizzen.filter((s) => s.ort.ordnerId === o.id).map(skizzeZeile),
      ...inOrdnern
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
        stelle={stelle}
        hoch={stelle > 0 ? () => void ordnerVerschieben(o, "hoch") : null}
        runter={stelle < geschwister.length - 1 ? () => void ordnerVerschieben(o, "runter") : null}
        fokus={verschobenerOrdner?.id === o.id ? verschobenerOrdner.richtung : null}
        offen={!zugeklappteOrdner.has(o.id)}
        umschalten={() => {
          setZugeklappteOrdner((bisher) => umschalten(bisher, o.id));
        }}
        verschieben={verschiebenKnopf(schluessel, t("leiste.ordner_verschieben"), ziele)}
        verschiebenAuswahl={verschiebenAuswahl(schluessel, ziele)}
        umbenannt={geaendert}
        geloescht={geaendert}
        melden={melden}
        ziel={zielUnterMaus === `ordner:${o.id}`}
        ziehen={ziehbar({ art: "ordner", id: o.id })}
        ablage={ablage({ art: "ordner", id: o.id })}
      >
        {inhalt}
      </OrdnerZeile>
    );
  }

  return (
    <div className={zielKlasse("ordner-baum", { art: "oben" })} {...ablage({ art: "oben" })}>
      {unterordner(null).map(ordnerKnoten)}
      {themen.filter((th) => th.ordnerId === null).map(themaKnoten)}
      {sessions.filter((s) => s.themaId === null).map((s) => sessionZeilen(s, true))}
      {themen.length === 0 && ordner.length === 0 && <p className="klein leise leer">{t("leiste.keine_themen")}</p>}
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
                <span className="text">{s.titel}</span>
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
  stelle: number;
  /** Rückt den Ordner eine Stelle nach oben. Null beim ersten Ordner. */
  hoch: (() => void) | null;
  /** Rückt den Ordner eine Stelle nach unten. Null beim letzten Ordner. */
  runter: (() => void) | null;
  /** Gerade verschoben: Dieser Knopf bekommt den Fokus zurück, oder der andere, wenn der Ordner am Rand ankam. */
  fokus: Richtung | null;
  offen: boolean;
  umschalten: () => void;
  verschieben: ReactNode;
  verschiebenAuswahl: ReactNode;
  umbenannt: () => void;
  /** Ticket 190: Der Ordner liegt jetzt im Papierkorb. */
  geloescht: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  /** Ticket 187: Etwas wird gerade über diesen Ordner gezogen und darf hinein. */
  ziel: boolean;
  /** Ticket 187: macht die Zeile des Ordners ziehbar. */
  ziehen: { draggable: boolean; onDragStart: (e: DragEvent) => void; onDragEnd: () => void };
  /** Ticket 187: macht den Ordner samt Inhalt zum Ziel. */
  ablage: { onDragOver: (e: DragEvent) => void; onDrop: (e: DragEvent) => void };
  children: ReactNode[];
}) {
  const t = useT();
  const [name, setName] = useState<string | null>(null);
  const [loeschenOffen, setLoeschenOffen] = useState(false);
  const hochKnopf = useRef<HTMLButtonElement>(null);
  const runterKnopf = useRef<HTMLButtonElement>(null);
  const { fokus, stelle } = props;

  // Beim Umsortieren wandert die Zeile im DOM, und der Browser kann ihr den Fokus nehmen. Läuft nur, wenn sich die Stelle ändert.
  useEffect(() => {
    if (fokus === null) return;
    const knopf = fokus === "hoch" ? (hochKnopf.current ?? runterKnopf.current) : (runterKnopf.current ?? hochKnopf.current);
    knopf?.focus();
  }, [fokus, stelle]);

  async function umbenennen() {
    const neu = name?.trim() ?? "";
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

  return (
    <div className={props.ziel ? "leiste-ordner ablageziel" : "leiste-ordner"} {...props.ablage}>
      {name === null ? (
        <div className="zeile" {...props.ziehen}>
          <button type="button" className="ordner-name" aria-expanded={props.offen} onClick={props.umschalten}>
            <Icon name={props.offen ? "folder_open" : "folder"} groesse={17} className="leise-symbol" />
            <span className="text">{props.ordner.name}</span>
            <span className="anzahl">{String(props.children.length)}</span>
          </button>
          <button
            type="button"
            className="symbol leise-symbol"
            title={t("leiste.ordner_umbenennen")}
            aria-label={t("leiste.ordner_umbenennen")}
            onClick={() => {
              setName(props.ordner.name);
            }}
          >
            <Icon name="edit" groesse={16} />
          </button>
          {props.hoch && (
            <button
              ref={hochKnopf}
              type="button"
              className="symbol leise-symbol"
              title={t("leiste.ordner_nach_oben")}
              aria-label={t("leiste.ordner_nach_oben")}
              onClick={props.hoch}
            >
              <Icon name="arrow_upward" groesse={16} />
            </button>
          )}
          {props.runter && (
            <button
              ref={runterKnopf}
              type="button"
              className="symbol leise-symbol"
              title={t("leiste.ordner_nach_unten")}
              aria-label={t("leiste.ordner_nach_unten")}
              onClick={props.runter}
            >
              <Icon name="arrow_downward" groesse={16} />
            </button>
          )}
          {props.verschieben}
          <a
            className="symbol leise-symbol"
            href={ordnerObsidianPfad(props.ordner.id)}
            download
            title={t("leiste.ordner_md_png")}
            aria-label={t("leiste.ordner_md_png")}
          >
            <Icon name="download" groesse={16} />
          </a>
          <button
            type="button"
            className="symbol leise-symbol"
            title={t("leiste.ordner_loeschen")}
            aria-label={t("leiste.ordner_loeschen")}
            aria-expanded={loeschenOffen}
            onClick={() => {
              setLoeschenOffen(!loeschenOffen);
            }}
          >
            <Icon name="delete" groesse={16} />
          </button>
        </div>
      ) : (
        <form
          className="ordner-form"
          onSubmit={(e) => {
            e.preventDefault();
            void umbenennen();
          }}
        >
          <input
            autoFocus
            value={name}
            aria-label={t("leiste.ordner_umbenennen")}
            onChange={(e) => {
              setName(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setName(null);
            }}
          />
          <button
            type="submit"
            className="dunkel"
            title={t("leiste.ordner_umbenennen_fertig")}
            aria-label={t("leiste.ordner_umbenennen_fertig")}
          >
            <Icon name="check" groesse={18} />
          </button>
        </form>
      )}
      {loeschenOffen && (
        <div className="rueckfrage" role="alertdialog" aria-label={t("leiste.ordner_loeschen")}>
          <span className="klein">{t("leiste.ordner_loeschen_frage", { name: props.ordner.name })}</span>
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
          {props.children.length === 0 ? <span className="klein leise">{t("leiste.ordner_leer")}</span> : props.children}
        </div>
      )}
    </div>
  );
}
