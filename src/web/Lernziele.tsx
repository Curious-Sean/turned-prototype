import { useEffect, useRef, useState, type ReactNode } from "react";
import { standSchema, type Lernziel, type LernzielAendern, type Lernzielplan, type Prioritaet, type Themenplan, type VerlinktVonNachZiel } from "../shared/schemas";
import {
  lernzieleLaden,
  lernzielAendern,
  lernzielLoeschen,
  lernzielplanLaden,
  lernzielplanSpeichern,
  lernzielplanZuruecksetzen,
  verlinktVonLernzielen,
} from "./api";
import { useStand } from "./aenderungen";
import { VerlinktVonAbschnitt } from "./Verlinkt";
import { KASTEN, lernzielPlan, pfeilUmschalten, planStand, schrittSetzen, type PlanKasten } from "./lernzielplan";
import { Netz } from "./Netz";
import { gruppeSetzen, pfadSetzen } from "./netzgesten";
import { useRueckgaengig } from "./rueckgaengig";
import { useT } from "./sprache";
import { MitTipp } from "./Filterwahl";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";
import { LernzieleErgaenzen } from "./LernzieleErgaenzen";
import { Loeschen } from "./Loeschen";

/** Ein Klick in der Spalte "Wichtig" schaltet zur nächsten Stufe, wie im Mockup: niedrig, normal, hoch, niedrig. */
export const NAECHSTE: Record<Prioritaet, Prioritaet> = { niedrig: "normal", normal: "hoch", hoch: "niedrig" };

/** Ticket 559: So viele Lernziele zeigt die Themenseite, bis die Person alle anzeigt. */
const HOECHSTENS = 15;

/**
 * Abschnitt "Lernziele" der Themenseite wie im Mockup (Ticket 35): pro Lernziel Kurznummer, Wortlaut mit "Daran
 * erkennst du es", Stand, Priorität in der Spalte "Wichtig" und der Haken "Kann ich". Der Knopf "Plan" klappt den
 * Plan der Lernziele mit ihren Grundlagen auf. Ticket 85: Der Schalter "Aufgabe" fehlt im Mockup und ist eine Ausnahme
 * davon (00-ueberblick.md, Änderungen am 11.12.2026). Ticket 224: Der Stift neben dem Wortlaut ändert Wortlaut und "Daran
 * erkennst du es". Ticket 245: Dort steht auch der Schalter "Aufgabe"; die Zeile zeigt eine eingestellte Aufgabe nur als
 * kleines Icon mit Tooltip, ohne eigene Spalte. `geaendert` meldet die Lernziele nach jedem Laden und jeder Änderung,
 * die Themenseite rechnet daraus die Minuten bis alles sitzt. Ticket 274: Das "+" im Kopf öffnet `LernzieleErgaenzen`.
 * Ticket 551: Die Priorität steht als Wort wie in `GrosseListe`. Der Wortlaut ist auf zwei Zeilen gekürzt, ein Klick
 * darauf zeigt ihn ganz und dazu "Daran erkennst du es". Ticket 559: Ab dem 16. Lernziel ist die Liste gekürzt, der Plan zeigt immer alle.
 */
export function Lernziele(props: {
  themaId: string;
  geaendert?: (ziele: Lernziel[]) => void;
  melden?: (text: string, stoerung?: boolean) => void;
  /** Ticket 101: Ein Link zeigt auf dieses Lernziel. Die Liste scrollt dorthin und hebt die Zeile hervor. */
  gezeigt?: string;
  /** Ticket 570: Mit diesem Lernziel beginnt der Startkasten, die Zeile sagt es. */
  naechstes?: string | undefined;
  /** Ticket 570: meldet den Plan nach dem Laden und jeder Änderung. */
  planGeaendert?: (plan: Lernzielplan) => void;
  /** Ticket 681: Die Person kommt aus der Anzeige der Hintergrundarbeit, das Fenster "Lernziele ergänzen" geht auf. */
  ergaenzen?: boolean;
  ergaenzenGeoeffnet?: () => void;
}) {
  const t = useT();
  const [ziele, setZiele] = useState<Lernziel[] | null>(null);
  // Ticket 101: "Verlinkt von" je Lernziel, unter seinem Wortlaut.
  const [verlinkt, setVerlinkt] = useState<VerlinktVonNachZiel>({});
  const gezeigtRef = useRef<HTMLLIElement>(null);
  const [fehler, setFehler] = useState(false);
  const [planOffen, setPlanOffen] = useState(false);
  // Ticket 224: das Lernziel, dessen Wortlaut die Person gerade ändert.
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);
  // Ticket 551: die Lernziele, die ihren ganzen Wortlaut und "Daran erkennst du es" zeigen.
  const [offen, setOffen] = useState<string[]>([]);
  const [alleZeigen, setAlleZeigen] = useState(false);
  // Ticket 559: neu angelegte und bearbeitete Lernziele, sie bleiben auch in der gekürzten Liste stehen.
  const [festgehalten, setFestgehalten] = useState<string[]>([]);
  // Ticket 274: das Fenster hinter dem "+", in dem die Person Lernziele ergänzt.
  const [ergaenzen, setErgaenzen] = useState(false);
  const { ergaenzen: gewuenscht, ergaenzenGeoeffnet } = props;
  useEffect(() => {
    if (!gewuenscht) return;
    setErgaenzen(true);
    ergaenzenGeoeffnet?.();
  }, [gewuenscht, ergaenzenGeoeffnet]);
  const { geaendert } = props;
  // Ticket 490: Mit einer eigenen Karte kann ein Lernziel entstehen.
  const kartenstand = useStand("karten");

  useEffect(() => {
    let aktuell = true;
    void lernzieleLaden(props.themaId).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setZiele(ergebnis.wert);
      else {
        setFehler(true);
        geaendert?.([]);
      }
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId, geaendert, kartenstand]);

  useEffect(() => {
    let aktuell = true;
    void verlinktVonLernzielen(props.themaId).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setVerlinkt(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId]);

  useEffect(() => {
    if (ziele) geaendert?.(ziele);
  }, [ziele, geaendert]);

  const geladen = ziele !== null;
  useEffect(() => {
    if (geladen) gezeigtRef.current?.scrollIntoView({ block: "center" });
  }, [geladen]);

  async function aendern(id: string, aenderung: LernzielAendern): Promise<boolean> {
    const ergebnis = await lernzielAendern(id, aenderung);
    if (!ergebnis.ok) {
      props.melden?.(t("fehler.allgemein"));
      return false;
    }
    setZiele((alt) => alt?.map((l) => (l.id === id ? ergebnis.wert : l)) ?? null);
    return true;
  }

  const gekuerzt = (ziele ?? []).filter((l, i) => i < HOECHSTENS || l.id === props.gezeigt || festgehalten.includes(l.id));

  return (
    <>
    <section className="flaeche" aria-labelledby="lernziele-titel">
      <div className="flaeche-titel">
        <h2 id="lernziele-titel" className="wachsen">
          {t("lernziele.titel")}
        </h2>
        {ziele && (
          <button
            type="button"
            className="kasten-plus"
            title={t("lernziele.ergaenzen")}
            aria-label={t("lernziele.ergaenzen")}
            onClick={() => {
              setErgaenzen(true);
            }}
          >
            <Icon name="add" groesse={20} />
          </button>
        )}
        {ziele && ziele.length > 0 && (
          <button
            type="button"
            className={`plan-knopf${planOffen ? " an" : ""}`}
            data-tour="plan"
            title={t("lernziele.plan_titel")}
            aria-expanded={planOffen}
            onClick={() => {
              setPlanOffen(!planOffen);
            }}
          >
            {/* Ticket 338: dasselbe Plan-Symbol wie in der Session. */}
            <Icon name="account_tree" groesse={17} />
            {t("lernziele.plan")}
            <Icon name={planOffen ? "expand_less" : "expand_more"} groesse={17} />
          </button>
        )}
      </div>
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} />}
      {ziele?.length === 0 && <p className="klein leise">{t("lernziele.keine")}</p>}
      {ziele && ziele.length > 0 && planOffen && (
        <Plan
          themaId={props.themaId}
          ziele={ziele}
          melden={props.melden}
          geaendert={props.planGeaendert}
          umbenennen={(id, wortlaut) => {
            const z = ziele.find((l) => l.id === id);
            if (z) void aendern(id, { wortlaut, erkennbarAn: z.erkennbarAn });
          }}
        />
      )}
      {ziele && ziele.length > 0 && (
        <div className="lernziel-tabelle">
          <div className="lernziel-reihe lernziel-spalten">
            <span />
            <span aria-hidden="true">{t("lernziele.spalte.lernziel")}</span>
            <MitTipp
              knopf="liste-erklaert"
              dunkel
              erklaerung={standSchema.options.map((s) => (
                <span key={s}>
                  <span className={`stand stand-${s}`}>{t(`stand.${s}`)}</span>
                  {" "}
                  {t(`stand.${s}_hilfe`)}
                </span>
              ))}
            >
              {t("lernziele.spalte.stand")}
            </MitTipp>
            <span aria-hidden="true" className="hilfe" title={t("lernziele.wichtig_hilfe")}>
              {t("lernziele.wichtig")}
            </span>
            <span aria-hidden="true" title={t("lernziele.kann_ich_hilfe")}>{t("lernziele.kann_ich")}</span>
          </div>
          <ol className="lernziel-liste">
            {(alleZeigen ? ziele : gekuerzt).map((l) => (
              <li
                key={l.id}
                className={l.id === props.gezeigt ? "lernziel-reihe gezeigt" : "lernziel-reihe"}
                {...(l.id === props.gezeigt ? { ref: gezeigtRef } : {})}
              >
                <span className="lernziel-nr">{l.kurznummer}</span>
                {bearbeitet === l.id ? (
                  <WortlautBearbeiten
                    lernziel={l}
                    speichern={(a) => aendern(l.id, a)}
                    fertig={() => {
                      setBearbeitet(null);
                    }}
                    geloescht={() => {
                      setBearbeitet(null);
                      setZiele((alt) => alt?.filter((z) => z.id !== l.id) ?? null);
                      props.melden?.(t("lernziel.geloescht", { kurz: l.kurznummer }));
                    }}
                  />
                ) : (
                  <div className="lernziel-inhalt">
                    {l.id === props.naechstes && <span className="lernziel-dran">{t("start.als_naechstes")}</span>}
                    <div className="lernziel-zeilenkopf">
                      <button
                        type="button"
                        className="lernziel-klappe"
                        aria-expanded={offen.includes(l.id)}
                        aria-controls={`erkennbar-${l.id}`}
                        onClick={() => {
                          setOffen((alt) => (alt.includes(l.id) ? alt.filter((id) => id !== l.id) : [...alt, l.id]));
                        }}
                      >
                        <span className="lernziel-titel">{l.wortlaut}</span>
                        <Icon name="expand_more" groesse={16} />
                      </button>
                      <span className="lernziel-marke">{t(`lernziele.denkstufe.${l.denkstufe}`)}</span>
                      {l.aufgabe && (
                        <span className="lernziel-aufgabe" role="img" title={t("lernziele.aufgabe_an")} aria-label={t("lernziele.aufgabe_an")}>
                          <Icon name="edit_note" groesse={15} />
                        </span>
                      )}
                      <button
                        type="button"
                        className="lernziel-bearbeiten"
                        title={t("lernziele.bearbeiten")}
                        aria-label={t("lernziele.bearbeiten")}
                        onClick={() => {
                          setBearbeitet(l.id);
                          setFestgehalten((alt) => [...alt, l.id]);
                        }}
                      >
                        <Icon name="edit" groesse={14} />
                      </button>
                    </div>
                    <span id={`erkennbar-${l.id}`} className="lernziel-erkennbar" hidden={!offen.includes(l.id)}>
                      {t("lernziele.erkennbar", {
                        text: l.erkennbarAn === "" ? t("lernziele.erkennbar_offen") : l.erkennbarAn,
                      })}
                    </span>
                    <VerlinktVonAbschnitt liste={verlinkt[l.id]} />
                  </div>
                )}
                <span className={`stand stand-${l.stand}`}>{t(`stand.${l.stand}`)}</span>
                <button
                  type="button"
                  className={`wort-prioritaet wort-${l.prioritaet}`}
                  title={t("lernziele.wichtig_knopf", { stufe: t(`prioritaet.${l.prioritaet}`) })}
                  aria-label={`${t("lernziele.wichtig")}: ${t(`prioritaet.${l.prioritaet}`)}`}
                  onClick={() => void aendern(l.id, { prioritaet: NAECHSTE[l.prioritaet] })}
                >
                  {t(`prioritaet.${l.prioritaet}`)}
                </button>
                <input
                  type="checkbox"
                  className="kann-ich"
                  title={t("lernziele.kann_ich_hilfe")}
                  aria-label={t("lernziele.kann_ich")}
                  checked={l.stand === "selbst"}
                  onChange={(e) => void aendern(l.id, { selbst: e.target.checked })}
                />
              </li>
            ))}
          </ol>
        </div>
      )}
      {ziele && gekuerzt.length < ziele.length && (
        <button
          type="button"
          className="leiser-link"
          aria-expanded={alleZeigen}
          onClick={() => {
            setAlleZeigen(!alleZeigen);
          }}
        >
          {alleZeigen ? t("start.weniger") : t("lernziele.alle_anzeigen", { anzahl: String(ziele.length) })}
        </button>
      )}
    </section>
    {/* Ausserhalb des Abschnitts, damit die Liste des Fensters nicht zu den Lernzielen des Themas zählt. */}
    {ergaenzen && (
      <LernzieleErgaenzen
        themaId={props.themaId}
        schliessen={() => {
          setErgaenzen(false);
        }}
        gespeichert={(alle) => {
          setErgaenzen(false);
          const bisher = new Set(ziele?.map((l) => l.id));
          setFestgehalten((alt) => [...alt, ...alle.filter((l) => !bisher.has(l.id)).map((l) => l.id)]);
          setZiele(alle);
        }}
      />
    )}
    </>
  );
}

/**
 * Ticket 224: Wortlaut und "Daran erkennst du es" an Ort und Stelle ändern, seit Ticket 245 auch die Aufgabe, mit "Abbrechen" und "Speichern" wie bei einer
 * Karteikarte. Ausnahme vom Mockup, entschieden am 16.12.2026 vom Nutzer. Stand, Versuche, Karten und Plan hängen an
 * der ID des Lernziels und bleiben.
 */
function WortlautBearbeiten(props: {
  lernziel: Lernziel;
  speichern: (a: LernzielAendern) => Promise<boolean>;
  fertig: () => void;
  /** Ticket 304: Das Lernziel liegt im Papierkorb. */
  geloescht: () => void;
}) {
  return (
    <LernzielFelder
      werte={props.lernziel}
      speichern={(a) => {
        void props.speichern(a).then((ok) => {
          if (ok) props.fertig();
        });
      }}
      abbrechen={props.fertig}
      loeschen={
        /* Ticket 304: Löschen steht hinter dem Stift, nicht in jeder Zeile. Es legt das Lernziel in den Papierkorb. */
        <Loeschen
          frage="lernziel.loeschen_frage"
          werte={{ kurz: props.lernziel.kurznummer }}
          loeschen={() => lernzielLoeschen(props.lernziel.id)}
          geloescht={props.geloescht}
        />
      }
    />
  );
}

/**
 * Die Felder hinter dem Stift eines Lernziels: Wortlaut, "Daran erkennst du es" und die Aufgabe. Ticket 326: dieselben
 * Felder für ein Lernziel, das in "Neue Session" ohne Thema noch nicht gespeichert ist.
 */
export function LernzielFelder(props: {
  werte: { wortlaut: string; erkennbarAn: string; aufgabe: boolean };
  speichern: (werte: { wortlaut: string; erkennbarAn: string; aufgabe: boolean }) => void;
  abbrechen: () => void;
  loeschen?: ReactNode;
}) {
  const t = useT();
  const [wortlaut, setWortlaut] = useState(props.werte.wortlaut);
  const [erkennbarAn, setErkennbarAn] = useState(props.werte.erkennbarAn);
  const [aufgabe, setAufgabe] = useState(props.werte.aufgabe);
  return (
    <div className="lernziel-inhalt">
      <label className="feld">
        {t("lernziele.spalte.lernziel")}
        <textarea
          value={wortlaut}
          rows={2}
          maxLength={300}
          onChange={(e) => {
            setWortlaut(e.target.value);
          }}
        />
      </label>
      <label className="feld">
        {t("lernziele.erkennbar_feld")}
        <textarea
          value={erkennbarAn}
          rows={2}
          maxLength={500}
          onChange={(e) => {
            setErkennbarAn(e.target.value);
          }}
        />
      </label>
      <label className="haken klein" title={t("lernziele.aufgabe_hilfe")}>
        <input
          type="checkbox"
          checked={aufgabe}
          onChange={(e) => {
            setAufgabe(e.target.checked);
          }}
        />
        {t("lernziele.aufgabe")}
        <span className="leise">{t("lernziele.aufgabe_hilfe")}</span>
      </label>
      <div className="dialog-fuss rechts">
        {props.loeschen}
        <button type="button" className="neben klein-knopf" onClick={props.abbrechen}>
          {t("karten.abbrechen")}
        </button>
        <button
          type="button"
          className="haupt klein-knopf"
          disabled={wortlaut.trim() === ""}
          onClick={() => {
            props.speichern({ wortlaut, erkennbarAn, aufgabe });
          }}
        >
          {t("karten.speichern")}
        </button>
      </div>
    </div>
  );
}

/** Ein Ziehen von einem Kasten aus: Lage des Zeigers in der Fläche und das Lernziel darunter. */
/**
 * Plan der Lernziele. Ticket 300: als Netz wie im Prototyp `work/prototyp-plan/netz.html`, siehe `Netz.tsx`. Ticket 168:
 * Die Person bearbeitet ihn. Einen Kasten auf einen anderen ziehen setzt einen Pfeil, einen Pfeil antippen entfernt ihn,
 * die Zahl ändert den Schritt. Ohne Schritt liegt ein Lernziel in der Zwischenablage. Ticket 218: Es ist der gemeinsame
 * Plan von Person und Turny, Turny plant neue Sessions danach. "Vorschlag von Turny" setzt auf Turnys letzten eigenen
 * Vorschlag zurück.
 */
function Plan(props: {
  themaId: string;
  ziele: Lernziel[];
  melden?: ((text: string, stoerung?: boolean) => void) | undefined;
  /** Ticket 301: Doppelklick im Netz ändert den Namen eines Lernziels. */
  umbenennen: (id: string, wortlaut: string) => void;
  geaendert: ((plan: Lernzielplan) => void) | undefined;
}) {
  const t = useT();
  const { themaId, ziele, melden, geaendert } = props;
  // `undefined` bis geladen, `null` wenn das Laden scheiterte: Dann zeigt die Seite den Plan aus den Grundlagen.
  const [geladen, setGeladen] = useState<Themenplan | null | undefined>(undefined);
  // Ticket 301: die Stände vor den letzten Änderungen am Plan, für den Pfeil zurück. Nur in dieser Ansicht.
  const { aendern, zurueck } = useRueckgaengig<Lernzielplan>();

  useEffect(() => {
    let aktuell = true;
    void lernzielplanLaden(themaId).then((ergebnis) => {
      if (aktuell) setGeladen(ergebnis.ok ? ergebnis.wert : null);
    });
    return () => {
      aktuell = false;
    };
    // Neue Lernziele bringen neue Kästen und Pfeile mit, darum lädt der Plan mit der Liste neu.
  }, [themaId, ziele.length]);

  useEffect(() => {
    if (geladen) geaendert?.(geladen);
  }, [geladen, geaendert]);

  if (geladen === undefined) return null;
  const plan = lernzielPlan(ziele, geladen, geladen ? !geladen.wieVorschlag : false);
  const stand = planStand(ziele, geladen);

  const speichern = (neu: Lernzielplan) => aendern(stand, () => senden(neu));

  async function senden(neu: Lernzielplan): Promise<boolean> {
    const vorher = geladen ?? null;
    // Bis der Server antwortet, zeigt der Knopf "Vorschlag von Turny" den Stand von vorher.
    setGeladen({ ...neu, wieVorschlag: vorher?.wieVorschlag ?? true });
    const ergebnis = await lernzielplanSpeichern(themaId, neu);
    if (ergebnis.ok) setGeladen(ergebnis.wert);
    else {
      setGeladen(vorher);
      melden?.(t("fehler.allgemein"));
    }
    return ergebnis.ok;
  }

  async function zuruecksetzen(): Promise<boolean> {
    const ergebnis = await lernzielplanZuruecksetzen(themaId);
    if (ergebnis.ok) setGeladen(ergebnis.wert);
    else melden?.(t("fehler.allgemein"));
    return ergebnis.ok;
  }

  const { breite: B, hoehe: H } = KASTEN;
  // Ohne Schritt liegt ein Lernziel in der Zwischenablage unter dem Netz, nicht darin.
  const inAblage = new Set(plan.zwischenablage.map((k) => k.id));
  const imNetz = ziele.filter((z) => !inAblage.has(z.id));
  function schritt(k: PlanKasten, titel: string) {
    return (
      <span className="lernziel-schritt" title={titel}>
        {k.nr === null ? "–" : String(k.nr)}
        <select
          aria-label={titel}
          value={k.nr === null ? "" : String(k.nr)}
          onChange={(e) => void speichern(schrittSetzen(stand, k.id, e.target.value === "" ? null : Number(e.target.value)))}
        >
          <option value="">{t("lernziele.plan_in_ablage")}</option>
          {ziele.map((_, stelle) => {
            const nr = stelle + 1;
            const belegt = ziele.find((z) => z.id !== k.id && stand.schritte[z.id] === nr);
            return (
              <option key={nr} value={String(nr)}>
                {belegt ? t("lernziele.plan_belegt", { nr: String(nr), kurz: belegt.kurznummer }) : String(nr)}
              </option>
            );
          })}
        </select>
      </span>
    );
  }

  return (
    <div className="lernziel-plan">
      {plan.bearbeitet && (
        <div className="lernziel-plan-kopf">
          <button type="button" onClick={() => void aendern(stand, zuruecksetzen)}>
            {t("lernziele.plan_zuruecksetzen")}
          </button>
        </div>
      )}
      <Netz
        ziele={imNetz}
        plan={stand}
        onPfeil={(von, nach) => void speichern(pfeilUmschalten(stand, von, nach))}
        onPfad={(folge) => void speichern(pfadSetzen(stand, folge))}
        onGruppe={(id, gruppe) => void speichern(gruppeSetzen(stand, id, gruppe))}
        onUmbenennen={props.umbenennen}
        onZurueck={zurueck && (() => void zurueck(senden))}
      />
      {plan.zwischenablage.length > 0 && (
        <div className="lernziel-ablage" role="group" aria-label={t("lernziele.plan_zwischenablage")}>
          <span className="lernziel-ablage-titel" aria-hidden="true">
            {t("lernziele.plan_zwischenablage")}
          </span>
          <div className="lernziel-ablage-liste">
            {plan.zwischenablage.map((k) => (
              <div key={k.id} className="lernziel-kasten" title={`${k.kurznummer} · ${k.wortlaut}`} style={{ width: B, height: H }}>
                <span className="lernziel-kasten-name">
                  {schritt(k, t("lernziele.plan_schritt_waehlen"))}
                  <span aria-hidden="true">·</span>
                  <span>{k.name}</span>
                </span>
                <span className="lernziel-kasten-unter">{`${k.kurznummer} · ${t("lernziele.plan_ohne_schritt")}`}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
