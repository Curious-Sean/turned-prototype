import { useCallback, useEffect, useState, type ComponentProps } from "react";
import { kontextAendern, notizAnlegen, notizenLaden } from "./api";
import { Kontextschalter } from "./Kontextschalter";
import { Quellansicht, type Fundstelle, type Gezeigt, type Sprungziel } from "./Dokumentansicht";
import { useLeistensuche } from "./Leistensuche";
import { Fehlermeldung } from "./Meldefenster";
import { Mitschriftbereich } from "./Mitschrift";
import { Notizansicht } from "./Notizansicht";
import { useT } from "./sprache";
import type { Kontext, KontextAendern, NotizKurz } from "../shared/schemas";
import { Icon } from "./Icon";

/** Ein Dokument an einer Stelle. `schluessel` wechselt mit jedem neuen Ziel, etwa einem neuen Beleg. */
export interface Ansicht {
  dokument: Gezeigt;
  ziel: Sprungziel;
  fundstelle?: Fundstelle;
  schluessel: string;
}

/** Was der Viewer im ganzen Feld zeigt: die Mitschrift der Session, ein Dokument an einer Stelle oder eine eigene Notiz. */
export type ViewerEintrag = { art: "mitschrift" } | { art: "dokument"; ansicht: Ansicht } | { art: "notiz"; id: string };

/** So viele andere Einträge bietet die Kopfzeile zum direkten Wechsel an. */
const ZULETZT = 3;

function gleich(a: ViewerEintrag, b: ViewerEintrag): boolean {
  if (a.art === "mitschrift" || b.art === "mitschrift") return a.art === b.art;
  if (a.art === "dokument") return b.art === "dokument" && a.ansicht.dokument.id === b.ansicht.dokument.id;
  return b.art === "notiz" && a.id === b.id;
}

/**
 * Der Zustand des Viewers, gehalten von der Session, damit Belege, "In der Mitschrift" und "Öffnen" unter Inhalte ihn
 * am richtigen Eintrag öffnen. `offen` null: die Übersicht. `zuletzt`: die zuletzt geöffneten Einträge, der neueste
 * zuerst, nur solange die Session offen ist.
 */
export function useViewer(start: ViewerEintrag | null = null) {
  const [offen, setOffen] = useState<ViewerEintrag | null>(start);
  const [zuletzt, setZuletzt] = useState<ViewerEintrag[]>(start ? [start] : []);
  const oeffnen = useCallback((eintrag: ViewerEintrag) => {
    setOffen(eintrag);
    setZuletzt((alt) => [eintrag, ...alt.filter((e) => !gleich(e, eintrag))].slice(0, ZULETZT + 1));
  }, []);
  const zurUebersicht = useCallback(() => {
    setOffen(null);
  }, []);
  return { offen, zuletzt, oeffnen, zurUebersicht };
}

export type ViewerZustand = ReturnType<typeof useViewer>;

/**
 * Der Reiter "Viewer" der Session, Ticket 217 (04-oberflaeche.md, "Seitenbereiche"). Er ersetzt die Reiter
 * "Mitschrift", "Dokumente" und "Notizen". Die Übersicht zeigt drei Abschnitte untereinander: die Mitschrift der
 * Session mit ihrem Schalter, "Quellen" mit Material, "Von dir hinzugefügt", Schaltern und
 * "Dokument hinzufügen" wie im Mockup (Ticket 174, 200), und die eigenen Notizen mit "Neue Notiz" (Ticket 103). Ein
 * Klick öffnet den Eintrag im ganzen Feld. Die Kopfzeile darüber nennt ihn, führt zurück zur Übersicht und bietet die
 * zuletzt geöffneten Einträge zum direkten Wechsel.
 */
export function Viewer(props: {
  sessionId: string;
  zustand: ViewerZustand;
  kontext: Kontext | null;
  geaendert: (k: Kontext) => void;
  /** Alles für die Mitschrift der Session, wie `Mitschriftbereich` es braucht. */
  mitschrift: ComponentProps<typeof Mitschriftbereich>;
}) {
  const t = useT();
  const { offen, zuletzt, oeffnen, zurUebersicht } = props.zustand;
  const [notizen, setNotizen] = useState<NotizKurz[]>([]);
  const [meldung, setMeldung] = useState<string | null>(null);
  const offeneNotiz = offen?.art === "notiz" ? offen.id : null;

  // Neu bei jedem Wechsel der Notiz: Eine verlassene Notiz ohne Titel heisst danach "Unbenannt" (Ticket 153).
  useEffect(() => {
    let aktuell = true;
    void notizenLaden().then((e) => {
      if (aktuell && e.ok) setNotizen(e.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [offeneNotiz]);

  const titelGeaendert = useCallback(
    (titel: string) => {
      setNotizen((alt) => alt.map((n) => (n.id === offeneNotiz ? { ...n, titel } : n)));
    },
    [offeneNotiz],
  );

  const name = (e: ViewerEintrag): string => {
    if (e.art === "mitschrift") return t("viewer.mitschrift_eintrag");
    if (e.art === "dokument") return e.ansicht.dokument.dateiname;
    const titel = notizen.find((n) => n.id === e.id)?.titel ?? props.kontext?.notizen.find((n) => n.id === e.id)?.titel;
    return titel || t("kontext.notiz_ohne_titel");
  };

  function notizOeffnen(id: string) {
    setMeldung(null);
    oeffnen({ art: "notiz", id });
  }

  async function neueNotiz() {
    const e = await notizAnlegen();
    if (!e.ok) {
      setMeldung(t("fehler.allgemein"));
      return;
    }
    notizOeffnen(e.wert.id);
  }

  if (offen === null) {
    return (
      <div className="viewer-reiter" role="tabpanel" aria-label={t("schritt.reiter.viewer")}>
        <div className="viewer-uebersicht">
          <section className="dokumente-liste" aria-label={t("viewer.mitschrift")}>
            <h3 className="dokumente-kopf">{t("viewer.mitschrift")}</h3>
            <div className={`dokumente-zeile${props.mitschrift.lesen && !props.mitschrift.lesen.an ? " aus" : ""}`}>
              <button
                type="button"
                className="dokumente-name"
                onClick={() => {
                  oeffnen({ art: "mitschrift" });
                }}
              >
                {t("viewer.mitschrift_eintrag")}
              </button>
              {props.mitschrift.lesen && (
                <Kontextschalter an={props.mitschrift.lesen.an} name={t("mitschrift.name")} setzen={props.mitschrift.lesen.setzen} />
              )}
            </div>
          </section>
          <Dokumenteliste
            sessionId={props.sessionId}
            kontext={props.kontext}
            geaendert={props.geaendert}
            dokumentOeffnen={(ansicht) => {
              oeffnen({ art: "dokument", ansicht });
            }}
            notizOeffnen={notizOeffnen}
          />
          <section className="dokumente-liste" aria-label={t("notizen.reiter.liste")}>
            <h3 className="dokumente-kopf">{t("notizen.reiter.liste")}</h3>
            {notizen.map((n) => (
              <div key={n.id} className="dokumente-zeile">
                <button
                  type="button"
                  className="dokumente-name"
                  onClick={() => {
                    notizOeffnen(n.id);
                  }}
                >
                  {n.titel || t("kontext.notiz_ohne_titel")}
                </button>
              </div>
            ))}
            <div className="dokumente-knoepfe">
              <button type="button" className="haupt" onClick={() => void neueNotiz()}>
                <Icon name="add" groesse={17} />
                {t("leiste.inhalte.neue_notiz")}
              </button>
            </div>
            {meldung && <Fehlermeldung als="p" text={meldung} />}
          </section>
        </div>
      </div>
    );
  }

  const andere = zuletzt.filter((e) => !gleich(e, offen)).slice(0, ZULETZT);
  return (
    <div className="viewer-reiter" role="tabpanel" aria-label={t("schritt.reiter.viewer")}>
      <div className="viewer-kopf">
        <button type="button" className="viewer-zurueck" title={t("viewer.zur_uebersicht")} aria-label={t("viewer.zur_uebersicht")} onClick={zurUebersicht}>
          <Icon name="arrow_back" groesse={20} />
        </button>
        <h3 className="viewer-titel">{name(offen)}</h3>
        {andere.length > 0 && (
          <div className="viewer-zuletzt" role="group" aria-label={t("viewer.zuletzt")} title={t("viewer.zuletzt")}>
            {andere.map((e) => (
              <button
                key={e.art === "mitschrift" ? "mitschrift" : e.art === "dokument" ? e.ansicht.dokument.id : e.id}
                type="button"
                className="viewer-wechsel"
                onClick={() => {
                  setMeldung(null);
                  oeffnen(e);
                }}
              >
                {name(e)}
              </button>
            ))}
          </div>
        )}
      </div>
      {offen.art === "mitschrift" ? (
        <div className="viewer-eintrag mitschrift-reiter">
          <Mitschriftbereich {...props.mitschrift} />
        </div>
      ) : offen.art === "dokument" ? (
        <div className="viewer-eintrag quelle">
          <Quellansicht
            key={offen.ansicht.schluessel}
            dokument={offen.ansicht.dokument}
            ziel={offen.ansicht.ziel}
            {...(offen.ansicht.fundstelle ? { fundstelle: offen.ansicht.fundstelle } : {})}
          />
        </div>
      ) : (
        <Notizeintrag
          key={offen.id}
          id={offen.id}
          sessionId={props.sessionId}
          kontext={props.kontext}
          geaendert={props.geaendert}
          meldung={meldung}
          melden={setMeldung}
          titelGeaendert={titelGeaendert}
          notizOeffnen={notizOeffnen}
        />
      )}
    </div>
  );
}

/**
 * Der Abschnitt "Quellen" der Übersicht, wie der Reiter "Dokumente" im Mockup (Ticket 174): Material
 * und "Von dir hinzugefügt", je mit Schalter, und "Dokument hinzufügen". Ticket 200: "Dokument hinzufügen" öffnet die
 * Suche der Seitenleiste im Vollbild; was die Person dort hinzufügt, auch Mitschriften anderer Sessions, steht unter
 * "Von dir hinzugefügt". Ein Klick auf ein Dokument oder eine eigene Notiz öffnet sie im Viewer.
 */
function Dokumenteliste(props: {
  sessionId: string;
  kontext: Kontext | null;
  geaendert: (k: Kontext) => void;
  dokumentOeffnen: (a: Ansicht) => void;
  notizOeffnen: (id: string) => void;
}) {
  const t = useT();
  const leistensuche = useLeistensuche();
  const k = props.kontext;

  const aendern = async (aenderung: KontextAendern) => {
    const e = await kontextAendern(props.sessionId, aenderung);
    if (e.ok) props.geaendert(e.wert);
    return e.ok;
  };

  const material = k?.dokumente.filter((d) => !d.hinzugefuegt) ?? [];
  const hinzugefuegt = k?.dokumente.filter((d) => d.hinzugefuegt) ?? [];

  const entfernen = (name: string, aenderung: KontextAendern) => (
    <button
      type="button"
      className="leise-symbol"
      title={t("kontext.entfernen")}
      aria-label={`${t("kontext.entfernen")}: ${name}`}
      onClick={() => void aendern(aenderung)}
    >
      <Icon name="close" groesse={18} />
    </button>
  );

  const dokumentZeile = (d: Kontext["dokumente"][number]) => (
    <div key={d.id} className={`dokumente-zeile${d.an ? "" : " aus"}`}>
      <button
        type="button"
        className="dokumente-name"
        onClick={() => {
          props.dokumentOeffnen({ dokument: d, ziel: { seite: 1 }, schluessel: `${d.id}-liste-${String(Date.now())}` });
        }}
      >
        {d.dateiname}
      </button>
      <Kontextschalter an={d.an} name={d.dateiname} setzen={(an) => void aendern({ art: "dokument", id: d.id, zustand: an ? "an" : "aus" })} />
      {d.hinzugefuegt && entfernen(d.dateiname, { art: "dokument", id: d.id, zustand: "entfernt" })}
    </div>
  );

  return (
    <section className="dokumente-liste" aria-label={t("kontext.titel")}>
      <h3 className="dokumente-kopf">{t("kontext.titel")}</h3>
      {k && (
        <>
          {material.length > 0 && <div className="dokumente-gruppe">{t("kontext.material")}</div>}
          {material.map(dokumentZeile)}
          {(hinzugefuegt.length > 0 || k.notizen.length > 0 || k.mitschriften.length > 0) && (
            <div className="dokumente-gruppe">{t("kontext.hinzugefuegt")}</div>
          )}
          {hinzugefuegt.map(dokumentZeile)}
          {k.notizen.map((n) => {
            const name = n.titel || t("kontext.notiz_ohne_titel");
            return (
              <div key={n.id} className={`dokumente-zeile${n.an ? "" : " aus"}`}>
                <button
                  type="button"
                  className="dokumente-name"
                  onClick={() => {
                    props.notizOeffnen(n.id);
                  }}
                >
                  {name}
                </button>
                <Kontextschalter an={n.an} name={name} setzen={(an) => void aendern({ art: "notiz", id: n.id, zustand: an ? "an" : "aus" })} />
                {entfernen(name, { art: "notiz", id: n.id, zustand: "entfernt" })}
              </div>
            );
          })}
          {k.mitschriften.map((m) => {
            const name = `${t("leiste.suche.art.mitschriften")}: ${m.titel}`;
            return (
              <div key={m.id} className={`dokumente-zeile${m.an ? "" : " aus"}`}>
                <span className="dokumente-name">{name}</span>
                <Kontextschalter an={m.an} name={name} setzen={(an) => void aendern({ art: "andere_mitschrift", id: m.id, zustand: an ? "an" : "aus" })} />
                {entfernen(name, { art: "andere_mitschrift", id: m.id, zustand: "entfernt" })}
              </div>
            );
          })}
          <div className="dokumente-knoepfe">
            <button
              type="button"
              className="haupt"
              onClick={() => {
                leistensuche("", { sessionId: props.sessionId, geaendert: props.geaendert });
              }}
            >
              <Icon name="add" groesse={17} />
              {t("kontext.hinzufuegen")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Eine eigene Notiz im Viewer, wie unter Inhalte im Editor (Ticket 103). Ein Link in der Notiz öffnet die verlinkte
 * Notiz hier im Viewer. "An Turny schicken" legt sie unter "Von dir hinzugefügt" in "Quellen", dort
 * steht ihr Schalter (03-lernablauf.md, "Kontext abwählen"). Ist sie schon dort und eingeschaltet, steht statt des Knopfs
 * "Bei Turny"; ausgeschaltet schaltet der Knopf sie wieder ein.
 */
function Notizeintrag(props: {
  id: string;
  sessionId: string;
  kontext: Kontext | null;
  geaendert: (k: Kontext) => void;
  meldung: string | null;
  melden: (text: string | null) => void;
  titelGeaendert: (titel: string) => void;
  notizOeffnen: (id: string) => void;
}) {
  const t = useT();
  const beiTurny = props.kontext?.notizen.some((n) => n.id === props.id && n.an) ?? false;

  async function schicken() {
    props.melden(null);
    const e = await kontextAendern(props.sessionId, { art: "notiz", id: props.id, zustand: "an" });
    if (e.ok) props.geaendert(e.wert);
    else props.melden(t("notizen.reiter.fehler"));
  }

  return (
    <div className="viewer-eintrag notizen-reiter">
      {(props.kontext || props.meldung) && (
        <div className="notizen-schicken">
          {props.kontext &&
            (beiTurny ? (
              <span className="klein bei-turny" title={t("notizen.reiter.an_turny_hilfe")}>
                <Icon name="check" groesse={14} /> {t("notizen.reiter.bei_turny")}
              </span>
            ) : (
              <button type="button" className="haupt" title={t("notizen.reiter.an_turny_hilfe")} onClick={() => void schicken()}>
                {t("notizen.reiter.an_turny")}
              </button>
            ))}
          {props.meldung && <Fehlermeldung als="p" text={props.meldung} />}
        </div>
      )}
      <Notizansicht
        id={props.id}
        eingebettet
        melden={props.melden}
        titelGeaendert={props.titelGeaendert}
        notizOeffnen={(id) => {
          props.notizOeffnen(id);
        }}
      />
    </div>
  );
}
