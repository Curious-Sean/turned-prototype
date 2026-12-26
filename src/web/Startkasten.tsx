import { useEffect, useState, type ReactNode } from "react";
import type { Kartenthema, Ordner, Themenkarte, UebersichtKasten, Weitermachen, WiederholSessionEintrag } from "../shared/schemas";
import { abstandAb, heuteIso, tageBis } from "../shared/termine";
import { KARTEN_NACH_UHR, MINUTEN_JE_KARTE, uebersichtZeilen } from "../shared/wiederhol-filter";
import { kartenthemenLaden, themenkartenLaden, weitermachenLaden, wiederholSessionsLaden } from "./api";
import { useEinstellungen } from "./Einstellungen";
import { useFilterwahl } from "./Filterwahl";
import { Icon, type IconName } from "./Icon";
import { useListenaktionen, type Listenwege } from "./listenaktionen";
import type { Reiter } from "./Listenkopf";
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
  /** Mit Thema ist es im Dialog vorgewählt. */
  neueSession: (themaId: string | null) => void;
  /** Der Reiter der Liste, er gilt auch in der grossen Ansicht. */
  reiter: Reiter;
  setReiter: (r: Reiter) => void;
  /** Öffnet die grosse Ansicht der Liste. */
  vergroessern: () => void;
}

/** Die Kästen der Übersicht: links Startkasten und Themen, rechts Termine und Todos. */
export function Uebersichtskaesten(
  props: Wege & {
    sichtbar: (k: UebersichtKasten) => boolean;
    ordner: Ordner[];
    themaOeffnen: (id: string) => void;
    neuesThema: () => void;
    /** "Kästen anpassen", steht unter dem letzten Kasten der linken Spalte (Ticket 465). */
    kaestenWahl: ReactNode;
  },
) {
  const t = useT();
  const { sichtbar, themen } = props;
  const [sessions, setSessions] = useState<Weitermachen | null>(null);
  const [karten, setKarten] = useState<Themenkarte[] | null>(null);
  const [abgeschlossen, setAbgeschlossen] = useState<WiederholSessionEintrag[] | null>(null);
  const [kartenthemen, setKartenthemen] = useState<Kartenthema[] | null>(null);
  useEffect(() => {
    void weitermachenLaden().then((ergebnis) => {
      setSessions(ergebnis.ok ? ergebnis.wert : []);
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
  const geladen = sessions !== null && karten !== null && abgeschlossen !== null && kartenthemen !== null;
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
            sessions={sessions ?? []}
            nacherzaehlungen={abgeschlossen ?? []}
            kartenthemen={kartenthemen ?? []}
            themenkarten={karten ?? []}
          />
        )}
        {sichtbar("themen") && !nochNichts && <Themenkarten karten={karten} oeffnen={props.themaOeffnen} neuesThema={props.neuesThema} />}
        {props.kaestenWahl}
      </div>
      <div className="start-spalte">
        {sichtbar("termine") && <TermineHeute nurMitInhalt={nochNichts} melden={props.melden} />}
        {sichtbar("todos") && (
          <TodosHeute themen={themen} ordner={props.ordner} nurMitInhalt={nochNichts} melden={props.melden} themaOeffnen={props.themaOeffnen} />
        )}
      </div>
    </>
  );
}

/** Der runde dunkelgrüne Knopf des nächsten Schritts. Titel und Name nennen die Aktion. */
function Rund(props: { symbol: IconName; name: string; aus?: boolean; tun: () => void }) {
  return (
    <button type="button" className="rund riesig" title={props.name} aria-label={props.name} disabled={props.aus} onClick={props.tun}>
      <Icon name={props.symbol} groesse={42} />
    </button>
  );
}

/** Was gross steht: `davor` klein über dem Titel, der Titel, darunter Angaben dazu, rechts der Hauptknopf. */
function Gross(props: { titel: string; davor?: string | undefined; knopf: ReactNode; children?: ReactNode }) {
  return (
    <div className="start-gross">
      <div className="start-gross-text">
        {props.davor && <p className="start-gross-davor">{props.davor}</p>}
        <h2>{props.titel}</h2>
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
    sessions: Weitermachen;
    nacherzaehlungen: WiederholSessionEintrag[];
    kartenthemen: Kartenthema[];
    themenkarten: Themenkarte[];
  },
) {
  const t = useT();
  const { zeitfaktor } = useEinstellungen();
  const { termine } = useTermine();
  const filter = useFilterwahl();
  const { werte } = filter;
  const { sessions } = props;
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
  const schritt = props.bereit ? naechsterSchritt({ sessions, faelligeKarten: zuerstFaellig ?? kartenzahl, themen: props.themenkarten, termine, heute }) : null;

  const neueSession = (
    <button type="button" className="haupt start-haupt" onClick={() => { props.neueSession(null); }}>
      <Icon name="play_arrow" groesse={20} />
      {t("kopf.neu.session")}
    </button>
  );
  const gross = () => {
    if (!schritt) return null;
    if (props.neu)
      return (
        <Gross titel={t("start.erste_titel")} knopf={neueSession}>
          {t("start.erste_text")}
        </Gross>
      );
    switch (schritt.art) {
      case "session": {
        const s = schritt.session;
        const thema = themaName(s);
        return (
          <Gross titel={s.name} knopf={<Rund symbol="play_arrow" name={t("start.fortsetzen_name", { name: s.name })} tun={() => { fortfahren(s.id); }} />}>
            {thema && <span>{thema}</span>}
            <Schritte session={s} />
            <Zeit minuten={rest(s)} />
          </Gross>
        );
      }
      case "karten": {
        const titel =
          kartenzahl === 0 ? t("start.karten_passen_nicht") : kartenzahl === 1 ? t("start.karte_wiederholen") : t("start.karten_wiederholen", { anzahl: String(kartenzahl) });
        return (
          <Gross titel={titel} knopf={<Rund symbol="cycle" name={titel} aus={kartenzahl === 0} tun={() => void wiederholen(null)} />}>
            <Zeit minuten={kartenzahl * MINUTEN_JE_KARTE} />
          </Gross>
        );
      }
      case "thema": {
        const { thema, pruefung, unsicher } = schritt;
        const tage = tageBis(abstandAb(pruefung, heute), heute);
        const ziele = Object.entries(thema.staende).flatMap(([stand, n]) => Array.from({ length: n }, () => ({ stand: stand as keyof Themenkarte["staende"] })));
        return (
          <Gross
            davor={nichtsOffen ? t("start.nichts_offen") : undefined}
            titel={thema.name}
            knopf={<Rund symbol="play_arrow" name={t("start.session_beginnen", { name: thema.name })} tun={() => { props.neueSession(thema.id); }} />}
          >
            <span>{tage <= 0 ? t("start.pruefung_heute") : tage === 1 ? t("start.pruefung_morgen") : t("start.pruefung_in", { tage: String(tage) })}</span>
            <span>{unsicher === 1 ? t("start.unsicher_eins") : t("start.unsicher", { anzahl: String(unsicher) })}</span>
            <Zeit minuten={angepassteMinuten(minutenBisAllesSitzt(ziele), thema.lernzeitFaktor, zeitfaktor)} />
          </Gross>
        );
      }
      case "neu":
        return (
          <Gross titel={t("start.neu_titel")} knopf={neueSession}>
            {nichtsOffen && t("start.neu_text")}
          </Gross>
        );
    }
  };

  return (
    <section className="kasten startkasten" aria-label={t("start.weitermachen")} aria-busy={!props.bereit}>
      {gross()}
      {schritt && !props.neu && (
        <>
          <Uebersichtsliste
            daten={daten}
            filter={filter}
            reiter={props.reiter}
            setReiter={props.setReiter}
            vergroessern={sessions.length + props.nacherzaehlungen.length + props.kartenthemen.length > 0 ? props.vergroessern : null}
            fortfahren={fortfahren}
            nacherzaehlen={nacherzaehlen}
            wiederholen={(stapel, ungefiltert = false) => void wiederholen(stapel, { ungefiltert })}
          />
          {schritt.art !== "neu" && (
            <div className="start-unten">
              <button type="button" className="link start-neue-session" onClick={() => { props.neueSession(null); }}>
                <Icon name="add" groesse={18} />
                {t("kopf.neu.session")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
