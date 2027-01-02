import { useEffect, useState, type ReactNode } from "react";
import { useStand } from "./aenderungen";
import type { Kartenthema, Lernziel, Ordner, Themenkarte, UebersichtKasten, Weitermachen, WiederholSessionEintrag } from "../shared/schemas";
import { abstandAb, heuteIso, tageBis } from "../shared/termine";
import { KARTEN_NACH_UHR, MINUTEN_JE_KARTE, uebersichtZeilen } from "../shared/wiederhol-filter";
import { kartenLaden, kartenthemenLaden, offeneSessionsLaden, themenkartenLaden, themenSessionsLaden, weitermachenLaden, wiederholSessionsLaden } from "./api";
import { useEinstellungen } from "./Einstellungen";
import { useFilterwahl } from "./Filterwahl";
import { Icon, type IconName } from "./Icon";
import { SESSION_SYMBOL, THEMA_SYMBOL } from "./inhalt-symbole";
import { useListenaktionen, type Listenwege } from "./listenaktionen";
import type { Neu, Reiter } from "./Listenkopf";
import { naechsterSchritt } from "./naechsterSchritt";
import { useT } from "./sprache";
import { TermineHeute, useTermine } from "./Termine";
import { angepassteMinuten, minutenBisAllesSitzt } from "./themenstand";
import { TodosHeute } from "./TodosHeute";
import { Themenkarten } from "./Uebersicht";
import { Schritte, Uebersichtsliste, Zeit } from "./Uebersichtsliste";

// Ticket 456, entschieden am 23.12.2026 vom Gründer, Entwurf D1 in `work/prototyp-uebersicht-situation.html`: Ein Kasten
// zeigt gross den nächsten Schritt, darunter die Liste aus Ticket 482, siehe Uebersichtsliste.tsx.

interface Wege extends Listenwege {
  /** Mit Thema ist es im Dialog vorgewählt, mit Lernziel von den Lernzielen nur dieses (Ticket 570). */
  neueSession: (themaId: string | null, lernzielId?: string) => void;
  /** Der Reiter der Liste, er gilt auch in der grossen Ansicht. */
  reiter: Reiter;
  setReiter: (r: Reiter) => void;
  /** Öffnet die grosse Ansicht der Liste. */
  vergroessern: () => void;
  /** Ticket 569: "Karten erstellen" mit Wahl des Themas (Ticket 314). */
  neueKarte: () => void;
}

/**
 * Ticket 567, entschieden am 27.12.2026 vom Gründer: Bis 900 px stehen die Kästen untereinander, und "Kästen anpassen"
 * steht nach dem letzten. Es wandert dafür im Dokument hinter die Todos, so folgt der Tabulator der sichtbaren Reihenfolge.
 * Die Grenze ist dieselbe wie in `stil.css`.
 */
function useUntereinander(): boolean {
  const abfrage = "(max-width: 900px)";
  const [untereinander, setUntereinander] = useState(() => window.matchMedia(abfrage).matches);
  useEffect(() => {
    const m = window.matchMedia(abfrage);
    const wechsel = () => {
      setUntereinander(m.matches);
    };
    m.addEventListener("change", wechsel);
    return () => {
      m.removeEventListener("change", wechsel);
    };
  }, []);
  return untereinander;
}

/**
 * Die Kästen der Übersicht: links Startkasten und Themen, rechts Termine und Todos. Sie bauen sich neu auf nach einer
 * Änderung in der Seitenleiste (Ticket 516) und nach "Karten erstellen" am Plus der Liste (Ticket 569).
 */
export function Uebersichtskaesten(props: Parameters<typeof Kaesten>[0]) {
  return <Kaesten key={useStand("sessions", "themen", "karten")} {...props} />;
}

function Kaesten(
  props: Wege & {
    sichtbar: (k: UebersichtKasten) => boolean;
    ordner: Ordner[];
    themaOeffnen: (id: string) => void;
    neuesThema: () => void;
    /** "Kästen anpassen", steht unter dem letzten Kasten der linken Spalte (Ticket 465), bis 900 px ganz unten (Ticket 567). */
    kaestenWahl: ReactNode;
  },
) {
  const t = useT();
  const { sichtbar, themen } = props;
  const untereinander = useUntereinander();
  const [sessions, setSessions] = useState<Weitermachen | null>(null);
  const [karten, setKarten] = useState<Themenkarte[] | null>(null);
  const [abgeschlossen, setAbgeschlossen] = useState<WiederholSessionEintrag[] | null>(null);
  const [kartenthemen, setKartenthemen] = useState<Kartenthema[] | null>(null);
  /** Ticket 778: Keine Session ist offen. Auch eine laufende zählt, `weitermachenLaden` liefert nur die unterbrochenen. */
  const [keineOffen, setKeineOffen] = useState<boolean | null>(null);
  useEffect(() => {
    void weitermachenLaden().then((ergebnis) => {
      setSessions(ergebnis.ok ? ergebnis.wert : []);
    });
    void offeneSessionsLaden().then((ergebnis) => {
      setKeineOffen(ergebnis.ok && ergebnis.wert.length === 0);
    });
    void wiederholSessionsLaden().then((ergebnis) => {
      setAbgeschlossen(ergebnis.ok ? ergebnis.wert : []);
    });
    void kartenthemenLaden().then((ergebnis) => {
      setKartenthemen(ergebnis.ok ? ergebnis.wert : []);
      if (!ergebnis.ok) props.melden(t("fehler.allgemein"), true);
    });
    // Einmal beim Öffnen laden. t und melden ändern sich mit jedem Rendern.
  }, []);
  useEffect(() => {
    void themenkartenLaden().then((ergebnis) => {
      setKarten(ergebnis.ok ? ergebnis.wert : []);
    });
  }, [themen]);
  const geladen = sessions !== null && karten !== null && abgeschlossen !== null && kartenthemen !== null && keineOffen !== null;
  /** Die Person hat noch kein Thema, keine Session und keine Karte. Bis das feststeht, erscheint kein leerer Kasten. */
  const nochNichts = !geladen || (sessions.length === 0 && karten.length === 0 && abgeschlossen.length === 0 && kartenthemen.length === 0);
  /** Ticket 494: Der Hinweis zum E-Learning erscheint nach der ersten abgeschlossenen Session in einem eigenen Thema. */
  const eigenesGelernt = geladen && abgeschlossen.some((s) => karten.some((k) => k.id === s.themaId && !k.kopie));
  return (
    <>
      <div className="start-spalte" data-eigenes-thema-gelernt={eigenesGelernt ? "" : undefined}>
        {sichtbar("start") && (
          <Startkasten
            {...props}
            bereit={geladen}
            neu={nochNichts}
            nochKeineSession={keineOffen === true && abgeschlossen?.length === 0}
            sessions={sessions ?? []}
            nacherzaehlungen={abgeschlossen ?? []}
            kartenthemen={kartenthemen ?? []}
            themenkarten={karten ?? []}
          />
        )}
        {sichtbar("themen") && !nochNichts && <Themenkarten karten={karten} oeffnen={props.themaOeffnen} neuesThema={props.neuesThema} />}
        {!untereinander && props.kaestenWahl}
      </div>
      <div className="start-spalte">
        {sichtbar("termine") && <TermineHeute nurMitInhalt={nochNichts} melden={props.melden} />}
        {sichtbar("todos") && (
          <TodosHeute themen={themen} ordner={props.ordner} nurMitInhalt={nochNichts} melden={props.melden} themaOeffnen={props.themaOeffnen} />
        )}
        {untereinander && props.kaestenWahl}
      </div>
    </>
  );
}

/**
 * Ticket 570: der Startkasten der Themenseite, nur mit den Sessions und Karten dieses Themas. Was gross steht, entscheidet
 * `naechsterSchritt` wie auf der Übersicht.
 */
export function StartkastenImThema(
  props: Wege & {
    /** Das Thema mit den Ständen seiner Lernziele. null, solange sie laden. */
    thema: Themenkarte | null;
    /** Das nächste Lernziel, dessen Grundlagen sitzen. null: keines. */
    naechstes: Lernziel | null;
    themaId: string;
  },
) {
  const { themaId } = props;
  const [geladen, setGeladen] = useState<{ sessions: Weitermachen; nacherzaehlungen: WiederholSessionEintrag[]; kartenthemen: Kartenthema[]; keineSession: boolean; leer: boolean } | null>(null);
  const kartenstand = useStand("karten");
  useEffect(() => {
    let aktuell = true;
    void Promise.all([weitermachenLaden(), wiederholSessionsLaden(), kartenthemenLaden(), themenSessionsLaden(themaId), kartenLaden(themaId)]).then(
      ([weiter, abgeschlossen, kartenthemen, sessions, karten]) => {
        if (!aktuell) return;
        setGeladen({
          sessions: weiter.ok ? weiter.wert.filter((s) => s.themaId === themaId) : [],
          nacherzaehlungen: abgeschlossen.ok ? abgeschlossen.wert.filter((s) => s.themaId === themaId) : [],
          kartenthemen: kartenthemen.ok ? kartenthemen.wert.filter((k) => k.themaId === themaId) : [],
          keineSession: sessions.ok && sessions.wert.length === 0,
          // Auch gesperrte Karten zählen, sie stehen in "Gross öffnen".
          leer: sessions.ok && sessions.wert.length === 0 && karten.ok && karten.wert.length === 0,
        });
      },
    );
    return () => {
      aktuell = false;
    };
  }, [themaId, kartenstand]);
  return (
    <Startkasten
      {...props}
      bereit={geladen !== null && props.thema !== null}
      neu={geladen?.leer ?? false}
      nochKeineSession={geladen?.keineSession ?? false}
      sessions={geladen?.sessions ?? []}
      nacherzaehlungen={geladen?.nacherzaehlungen ?? []}
      kartenthemen={geladen?.kartenthemen ?? []}
      themenkarten={props.thema ? [props.thema] : []}
      imThema={{ id: themaId, naechstes: props.naechstes }}
    />
  );
}

/** Der runde dunkelgrüne Knopf des nächsten Schritts. Titel und Name nennen die Aktion. */
function Rund(props: { symbol: IconName; name: string; aus?: boolean; tour?: string | undefined; tun: () => void }) {
  return (
    <button type="button" className="rund riesig" title={props.name} aria-label={props.name} data-tour={props.tour} disabled={props.aus} onClick={props.tun}>
      <Icon name={props.symbol} groesse={42} />
    </button>
  );
}

/** Was gross steht: `davor` klein über dem Titel, der Titel mit `symbol`, darunter Angaben dazu, rechts der Hauptknopf. */
function Gross(props: { titel: string; symbol?: IconName; davor?: string | undefined; knopf: ReactNode; children?: ReactNode }) {
  return (
    <div className="start-gross">
      <div className="start-gross-text">
        {props.davor && <p className="start-gross-davor">{props.davor}</p>}
        <h2 title={props.titel}>
          {props.symbol && <Icon name={props.symbol} className="titel-symbol" />}
          {props.titel}
        </h2>
        <div className="start-gross-angaben">{props.children}</div>
      </div>
      {props.knopf}
    </div>
  );
}

function Startkasten(
  props: Wege & {
    /** Alles geladen. */
    bereit: boolean;
    /** Noch kein Thema, keine Session und keine Karte. */
    neu: boolean;
    /** Ticket 778: noch nie eine Session gestartet, auf der Themenseite keine in diesem Thema. */
    nochKeineSession: boolean;
    sessions: Weitermachen;
    nacherzaehlungen: WiederholSessionEintrag[];
    kartenthemen: Kartenthema[];
    themenkarten: Themenkarte[];
    /** Ticket 570: Der Kasten steht auf der Seite dieses Themas. */
    imThema?: { id: string; naechstes: Lernziel | null };
  },
) {
  const t = useT();
  const { zeitfaktor } = useEinstellungen();
  const { termine } = useTermine();
  const filter = useFilterwahl();
  const { werte } = filter;
  const { sessions, imThema } = props;
  const naechstes = imThema?.naechstes ?? null;
  const themaId = imThema?.id ?? null;
  const heute = heuteIso();

  const { rest, themaName, mitThema, fortfahren, nacherzaehlen, wiederholen } = useListenaktionen(props, werte);

  // Die neuste angefangene Session steht gross und darum nicht in der Liste. Der Filter gilt für sie nicht.
  const daten = {
    sessions: mitThema(sessions.slice(1)),
    nacherzaehlungen: props.nacherzaehlungen,
    karten: props.kartenthemen,
  };
  const { zeilen, ausgeblendet } = uebersichtZeilen(daten, werte, Date.now());
  const nichtsOffen = zeilen.length + ausgeblendet.length === 0;
  const passend = zeilen.reduce((n, z) => (z.art === "karten" ? n + z.passend : n), 0);
  const kartenzahl = werte.zeit === null ? passend : Math.min(passend, KARTEN_NACH_UHR[werte.zeit]);
  /** Die fälligen Karten beim Öffnen der Übersicht. Umstellen des Filters tauscht so nicht aus, was gross steht. */
  const [zuerstFaellig, setZuerstFaellig] = useState<number | null>(null);
  if (props.bereit && zuerstFaellig === null) setZuerstFaellig(kartenzahl);
  const schritt = props.bereit ? naechsterSchritt({ sessions, faelligeKarten: zuerstFaellig ?? kartenzahl, nochKeineSession: props.nochKeineSession, themen: props.themenkarten, termine, heute }) : null;

  /** "Neue Session" steht schon als grosser Knopf da, der Link unten entfällt. */
  const neueSessionGross = schritt?.art === "neu" || schritt?.art === "erste";

  const plus: Neu = {
    session: () => {
      props.neueSession(themaId);
    },
    karten: props.neueKarte,
  };
  const neueSession = (
    <button type="button" className="haupt start-haupt" data-tour={imThema && "neue-session"} onClick={() => { props.neueSession(themaId, naechstes?.id); }}>
      <Icon name="play_arrow" groesse={20} />
      {t("kopf.neu.session")}
    </button>
  );
  const gross = () => {
    if (!schritt) return null;
    switch (schritt.art) {
      case "session": {
        const s = schritt.session;
        const thema = themaName(s);
        return (
          <Gross symbol={SESSION_SYMBOL} titel={s.name} knopf={<Rund symbol="play_arrow" name={t("start.fortsetzen_name", { name: s.name })} tun={() => { fortfahren(s.id); }} />}>
            {thema && !imThema && (
              <span>
                <Icon name={THEMA_SYMBOL} /> {thema}
              </span>
            )}
            <Schritte session={s} />
            <Zeit minuten={rest(s)} />
          </Gross>
        );
      }
      case "karten": {
        const titel =
          kartenzahl === 0 ? t("start.karten_passen_nicht") : kartenzahl === 1 ? t("start.karte_wiederholen") : t("start.karten_wiederholen", { anzahl: String(kartenzahl) });
        return (
          <Gross titel={titel} knopf={<Rund symbol="cycle" name={titel} aus={kartenzahl === 0} tun={() => void wiederholen(themaId === null ? null : [themaId])} />}>
            <Zeit minuten={kartenzahl * MINUTEN_JE_KARTE} />
          </Gross>
        );
      }
      case "erste":
        return (
          <Gross davor={imThema && t("start.thema_anfang")} titel={t("start.erste_titel")} knopf={neueSession}>
            {!imThema ? t(props.neu ? "start.erste_text" : "start.erste_mit_thema") : naechstes ? t("start.thema_beginnt", { ziel: naechstes.wortlaut }) : t("start.thema_ohne_ziel")}
          </Gross>
        );
      case "thema": {
        const { thema, pruefung, unsicher } = schritt;
        const tage = tageBis(abstandAb(pruefung, heute), heute);
        const ziele = Object.entries(thema.staende).flatMap(([stand, n]) => Array.from({ length: n }, () => ({ stand: stand as keyof Themenkarte["staende"] })));
        const wann = tage <= 0 ? t("start.pruefung_heute") : tage === 1 ? t("start.pruefung_morgen") : t("start.pruefung_in", { tage: String(tage) });
        return (
          <Gross
            davor={imThema ? wann : nichtsOffen ? t("start.nichts_offen") : undefined}
            symbol={SESSION_SYMBOL}
            titel={naechstes?.wortlaut ?? t("start.session_zu", { name: thema.name })}
            knopf={<Rund symbol="play_arrow" name={t("start.session_beginnen", { name: naechstes?.wortlaut ?? thema.name })} tour={imThema && "neue-session"} tun={() => { props.neueSession(thema.id, naechstes?.id); }} />}
          >
            {!imThema && <span>{wann}</span>}
            {naechstes && <span>{t("start.als_naechstes")}</span>}
            <span>{unsicher === 1 ? t("start.unsicher_eins") : t("start.unsicher", { anzahl: String(unsicher) })}</span>
            <Zeit minuten={angepassteMinuten(minutenBisAllesSitzt(ziele), thema.lernzeitFaktor, zeitfaktor)} />
          </Gross>
        );
      }
      case "neu":
        return (
          <Gross titel={t("start.neu_titel")} knopf={neueSession}>
            {naechstes ? t("start.thema_beginnt", { ziel: naechstes.wortlaut }) : nichtsOffen && t("start.neu_text")}
          </Gross>
        );
    }
  };

  return (
    <section className="kasten startkasten" aria-label={t("start.weitermachen")} aria-busy={!props.bereit}>
      {gross()}
      {schritt && (!props.neu || imThema) && (
        <>
          <Uebersichtsliste
            daten={daten}
            filter={filter}
            imThema={imThema !== undefined}
            reiter={props.reiter}
            setReiter={props.setReiter}
            vergroessern={(imThema ? !props.neu : sessions.length + props.nacherzaehlungen.length + props.kartenthemen.length > 0) ? props.vergroessern : null}
            fortfahren={fortfahren}
            nacherzaehlen={nacherzaehlen}
            wiederholen={(stapel, ungefiltert = false) => void wiederholen(stapel, { ungefiltert })}
            neu={plus}
          />
          {/* Ticket 569: Mit Liste steht das Plus am Reiter. Ohne Liste stehen hier beide Wege (Vorschlag von Claude). */}
          {(!neueSessionGross || imThema) && nichtsOffen && (
            <div className="start-unten">
              <button type="button" className="link start-neue-karte" onClick={props.neueKarte}>
                <Icon name="add" groesse={18} />
                {t("karten.erstellen")}
              </button>
              {!neueSessionGross && (
                <button type="button" className="link start-neue-session" onClick={plus.session}>
                  <Icon name="add" groesse={18} />
                  {t("kopf.neu.session")}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
