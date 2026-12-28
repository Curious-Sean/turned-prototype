import { useCallback, useContext, useEffect, useRef, useState, type RefObject } from "react";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import {
  type Auswahlstelle,
  type Mitschrift,
  type MitschriftAendern,
  type MitschriftOrdnen,
  type NeuGeordnet,
  type NotizBlock,
  type VerlinktVon,
} from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { mitschriftAendern, mitschriftLaden, notizObsidianPfad, verlinktVonMitschrift } from "./api";
import { VerlinktKontext, VerlinktVonAbschnitt } from "./Verlinkt";
import { useT } from "./sprache";
import { NotizLesen, NotizMenues, notizTheme, useNotizEditor } from "./NotizEditor";
import { EinbettungKontext } from "./NotizEinbettung";
import { NotizLinkKontext } from "./NotizLink";
import { inhaltFuerEditor } from "./notiz-inhalt";
import { klartext } from "../shared/notiz-links";
import { useLinks } from "./Notizansicht";
import { Icon } from "./Icon";
import { Herunterladen } from "./Herunterladen";
import { useSelbstspeicher } from "./selbstspeicher";
import { auswahlLesen, auswahlVerbergen, auswahlZeigen, OrdnenLeiste, type Ordnenwahl, type Zug } from "./MitschriftOrdnen";

/**
 * Die Mitschrift der Session im Reiter "Mitschrift", Ticket 28, wie im Mockup: oben Sperren und Neu ordnen, bei
 * gesperrter Mitschrift der Hinweis darunter, dann der Text. Ticket 204, ADR 0009: Der Text ist eine Notiz im Editor der
 * eigenen Notiz, mit den drei festen Abschnitten, Export und "Verlinkt von". Was nach dem Sperren dazukam, ist grün.
 * Ticket 137 und 201: "Neu ordnen" mit seiner Leiste und dem Balken danach. Ticket 263: Ein Zurück-Knopf für die ganze Mitschrift nimmt die
 * jüngste Änderung zurück, von Turny oder von Hand, Klick für Klick die davor. Er ersetzt "Rückgängig" am einzelnen Eintrag.
 */
export function Mitschriftbereich(props: {
  /** Ticket 101: für "Verlinkt von" unter der Mitschrift. */
  sessionId: string;
  mitschrift: Mitschrift | null;
  /** Sperren und Lösen. */
  aendern: (aenderung: MitschriftAendern) => Promise<boolean>;
  /** Ticket 204: der neue Stand, nachdem die Person im Editor geschrieben hat. */
  setzen?: (mitschrift: Mitschrift) => void;
  /** Ticket 263: der Zurück-Knopf. Fehlt er, etwa im Papierkorb, fehlt der Knopf. */
  zurueck?: () => void;
  /** Ticket 174: ob Turny die Mitschrift liest. Den Schalter zeigt die Zeile der Übersicht (Ticket 372), nicht die geöffnete Mitschrift. */
  lesen?: { an: boolean; setzen: (an: boolean) => void };
  /**
   * Ticket 201: "Neu ordnen". `starten` gibt zurück, wie viele Blöcke verschoben sind, oder den Schlüssel der
   * Fehlermeldung. `oeffnen`: Hier legt die Mitschrift ab, womit "Neu ordnen" in der Leiste nach dem Anstreichen sie öffnet.
   */
  ordnen?: { starten: (wahl: MitschriftOrdnen) => Promise<NeuGeordnet | Schluessel>; oeffnen: RefObject<(() => void) | null> };
  /** Ticket 198: ohne Bearbeiten, Sperren und Rückgängig, für eine Mitschrift, deren Session im Papierkorb liegt. */
  nurLesen?: boolean;
}) {
  const t = useT();
  const [verlinkt, setVerlinkt] = useState<VerlinktVon | undefined>(undefined);
  /** Ticket 201: Die Leiste "Neu ordnen" ist offen, mit dem, was darin gewählt ist. */
  const [wahl, setWahl] = useState<Ordnenwahl | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [ordnenFehler, setOrdnenFehler] = useState<string | null>(null);
  /** Der Balken nach "Neu ordnen". */
  const [geordnet, setGeordnet] = useState<string | null>(null);
  const text = useRef<Textzugriff | null>(null);
  /** Ticket 204: Während des Druckens zeigt der Druckstil nur die Mitschrift. */
  const [druckt, setDruckt] = useState(false);
  useEffect(() => {
    let aktuell = true;
    void verlinktVonMitschrift(props.sessionId).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setVerlinkt(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [props.sessionId]);
  useEffect(() => {
    if (!druckt) return;
    window.print();
    setDruckt(false);
  }, [druckt]);
  const m = props.mitschrift;
  const gesperrt = m?.gesperrt ?? true;
  const oeffnen = props.ordnen?.oeffnen;
  const ordnenOeffnen = useCallback((anfang: Ordnenwahl) => {
    setGeordnet(null);
    setOrdnenFehler(null);
    // Erst das Offene speichern: Die Auswahl gilt auf dem Stand, den auch der Server kennt.
    void (text.current?.speichern() ?? Promise.resolve()).then(() => {
      setWahl(anfang);
    });
  }, []);
  useEffect(() => {
    if (!oeffnen) return;
    oeffnen.current = () => {
      const auswahl = text.current?.auswahl() ?? null;
      document.getSelection()?.removeAllRanges();
      ordnenOeffnen({ art: "gruppieren", auswahl });
    };
    return () => {
      oeffnen.current = null;
    };
  }, [oeffnen, ordnenOeffnen]);
  // Sperrt die Person die Mitschrift, schliesst die Leiste.
  if (gesperrt && wahl !== null && !laeuft) setWahl(null);
  if (!m) return <p className="leise">{t("mitschrift.laedt")}</p>;
  return (
    <div className={druckt ? "mitschrift druck" : "mitschrift"}>
      <div className="mitschrift-knoepfe">
        {!props.nurLesen && (
          <button
            type="button"
            className={m.gesperrt ? "neben klein-knopf an" : "neben klein-knopf"}
            title={t(m.gesperrt ? "mitschrift.loesen" : "mitschrift.sperren")}
            aria-label={t(m.gesperrt ? "mitschrift.loesen" : "mitschrift.sperren")}
            aria-pressed={m.gesperrt}
            onClick={() => void props.aendern({ gesperrt: !m.gesperrt })}
          >
            <Icon name={m.gesperrt ? "lock" : "lock_open"} groesse={16} />
          </button>
        )}
        {!props.nurLesen && props.ordnen && (
          <button
            type="button"
            className={wahl ? "neben klein-knopf an" : "neben klein-knopf"}
            title={t(m.gesperrt ? "mitschrift.ordnen.gesperrt" : "mitschrift.ordnen.hilfe")}
            aria-label={t("mitschrift.ordnen")}
            aria-expanded={wahl !== null}
            disabled={m.gesperrt || laeuft}
            onClick={() => {
              if (wahl) setWahl(null);
              else if (m.bloecke.length === 0) setGeordnet(t("mitschrift.ordnen.leer"));
              else ordnenOeffnen({ art: "gruppieren", auswahl: null });
            }}
          >
            <Icon name="autorenew" groesse={16} />
          </button>
        )}
        {!props.nurLesen && props.zurueck && (
          <button
            type="button"
            className="neben klein-knopf"
            title={t(m.zurueckMoeglich ? "mitschrift.zurueck_hilfe" : "mitschrift.zurueck_leer")}
            disabled={!m.zurueckMoeglich || m.schreibt || laeuft}
            onClick={() => {
              setGeordnet(null);
              setWahl(null);
              // Erst das Offene speichern, damit Zurück den Stand des Servers sieht.
              void (text.current?.speichern() ?? Promise.resolve()).then(props.zurueck);
            }}
          >
            <Icon name="undo" groesse={16} />
            {t("mitschrift.zurueck")}
          </button>
        )}
        {/* Ticket 204: Export wie bei der eigenen Notiz (Ticket 107), seit Ticket 257 ein Icon mit Wahl. */}
        <span className="wachsen" />
        <Herunterladen
          drucken={() => {
            setDruckt(true);
          }}
          zipPfad={notizObsidianPfad(m.notizId)}
        />
      </div>
      {m.gesperrt && <p className="mitschrift-gesperrt klein">
          <Icon name="lock" groesse={14} /> {t("mitschrift.gesperrt")}
        </p>}
      {wahl && props.ordnen && (
        <OrdnenLeiste
          wahl={wahl}
          setzen={(neu) => {
            setOrdnenFehler(null);
            setWahl(neu);
          }}
          inhalt={m.inhalt}
          laeuft={laeuft}
          fehler={ordnenFehler}
          starten={(anweisung) => {
            const { art, auswahl } = wahl;
            // Mit einem einzigen Eintrag gibt es nichts zu verschieben, kein Modellaufruf.
            if (art === "gruppieren" && m.bloecke.length < 2) {
              setWahl(null);
              setGeordnet(t("mitschrift.gruppieren_zu_wenig"));
              return;
            }
            setOrdnenFehler(null);
            setLaeuft(true);
            void props.ordnen
              ?.starten({ art, fassung: text.current?.fassung() ?? m.fassung, ...(auswahl ? { auswahl } : {}), ...(anweisung === "" ? {} : { anweisung }) })
              .then((ergebnis) => {
                setLaeuft(false);
                if (typeof ergebnis === "string") {
                  setOrdnenFehler(t(ergebnis));
                  return;
                }
                setWahl(null);
                if (art === "schreiben") setGeordnet(t("mitschrift.ordnen.geschrieben"));
                else setGeordnet(ergebnis.verschoben === 0 ? t("mitschrift.gruppieren_passt") : t("mitschrift.gruppiert", { n: String(ergebnis.verschoben) }));
              });
          }}
          schliessen={() => {
            setWahl(null);
          }}
        />
      )}
      {geordnet !== null && (
        <div className="mitschrift-gruppiert klein" role="status">
          <Icon name="autorenew" groesse={16} />
          <span className="wachsen">{geordnet}</span>
          <button
            type="button"
            className="text-knopf"
            aria-label={t("mitschrift.gruppiert_ausblenden")}
            title={t("mitschrift.gruppiert_ausblenden")}
            onClick={() => {
              setGeordnet(null);
            }}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
      )}
      {m.schreibt && !laeuft && <p className="mitschrift-schreibt klein">{t("mitschrift.schreibt")}</p>}
      {m.bloecke.length === 0 && !props.nurLesen && <p className="leise klein">{t("mitschrift.leer")}</p>}
      <MitschriftText
        key={m.notizId}
        sessionId={props.sessionId}
        mitschrift={m}
        zugriff={text}
        {...(wahl
          ? {
              ordnen: {
                ...wahl,
                setzen: (auswahl) => {
                  if (!laeuft) setWahl({ ...wahl, auswahl });
                },
              },
            }
          : {})}
        {...(props.setzen ? { setzen: props.setzen } : {})}
        {...(props.nurLesen ? { nurLesen: true } : {})}
      />
      <VerlinktVonAbschnitt liste={verlinkt} />
    </div>
  );
}

/**
 * Ticket 211: der Text, den die Person seit dem letzten gespeicherten Stand eingab, ohne Auszeichnung. Das sind die
 * Blöcke, die neu sind oder sich geändert haben, in der Reihenfolge des Textes, je Block eine Zeile. Gelöschtes fehlt.
 */
function nichtGespeichert(vorher: NotizBlock[], gesendet: NotizBlock[]): string {
  const ohneKinder = (b: NotizBlock) => JSON.stringify({ ...b, children: [] });
  const alt = new Map<string, string>();
  const merken = (bs: NotizBlock[]) => {
    for (const b of bs) {
      alt.set(b.id, ohneKinder(b));
      merken(b.children);
    }
  };
  merken(vorher);
  const zeilen: string[] = [];
  const sammeln = (bs: NotizBlock[]) => {
    for (const b of bs) {
      const text = klartext(b.content);
      if (alt.get(b.id) !== ohneKinder(b) && text.trim() !== "") zeilen.push(text);
      sammeln(b.children);
    }
  };
  sammeln(gesendet);
  return zeilen.join("\n");
}

/** Ticket 211: Bei einem Konflikt nennt der Hinweis die nicht gespeicherte Eingabe, bis die Person ihn schliesst. */
function VerloreneEingabe(props: { text: string; schliessen: () => void }) {
  const t = useT();
  const [kopiert, setKopiert] = useState(false);
  return (
    <div className="mitschrift-gesperrt klein mitschrift-verloren" role="status">
      <p>{t("mitschrift.veraltet.eingabe")}</p>
      <blockquote>{props.text}</blockquote>
      <div className="mitschrift-verloren-knoepfe">
        <button
          type="button"
          className="neben klein-knopf"
          onClick={() => {
            void navigator.clipboard.writeText(props.text).then(() => {
              setKopiert(true);
            });
          }}
        >
          {t(kopiert ? "mitschrift.veraltet.kopiert" : "mitschrift.veraltet.kopieren")}
        </button>
        <button type="button" className="neben klein-knopf" onClick={props.schliessen}>
          {t("mitschrift.veraltet.schliessen")}
        </button>
      </div>
    </div>
  );
}

/** Was die Knöpfe über dem Text von ihm brauchen. */
interface Textzugriff {
  /** Ticket 263: speichert, was die Person im Editor gerade offen hat, bevor "Zurück" oder "Neu ordnen" den Stand des Servers ändert. */
  speichern: () => Promise<void>;
  /** Die Fassung, die der Editor zeigt. */
  fassung: () => number;
  /** Ticket 201: was die Person gerade angestrichen hat, eingerastet. */
  auswahl: () => Auswahlstelle[] | null;
}

/**
 * Ticket 204: der Text der Mitschrift im Editor der eigenen Notiz. Speichert kurz nach jeder Änderung mit der Fassung,
 * auf der die Person schrieb. Schrieb Turny inzwischen, lehnt der Server ab, der Editor lädt Turnys Stand und sagt es.
 * Kommt ein neuer Stand von aussen, etwa weil Turny schrieb, zeigt der Editor ihn, sobald nichts Eigenes offen ist.
 */
function MitschriftText(props: {
  sessionId: string;
  mitschrift: Mitschrift;
  zugriff: RefObject<Textzugriff | null>;
  /** Ticket 201: "Neu ordnen" ist offen. Der Text nimmt keine Eingabe an, Anstreichen wählt. */
  ordnen?: Ordnenwahl & { setzen: (auswahl: Auswahlstelle[]) => void };
  setzen?: (mitschrift: Mitschrift) => void;
  nurLesen?: boolean;
}) {
  const t = useT();
  const m = props.mitschrift;
  const { sessionId, setzen } = props;
  const [hinweis, setHinweis] = useState<Schluessel | null>(null);
  /** Ticket 211: Eingaben, die ein Konflikt verwarf. Ein weiterer Konflikt hängt seine an, so geht keine verloren. */
  const [verloren, setVerloren] = useState<string | null>(null);
  const editor = useNotizEditor(m.notizId, fuerEditor(m.inhalt), setHinweis);

  /** Die Fassung, die der Editor zeigt, und ihr Inhalt, so wie der Editor ihn liefert. */
  const fassung = useRef(m.fassung);
  const gezeigt = useRef<string | null>(null);
  gezeigt.current ??= JSON.stringify(editor.document);
  /** Der Editor lädt einen Stand von aussen. Das ist keine Eingabe der Person, sonst nähme "Zurück" danach nur sie zurück. */
  const zeigtGerade = useRef(false);
  const zeigen = useCallback(
    (inhalt: NotizBlock[], neueFassung: number) => {
      fassung.current = neueFassung;
      zeigtGerade.current = true;
      editor.replaceBlocks(editor.document, fuerEditor(inhalt) as never);
      zeigtGerade.current = false;
      gezeigt.current = JSON.stringify(editor.document);
    },
    [editor],
  );

  // Vorgemerkt ist nur, dass die Person schrieb. Den Text liest das Senden aus dem Editor, mit der Fassung von dann.
  const speicher = useSelbstspeicher<object>(async (_, verlassen) => {
    const inhalt = editor.document as unknown as NotizBlock[];
    const gesendet = JSON.stringify(inhalt);
    const ergebnis = await mitschriftAendern(sessionId, { inhalt, fassung: fassung.current }, verlassen);
    if (ergebnis.ok) {
      fassung.current = ergebnis.wert.fassung;
      gezeigt.current = gesendet;
      // Fehlte ein Abschnitt, setzt der Server ihn wieder ein. Der Editor zeigt das, sobald nichts Neues offen ist.
      if (!speicher.istOffen() && struktur(ergebnis.wert.inhalt) !== struktur(inhalt))
        zeigen(ergebnis.wert.inhalt, ergebnis.wert.fassung);
      setzen?.(ergebnis.wert);
      return true;
    }
    if (ergebnis.code === "mitschrift_geaendert") {
      const eingabe = nichtGespeichert(JSON.parse(gezeigt.current ?? "[]") as NotizBlock[], inhalt);
      const neu = await mitschriftLaden(sessionId);
      if (neu.ok) {
        zeigen(neu.wert.inhalt, neu.wert.fassung);
        setzen?.(neu.wert);
      }
      if (eingabe === "") setHinweis("mitschrift.veraltet");
      else setVerloren((alt) => (alt === null ? eingabe : `${alt}\n\n${eingabe}`));
      return true;
    }
    setHinweis("notiz.fehler_speichern");
    return false;
  });

  // Ein neuer Stand von aussen: Turny schrieb, ordnete oder eine Änderung wurde zurückgenommen.
  useEffect(() => {
    if (m.fassung === fassung.current || speicher.istOffen()) return;
    zeigen(m.inhalt, m.fassung);
  }, [m.fassung, m.inhalt, speicher, zeigen]);

  const { notizOeffnen } = useContext(VerlinktKontext);
  const links = useLinks(notizOeffnen, keinZiel);
  const einbettungen = useRef({ vorfahren: [m.notizId], Lesen: NotizLesen }).current;

  const { zugriff, ordnen } = props;
  useEffect(() => {
    zugriff.current = { speichern: speicher.speichern, fassung: () => fassung.current, auswahl: () => auswahlLesen(editor) };
    return () => {
      zugriff.current = null;
    };
  }, [zugriff, speicher, editor]);

  // Ticket 201: Jedes Anstreichen ersetzt die Auswahl. Am Telefon wählt die Person mit den Griffen des Systems, darum
  // zählt dort auch jede Änderung der Auswahl, und sie bleibt stehen.
  const waehlen = useRef(ordnen?.setzen);
  useEffect(() => {
    waehlen.current = ordnen?.setzen;
  });
  const offen = ordnen !== undefined;
  useEffect(() => {
    if (!offen) return;
    let beruehrt = false;
    let uhr: number | undefined;
    let start: Zug["von"] | null = null;
    const ort = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY, ziel: e.target instanceof Element ? e.target : null });
    const lesen = (zug?: Zug) => {
      const auswahl = auswahlLesen(editor, zug);
      if (!auswahl) return;
      waehlen.current?.(auswahl);
      if (!beruehrt) document.getSelection()?.removeAllRanges();
    };
    const runter = (e: PointerEvent) => {
      beruehrt = e.pointerType === "touch";
      start = ort(e);
    };
    const hoch = (e: PointerEvent) => {
      const von = start;
      const bis = ort(e);
      // Ein Knopf der Leiste ist kein Anstreichen, auch wenn am Telefon noch Text gewählt ist.
      const dom = editor.prosemirrorView.dom;
      if (!dom.contains(von?.ziel ?? null) && !dom.contains(bis.ziel)) return;
      // Der Browser setzt die Auswahl erst nach dem Loslassen fertig.
      requestAnimationFrame(() => {
        lesen(von ? { von, bis } : undefined);
      });
    };
    const geaendert = () => {
      if (!beruehrt) return;
      window.clearTimeout(uhr);
      uhr = window.setTimeout(() => {
        lesen();
      }, 400);
    };
    document.addEventListener("pointerdown", runter, true);
    document.addEventListener("pointerup", hoch, true);
    document.addEventListener("selectionchange", geaendert);
    return () => {
      window.clearTimeout(uhr);
      document.removeEventListener("pointerdown", runter, true);
      document.removeEventListener("pointerup", hoch, true);
      document.removeEventListener("selectionchange", geaendert);
    };
  }, [offen, editor]);

  /** Ticket 201: Regeln, die gewählte Blöcke und Zellen färben. Sätze färbt der Browser über eine Hervorhebung. */
  const [auswahlStil, setAuswahlStil] = useState("");
  const art = ordnen?.art;
  const auswahl = ordnen?.auswahl ?? null;
  useEffect(() => {
    if (art === undefined || auswahl === null) return;
    setAuswahlStil(auswahlZeigen(editor, m, art, auswahl));
    return () => {
      setAuswahlStil("");
      auswahlVerbergen();
    };
  }, [editor, m, art, auswahl]);

  // Was nach dem Sperren dazukam, ist grün, wie im Mockup.
  const gruen = m.bloecke
    .filter((b) => b.angehaengt)
    .flatMap((b) => b.blockIds)
    .map((id) => `.mitschrift-text [data-id="${CSS.escape(id)}"] > .bn-block-content`)
    .join(",\n");
  const gruenStil = gruen === "" ? "" : gruen + " { background: var(--gruen-flaeche); box-shadow: -6px 0 0 var(--gruen-flaeche), -9px 0 0 var(--gruen-hell); }";

  return (
    <>
      {verloren !== null && (
        <VerloreneEingabe
          text={verloren}
          schliessen={() => {
            setVerloren(null);
          }}
        />
      )}
      {hinweis && (
        <p className="mitschrift-gesperrt klein" role="status">
          {t(hinweis)}
        </p>
      )}
      <div className={offen ? "notiz-text mitschrift-text mitschrift-waehlt" : "notiz-text mitschrift-text"}>
        {gruenStil !== "" && <style>{gruenStil}</style>}
        {auswahlStil !== "" && <style>{auswahlStil}</style>}
        <NotizLinkKontext value={links}>
          <EinbettungKontext value={einbettungen}>
            <BlockNoteView
              editor={editor}
              editable={!props.nurLesen && !offen}
              theme={notizTheme}
              formattingToolbar={false}
              sideMenu={false}
              slashMenu={false}
              filePanel={false}
              onChange={() => {
                if (props.nurLesen || zeigtGerade.current || JSON.stringify(editor.document) === gezeigt.current) return;
                setHinweis(null);
                speicher.vormerken({});
              }}
            >
              {!props.nurLesen && !offen && <NotizMenues />}
            </BlockNoteView>
          </EinbettungKontext>
        </NotizLinkKontext>
      </div>
    </>
  );
}

/**
 * Der Inhalt für den Editor. Ein Abschnitt ohne Text bekommt eine leere Zeile, sonst fände die Person dort keine Stelle
 * zum Schreiben. Leere Zeilen zählen auf dem Server nicht als Eintrag.
 */
function fuerEditor(inhalt: NotizBlock[]): NotizBlock[] {
  const ergebnis: NotizBlock[] = [];
  inhalt.forEach((b, i) => {
    ergebnis.push(b);
    const naechster = inhalt[i + 1];
    if (b.type === "mitschriftAbschnitt" && (!naechster || naechster.type === "mitschriftAbschnitt"))
      ergebnis.push({ id: `${b.id}-leer`, type: "paragraph", props: {}, content: [], children: [] });
  });
  return inhaltFuerEditor(ergebnis);
}

/** Reihenfolge und Art der Blöcke. Ändert der Server sie beim Speichern, etwa für einen fehlenden Abschnitt, zeigt der Editor seinen Stand. */
function struktur(inhalt: NotizBlock[]): string {
  return inhalt.map((b) => `${b.id}:${b.type}`).join(",");
}

/** In der Mitschrift öffnet ein Link auf ein Lernziel, eine Mitschrift oder ein PDF nichts, wie im Reiter "Notizen". */
function keinZiel(): void {}

/**
 * Ticket 198: eine Mitschrift, die die Person beim Löschen ihrer Session behielt, geöffnet unter Inhalte, Mitschriften.
 * Die Session liegt im Papierkorb, darum steht die Mitschrift allein und nur zum Lesen da.
 */
export function MitschriftSeite(props: { sessionId: string; titel: string }) {
  const t = useT();
  const [m, setM] = useState<Mitschrift | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let aktuell = true;
    void mitschriftLaden(props.sessionId).then((e) => {
      if (!aktuell) return;
      if (e.ok) setM(e.wert);
      else setFehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.sessionId]);
  return (
    <main className="start inhalte-seite">
      <h1>{props.titel}</h1>
      <p className="klein leise">{t("mitschrift.ohne_session")}</p>
      {fehler ? (
        <p className="leise">{t("fehler.allgemein")}</p>
      ) : (
        <Mitschriftbereich
          sessionId={props.sessionId}
          mitschrift={m}
          aendern={() => Promise.resolve(false)}
          nurLesen
        />
      )}
    </main>
  );
}
