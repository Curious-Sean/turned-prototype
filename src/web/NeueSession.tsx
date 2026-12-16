import { useEffect, useState, type ReactNode } from "react";
import {
  FUER_THEMA_ALLE,
  startregler,
  vorwissenSchema,
  type AbfrageAbstand,
  type Dokument,
  type Fokus,
  type Lernziel,
  type Ordner,
  type Regler,
  type SessionStarten,
  type Stand,
  type Thema,
  type Tiefe,
  type Vorwissen,
} from "../shared/schemas";
import { einlesestand, startlage } from "../shared/einlesestand";
import type { Schluessel } from "../shared/woerterbuch";
import { dokumenteLaden, lernzieleLaden, ordnerDokumenteLaden, themaLaden, themenLaden, uploadAbbrechen } from "./api";
import { HochladenDialog, hochladenMeldung, hochladenStoerung, NACHSCHAUEN_MS } from "./Dokumente";
import { Info } from "./Rahmenfelder";
import { MaterialtreueFeld, WeglassenUndFilter, type Sessionwerte } from "./Sessionwerte";
import { Reglerliste, Steuerwahl, Wahl } from "./Steuerfelder";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";

/** Minuten pro Lernziel für die Schätzung unter der Liste, wie im Mockup. */
const MINUTEN_PRO_ZIEL = 12;

/**
 * Ohne Hilfe gekonnt. Diese Lernziele sind nicht vorausgewählt, wie im Mockup. Ticket 84: "Ohne Hilfe sofort" sitzt nicht
 * und ist vorausgewählt.
 */
const SITZT: Stand[] = ["unaided", "selbst"];

/** Wert der Auswahl "+ Neues Thema" im Feld Thema. Eine UUID kann nie so lauten. */
const NEUES_THEMA = "neu";

/** Werte ohne Thema und für ein Thema ohne Startwerte: leer, Materialtreue "strikt", alle Häkchen gesetzt (Ticket 87). */
const OHNE_STARTWERTE: Sessionwerte = { weglassen: "", tiefenfilter: "", materialtreue: "strikt", fuerThema: FUER_THEMA_ALLE };

/**
 * Was der Dialog zum gewählten Thema geladen hat. Bei Thema "Keine" ist `themaId` null, `thema` fehlt, und `dokumente`
 * sind die unter "Nicht zugeordnet" (Tickets 68 und 81) und die direkt in einem Ordner (Ticket 191), `ordner` alle
 * Ordner der Person. Mit Thema ist `ordner` leer.
 */
interface ThemaDaten {
  themaId: string | null;
  thema: Thema | null;
  dokumente: Dokument[];
  ordner: Ordner[];
  lernziele: Lernziel[];
}

/** Ticket 191: Bei Thema "Keine" die Dokumente unter "Nicht zugeordnet" und die in Ordnern, sonst die des Themas. */
async function materialLaden(themaId: string | null): Promise<Dokument[] | null> {
  if (themaId !== null) {
    const d = await dokumenteLaden(themaId);
    return d.ok ? d.wert : null;
  }
  const [lose, imOrdner] = await Promise.all([dokumenteLaden(null), ordnerDokumenteLaden()]);
  return lose.ok && imOrdner.ok ? [...lose.wert, ...imOrdner.wert] : null;
}

/**
 * "Neue Session" in zwei Schritten wie im Mockup. Schritt 1: Thema oder "Keine", Material, Lernziele, Schwerpunkt,
 * Vorwissen. Schritt 2: Ziel (Fokus), Tiefe, Abfrage-Abstand, aufklappbar Weglassen und Filter sowie die Regler.
 * Vorausgewählt sind alle Dokumente ausser denen in Ordnern und die Lernziele, die noch nicht sitzen. Weglassen, Tiefenfilter und Materialtreue
 * starten mit den Startwerten des Themas, je mit Häkchen "Für alle Sessions dieses Themas", auch ohne Thema (Ticket 87). Ohne Thema gibt es keine Lernziele, Turny
 * plant dann nach dem Schwerpunkt.
 * "Hochladen" öffnet den Dialog "Dokument hinzufügen" der Themenseite. Das neue Dokument steht danach im Material und
 * ist ausgewählt, auch solange es noch eingelesen wird (Ticket 60). Die Meldung geht an `melden`. Bei Thema "Keine"
 * gehört es ohne Thema der Session, wie im Mockup (Ticket 68). Bis zum Start liegt es unter "Nicht zugeordnet" und steht beim
 * nächsten Öffnen mit "Keine" wieder im Material.
 * Schliessen fragt nach, solange ein hier ohne Thema hochgeladenes Dokument eingelesen wird; bestätigt die Person, ist
 * es gelöscht. Ist es fertig, sagt eine kurze Meldung, dass es unter "Nicht zugeordnet" liegt (Ticket 81). Die Rückfrage
 * steht wie "Konto löschen" im Mockup als Satz mit zwei Knöpfen im Dialog.
 * Solange ein gewähltes Dokument eingelesen wird oder sein Einlesen gescheitert ist, bleibt "Plan erstellen" gesperrt,
 * und ein Satz darüber nennt das Dokument (Ticket 67). Der Dialog fragt dann alle 2 s nach dem Stand.
 * Hat das gewählte Material zusammen über 200 Seiten, nennt ein Satz in beiden Schritten die Summe, und "Plan erstellen"
 * bleibt gesperrt (Ticket 74).
 * Ticket 191: Bei "Keine" stehen unter dem Material die Ordner, die direkt oder in einem Unterordner ein Dokument
 * enthalten, als zugeklappter Baum wie im Reiter "Ordner". Ihre Dokumente sind nicht vorausgewählt: Ein gewähltes
 * gehört nach dem Start der Session und liegt in keinem Ordner mehr, wie nach "Hinzufügen zu".
 * "Plan erstellen" gibt die Felder an `fertig`. Den Ablenkungs-Hinweis und das Starten übernimmt der Aufrufer.
 */
export function NeueSession(props: {
  themen: { id: string; name: string }[];
  themaId: string | null;
  neuesThema: () => void;
  schliessen: () => void;
  melden: (text: string, stoerung?: boolean) => void;
  fertig: (eingabe: SessionStarten) => void;
}) {
  const t = useT();
  const [schritt, setSchritt] = useState(0);
  const [themaId, setThemaId] = useState<string | null>(props.themaId);
  const [daten, setDaten] = useState<ThemaDaten | null>(null);
  const [dokumentIds, setDokumentIds] = useState<string[]>([]);
  const [lernzielIds, setLernzielIds] = useState<string[]>([]);
  const [schwerpunkt, setSchwerpunkt] = useState("");
  const [vorwissen, setVorwissen] = useState<Vorwissen>("erstes_lernen");
  const [fokus, setFokus] = useState<Fokus>("verstehen");
  const [tiefe, setTiefe] = useState<Tiefe>("standard");
  const [abfrageAbstand, setAbfrageAbstand] = useState<AbfrageAbstand>("schritt");
  const [werte, setWerte] = useState<Sessionwerte>(OHNE_STARTWERTE);
  const [regler, setRegler] = useState<Regler>(() => startregler("verstehen"));
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [hochladenOffen, setHochladenOffen] = useState(false);
  /** Die Dokumente, die die Person in diesem Dialog ohne Thema hochgeladen hat. Ohne Start liegen sie unter "Nicht zugeordnet". */
  const [nichtZugeordnetHochgeladen, setNichtZugeordnetHochgeladen] = useState<string[]>([]);
  /** Beim Schliessen: noch im Einlesen und schon fertig. Gesetzt, solange die Rückfrage steht. */
  const [verwerfen, setVerwerfen] = useState<{ laufen: Dokument[]; fertig: Dokument[] } | null>(null);

  // Lädt Thema, Dokumente und Lernziele und setzt die Vorauswahl. Eine Antwort zu einem anderen Thema zählt nicht mehr.
  // Bei "Keine" nur die Dokumente ohne Thema.
  useEffect(() => {
    setDaten(null);
    let gilt = true;
    const laden: Promise<ThemaDaten | null> =
      themaId === null
        ? Promise.all([materialLaden(null), themenLaden()]).then(([d, u]) =>
            d && u.ok ? { themaId, thema: null, dokumente: d, ordner: u.wert.ordner, lernziele: [] } : null,
          )
        : Promise.all([themaLaden(themaId), materialLaden(themaId), lernzieleLaden(themaId)]).then(([th, d, l]) =>
            th.ok && d && l.ok ? { themaId, thema: th.wert, dokumente: d, ordner: [], lernziele: l.wert } : null,
          );
    void laden.then((geladen) => {
      if (!gilt || !geladen) return;
      // Gescheiterte Dokumente werden nie mehr eingelesen und stehen nicht zur Wahl, solche im Einlesen schon.
      const dokumente = geladen.dokumente.filter((x) => einlesestand(x.status) !== "gescheitert");
      setDaten({ ...geladen, dokumente });
      setDokumentIds(dokumente.filter((x) => x.ordnerId === null).map((x) => x.id));
      setLernzielIds(geladen.lernziele.filter((x) => !SITZT.includes(x.stand)).map((x) => x.id));
      const { rahmen } = geladen.thema ?? { rahmen: null };
      setWerte(
        rahmen
          ? { ...OHNE_STARTWERTE, weglassen: rahmen.weglassen, tiefenfilter: rahmen.tiefenfilter, materialtreue: rahmen.materialtreue ?? "strikt" }
          : OHNE_STARTWERTE,
      );
    });
    return () => {
      gilt = false;
    };
  }, [themaId]);

  const wartet = daten?.dokumente.some((d) => einlesestand(d.status) === "wartet") ?? false;
  const lage = startlage((daten?.dokumente ?? []).filter((d) => dokumentIds.includes(d.id)));

  // Solange ein Dokument eingelesen wird, holt der Dialog alle 2 s den Stand. Die Auswahl bleibt dabei.
  useEffect(() => {
    if (!wartet) return;
    let gilt = true;
    const zeit = setTimeout(() => {
      void materialLaden(themaId).then((ergebnis) => {
        if (!gilt || !ergebnis) return;
        const stand = new Map(ergebnis.map((x) => [x.id, x.status]));
        setDaten((alt) =>
          alt?.themaId === themaId
            ? { ...alt, dokumente: alt.dokumente.map((x) => ({ ...x, status: stand.get(x.id) ?? x.status })) }
            : alt,
        );
      });
    }, NACHSCHAUEN_MS);
    return () => {
      gilt = false;
      clearTimeout(zeit);
    };
  }, [wartet, themaId, daten]);

  /** Schliesst den Dialog. Hier ohne Thema hochgeladene Dokumente bleiben unter "Nicht zugeordnet", die Meldung sagt es. */
  function schliessenMitHinweis(fertig: Dokument[]) {
    if (fertig.length > 0) {
      props.melden(t("neue_session.liegt_nicht_zugeordnet", { namen: fertig.map((d) => d.dateiname).join(", ") }));
    }
    props.schliessen();
  }

  // Fragt den Stand der hier ohne Thema hochgeladenen Dokumente frisch ab: Die Liste im Dialog zeigt nur das gewählte Thema.
  async function schliessen() {
    if (nichtZugeordnetHochgeladen.length === 0) {
      props.schliessen();
      return;
    }
    const ergebnis = await dokumenteLaden(null);
    const liegen = ergebnis.ok ? ergebnis.wert.filter((d) => nichtZugeordnetHochgeladen.includes(d.id)) : [];
    const laufen = liegen.filter((d) => einlesestand(d.status) === "wartet");
    const fertig = liegen.filter((d) => einlesestand(d.status) !== "wartet");
    if (laufen.length > 0) setVerwerfen({ laufen, fertig });
    else schliessenMitHinweis(fertig);
  }

  async function verwerfenUndSchliessen(v: { laufen: Dokument[]; fertig: Dokument[] }) {
    const ergebnisse = await Promise.all(v.laufen.map((d) => uploadAbbrechen(d.id)));
    if (ergebnisse.every((e) => e.ok)) {
      schliessenMitHinweis(v.fertig);
      return;
    }
    // Ein Dokument blieb: Der Dialog bleibt offen, die Person kann es noch einmal versuchen.
    setVerwerfen(null);
    props.melden(t("fehler.allgemein"), true);
  }

  function umschalten(liste: string[], id: string): string[] {
    return liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id];
  }

  function weiter() {
    if (themaId !== null && lernzielIds.length === 0) {
      setMeldung("neue_session.lernziel_fehlt");
      return;
    }
    if (themaId === null && schwerpunkt.trim() === "") {
      setMeldung("neue_session.schwerpunkt_fehlt");
      return;
    }
    setMeldung(null);
    setSchritt(1);
  }

  function materialKnopf(d: Dokument) {
    return (
      <button
        key={d.id}
        type="button"
        aria-pressed={dokumentIds.includes(d.id)}
        className={dokumentIds.includes(d.id) ? "an" : ""}
        onClick={() => {
          setDokumentIds((ids) => umschalten(ids, d.id));
        }}
      >
        {d.dateiname} <span className="leise klein">{t("neue_session.material_seiten", { n: String(d.seitenzahl) })}</span>
        {einlesestand(d.status) === "wartet" && <span className="leise klein"> · {t("dokumente.status.wird_eingelesen")}</span>}
        {einlesestand(d.status) === "gescheitert" && (
          <span className="warnung klein"> · {t("neue_session.material_gescheitert")}</span>
        )}
      </button>
    );
  }

  const gewaehlteDokumente = (daten?.dokumente ?? []).filter((d) => dokumentIds.includes(d.id)).map((d) => d.id);

  function planErstellen() {
    const { weglassen, tiefenfilter, materialtreue, fuerThema } = werte;
    props.fertig({
      themaId,
      dokumentIds: gewaehlteDokumente,
      lernzielIds: themaId === null ? [] : lernzielIds,
      schwerpunkt: schwerpunkt.trim(),
      vorwissen,
      fokus,
      tiefe,
      abfrageAbstand,
      weglassen,
      tiefenfilter,
      // Ohne Material ist die Materialtreue flexibel, die Person wählt sie nicht.
      ...(gewaehlteDokumente.length > 0 ? { materialtreue } : {}),
      fuerThema,
      regler,
    });
  }

  return (
    <div className="dialog-hintergrund">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="neue-session-titel">
        <div className="dialog-kopf">
          <h3 id="neue-session-titel">{t("neue_session.titel")}</h3>
          <button type="button" className="symbol" onClick={() => void schliessen()} aria-label={t("neue_session.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>

        {schritt === 0 && (
          <>
            <label className="feld">
              <span className="feldname">{t("neue_session.thema")}</span>
              <select
                value={themaId ?? ""}
                onChange={(e) => {
                  if (e.target.value === NEUES_THEMA) props.neuesThema();
                  else setThemaId(e.target.value === "" ? null : e.target.value);
                }}
              >
                <option value="">{t("neue_session.thema_keine")}</option>
                {props.themen.map((th) => (
                  <option key={th.id} value={th.id}>
                    {th.name}
                  </option>
                ))}
                <option value={NEUES_THEMA}>{t("neue_session.thema_neu")}</option>
              </select>
            </label>

            {daten && (
              <>
                <div className="feld">
                  <span className="feldname">{t("neue_session.material")}</span>
                  {daten.dokumente.length === 0 && (
                    <span className="leise klein">
                      {t(themaId === null ? "neue_session.material_keins_ohne_thema" : "neue_session.material_keins")}
                    </span>
                  )}
                  <div className="wahl">
                    {daten.dokumente.filter((d) => d.ordnerId === null).map(materialKnopf)}
                    <button
                      type="button"
                      className="hochladen-knopf"
                      onClick={() => {
                        setHochladenOffen(true);
                      }}
                    >
                      <span aria-hidden="true">+</span> {t("neue_session.hochladen")}
                    </button>
                  </div>
                  {daten.ordner.length > 0 && (
                    <OrdnerWahl ordner={daten.ordner} dokumente={daten.dokumente} dokumentKnopf={materialKnopf} />
                  )}
                </div>

                {themaId !== null && (
                <div className="feld">
                  <span className="feldname">
                    {t("neue_session.lernziele")} <Info text={t("neue_session.lernziele_hilfe")} />
                  </span>
                  {daten.lernziele.length === 0 ? (
                    <span className="leise klein">{t("neue_session.lernziele_keine")}</span>
                  ) : (
                    <ul className="ziel-wahl">
                      {daten.lernziele.map((l) => (
                        <li key={l.id}>
                          <label>
                            <input
                              type="checkbox"
                              checked={lernzielIds.includes(l.id)}
                              onChange={() => {
                                setLernzielIds((ids) => umschalten(ids, l.id));
                              }}
                            />
                            <span className="kennung">{l.kurznummer}</span>
                            <span className="ziel-text">{l.wortlaut}</span>
                            <span className={`stand stand-${l.stand}`}>{t(`stand.${l.stand}`)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                  <span className="leise klein">
                    {t("neue_session.gewaehlt", {
                      n: String(lernzielIds.length),
                      min: String(lernzielIds.length * MINUTEN_PRO_ZIEL),
                    })}
                  </span>
                </div>
                )}
              </>
            )}

            <label className="feld">
              <span className="feldname">{t("neue_session.schwerpunkt")}</span>
              <input
                value={schwerpunkt}
                placeholder={t("neue_session.schwerpunkt_beispiel")}
                maxLength={300}
                onChange={(e) => {
                  setSchwerpunkt(e.target.value);
                }}
              />
            </label>

            <div className="feld">
              <span className="feldname">
                {t("neue_session.vorwissen")} <Info text={t("neue_session.vorwissen_hilfe")} />
              </span>
              <Wahl
                name={t("neue_session.vorwissen")}
                werte={vorwissenSchema.options}
                wert={vorwissen}
                text={(w) => t(`neue_session.vorwissen.${w}`)}
                waehlen={setVorwissen}
              />
            </div>
          </>
        )}

        {schritt === 1 && (
          <>
            <Steuerwahl
              werte={{ fokus, tiefe, abfrageAbstand, regler }}
              aendern={(neu) => {
                setFokus(neu.fokus);
                setTiefe(neu.tiefe);
                setAbfrageAbstand(neu.abfrageAbstand);
                setRegler(neu.regler);
              }}
            />

            <details className="aufklapp">
              <summary>
                {t("neue_session.weglassen_filter")} <Info text={t("neue_session.weglassen_filter_hilfe")} />
              </summary>
              <WeglassenUndFilter werte={werte} aendern={setWerte} />
              {gewaehlteDokumente.length > 0 && <MaterialtreueFeld werte={werte} aendern={setWerte} />}
            </details>

            <details className="aufklapp">
              <summary>
                {t("neue_session.feineinstellung")} <Info text={t("neue_session.feineinstellung_hilfe")} />
              </summary>
              <Reglerliste regler={regler} fokus={fokus} aendern={setRegler} />
            </details>
          </>
        )}

        {schritt === 1 && lage.wartet.length > 0 && (
          <p className="leise klein">{t("neue_session.wartet", { namen: lage.wartet.map((d) => d.dateiname).join(", ") })}</p>
        )}
        {schritt === 1 && lage.gescheitert.length > 0 && (
          <Fehlermeldung klasse="klein" text={t("neue_session.gescheitert", { namen: lage.gescheitert.map((d) => d.dateiname).join(", ") })} />
        )}
        {lage.zuVieleSeiten && (
          <Fehlermeldung klasse="klein" text={t("neue_session.zu_viele_seiten", { seiten: String(lage.seiten) })} meldbar={false} />
        )}
        {meldung && (
          <Fehlermeldung text={t(meldung)} meldbar={false} />
        )}
        {verwerfen && (
          <div className="rueckfrage" role="alert">
            <span className="klein">
              {t("neue_session.verwerfen_frage", { namen: verwerfen.laufen.map((d) => d.dateiname).join(", ") })}
            </span>
            <div className="rueckfrage-knoepfe">
              <button
                type="button"
                className="neben"
                onClick={() => {
                  setVerwerfen(null);
                }}
              >
                {t("neue_session.verwerfen_nein")}
              </button>
              <button type="button" className="loeschen" onClick={() => void verwerfenUndSchliessen(verwerfen)}>
                {t("neue_session.verwerfen_ja")}
              </button>
            </div>
          </div>
        )}
        <div className="dialog-fuss">
          <span className="leise klein">{t("neue_session.schritt_von", { nr: String(schritt + 1), von: "2" })}</span>
          {schritt === 0 ? (
            <>
              <button type="button" className="neben" onClick={() => void schliessen()}>
                {t("neue_session.abbrechen")}
              </button>
              <button type="button" className="haupt" disabled={daten === null} onClick={weiter}>
                {t("neue_session.weiter")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="neben"
                onClick={() => {
                  setSchritt(0);
                }}
              >
                {t("neue_session.zurueck")}
              </button>
              <button type="button" className="haupt" disabled={!lage.startklar} onClick={planErstellen}>
                {t("neue_session.plan_erstellen")}
              </button>
            </>
          )}
        </div>
      </div>
      {hochladenOffen && (
        <HochladenDialog
          themaId={themaId}
          schliessen={() => {
            setHochladenOffen(false);
          }}
          fertig={(ergebnis) => {
            props.melden(hochladenMeldung(ergebnis, t), hochladenStoerung(ergebnis));
            if (!ergebnis.ok) return;
            setHochladenOffen(false);
            const neu = ergebnis.wert;
            if (neu.themaId === null && neu.sessionId === null) setNichtZugeordnetHochgeladen((ids) => [...ids, neu.id]);
            setDaten((alt) => (alt?.themaId === neu.themaId ? { ...alt, dokumente: [...alt.dokumente, neu] } : alt));
            setDokumentIds((ids) => [...ids, neu.id]);
          }}
        />
      )}
    </div>
  );
}

/**
 * Ticket 191: die Ordner unter dem Material von "Neue Session", als Baum wie im Reiter "Ordner". Es stehen nur Ordner,
 * die direkt oder in einem Unterordner ein Dokument enthalten. Alle sind zu Beginn zugeklappt; aufgeklappt zeigt ein
 * Ordner seine Unterordner und Dokumente.
 */
function OrdnerWahl(props: { ordner: Ordner[]; dokumente: Dokument[]; dokumentKnopf: (d: Dokument) => ReactNode }) {
  const [offen, setOffen] = useState<ReadonlySet<string>>(new Set());
  const { ordner, dokumente } = props;
  const unter = (id: string | null) => ordner.filter((o) => o.oberordnerId === id);

  /** Ob im Ordner oder darunter ein Dokument liegt. `gesehen` schützt vor einem Kreis, den der Server nie anlegt. */
  function mitDokument(id: string, gesehen: ReadonlySet<string> = new Set()): boolean {
    if (gesehen.has(id)) return false;
    const weiter = new Set([...gesehen, id]);
    return dokumente.some((d) => d.ordnerId === id) || unter(id).some((o) => mitDokument(o.id, weiter));
  }

  function knoten(o: Ordner): ReactNode {
    const aufgeklappt = offen.has(o.id);
    const unterordner = unter(o.id).filter((u) => mitDokument(u.id));
    const darin = dokumente.filter((d) => d.ordnerId === o.id);
    return (
      <div key={o.id} className="ordner-wahl-knoten">
        <button
          type="button"
          className="ordner-wahl-name"
          aria-expanded={aufgeklappt}
          onClick={() => {
            setOffen((alt) => {
              const neu = new Set(alt);
              if (!neu.delete(o.id)) neu.add(o.id);
              return neu;
            });
          }}
        >
          <Icon name={aufgeklappt ? "folder_open" : "folder"} groesse={17} className="leise-symbol" />
          <span className="text">{o.name}</span>
          <span className="anzahl">{String(unterordner.length + darin.length)}</span>
        </button>
        {aufgeklappt && (
          <div className="ordner-wahl-inhalt">
            {unterordner.map(knoten)}
            {darin.length > 0 && <div className="wahl">{darin.map(props.dokumentKnopf)}</div>}
          </div>
        )}
      </div>
    );
  }

  const oben = unter(null).filter((o) => mitDokument(o.id));
  if (oben.length === 0) return null;
  return <div className="ordner-wahl">{oben.map(knoten)}</div>;
}
