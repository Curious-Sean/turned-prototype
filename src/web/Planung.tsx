import { useEffect, useMemo, useRef, useState } from "react";
import {
  PLANUNG_UMSETZUNGSFRAGEN,
  PLANUNG_ZIELFRAGEN,
  type Dokument,
  type Lernzeitziel,
  type Planung,
  type PlanungFrage,
  type PlanungLerntermin,
  type PlanungTeil,
  type PlanungTeilAendern,
  type PlanungZeit,
  type PlanungZeitAendern,
  type Termin,
  type Themenkarte,
  type ThemaKurz,
  type ZielGenauer,
  verteilungSchema,
} from "../shared/schemas";
import {
  etwasFrei,
  inGesperrterZeit,
  lernende,
  PLANUNG_TERMINARTEN,
  nachholenRechnen,
  planungRechnen,
  STANDARD_ZEIT,
  todoBelegungen,
  verteilungWaehlbar,
  zieltermin,
  type Belegung,
  type PlanungBilanz,
  type PlanungLage,
} from "../shared/planung";
import { heuteIso, isoDatum, letzterTag } from "../shared/termine";
import type { Schluessel } from "../shared/woerterbuch";
import {
  dokumenteLaden,
  dokumentEinordnen,
  inhalteLaden,
  lerntermineBestaetigen,
  lernzeitzielAendern,
  ordnerDokumenteLaden,
  planungAbbrechen,
  planungLaden,
  planungTeilEntfernen,
  planungTeilSpeichern,
  planungThemaWaehlen,
  planungZeitSpeichern,
  profilLaden,
  terminAnlegen,
  themenkartenLaden,
  zielGenauer,
} from "./api";
import { DialogHintergrund } from "./DialogHintergrund";
import { Dokumente } from "./Dokumente";
import { Icon } from "./Icon";
import { useExterneKalender } from "./KalenderExtern";
import { Fehlermeldung } from "./Meldefenster";
import { ZielFenster } from "./Profil";
import { useSelbstspeicher } from "./selbstspeicher";
import { useSprache, useT } from "./sprache";
import { TerminEintrag, TerminFormular, TerminPopup, useTermine } from "./Termine";
import { angepassteMinuten, minutenBisAllesSitzt, minutenText } from "./themenstand";
import { Zurueck } from "./Zurueck";

// Planung, Ticket 583 (04-oberflaeche.md, "Planung"): ein Plan, der bleibt, in sieben Schritten. Jede Angabe speichert
// sich selbst. Vergleich und Vorschlag rechnet der Browser, an ein Modell geht nur der Klick auf "Ziel genauer machen".

const SCHRITTE = ["themen", "termine", "ziel", "material", "zeit", "umsetzung", "plan"] as const;
type Schritt = (typeof SCHRITTE)[number];

const HILFE: Partial<Record<PlanungFrage, Schluessel>> = {
  zielErkennbar: "planung.hilfe.zielErkennbar",
  ausloeser: "planung.hilfe.ausloeser",
  naechsterSchritt: "planung.hilfe.naechsterSchritt",
};

/** Ticket 648, entschieden am 29.12.2026 vom Gründer: Diese Fragen tragen den Stern, die übrigen sind eingeklappt. */
const WICHTIG: ReadonlySet<PlanungFrage> = new Set<PlanungFrage>(["zielErkennbar", "zielNutzen", "ausloeser", "naechsterSchritt", "hindernisse"]);

type Melden = (text: string, stoerung?: boolean) => void;

/** Offene Änderungen, je Angabe ein Schlüssel "zeit|von" oder "<ID des Teils>|stunden". So ersetzt keine die andere. */
type Offen = Record<string, unknown>;

/** Alle Schritte sind durch: Der Plan öffnet sich mit der Zusammenfassung. */
function vollstaendig(p: Planung): boolean {
  return bereit(p) && (etwasFrei(p.zeit) || p.lerntermine.length > 0);
}

/** Die Pflichtangaben: mindestens ein Thema, bei jedem die Stunden. */
function bereit(p: Planung): boolean {
  return p.teile.length > 0 && p.teile.every((x) => x.stunden !== null);
}

/** Termine ab heute, ausser Lernterminen, die zu einem geplanten Thema oder zu keinem gehören. */
function plantermine(p: Planung, termine: Termin[]): Termin[] {
  const themen = new Set(p.teile.map((x) => x.themaId));
  return termine
    .filter((x) => PLANUNG_TERMINARTEN.includes(x.art) && letzterTag(x) >= heuteIso() && (x.themaId === null || themen.has(x.themaId)))
    .sort((a, b) => a.datum.localeCompare(b.datum));
}

/**
 * Was der Schritt "Termine" zeigt (Ticket 600): jeden künftigen Termin der geplanten Themen und ohne Thema, auch selbst
 * angelegte Lerntermine. Die aus dem Vorschlag stehen im Schritt "Deine Planung". `hier`: in diesem Schritt angelegte,
 * sie stehen immer da.
 */
function schritttermine(p: Planung, termine: Termin[], hier: string[]): Termin[] {
  const themen = new Set(p.teile.map((x) => x.themaId));
  const jetzt = new Date();
  const uhr = `${String(jetzt.getHours()).padStart(2, "0")}:${String(jetzt.getMinutes()).padStart(2, "0")}`;
  // Ein Lerntermin von heute, der schon begann, kann aus dem Vorschlag stammen: `lerntermine` nennt nur künftige.
  const kuenftig = (x: Termin) =>
    x.art === "lerntermin" ? `${x.datum} ${x.uhrzeit ?? "24:00"}` > `${heuteIso()} ${uhr}` : letzterTag(x) >= heuteIso();
  return termine
    .filter((x) => hier.includes(x.id) || (kuenftig(x) && !p.lerntermine.includes(x.id) && (x.themaId === null || themen.has(x.themaId))))
    .sort((a, b) => a.datum.localeCompare(b.datum));
}

/** Wovon der Vorschlag abhängt. Ändert es sich, rechnet der letzte Schritt die Lerntermine neu. */
function grundlage(p: Planung, termine: Termin[]): string {
  // Die Reserve ändert keinen Lerntermin.
  return JSON.stringify([p.zeit && { ...p.zeit, reserve: null }, p.teile.map((x) => [x.themaId, x.stunden, x.verteilung]), plantermine(p, termine).map((x) => [x.id, x.themaId, x.datum, x.endeDatum])]);
}

function useDatum(): (iso: string, mitWochentag?: boolean) => string {
  const { sprache } = useSprache();
  return (iso, mitWochentag = false) =>
    new Intl.DateTimeFormat(sprache === "de" ? "de-CH" : "en-GB", {
      ...(mitWochentag ? { weekday: "short" as const } : {}),
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(`${iso}T00:00:00`));
}

/** Was ausser den eigenen Terminen Zeit belegt, und was dabei fehlt. */
interface Belegt {
  geladen: boolean;
  belegungen: Belegung[];
  /** Sätze für die Person: was sich nicht laden liess und darum nicht oder mit altem Stand zählt. */
  hinweise: string[];
}

/** Ticket 594: Termine aus externen Kalendern und eingeplante Todos, entschieden am 27.12.2026 vom Gründer. */
function useBelegt(melden: Melden): Belegt {
  const t = useT();
  const extern = useExterneKalender(melden);
  /** Leer, bis die Antwort da ist. */
  const [todos, setTodos] = useState<{ ok: boolean; belegungen: Belegung[] } | null>(null);
  useEffect(() => {
    let gueltig = true;
    void inhalteLaden("todos").then((e) => {
      if (gueltig) setTodos({ ok: e.ok, belegungen: e.ok ? todoBelegungen(e.wert) : [] });
    });
    return () => {
      gueltig = false;
    };
  }, []);
  const belegungen = useMemo(() => [...extern.termine, ...(todos?.belegungen ?? [])], [extern.termine, todos]);
  return {
    geladen: extern.geladen !== "laedt" && todos !== null,
    belegungen,
    hinweise: [
      ...(extern.geladen === "fehler" ? [t("planung.extern_fehlt")] : []),
      ...extern.kalender.filter((k) => k.veraltet).map((k) => t("planung.extern_veraltet", { name: k.name })),
      ...(todos?.ok === false ? [t("planung.todos_fehlen")] : []),
    ],
  };
}

interface SeiteProps {
  themen: ThemaKurz[];
  zeitfaktor: number;
  /** Öffnet "Neues Thema" und meldet das angelegte. */
  neuesThema: (angelegt: (thema: { id: string }) => void) => void;
  themaOeffnen: (id: string) => void;
  dokumentOeffnen: (d: Dokument) => void;
  /** Ticket 600: zur Übersicht. Die Eingaben bleiben. */
  verlassen: () => void;
  melden: Melden;
}

export function Planungsseite(props: SeiteProps) {
  const t = useT();
  const { termine, geladen, neuLaden } = useTermine();
  const belegt = useBelegt(props.melden);
  const [planung, setPlanung] = useState<Planung | null>(null);
  const [schritt, setSchritt] = useState<Schritt>("themen");
  const [stand, setStand] = useState<"ruhig" | "gespeichert" | "fehler" | "lade_fehler">("ruhig");
  /** Ticket 661: Das Fenster zum Ziel steht offen, mit dem bisherigen Ziel. */
  const [zielFrage, setZielFrage] = useState<Lernzeitziel | null>(null);
  /** Die Grundlage, zu der die Lerntermine im Kalender passen. */
  const [basis, setBasis] = useState<string | null>(null);
  const [themaWahl, setThemaWahl] = useState<string | null>(null);
  /** Ohne Warten auf das nächste Zeichnen, sonst verlöre schnelles Ziehen im Raster Stunden. */
  const aktuell = useRef<Planung | null>(null);
  const setzen = (p: Planung) => {
    aktuell.current = p;
    setPlanung(p);
  };

  useEffect(() => {
    let gueltig = true;
    void planungLaden().then((e) => {
      if (!gueltig) return;
      if (!e.ok) {
        setStand("lade_fehler");
        return;
      }
      aktuell.current = e.wert;
      setPlanung(e.wert);
      if (vollstaendig(e.wert)) setSchritt("plan");
    });
    return () => {
      gueltig = false;
    };
  }, []);
  useEffect(() => {
    if (basis === null && planung && geladen) setBasis(grundlage(planung, termine));
  }, [basis, planung, geladen, termine]);

  const speicher = useSelbstspeicher<Offen>(async (offen, verlassen) => {
    const je = new Map<string, Record<string, unknown>>();
    for (const [schluessel, wert] of Object.entries(offen)) {
      const [wer = "", was = ""] = schluessel.split("|");
      je.set(wer, { ...je.get(wer), [was]: wert });
    }
    const antworten = await Promise.all(
      [...je].map(([wer, aenderung]) =>
        wer === "zeit"
          ? planungZeitSpeichern(aenderung as PlanungZeitAendern, verlassen)
          : planungTeilSpeichern(wer, aenderung as PlanungTeilAendern, verlassen),
      ),
    );
    // Ein Teil, der inzwischen nicht mehr im Plan ist, braucht kein zweites Mal.
    const ok = antworten.every((e) => e.ok || e.code === "nicht_gefunden");
    setStand(ok ? "gespeichert" : "fehler");
    return ok;
  });
  const vormerken = (wer: string, aenderung: object) => {
    speicher.vormerken(Object.fromEntries(Object.entries(aenderung).map(([was, wert]) => [`${wer}|${was}`, wert])));
  };

  const zeitAendern = (aenderung: PlanungZeitAendern) => {
    if (!aktuell.current) return;
    setzen({ ...aktuell.current, zeit: { ...(aktuell.current.zeit ?? STANDARD_ZEIT), ...aenderung } });
    vormerken("zeit", aenderung);
  };
  const teilAendern = (id: string, aenderung: PlanungTeilAendern) => {
    if (!aktuell.current) return;
    setzen({ ...aktuell.current, teile: aktuell.current.teile.map((x) => (x.id === id ? { ...x, ...aenderung } : x)) });
    vormerken(id, aenderung);
  };
  /** Übernimmt, was der Server am Umfang des Plans geändert hat. Eingaben, die noch unterwegs sind, bleiben stehen. */
  const abgleichen = (neu: Planung) => {
    const alt = new Map(aktuell.current?.teile.map((x) => [x.id, x]));
    const zeit = aktuell.current?.zeit;
    setzen({ zeit: zeit ? { ...zeit, reserve: neu.zeit?.reserve ?? zeit.reserve } : neu.zeit, lerntermine: neu.lerntermine, nachholen: neu.nachholen, teile: neu.teile.map((x) => alt.get(x.id) ?? x) });
  };
  const waehlen = async (themaId: string) => {
    await speicher.speichern();
    const e = await planungThemaWaehlen(themaId);
    if (e.ok) abgleichen(e.wert);
    else props.melden(t("fehler.allgemein"), true);
  };
  const entfernen = async (teil: PlanungTeil) => {
    await speicher.speichern();
    const e = await planungTeilEntfernen(teil.id);
    const neu = e.ok ? await planungLaden() : e;
    if (!neu.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    abgleichen(neu.wert);
    await neuLaden();
    props.melden(t("planung.thema_entfernt", { thema: teil.themaName }));
  };

  const abbrechen = async (): Promise<boolean> => {
    // Auch die letzte Eingabe soll sich wiederherstellen lassen.
    await speicher.speichern();
    const e = await planungAbbrechen();
    if (!e.ok) return false;
    await neuLaden();
    props.melden(t("planung.abgebrochen"));
    props.verlassen();
    return true;
  };

  const zurueck = <Zurueck ziel="profil.zurueck" zurueck={props.verlassen} />;
  if (stand === "lade_fehler") {
    return (
      <main className="start planung-seite">
        {zurueck}
        <Fehlermeldung text={t("fehler.allgemein")} />
      </main>
    );
  }
  if (!planung || !geladen || !belegt.geladen || basis === null) {
    return (
      <main className="start planung-seite">
        {zurueck}
        <p className="leise">{t("planung.laedt")}</p>
      </main>
    );
  }

  const nr = SCHRITTE.indexOf(schritt);
  const frei = bereit(planung);
  const gehen = (ziel: Schritt | undefined) => {
    if (!ziel) return;
    // Wer den Schritt "Zeit" verlässt, hat seine Zeiten bestätigt, auch wenn alles bei der Vorauswahl blieb.
    if (schritt === "zeit" && planung.zeit === null) zeitAendern(STANDARD_ZEIT);
    setSchritt(ziel);
    window.scrollTo(0, 0);
  };
  const teil = planung.teile.find((x) => x.id === themaWahl) ?? planung.teile[0];
  const themenwahl = planung.teile.length === 1 ? (
    <span className="leise">{teil?.themaName}</span>
  ) : (
    <div className="wahl planung-themenwahl">
      {planung.teile.map((x) => (
        <button
          key={x.id}
          type="button"
          className={x.id === teil?.id ? "an" : undefined}
          aria-pressed={x.id === teil?.id}
          onClick={() => {
            setThemaWahl(x.id);
          }}
        >
          {x.themaName}
        </button>
      ))}
    </div>
  );

  return (
    <main className="start planung-seite">
      {zurueck}
      <div className="planung-kopf">
        <h1>{t("planung.titel")}</h1>
        {stand === "gespeichert" && <span className="klein leise">{t("notiz.gespeichert")}</span>}
      </div>
      {stand === "fehler" && <Fehlermeldung text={t("notiz.fehler_speichern")} />}
      <span className="planung-schritt-text klein leise">
        {t("planung.schritt_von", { n: String(nr + 1), von: String(SCHRITTE.length) })}
      </span>
      <nav className="schritte planung-schritte" aria-label={t("planung.titel")}>
        {SCHRITTE.map((s, i) => (
          <button
            key={s}
            type="button"
            className={i <= nr ? "erreicht" : ""}
            aria-current={s === schritt ? "step" : undefined}
            aria-label={t(`planung.schritt.${s}`)}
            disabled={!frei && s !== "themen"}
            onClick={() => {
              gehen(s);
            }}
          >
            <span className="balken" />
            <span className={s === schritt ? "aktuell planung-schritt-name" : "planung-schritt-name"}>{t(`planung.schritt.${s}`)}</span>
          </button>
        ))}
      </nav>

      <section className="planung-karte" aria-labelledby="planung-schritt-titel">
        <h2 id="planung-schritt-titel">{t(`planung.schritt.${schritt}`)}</h2>
        {schritt === "themen" && (
          <ThemenSchritt
            planung={planung}
            themen={props.themen}
            zeitfaktor={props.zeitfaktor}
            waehlen={waehlen}
            entfernen={entfernen}
            stunden={(id, stunden) => {
              teilAendern(id, { stunden });
            }}
            neuesThema={() => {
              props.neuesThema((thema) => void waehlen(thema.id));
            }}
          />
        )}
        {schritt === "termine" && <TermineSchritt planung={planung} melden={props.melden} />}
        {schritt === "ziel" && teil && (
          <>
            {themenwahl}
            <Fragen
              key={teil.id}
              teil={teil}
              fragen={PLANUNG_ZIELFRAGEN}
              aendern={(a) => {
                teilAendern(teil.id, a);
              }}
            />
          </>
        )}
        {schritt === "material" && teil && (
          <>
            {themenwahl}
            <Material key={teil.id} teil={teil} themaOeffnen={props.themaOeffnen} dokumentOeffnen={props.dokumentOeffnen} melden={props.melden} />
          </>
        )}
        {schritt === "zeit" && (
          <ZeitSchritt
            zeit={planung.zeit ?? STANDARD_ZEIT}
            aendern={zeitAendern}
            lage={planungRechnen(planung, termine, belegt.belegungen, new Date())}
            hinweise={belegt.hinweise}
          />
        )}
        {schritt === "umsetzung" && teil && (
          <>
            {themenwahl}
            <Fragen
              key={teil.id}
              teil={teil}
              fragen={PLANUNG_UMSETZUNGSFRAGEN}
              aendern={(a) => {
                teilAendern(teil.id, a);
              }}
            />
          </>
        )}
        {schritt === "plan" && (
          <PlanSchritt
            planung={planung}
            zeitAendern={zeitAendern}
            termine={termine}
            belegt={belegt}
            geaendert={grundlage(planung, termine) !== basis}
            teilAendern={teilAendern}
            gehen={gehen}
            verlassen={props.verlassen}
            bestaetigen={async (lerntermine, dazu) => {
              await speicher.speichern();
              const e = await lerntermineBestaetigen(lerntermine, dazu);
              const neu = e.ok ? await planungLaden() : e;
              if (!neu.ok) {
                props.melden(t("fehler.allgemein"), true);
                return false;
              }
              abgleichen(neu.wert);
              setBasis(grundlage(planung, termine));
              await neuLaden();
              if (lerntermine.length === 0) return true;
              // Ticket 661: einmal fragen, was neben dem Plan gilt.
              const profil = await profilLaden();
              if (profil.ok && profil.wert.zielWahl === null) setZielFrage(profil.wert.ziel);
              return true;
            }}
          />
        )}
      </section>

      <div className="planung-fuss">
        <button
          type="button"
          className="neben"
          disabled={nr === 0}
          onClick={() => {
            gehen(SCHRITTE[nr - 1]);
          }}
        >
          {t("planung.zurueck")}
        </button>
        {nr < SCHRITTE.length - 1 && (
          <button
            type="button"
            className="haupt"
            disabled={!frei}
            onClick={() => {
              gehen(SCHRITTE[nr + 1]);
            }}
          >
            {t("planung.weiter")}
          </button>
        )}
      </div>
      {!frei && <p className="klein leise">{t("planung.stunden_fehlt")}</p>}
      {planung.teile.length > 0 && <Abbrechen abbrechen={abbrechen} />}
      {zielFrage && (
        <ZielFenster
          ziel={zielFrage}
          wahl="routine"
          schliessen={() => {
            // Ohne Antwort bleibt es beim Routineziel, damit Turned nur einmal fragt.
            void lernzeitzielAendern(zielFrage, "routine");
            setZielFrage(null);
          }}
          gespeichert={(text) => {
            setZielFrage(null);
            props.melden(text);
          }}
          melden={props.melden}
        />
      )}
    </main>
  );
}

/** "Planung abbrechen" mit Rückfrage, Ticket 600. Escape und "Weiter planen" lassen alles, wie es ist. */
function Abbrechen(props: { abbrechen: () => Promise<boolean> }) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const [stand, setStand] = useState<"ruhig" | "laeuft" | "fehler">("ruhig");
  const knopf = useRef<HTMLButtonElement>(null);
  const weiter = () => {
    setOffen(false);
    setStand("ruhig");
    knopf.current?.focus();
  };
  return (
    <>
      <button
        ref={knopf}
        type="button"
        className="link planung-links"
        onClick={() => {
          setOffen(true);
        }}
      >
        {t("planung.abbrechen")}
      </button>
      {offen && (
        <DialogHintergrund beiEscape={weiter}>
          <div className="dialog schmal" role="alertdialog" aria-modal="true" aria-labelledby="planung-abbrechen-titel" aria-describedby="planung-abbrechen-frage">
            <div className="dialog-kopf">
              <h3 id="planung-abbrechen-titel">{t("planung.abbrechen")}</h3>
            </div>
            <p id="planung-abbrechen-frage">{t("planung.abbrechen_frage")}</p>
            {stand === "fehler" && <Fehlermeldung text={t("fehler.allgemein")} />}
            <div className="dialog-fuss rechts">
              <button type="button" className="neben" autoFocus onClick={weiter}>
                {t("planung.weiter_planen")}
              </button>
              <button
                type="button"
                className="haupt"
                disabled={stand === "laeuft"}
                onClick={() => {
                  setStand("laeuft");
                  void props.abbrechen().then((ok) => {
                    if (!ok) setStand("fehler");
                  });
                }}
              >
                {t("planung.abbrechen")}
              </button>
            </div>
          </div>
        </DialogHintergrund>
      )}
    </>
  );
}

function ThemenSchritt(props: {
  planung: Planung;
  themen: ThemaKurz[];
  zeitfaktor: number;
  waehlen: (themaId: string) => Promise<void>;
  entfernen: (teil: PlanungTeil) => Promise<void>;
  stunden: (id: string, stunden: number | null) => void;
  neuesThema: () => void;
}) {
  const t = useT();
  const [karten, setKarten] = useState<Themenkarte[]>([]);
  /** Das Thema, dessen Häkchen gerade zum Server geht. */
  const [unterwegs, setUnterwegs] = useState<string | null>(null);
  const anzahl = props.themen.length;
  useEffect(() => {
    let gueltig = true;
    void themenkartenLaden().then((e) => {
      if (gueltig && e.ok) setKarten(e.wert);
    });
    return () => {
      gueltig = false;
    };
  }, [anzahl]);

  const schaetzung = (themaId: string): string | null => {
    const karte = karten.find((k) => k.id === themaId);
    if (!karte) return null;
    const ziele = Object.entries(karte.staende).flatMap(([stand, n]) =>
      Array.from({ length: n }, () => ({ stand: stand as keyof Themenkarte["staende"] })),
    );
    const minuten = angepassteMinuten(minutenBisAllesSitzt(ziele), karte.lernzeitFaktor, props.zeitfaktor);
    return minuten > 0 ? minutenText(minuten) : null;
  };

  return (
    <>
      <p>{t("planung.themen_frage")}</p>
      <ul className="planung-themen">
        {props.themen.map((thema) => {
          const teil = props.planung.teile.find((x) => x.themaId === thema.id);
          return (
            <li key={thema.id}>
              <label className="planung-thema">
                <input
                  type="checkbox"
                  checked={(teil !== undefined) !== (unterwegs === thema.id)}
                  disabled={unterwegs !== null}
                  onChange={() => {
                    setUnterwegs(thema.id);
                    void (teil ? props.entfernen(teil) : props.waehlen(thema.id)).finally(() => {
                      setUnterwegs(null);
                    });
                  }}
                />
                <span>{thema.name}</span>
              </label>
              {teil && (
                <Stundenfeld
                  wert={teil.stunden}
                  schaetzung={schaetzung(thema.id)}
                  aendern={(n) => {
                    props.stunden(teil.id, n);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className="neben klein-knopf planung-links" onClick={props.neuesThema}>
        <Icon name="add" groesse={16} />
        {t("planung.neues_thema")}
      </button>
    </>
  );
}

/** Die Pflichtfrage nach den Stunden. Die Schätzung von Turned steht erst nach der Eingabe daneben. */
function Stundenfeld(props: { wert: number | null; schaetzung: string | null; aendern: (n: number | null) => void }) {
  const t = useT();
  const [text, setText] = useState(props.wert === null ? "" : String(props.wert));
  return (
    <div className="planung-stunden">
      <label className="feld">
        <span className="feldname">{t("planung.stunden")}</span>
        <input
          type="text"
          inputMode="decimal"
          value={text}
          required
          onChange={(e) => {
            setText(e.target.value);
            const n = Math.round(Number(e.target.value.trim().replace(",", ".")) * 2) / 2;
            props.aendern(n >= 0.5 && n <= 1000 ? n : null);
          }}
        />
      </label>
      <span className="klein leise">{t("planung.stunden_hilfe")}</span>
      {text.trim() !== "" && props.wert === null && <span className="klein planung-warnung">{t("planung.stunden_ungueltig")}</span>}
      {props.wert !== null && props.schaetzung !== null && (
        <span className="klein leise">{t("planung.turned_schaetzt", { zeit: props.schaetzung })}</span>
      )}
    </div>
  );
}

function TermineSchritt(props: { planung: Planung; melden: Melden }) {
  const t = useT();
  const { termine, neuLaden } = useTermine();
  const [formOffen, setFormOffen] = useState(false);
  /** Hier angelegte Termine. Sie stehen in der Liste, solange der Schritt offen ist, auch vergangene und andere Themen. */
  const [hier, setHier] = useState<string[]>([]);
  const liste = schritttermine(props.planung, termine, hier);
  const [einziges] = props.planung.teile;
  return (
    <>
      <p>{t("planung.termine_frage")}</p>
      <div className="termine planung-termine">
        {liste.length === 0 && <span className="leise">{t("planung.termine_keine")}</span>}
        {liste.map((x) => (
          <TerminEintrag key={x.id} termin={x} form="zeile" melden={props.melden} />
        ))}
      </div>
      <button
        type="button"
        className="neben klein-knopf planung-links"
        onClick={() => {
          setFormOffen(true);
        }}
      >
        <Icon name="add" groesse={16} />
        {t("termin.hinzufuegen")}
      </button>
      {formOffen && (
        <TerminPopup
          titel="termin.titel_neu"
          schliessen={() => {
            setFormOffen(false);
          }}
        >
          <TerminFormular
            offenesThema={props.planung.teile.length === 1 && einziges ? einziges.themaId : null}
            datum=""
            art="pruefung"
            speichern={async (eingabe) => {
              const e = await terminAnlegen(eingabe);
              if (!e.ok) return false;
              setHier((ids) => [...ids, e.wert.id]);
              await neuLaden();
              setFormOffen(false);
              props.melden(t("termin.gespeichert"));
              return true;
            }}
          />
        </TerminPopup>
      )}
    </>
  );
}

function Fragen(props: { teil: PlanungTeil; fragen: readonly PlanungFrage[]; aendern: (a: PlanungTeilAendern) => void }) {
  const t = useT();
  const { teil } = props;
  const uebrige = props.fragen.filter((f) => !WICHTIG.has(f));
  // Schon Geschriebenes bleibt sichtbar. Der Wert gilt beim Öffnen des Schritts, danach klappt nur die Person.
  const [offen] = useState(() => uebrige.some((f) => teil[f].trim() !== ""));
  const eine = (frage: PlanungFrage) => {
    const hilfe = HILFE[frage];
    return (
      <div key={frage} className="planung-frage">
        <label className="feld">
          <span className="feldname">
            {WICHTIG.has(frage) && (
              <span className="planung-stern" role="img" aria-label={t("planung.wichtig")} title={t("planung.wichtig")}>
                <Icon name="star" groesse={18} />
              </span>
            )}
            {t(`planung.frage.${frage}`)}
          </span>
          {hilfe && <span className="klein leise">{t(hilfe)}</span>}
          <textarea
            rows={2}
            maxLength={4000}
            value={teil[frage]}
            onChange={(e) => {
              props.aendern({ [frage]: e.target.value });
            }}
          />
        </label>
        {frage === "zielErkennbar" && (
          <Genauer
            teil={teil}
            uebernehmen={(zielErkennbar) => {
              props.aendern({ zielErkennbar });
            }}
          />
        )}
      </div>
    );
  };
  return (
    <>
      <p className="klein leise">{t("planung.freiwillig")}</p>
      {props.fragen.filter((f) => WICHTIG.has(f)).map(eine)}
      <details className="planung-uebrige" open={offen}>
        <summary>{t("planung.weitere_fragen", { n: String(uebrige.length) })}</summary>
        <div>{uebrige.map(eine)}</div>
      </details>
    </>
  );
}

/** "Ziel genauer machen": der einzige Knopf der Planung, der etwas an den KI-Anbieter schickt. */
function Genauer(props: { teil: PlanungTeil; uebernehmen: (text: string) => void }) {
  const t = useT();
  const [stand, setStand] = useState<"ruhig" | "laeuft" | "fehler">("ruhig");
  const [ergebnis, setErgebnis] = useState<ZielGenauer | null>(null);
  const antwort = props.teil.zielErkennbar.trim();
  return (
    <div className="planung-genauer">
      <button
        type="button"
        className="neben klein-knopf planung-links"
        disabled={antwort === "" || stand === "laeuft"}
        onClick={() => {
          setStand("laeuft");
          setErgebnis(null);
          void zielGenauer(props.teil.id, antwort).then((e) => {
            setStand(e.ok ? "ruhig" : "fehler");
            if (e.ok) setErgebnis(e.wert);
          });
        }}
      >
        {t(stand === "laeuft" ? "planung.genauer_laeuft" : "planung.genauer")}
      </button>
      {stand === "fehler" && <Fehlermeldung text={t("planung.genauer_fehler")} />}
      {ergebnis && (
        <div className="planung-vorschlag" role="status">
          {ergebnis.rueckfrage !== "" && (
            <div>
              <span className="klein leise">{t("planung.rueckfrage")}</span>
              <p>{ergebnis.rueckfrage}</p>
            </div>
          )}
          <div>
            <span className="klein leise">{t("planung.vorschlag")}</span>
            <p>{ergebnis.vorschlag}</p>
          </div>
          <div className="planung-knoepfe">
            <button
              type="button"
              className="haupt klein-knopf"
              onClick={() => {
                props.uebernehmen(ergebnis.vorschlag);
                setErgebnis(null);
              }}
            >
              {t("planung.uebernehmen")}
            </button>
            <button
              type="button"
              className="neben klein-knopf"
              onClick={() => {
                setErgebnis(null);
              }}
            >
              {t("planung.nicht_uebernehmen")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Dokumente des Themas wie auf seiner Seite. Vorhandene ohne Thema lassen sich hier einordnen. */
function Material(props: { teil: PlanungTeil; themaOeffnen: (id: string) => void; dokumentOeffnen: (d: Dokument) => void; melden: Melden }) {
  const t = useT();
  const [lose, setLose] = useState<Dokument[]>([]);
  const [stand, setStand] = useState(0);
  useEffect(() => {
    let gueltig = true;
    void Promise.all([dokumenteLaden(null), ordnerDokumenteLaden()]).then((antworten) => {
      if (gueltig) setLose(antworten.flatMap((e) => (e.ok ? e.wert : [])));
    });
    return () => {
      gueltig = false;
    };
  }, [stand]);
  return (
    <>
      <p>{t("planung.material_frage")}</p>
      <Dokumente key={stand} themaId={props.teil.themaId} melden={props.melden} oeffnen={props.dokumentOeffnen} />
      {lose.length > 0 && (
        <label className="feld">
          <span className="feldname">{t("planung.material_vorhanden")}</span>
          <select
            value=""
            onChange={(e) => {
              void dokumentEinordnen(e.target.value, { themaId: props.teil.themaId }).then((antwort) => {
                if (antwort.ok) setStand((n) => n + 1);
                else props.melden(t("fehler.allgemein"), true);
              });
            }}
          >
            <option value="" disabled>
              {t("planung.material_waehlen")}
            </option>
            {lose.map((d) => (
              <option key={d.id} value={d.id}>
                {d.dateiname}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="klein leise">
        {t("planung.lernziele_hinweis")}{" "}
        <button
          type="button"
          className="link"
          onClick={() => {
            props.themaOeffnen(props.teil.themaId);
          }}
        >
          {t("planung.zum_thema")}
        </button>
      </p>
    </>
  );
}

const STUNDEN = Array.from({ length: 24 }, (_, i) => i);
const TAGE = [0, 1, 2, 3, 4, 5, 6];

function ZeitSchritt(props: { zeit: PlanungZeit; aendern: (a: PlanungZeitAendern) => void; lage: PlanungLage; hinweise: string[] }) {
  const t = useT();
  const datum = useDatum();
  const { zeit, aendern } = props;
  const [ausnahmeTag, setAusnahmeTag] = useState("");
  const [ausnahmeStunden, setAusnahmeStunden] = useState("0");
  return (
    <>
      <p>{t("planung.zeit_frage")}</p>
      {!etwasFrei(zeit) && <p className="planung-warnung">{t("planung.nichts_frei")}</p>}
      <Wochenraster
        gesperrt={zeit.gesperrt}
        aendern={(gesperrt) => {
          aendern({ gesperrt });
        }}
      />
      <div className="planung-zeitfelder">
        <label className="feld">
          <span className="feldname">{t("planung.hoechstens")}</span>
          <Stundenwahl
            ab={0.5}
            ohneGrenze
            wert={zeit.maxStunden === null ? "" : String(zeit.maxStunden)}
            aendern={(n) => {
              aendern({ maxStunden: n === "" ? null : Number(n) });
            }}
          />
          {props.lage.schnitt > 0 && <span className="klein leise">{t("planung.im_schnitt", { n: String(props.lage.schnitt) })}</span>}
        </label>
        {(["von", "bis"] as const).map((was) => (
          <label key={was} className="feld">
            <span className="feldname">{t(`planung.${was}`)}</span>
            <input
              type="date"
              value={zeit[was] ?? props.lage[was]}
              min={was === "bis" ? props.lage.von : heuteIso()}
              onChange={(e) => {
                aendern({ [was]: e.target.value === "" ? null : e.target.value });
              }}
            />
            {was === "bis" && zeit.bis !== null && zeit.bis < heuteIso() && (
              <span className="klein planung-warnung">{t("planung.bis_vorbei", { datum: datum(props.lage.bis) })}</span>
            )}
          </label>
        ))}
      </div>
      <div className="planung-ausnahmen">
        <span className="feldname">{t("planung.ausnahmen")}</span>
        <span className="klein leise">{t("planung.ausnahmen_hilfe")}</span>
        {zeit.ausnahmen.length > 0 && (
          <ul>
            {zeit.ausnahmen.map((a) => (
              <li key={a.datum}>
                <span>{datum(a.datum, true)}</span>
                <span>{t("planung.stunden_kurz", { n: String(a.stunden) })}</span>
                <button
                  type="button"
                  className="symbol"
                  aria-label={t("planung.ausnahme_entfernen", { tag: datum(a.datum) })}
                  onClick={() => {
                    aendern({ ausnahmen: zeit.ausnahmen.filter((x) => x.datum !== a.datum) });
                  }}
                >
                  <Icon name="close" groesse={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="planung-zeile">
          <input
            type="date"
            value={ausnahmeTag}
            min={heuteIso()}
            aria-label={t("planung.ausnahme_tag")}
            onChange={(e) => {
              setAusnahmeTag(e.target.value);
            }}
          />
          <Stundenwahl ab={0} wert={ausnahmeStunden} name={t("planung.ausnahme_stunden")} aendern={setAusnahmeStunden} />
          <button
            type="button"
            className="neben klein-knopf"
            disabled={ausnahmeTag === ""}
            onClick={() => {
              const rest = zeit.ausnahmen.filter((x) => x.datum !== ausnahmeTag);
              const neu = [...rest, { datum: ausnahmeTag, stunden: Number(ausnahmeStunden) }];
              aendern({ ausnahmen: neu.sort((a, b) => a.datum.localeCompare(b.datum)) });
              setAusnahmeTag("");
            }}
          >
            {t("planung.ausnahme_hinzufuegen")}
          </button>
        </div>
      </div>
      {etwasFrei(zeit) && <Vergleich lage={props.lage} hinweise={props.hinweise} reserve={zeit.reserve} aendern={aendern} />}
    </>
  );
}

function Stundenwahl(props: { ab: number; wert: string; name?: string; ohneGrenze?: boolean; aendern: (n: string) => void }) {
  const t = useT();
  return (
    <select
      value={props.wert}
      aria-label={props.name}
      onChange={(e) => {
        props.aendern(e.target.value);
      }}
    >
      {props.ohneGrenze && <option value="">{t("planung.keine_grenze")}</option>}
      {Array.from({ length: (24 - props.ab) * 2 + 1 }, (_, i) => String(props.ab + i / 2)).map((n) => (
        <option key={n} value={n}>
          {t("planung.stunden_kurz", { n })}
        </option>
      ))}
    </select>
  );
}

/**
 * Das Raster der Woche. Mit der Maus malt Ziehen über mehrere Stunden. Auf dem Handy bleibt Ziehen das Scrollen der
 * Seite, dort sperrt ein Tippen auf Tag oder Uhrzeit die ganze Reihe.
 */
function Wochenraster(props: { gesperrt: number[]; aendern: (gesperrt: number[]) => void }) {
  const t = useT();
  const namen = t("kalender.wochentage").split(" ");
  const gesperrt = new Set(props.gesperrt);
  /** Beim Ziehen: ob die berührten Stunden gesperrt oder frei werden. */
  const malen = useRef<boolean | null>(null);
  const maus = useRef(false);
  /** Während des Ziehens führt dieser Stand, das Zeichnen kommt später. */
  const stand = useRef(props.gesperrt);
  stand.current = props.gesperrt;

  useEffect(() => {
    const ende = () => {
      malen.current = null;
    };
    window.addEventListener("pointerup", ende);
    window.addEventListener("pointercancel", ende);
    return () => {
      window.removeEventListener("pointerup", ende);
      window.removeEventListener("pointercancel", ende);
    };
  }, []);

  const setzen = (felder: number[], sperren: boolean) => {
    const neu = new Set(stand.current);
    for (const i of felder) {
      if (sperren) neu.add(i);
      else neu.delete(i);
    }
    stand.current = [...neu].sort((a, b) => a - b);
    props.aendern(stand.current);
  };
  /** Ist etwas in der Reihe frei, sperrt der Klick alles, sonst gibt er alles frei. */
  const reihe = (felder: number[]) => {
    setzen(felder, felder.some((i) => !gesperrt.has(i)));
  };

  return (
    <div className="planung-raster-rahmen">
      <span className="klein leise">{t("planung.raster_hilfe")}</span>
      <div className="planung-raster">
        <span />
        {TAGE.map((tag) => (
          <button
            key={tag}
            type="button"
            className="planung-raster-kopf"
            aria-label={t("planung.raster_tag", { tag: namen[tag] ?? "" })}
            onClick={() => {
              reihe(STUNDEN.map((h) => tag * 24 + h));
            }}
          >
            {namen[tag]}
          </button>
        ))}
        {STUNDEN.map((h) => (
          <div key={h} className="planung-raster-zeile">
            <button
              type="button"
              className="planung-raster-kopf"
              aria-label={t("planung.raster_stunde", { stunde: String(h) })}
              onClick={() => {
                reihe(TAGE.map((tag) => tag * 24 + h));
              }}
            >
              {h}
            </button>
            {TAGE.map((tag) => {
              const i = tag * 24 + h;
              return (
                <button
                  key={tag}
                  type="button"
                  className="planung-zelle"
                  aria-pressed={gesperrt.has(i)}
                  aria-label={t("planung.raster_zelle", { tag: namen[tag] ?? "", stunde: String(h) })}
                  onPointerDown={(e) => {
                    maus.current = e.pointerType !== "touch";
                    if (!maus.current || e.button !== 0) return;
                    malen.current = !gesperrt.has(i);
                    setzen([i], malen.current);
                  }}
                  onPointerEnter={() => {
                    if (malen.current !== null) setzen([i], malen.current);
                  }}
                  onClick={(e) => {
                    // Mit der Maus hat schon das Drücken gewirkt. Hier zählen Tippen und Tastatur.
                    if (e.detail === 0 || !maus.current) setzen([i], !gesperrt.has(i));
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Vergleich(props: { lage: PlanungLage; hinweise: string[]; reserve: boolean; aendern: (a: PlanungZeitAendern) => void }) {
  const t = useT();
  const datum = useDatum();
  const { lage } = props;
  const runden = (n: number) => Math.round(n * 10) / 10;
  const stunden = (n: number) => t("planung.stunden_kurz", { n: String(n) });
  const zeile = (schluessel: string, titel: string, b: PlanungBilanz, fehltText: "planung.fehlt" | "planung.fehlt_termin") => {
    const breite = (n: number) => ({ width: `${String((n / Math.max(b.noetig, b.frei, 0.5)) * 100)}%` });
    return (
      <div key={schluessel} className={b.fehlt > 0 ? "planung-bilanz knapp" : "planung-bilanz"}>
        <div className="planung-bilanz-kopf">
          <span>{titel}</span>
          <span>{t("planung.noetig_frei", { noetig: String(b.noetig), frei: String(b.frei) })}</span>
        </div>
        <div className="planung-balken">
          <span style={breite(b.lernen)} />
          {b.reserve > 0 && <span className="reserve" style={breite(b.reserve)} />}
        </div>
        {b.reserve > 0 && (
          <div className="planung-legende">
            <span>{t("planung.balken_lernen", { zeit: stunden(b.lernen) })}</span>
            <span className="reserve">{t("planung.balken_reserve", { zeit: stunden(b.reserve) })}</span>
          </div>
        )}
        <span>
          {b.fehlt > 0
            ? t(fehltText, { n: String(runden(b.fehlt + b.reserveFehlt)) })
            : b.reserveFehlt > 0
              ? t("planung.reserve_fehlt", { n: String(b.reserveFehlt) })
              : t("planung.reicht", { n: String(runden(b.frei - b.noetig)) })}
        </span>
      </div>
    );
  };
  return (
    <div className="planung-vergleich">
      <div className="planung-vergleich-kopf">
        <h3>{t("planung.vergleich")}</h3>
        <Reserve
          an={props.reserve}
          setzen={(reserve) => {
            props.aendern({ reserve });
          }}
        />
      </div>
      {zeile("alle", t("planung.alle_themen", { datum: datum(lage.bis) }), lage, "planung.fehlt")}
      {lage.jeTermin.map((b) =>
        zeile(
          b.termin.id,
          t("planung.bis_termin", { termin: b.termin.name, datum: datum(b.ende) }),
          b,
          "planung.fehlt_termin",
        ),
      )}
      {props.hinweise.map((h) => (
        <span key={h} className="klein planung-warnung">
          {h}
        </span>
      ))}
      <span className="klein leise">{t("planung.belegt_hinweis")}</span>
    </div>
  );
}

/** Der Schalter der Reserve, Ticket 598: Einschalten gilt sofort, Ausschalten erst nach der Warnung darunter. */
function Reserve(props: { an: boolean; setzen: (an: boolean) => void }) {
  const t = useT();
  const [warnung, setWarnung] = useState(false);
  const schalter = useRef<HTMLButtonElement>(null);
  const schliessen = () => {
    setWarnung(false);
    schalter.current?.focus();
  };
  return (
    <>
      <span className="planung-reserve">
        {t("planung.reserve")}
        <button
          ref={schalter}
          type="button"
          role="switch"
          className={props.an ? "schalter an" : "schalter"}
          aria-checked={props.an}
          aria-label={t("planung.reserve")}
          onClick={() => {
            if (props.an) setWarnung(true);
            else props.setzen(true);
          }}
        >
          <span />
        </button>
      </span>
      {warnung && (
        <div className="kontext-warnung" role="alert">
          <p>{t("planung.reserve_warnung")}</p>
          <div className="kontext-knoepfe">
            <button type="button" className="neben klein-knopf" autoFocus onClick={schliessen}>
              {t("planung.reserve_behalten")}
            </button>
            <button
              type="button"
              className="haupt klein-knopf"
              onClick={() => {
                props.setzen(false);
                schliessen();
              }}
            >
              {t("planung.reserve_aus")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** Zusammenfassung und Vorschlag. Erst "In den Kalender übernehmen" trägt Lerntermine ein. */
function PlanSchritt(props: {
  planung: Planung;
  zeitAendern: (a: PlanungZeitAendern) => void;
  termine: Termin[];
  belegt: Belegt;
  geaendert: boolean;
  teilAendern: (id: string, a: PlanungTeilAendern) => void;
  gehen: (s: Schritt) => void;
  verlassen: () => void;
  /** `dazu`: zusätzlich zu den künftigen Lernterminen, statt sie zu ersetzen (Ticket 661). */
  bestaetigen: (l: PlanungLerntermin[], dazu: boolean) => Promise<boolean>;
}) {
  const t = useT();
  const datum = useDatum();
  const { planung, termine } = props;
  const { belegungen, hinweise } = props.belegt;
  const zeit = planung.zeit ?? STANDARD_ZEIT;
  const lage = useMemo(() => planungRechnen(planung, termine, belegungen, new Date()), [planung, termine, belegungen]);
  const name = (themaId: string) => planung.teile.find((x) => x.themaId === themaId)?.themaName ?? "";
  /** "gerechnet" folgt der Rechnung, bis die Person etwas ändert: Ein externer Kalender kann später eintreffen. */
  const [wahl, setEntwurf] = useState<PlanungLerntermin[] | "gerechnet" | null>(planung.lerntermine.length === 0 || props.geaendert ? "gerechnet" : null);
  /** Ticket 661: Der Entwurf verteilt nur die nicht gelernte Planzeit. */
  const [dazu, setDazu] = useState(false);
  const waehlbar = useMemo(() => verteilungWaehlbar(planung, termine, belegungen, new Date()), [planung, termine, belegungen]);
  const { nachholen } = planung;
  const nachholLage = useMemo(() => nachholenRechnen(planung, termine, belegungen, new Date()), [planung, termine, belegungen]);
  const entwurf =
    wahl === "gerechnet"
      ? (dazu ? nachholLage : lage).vorschlag.map((l) => ({ ...l, name: t("planung.lerntermin_name", { thema: name(l.themaId) }).slice(0, 200) }))
      : wahl;
  const senden = (lerntermine: PlanungLerntermin[], zusaetzlich: boolean) => {
    setSendet(true);
    void props.bestaetigen(lerntermine, zusaetzlich).then((ok) => {
      setSendet(false);
      if (!ok) return;
      setEntwurf(null);
      setDazu(false);
      if (zusaetzlich) return;
      setErster([...lerntermine].sort((a, b) => `${a.datum} ${a.uhrzeit}`.localeCompare(`${b.datum} ${b.uhrzeit}`))[0] ?? null);
      window.scrollTo(0, 0);
    });
  };
  const [offen, setOffen] = useState<number | null>(null);
  const [sendet, setSendet] = useState(false);
  /** Ticket 648: der erste der eben übernommenen Lerntermine. Dann zeigt die Planung ihren Abschluss. */
  const [erster, setErster] = useState<PlanungLerntermin | null>(null);
  const eingetragen = planung.lerntermine.length;
  const heute = heuteIso();

  const zeilen: [Schritt, string[]][] = [
    ["themen", planung.teile.map((x) => `${x.themaName}: ${t("planung.stunden_kurz", { n: String(x.stunden) })}`)],
    [
      "termine",
      planung.teile.map((x) => {
        const ziel = zieltermin(termine, x.themaId, heute);
        if (ziel) return `${x.themaName}: ${ziel.name}, ${datum(lernende(ziel, heute))}`;
        const bis = zeit.bis !== null && zeit.bis >= heute ? zeit.bis : null;
        return `${x.themaName}: ${bis ? t("planung.ohne_termin_bis", { datum: datum(bis) }) : t("planung.ohne_termin")}`;
      }),
    ],
    ["ziel", planung.teile.flatMap((x) => (x.zielErkennbar.trim() ? [`${x.themaName}: ${x.zielErkennbar}`] : []))],
    ["material", []],
    [
      "zeit",
      [
        `${datum(lage.von)} – ${datum(lage.bis)}`,
        `${t("planung.hoechstens")}: ${zeit.maxStunden === null ? t("planung.keine_grenze") : t("planung.stunden_kurz", { n: String(zeit.maxStunden) })}${lage.schnitt > 0 ? `, ${t("planung.im_schnitt", { n: String(lage.schnitt) })}` : ""}`,
      ],
    ],
    ["umsetzung", planung.teile.flatMap((x) => (x.naechsterSchritt.trim() ? [`${x.themaName}: ${x.naechsterSchritt}`] : []))],
  ];

  const fertig = (
    <button type="button" className="haupt" onClick={props.verlassen}>
      {t("planung.fertig")}
    </button>
  );
  if (erster) {
    const anfang = planung.teile.find((x) => x.themaId === erster.themaId)?.naechsterSchritt.trim();
    return (
      <div className="planung-steht" role="status">
        <h3>{t("planung.steht")}</h3>
        <p>
          {t("planung.erster_lerntermin")} <b>{`${datum(erster.datum, true)}, ${erster.uhrzeit}, ${name(erster.themaId)}`}</b>
        </p>
        {anfang && (
          <p>
            {t("planung.anfang")} <b>{anfang}</b>
          </p>
        )}
        <div className="planung-knoepfe">
          {fertig}
          <button type="button" className="neben" onClick={() => { setErster(null); }}>
            {t("planung.ansehen")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <dl className="planung-uebersicht">
        {zeilen.map(([s, texte]) => (
          <div key={s}>
            <dt>{t(`planung.schritt.${s}`)}</dt>
            <dd>
              {texte.map((x) => (
                <span key={x}>{x}</span>
              ))}
            </dd>
            <button
              type="button"
              className="link"
              aria-label={`${t("planung.aendern")}: ${t(`planung.schritt.${s}`)}`}
              onClick={() => {
                props.gehen(s);
              }}
            >
              {t("planung.aendern")}
            </button>
          </div>
        ))}
      </dl>
      {etwasFrei(zeit) && <Vergleich lage={lage} hinweise={hinweise} reserve={zeit.reserve} aendern={props.zeitAendern} />}
      <div className="planung-lerntermine">
        <h3>{t("planung.lerntermine")}</h3>
        {waehlbar.map((teil) => (
          <div key={teil.id} className="planung-verteilung" role="group" aria-label={`${t("planung.verteilung")}: ${teil.themaName}`}>
            <span>{teil.themaName}</span>
            <div className="ziel-art">
              {verteilungSchema.options.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={teil.verteilung === v}
                  onClick={() => {
                    if (teil.verteilung === v) return;
                    props.teilAendern(teil.id, { verteilung: v });
                    setDazu(false);
                    setOffen(null);
                    setEntwurf("gerechnet");
                  }}
                >
                  {t(`planung.verteilung.${v}`)}
                </button>
              ))}
            </div>
          </div>
        ))}
        {nachholen.length > 0 && !dazu && etwasFrei(zeit) && (
          <div className="planung-nachholen">
            <span>
              {t("planung.nachholen", { liste: nachholen.map((n) => `${name(n.themaId)} ${t("planung.stunden_kurz", { n: String(n.minuten / 60) })}`).join(", ") })}
            </span>
            <button
              type="button"
              className="haupt"
              disabled={sendet}
              onClick={() => {
                setDazu(true);
                setOffen(null);
                setEntwurf("gerechnet");
              }}
            >
              {t("planung.nachholen_knopf")}
            </button>
            <button
              type="button"
              className="neben"
              disabled={sendet}
              onClick={() => {
                senden([], true);
              }}
            >
              {t("planung.nachholen_nein")}
            </button>
          </div>
        )}
        {eingetragen > 0 && <p>{eingetragen === 1 ? t("planung.eingetragen_eins") : t("planung.eingetragen", { n: String(eingetragen) })}</p>}
        {!etwasFrei(zeit) ? (
          <>
            <p>{t("planung.nichts_frei_plan")}</p>
            <button
              type="button"
              className="haupt planung-links"
              onClick={() => {
                props.gehen("zeit");
              }}
            >
              {t("planung.zeit_freigeben")}
            </button>
          </>
        ) : entwurf === null ? (
          <div className="planung-knoepfe">
            {fertig}
            <button
              type="button"
              className="neben"
              onClick={() => {
                setEntwurf("gerechnet");
              }}
            >
              {t("planung.neu_rechnen")}
            </button>
          </div>
        ) : entwurf.length === 0 ? (
          <>
            <p>{t("planung.vorschlag_leer")}</p>
            <div className="planung-knoepfe">{fertig}</div>
          </>
        ) : (
          <>
            <p className="klein leise">
              {t("planung.vorschlag_hinweis")}
              {dazu
                ? nachholLage.fehlt > 0 && ` ${t("planung.nachholen_kein_platz", { n: String(nachholLage.fehlt) })}`
                : eingetragen > 0 && ` ${t("planung.vorschlag_ersetzt")}`}
            </p>
            <ul>
              {entwurf.map((l, i) => {
                const titel = `${name(l.themaId)}, ${datum(l.datum, true)}`;
                return (
                  <li key={i}>
                    {offen === i ? (
                      <LernterminFelder
                        lerntermin={l}
                        zeit={zeit}
                        fertig={(neu) => {
                          setEntwurf(entwurf.map((x, j) => (j === i ? neu : x)));
                          setOffen(null);
                        }}
                      />
                    ) : (
                      <>
                        <span className="planung-wann">
                          {datum(l.datum, true)}, {l.uhrzeit}–{l.endeUhrzeit}
                        </span>
                        <span className="planung-was">{name(l.themaId)}</span>
                        <button
                          type="button"
                          className="symbol"
                          aria-label={t("planung.lerntermin_aendern", { name: titel })}
                          onClick={() => {
                            setEntwurf(entwurf);
                            setOffen(i);
                          }}
                        >
                          <Icon name="edit" groesse={16} />
                        </button>
                        <button
                          type="button"
                          className="symbol"
                          aria-label={t("planung.lerntermin_weg", { name: titel })}
                          onClick={() => {
                            setEntwurf(entwurf.filter((_, j) => j !== i));
                            setOffen(null);
                          }}
                        >
                          <Icon name="close" groesse={16} />
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="planung-knoepfe">
              <button
                type="button"
                className="haupt"
                disabled={sendet || offen !== null}
                onClick={() => {
                  senden(entwurf, dazu);
                }}
              >
                {t("planung.in_kalender")}
              </button>
              <button
                type="button"
                className="neben"
                onClick={() => {
                  setEntwurf(null);
                  setDazu(false);
                  setOffen(null);
                }}
              >
                {t("planung.verwerfen")}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

function LernterminFelder(props: { lerntermin: PlanungLerntermin; zeit: PlanungZeit; fertig: (l: PlanungLerntermin) => void }) {
  const t = useT();
  const [l, setL] = useState(props.lerntermin);
  const jetzt = new Date();
  const uhr = `${String(jetzt.getHours()).padStart(2, "0")}:${String(jetzt.getMinutes()).padStart(2, "0")}`;
  const geht =
    l.datum !== "" &&
    l.uhrzeit !== "" &&
    l.uhrzeit < l.endeUhrzeit &&
    `${l.datum} ${l.uhrzeit}` > `${isoDatum(jetzt)} ${uhr}` &&
    !inGesperrterZeit(props.zeit, l);
  const feld = (was: "datum" | "uhrzeit" | "endeUhrzeit", name: string) => (
    <input
      type={was === "datum" ? "date" : "time"}
      value={l[was]}
      aria-label={name}
      onChange={(e) => {
        setL({ ...l, [was]: e.target.value });
      }}
    />
  );
  return (
    <div className="planung-zeile">
      {feld("datum", t("planung.lerntermin_datum"))}
      {feld("uhrzeit", t("planung.lerntermin_von"))}
      {feld("endeUhrzeit", t("planung.lerntermin_bis"))}
      <button
        type="button"
        className="neben klein-knopf"
        disabled={!geht}
        onClick={() => {
          props.fertig(l);
        }}
      >
        {t("planung.lerntermin_fertig")}
      </button>
      {!geht && <span className="klein planung-warnung">{t("planung.lerntermin_gesperrt")}</span>}
    </div>
  );
}
