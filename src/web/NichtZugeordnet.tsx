import { useCallback, useEffect, useState } from "react";
import type { Dokument, DokumentEinordnen, InhaltEintrag, NotizKurz, Ordner, SessionKurz, SkizzeKurz, Suchtreffer, ThemaKurz } from "../shared/schemas";
import { einlesestand } from "../shared/einlesestand";
import { freitextFiltern } from "../shared/inhalte-suche";
import { imNamen } from "../shared/freitext";
import type { Schluessel } from "../shared/woerterbuch";
import { aenderungMelden } from "./aenderungen";
import { dokumentEinordnen, dokumenteLaden, dokumentLoeschen, inhalteLaden, notizenLaden, notizVerschieben, offeneSessionsLaden, suchen } from "./api";
import { lesbar } from "./Dokumente";
import { SUCHE_WARTET_MS, useZurSession, type ZurSession } from "./Leistensuche";
import { useT } from "./sprache";
import { Laufname } from "./Laufname";
import { Icon } from "./Icon";
import { SESSION_SYMBOL, THEMA_SYMBOL } from "./inhalt-symbole";

/** Meldung, wenn ein Dokument nicht in die Session geht. Andere Fehler melden "fehler.allgemein". */
const EINORDNEN_FEHLER: Partial<Record<string, Schluessel>> = {
  zu_viele_seiten: "leiste.nicht_zugeordnet.zu_viele_seiten",
  material_wird_eingelesen: "leiste.nicht_zugeordnet.wird_eingelesen",
};

/**
 * Ticket 207: die Suche mit dem Filter "Nicht zugeordnet", seit Ticket 247 nur im Vollbild. Sie zeigt die Dokumente
 * ohne Thema, Session und Ordner und die eigenen Notizen ohne Thema und Ordner, ohne Anfrage alle. Mit Anfrage ein
 * Dokument, in dessen Namen jedes Wort steht oder in dessen Text die Suche auf dem Server etwas findet, und eine Notiz,
 * in deren Titel oder Text jedes Wort steht, wie unter Inhalte. Ein Dokument mit Treffer im Text öffnet an dessen Stelle.
 * Die Zeilen tragen wie früher der Abschnitt im Reiter "Ordner" den Pfeil und ×, damit die Person sie an einen Ort legt.
 * Kommt die Suche aus "Dokument hinzufügen", trägt jede Zeile stattdessen "Zur Session hinzufügen" (Ticket 200).
 */
export function NichtZugeordnetListe(props: {
  anfrage: string;
  themen: ThemaKurz[];
  ordner: Ordner[];
  zurSession?: ZurSession;
  oeffnen: (d: Dokument) => void;
  trefferOeffnen: (treffer: Suchtreffer) => void;
  notizOeffnen: (id: string) => void;
  /** Ein Eintrag hat seinen Ort gewechselt oder ist gelöscht. */
  geaendert: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  /** Ticket 320: meldet, wie viele Zeilen die Liste zu dieser Anfrage zeigt, für den Chip "Nicht zugeordnet". */
  zahlMelden?: (anfrage: string, zahl: number) => void;
}) {
  const t = useT();
  const { anfrage, melden, zahlMelden } = props;
  const hinzufuegen = useZurSession(props.zurSession, melden);
  const [dokumente, setDokumente] = useState<Dokument[] | null>(null);
  const [notizen, setNotizen] = useState<NotizKurz[]>([]);
  const [notizTexte, setNotizTexte] = useState<InhaltEintrag[]>([]);
  const [treffer, setTreffer] = useState<{ anfrage: string; liste: Suchtreffer[] } | null>(null);

  const laden = useCallback(async () => {
    const [d, n, texte] = await Promise.all([dokumenteLaden(null), notizenLaden(), inhalteLaden("notizen")]);
    setDokumente(d.ok ? d.wert : []);
    if (n.ok) setNotizen(n.wert.filter((x) => x.themaId === null && x.ordnerId === null));
    if (texte.ok) setNotizTexte(texte.wert);
  }, []);
  useEffect(() => {
    void laden();
  }, [laden]);

  useEffect(() => {
    if (anfrage === "") return;
    let gueltig = true;
    const uhr = window.setTimeout(() => {
      void suchen(anfrage, true).then((antwort) => {
        if (gueltig) setTreffer({ anfrage, liste: antwort.ok ? antwort.wert.treffer : [] });
      });
    }, SUCHE_WARTET_MS);
    return () => {
      gueltig = false;
      window.clearTimeout(uhr);
    };
  }, [anfrage]);

  const bereit = dokumente !== null && (anfrage === "" || treffer?.anfrage === anfrage);
  /** Der beste Treffer im Text pro Dokument. */
  const imText = new Map<string, Suchtreffer>();
  for (const tr of anfrage === "" ? [] : (treffer?.liste ?? [])) if (tr.fundort === "inhalt" && !imText.has(tr.dokumentId)) imText.set(tr.dokumentId, tr);
  const gefundeneDokumente = (dokumente ?? []).filter(
    (d) => anfrage === "" || imText.has(d.id) || imNamen(d.dateiname, anfrage),
  );
  const passendeNotizen = new Set(freitextFiltern(notizTexte, anfrage).map((e) => e.id));
  const gefundeneNotizen = notizen.filter((n) => passendeNotizen.has(n.id));
  const zahl = bereit ? gefundeneDokumente.length + gefundeneNotizen.length : null;
  useEffect(() => {
    if (zahl !== null) zahlMelden?.(anfrage, zahl);
    // zahlMelden ist bei jedem Zeichnen neu; massgeblich ist die Zahl.
  }, [anfrage, zahl]);
  if (!bereit) return <div className="leiste-inhalt" />;
  const mitSession = props.zurSession !== undefined;
  const geaendert = () => {
    props.geaendert();
    void laden();
  };

  return (
    <div className="leiste-inhalt">
      <section className="inhalte-gruppe nicht-zugeordnet" aria-label={t("leiste.nicht_zugeordnet")}>
        {gefundeneDokumente.length === 0 && gefundeneNotizen.length === 0 ? (
          <p className="leiste-nichts">{t("leiste.suche.keine")}</p>
        ) : (
          <ul>
            {gefundeneDokumente.map((d) => {
              const oeffnen = (x: Dokument) => {
                const stelle = imText.get(x.id);
                if (stelle) props.trefferOeffnen(stelle);
                else props.oeffnen(x);
              };
              return (
                <li key={d.id}>
                  {mitSession ? (
                    <div className="zeile">
                      <button
                        type="button"
                        className="dokument-name"
                        onClick={() => {
                          oeffnen(d);
                        }}
                      >
                        <Laufname>{d.dateiname}</Laufname>
                      </button>
                      {lesbar(d) && hinzufuegen({ art: "dokument", id: d.id, zustand: "an" }, d.dateiname)}
                    </div>
                  ) : (
                    <DokumentZeile
                      dokument={d}
                      themen={props.themen}
                      ordner={props.ordner}
                      oeffnen={oeffnen}
                      geaendert={geaendert}
                      melden={melden}
                    />
                  )}
                </li>
              );
            })}
            {gefundeneNotizen.map((n) => (
              <li key={n.id}>
                {mitSession ? (
                  <div className="zeile">
                    <NotizKnopf notiz={n} oeffnen={props.notizOeffnen} />
                    {hinzufuegen({ art: "notiz", id: n.id, zustand: "an" }, n.titel.trim() === "" ? t("notiz.unbenannt") : n.titel)}
                  </div>
                ) : (
                  <NotizZeile notiz={n} themen={props.themen} ordner={props.ordner} oeffnen={props.notizOeffnen} geaendert={geaendert} melden={melden} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * Ticket 207: eine eigene Notiz ohne Ort in der Liste des Filters "Nicht zugeordnet". Der Pfeil verschiebt sie wie im
 * Reiter "Ordner" in einen Ordner oder ein Thema.
 */
function NotizZeile(props: {
  notiz: NotizKurz;
  themen: ThemaKurz[];
  ordner: Ordner[];
  oeffnen: (id: string) => void;
  geaendert: () => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const n = props.notiz;

  async function verschieben(ort: { ordnerId: string } | { themaId: string }) {
    setOffen(false);
    const ergebnis = await notizVerschieben(n.id, ort);
    if (!ergebnis.ok) props.melden(t("fehler.allgemein"), true);
    aenderungMelden("notizen");
    props.geaendert();
  }

  return (
    <div className="leiste-notiz">
      <div className="zeile">
        <NotizKnopf notiz={n} oeffnen={props.oeffnen} />
        {props.ordner.length + props.themen.length > 0 && (
          <button
            type="button"
            className="symbol leise-symbol"
            title={t("leiste.notiz_verschieben")}
            aria-label={t("leiste.notiz_verschieben")}
            aria-expanded={offen}
            onClick={() => {
              setOffen(!offen);
            }}
          >
            <Icon name="drive_file_move" groesse={16} />
          </button>
        )}
      </div>
      {offen && (
        <div className="auswahl">
          <span className="klein leise">{t("leiste.verschieben_nach")}</span>
          {props.ordner.map((o) => (
            <button key={o.id} type="button" onClick={() => void verschieben({ ordnerId: o.id })}>
              <Icon name="folder" groesse={16} className="leise-symbol" /> {o.name}
            </button>
          ))}
          {props.themen.map((th) => (
            <button key={th.id} type="button" onClick={() => void verschieben({ themaId: th.id })}>
              <Icon name={THEMA_SYMBOL} groesse={16} className="leise-symbol" /> {th.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Ein Dokument ohne Thema und Session, in der Liste des Filters "Nicht zugeordnet" (Ticket 207) oder in einem Ordner (Tickets 81 und 98). Klick auf den
 * Namen öffnet es im Viewer. Der Pfeil öffnet wie "Verschieben nach" bei einem Thema die Auswahl "Hinzufügen zu" mit
 * den Themen und offenen Sessions; erst danach liest Turny das Dokument. Darunter "Verschieben nach" mit den Ordnern.
 * × fragt wie "Konto löschen" im Mockup in einer Zeile nach und legt das Dokument dann in den Papierkorb (Ticket 189).
 */
export function DokumentZeile(props: {
  dokument: Dokument;
  themen: ThemaKurz[];
  ordner: Ordner[];
  oeffnen: (d: Dokument) => void;
  /** Das Dokument hat Ort oder Besitzer gewechselt oder ist gelöscht. */
  geaendert: () => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const d = props.dokument;
  const { melden } = props;
  const [sessions, setSessions] = useState<SessionKurz[]>([]);
  const [auswahlOffen, setAuswahlOffen] = useState(false);
  const [loeschenOffen, setLoeschenOffen] = useState(false);
  const stand = einlesestand(d.status);
  const ordnerZiele = props.ordner.filter((o) => o.id !== d.ordnerId);

  async function auswahlOeffnen() {
    setLoeschenOffen(false);
    if (auswahlOffen) {
      setAuswahlOffen(false);
      return;
    }
    setAuswahlOffen(true);
    const ergebnis = await offeneSessionsLaden();
    if (ergebnis.ok) setSessions(ergebnis.wert);
  }

  async function einordnen(ziel: DokumentEinordnen, zielName: string) {
    setAuswahlOffen(false);
    const ergebnis = await dokumentEinordnen(d.id, ziel);
    if (!ergebnis.ok) {
      const schluessel = ergebnis.code ? EINORDNEN_FEHLER[ergebnis.code] : undefined;
      melden(t(schluessel ?? "fehler.allgemein"), schluessel === undefined);
      return;
    }
    const meldung = "sessionId" in ziel ? "leiste.nicht_zugeordnet.in_session" : "leiste.nicht_zugeordnet.im_thema";
    melden(t(meldung, { name: d.dateiname, ziel: zielName }));
    aenderungMelden("quellen");
    props.geaendert();
  }

  async function loeschen() {
    setLoeschenOffen(false);
    const ergebnis = await dokumentLoeschen(d.id);
    melden(ergebnis.ok ? t("leiste.nicht_zugeordnet.geloescht", { name: d.dateiname }) : t("fehler.allgemein"), !ergebnis.ok);
    aenderungMelden("quellen");
    props.geaendert();
  }

  return (
    <>
      <div className="zeile">
        {lesbar(d) ? (
          <button
            type="button"
            className="dokument-name"
            onClick={() => {
              props.oeffnen(d);
            }}
          >
            <Laufname>{d.dateiname}</Laufname>
          </button>
        ) : (
          <span className="dokument-name"><Laufname>{d.dateiname}</Laufname></span>
        )}
        <button
          type="button"
          className="symbol leise-symbol"
          title={t("leiste.nicht_zugeordnet.hinzufuegen")}
          aria-label={t("leiste.nicht_zugeordnet.hinzufuegen")}
          aria-expanded={auswahlOffen}
          onClick={() => void auswahlOeffnen()}
        >
          <Icon name="drive_file_move" groesse={16} />
        </button>
        <button
          type="button"
          className="symbol leise-symbol"
          title={t("leiste.nicht_zugeordnet.loeschen")}
          aria-label={t("leiste.nicht_zugeordnet.loeschen")}
          onClick={() => {
            setAuswahlOffen(false);
            setLoeschenOffen(!loeschenOffen);
          }}
        >
          <Icon name="delete" groesse={16} />
        </button>
      </div>
      {stand !== "eingelesen" && (
        <span className="klein leise stand-zeile">
          {t(stand === "wartet" ? "dokumente.status.wird_eingelesen" : "leiste.nicht_zugeordnet.nicht_eingelesen")}
        </span>
      )}
      {auswahlOffen && (
        <div className="auswahl">
          <span className="klein leise">{t("leiste.nicht_zugeordnet.hinzufuegen")}</span>
          {props.themen.map((th) => (
            <button key={th.id} type="button" onClick={() => void einordnen({ themaId: th.id }, th.name)}>
              <Icon name={THEMA_SYMBOL} groesse={16} className="leise-symbol" /> {th.name}
            </button>
          ))}
          {sessions.map((s) => (
            <button key={s.id} type="button" onClick={() => void einordnen({ sessionId: s.id }, s.name)}>
              <Icon name={SESSION_SYMBOL} groesse={16} className="leise-symbol" /> {s.name}
            </button>
          ))}
          {props.themen.length === 0 && sessions.length === 0 && (
            <span className="klein leise">{t("leiste.nicht_zugeordnet.nichts_zur_wahl")}</span>
          )}
          {(ordnerZiele.length > 0 || d.ordnerId !== null) && <span className="klein leise">{t("leiste.verschieben_nach")}</span>}
          {ordnerZiele.map((o) => (
            <button key={o.id} type="button" onClick={() => void einordnen({ ordnerId: o.id }, o.name)}>
              <Icon name="folder" groesse={16} className="leise-symbol" /> {o.name}
            </button>
          ))}
          {d.ordnerId !== null && (
            <button type="button" onClick={() => void einordnen({ ordnerId: null }, t("leiste.nicht_zugeordnet"))}>
              <Icon name="folder_off" groesse={16} className="leise-symbol" /> {t("leiste.nicht_zugeordnet")}
            </button>
          )}
        </div>
      )}
      {loeschenOffen && (
        <div className="rueckfrage" role="alertdialog" aria-label={t("leiste.nicht_zugeordnet.loeschen")}>
          <span className="klein">{t("leiste.nicht_zugeordnet.loeschen_frage", { name: d.dateiname })}</span>
          <div className="rueckfrage-knoepfe">
            <button
              type="button"
              className="neben"
              onClick={() => {
                setLoeschenOffen(false);
              }}
            >
              {t("leiste.nicht_zugeordnet.abbrechen")}
            </button>
            <button type="button" className="loeschen" onClick={() => void loeschen()}>
              {t("leiste.nicht_zugeordnet.loeschen_ja")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Eine eigene Notiz in einer Liste der Seitenleiste. Ihren Namen bekommt eine Notiz ohne Titel erst beim Schliessen
 * (Ticket 153); ist sie noch offen, steht "Unbenannt" grau da.
 */
export function NotizKnopf(props: { notiz: NotizKurz; oeffnen: (id: string) => void }) {
  const t = useT();
  const titel = props.notiz.titel.trim();
  return (
    <button
      type="button"
      className={titel === "" ? "notiz-name ohne-titel" : "notiz-name"}
      onClick={() => {
        props.oeffnen(props.notiz.id);
      }}
    >
      <Laufname>{titel === "" ? t("notiz.unbenannt") : titel}</Laufname>
    </button>
  );
}

/**
 * Ticket 105: eine Skizze aus "Seite skizzieren" im Ordnerbaum, dort, wo ihr Dokument liegt. Ein Klick öffnet sie zum
 * Bearbeiten. Verschieben geht nur mit dem Dokument.
 */
export function SkizzeKnopf(props: { skizze: SkizzeKurz; oeffnen: (id: string) => void }) {
  const t = useT();
  const titel = props.skizze.titel.trim();
  return (
    <button
      type="button"
      className={titel === "" ? "notiz-name ohne-titel" : "notiz-name"}
      onClick={() => {
        props.oeffnen(props.skizze.id);
      }}
    >
      <Icon name="draw" groesse={15} className="leise-symbol" />{" "}
      <Laufname>{titel === "" ? t("skizze.unbenannt") : titel}</Laufname>
    </button>
  );
}
