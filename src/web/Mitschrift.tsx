import { Kontextschalter } from "./Kontextschalter";
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { de as bnDe, en as bnEn } from "@blocknote/core/locales";
import "@blocknote/mantine/style.css";
import {
  mitschriftAbschnittSchema,
  type Mitschrift,
  type MitschriftAendern,
  type NotizBlock,
  type VerlinktVon,
} from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { mitschriftAendern, mitschriftLaden, notizBildHochladen, notizObsidianPfad, verlinktVonMitschrift } from "./api";
import { VerlinktKontext, VerlinktVonAbschnitt } from "./Verlinkt";
import { useSprache, useT } from "./sprache";
import { editorSchema, NotizLesen, NotizMenues, notizTheme } from "./NotizEditor";
import { EinbettungKontext } from "./NotizEinbettung";
import { NotizLinkKontext } from "./NotizLink";
import { inhaltFuerEditor } from "./notiz-inhalt";
import { klartext } from "../shared/notiz-links";
import { useLinks } from "./Notizansicht";
import { Icon } from "./Icon";

/** So lange nach der letzten Änderung speichert die Mitschrift, wie die eigene Notiz. */
const SPEICHERN_NACH_MS = 500;

/**
 * Die Mitschrift der Session im Reiter "Mitschrift", Ticket 28, wie im Mockup: oben Sperren und Neu gruppieren, bei
 * gesperrter Mitschrift der Hinweis darunter, dann der Text. Ticket 204, ADR 0009: Der Text ist eine Notiz im Editor der
 * eigenen Notiz, mit den drei festen Abschnitten, Export und "Verlinkt von". Was nach dem Sperren dazukam, ist grün.
 * Jede Änderung von Turny lässt sich am Eintrag rückgängig machen. Ticket 137: "Neu gruppieren" mit dem Balken darunter,
 * dort lässt sich die ganze Neugruppierung zurücknehmen, am Eintrag jede Verschiebung einzeln.
 */
export function Mitschriftbereich(props: {
  /** Ticket 101: für "Verlinkt von" unter der Mitschrift. */
  sessionId: string;
  mitschrift: Mitschrift | null;
  /** Sperren und Lösen. */
  aendern: (aenderung: MitschriftAendern) => Promise<boolean>;
  /** Ticket 204: der neue Stand, nachdem die Person im Editor geschrieben hat. */
  setzen?: (mitschrift: Mitschrift) => void;
  rueckgaengig: (aenderungId: string) => void;
  /** Ticket 174: der Schalter, ob Turny die Mitschrift liest. Schreiben läuft unabhängig davon weiter. */
  lesen?: { an: boolean; setzen: (an: boolean) => void };
  /** Ticket 137: "Neu gruppieren". `starten` gibt die Änderungen zurück, null bei einem Fehler. */
  gruppieren?: { starten: () => Promise<string[] | null>; zuruecknehmen: (aenderungIds: string[]) => Promise<void> };
  /** Ticket 198: ohne Bearbeiten, Sperren und Rückgängig, für eine Mitschrift, deren Session im Papierkorb liegt. */
  nurLesen?: boolean;
}) {
  const t = useT();
  const [verlinkt, setVerlinkt] = useState<VerlinktVon | undefined>(undefined);
  /** Ticket 137: Das Modell ordnet gerade, oder die Meldung danach mit den Änderungen zum Zurücknehmen. */
  const [gruppiert, setGruppiert] = useState<"laeuft" | { text: string; aenderungIds: string[] } | null>(null);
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
  if (!m) return <p className="leise">{t("mitschrift.laedt")}</p>;
  return (
    <div className={druckt ? "mitschrift druck" : "mitschrift"}>
      <div className="mitschrift-knoepfe">
        {!props.nurLesen && props.lesen && (
          <Kontextschalter an={props.lesen.an} name={t("mitschrift.name")} setzen={props.lesen.setzen} />
        )}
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
        {!props.nurLesen && props.gruppieren && (
          <button
            type="button"
            className="neben klein-knopf"
            title={t(m.gesperrt ? "mitschrift.gruppieren_gesperrt" : "mitschrift.gruppieren")}
            aria-label={t("mitschrift.gruppieren")}
            disabled={m.gesperrt || gruppiert === "laeuft"}
            onClick={() => {
              const g = props.gruppieren;
              if (!g) return;
              // Wie im Mockup: Mit höchstens einem Eintrag pro Abschnitt gibt es nichts zu ordnen, kein Modellaufruf.
              const genug = mitschriftAbschnittSchema.options.some((a) => m.bloecke.filter((b) => b.abschnitt === a).length > 1);
              if (!genug) {
                setGruppiert({ text: t("mitschrift.gruppieren_zu_wenig"), aenderungIds: [] });
                return;
              }
              setGruppiert("laeuft");
              void g.starten().then((ids) => {
                if (ids === null) setGruppiert(null);
                else
                  setGruppiert({
                    text: ids.length === 0 ? t("mitschrift.gruppieren_passt") : t("mitschrift.gruppiert", { n: String(ids.length) }),
                    aenderungIds: ids,
                  });
              });
            }}
          >
            <Icon name="autorenew" groesse={16} />
          </button>
        )}
        {/* Ticket 204: Export wie bei der eigenen Notiz (Ticket 107). */}
        <span className="wachsen" />
        <button
          type="button"
          className="notiz-export"
          onClick={() => {
            setDruckt(true);
          }}
        >
          <Icon name="picture_as_pdf" groesse={16} />
          {t("notiz.als_pdf")}
        </button>
        <a className="notiz-export" href={notizObsidianPfad(m.notizId)} download>
          <Icon name="download" groesse={16} />
          {t("notiz.als_md_png")}
        </a>
      </div>
      {m.gesperrt && <p className="mitschrift-gesperrt klein">
          <Icon name="lock" groesse={14} /> {t("mitschrift.gesperrt")}
        </p>}
      {gruppiert === "laeuft" && <p className="mitschrift-schreibt klein">{t("mitschrift.gruppiert_gerade")}</p>}
      {gruppiert !== null && gruppiert !== "laeuft" && (
        <div className="mitschrift-gruppiert klein">
          <Icon name="autorenew" groesse={16} />
          <span className="wachsen">{gruppiert.text}</span>
          {gruppiert.aenderungIds.length > 0 && (
            <button
              type="button"
              className="text-knopf"
              onClick={() => {
                const ids = gruppiert.aenderungIds;
                setGruppiert(null);
                void props.gruppieren?.zuruecknehmen(ids);
              }}
            >
              {t("mitschrift.rueckgaengig")}
            </button>
          )}
          <button
            type="button"
            className="text-knopf"
            aria-label={t("mitschrift.gruppiert_ausblenden")}
            title={t("mitschrift.gruppiert_ausblenden")}
            onClick={() => {
              setGruppiert(null);
            }}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
      )}
      {m.schreibt && gruppiert !== "laeuft" && <p className="mitschrift-schreibt klein">{t("mitschrift.schreibt")}</p>}
      {m.bloecke.length === 0 && !props.nurLesen && <p className="leise klein">{t("mitschrift.leer")}</p>}
      <MitschriftText
        key={m.notizId}
        sessionId={props.sessionId}
        mitschrift={m}
        rueckgaengig={props.rueckgaengig}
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
          onClick={() => {
            void navigator.clipboard.writeText(props.text).then(() => {
              setKopiert(true);
            });
          }}
        >
          {t(kopiert ? "mitschrift.veraltet.kopiert" : "mitschrift.veraltet.kopieren")}
        </button>
        <button type="button" onClick={props.schliessen}>
          {t("mitschrift.veraltet.schliessen")}
        </button>
      </div>
    </div>
  );
}

/** Ein Knopf "Rückgängig" neben dem ersten Block eines Eintrags, gemessen ab dem oberen Rand des Textes. */
type Knopf = { aenderungId: string; oben: number };

/**
 * Ticket 204: der Text der Mitschrift im Editor der eigenen Notiz. Speichert kurz nach jeder Änderung mit der Fassung,
 * auf der die Person schrieb. Schrieb Turny inzwischen, lehnt der Server ab, der Editor lädt Turnys Stand und sagt es.
 * Kommt ein neuer Stand von aussen, etwa weil Turny schrieb, zeigt der Editor ihn, sobald nichts Eigenes offen ist.
 */
function MitschriftText(props: {
  sessionId: string;
  mitschrift: Mitschrift;
  rueckgaengig: (aenderungId: string) => void;
  setzen?: (mitschrift: Mitschrift) => void;
  nurLesen?: boolean;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const m = props.mitschrift;
  const { sessionId, setzen } = props;
  const [hinweis, setHinweis] = useState<Schluessel | null>(null);
  /** Ticket 211: Eingaben, die ein Konflikt verwarf. Ein weiterer Konflikt hängt seine an, so geht keine verloren. */
  const [verloren, setVerloren] = useState<string | null>(null);
  const bnWoerterbuch = sprache === "en" ? bnEn : bnDe;
  const bildFehler = useRef<(schluessel: Schluessel) => void>(() => undefined);
  bildFehler.current = setHinweis;
  const editor = useCreateBlockNote({
    schema: editorSchema,
    dictionary: {
      ...bnWoerterbuch,
      placeholders: { ...bnWoerterbuch.placeholders, emptyDocument: t("notiz.platzhalter") },
      suggestion_menu: { ...bnWoerterbuch.suggestion_menu, no_items_title: t("notiz.menue.leer") },
    },
    initialContent: fuerEditor(m.inhalt) as never,
    uploadFile: async (datei) => {
      const ergebnis = await notizBildHochladen(m.notizId, datei);
      if (ergebnis.ok) return ergebnis.wert.url;
      bildFehler.current(
        ergebnis.code === "format_unbekannt"
          ? "notiz.bild.fehler.format"
          : ergebnis.code === "datei_zu_gross"
            ? "notiz.bild.fehler.gross"
            : ergebnis.code === "svg_unlesbar"
              ? "notiz.bild.fehler.svg"
              : "notiz.bild.fehler",
      );
      throw new Error(`Bild nicht hochgeladen: ${String(ergebnis.status)}`);
    },
  });

  /** Die Fassung, die der Editor zeigt, und ihr Inhalt, so wie der Editor ihn liefert. */
  const fassung = useRef(m.fassung);
  const gezeigt = useRef<string | null>(null);
  gezeigt.current ??= JSON.stringify(editor.document);
  /** Die Person hat geschrieben, gespeichert ist es noch nicht. */
  const offen = useRef(false);
  const uhr = useRef<number | undefined>(undefined);
  /** Ob nach dem Absenden schon wieder etwas offen ist. Als Funktion, weil der Wert sich während des Wartens ändert. */
  const nochOffen = () => offen.current;

  const zeigen = useCallback(
    (inhalt: NotizBlock[], neueFassung: number) => {
      fassung.current = neueFassung;
      editor.replaceBlocks(editor.document, fuerEditor(inhalt) as never);
      gezeigt.current = JSON.stringify(editor.document);
    },
    [editor],
  );

  const speichern = useCallback(async () => {
    window.clearTimeout(uhr.current);
    if (!offen.current) return;
    offen.current = false;
    const inhalt = editor.document as unknown as NotizBlock[];
    const gesendet = JSON.stringify(inhalt);
    const ergebnis = await mitschriftAendern(sessionId, { inhalt, fassung: fassung.current });
    if (ergebnis.ok) {
      fassung.current = ergebnis.wert.fassung;
      gezeigt.current = gesendet;
      // Fehlte ein Abschnitt, setzt der Server ihn wieder ein. Der Editor zeigt das, sobald nichts Neues offen ist.
      if (!nochOffen() && struktur(ergebnis.wert.inhalt) !== struktur(inhalt))
        zeigen(ergebnis.wert.inhalt, ergebnis.wert.fassung);
      setzen?.(ergebnis.wert);
      return;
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
      return;
    }
    offen.current = true;
    setHinweis("notiz.fehler_speichern");
  }, [editor, sessionId, setzen, zeigen]);

  // Ein neuer Stand von aussen: Turny schrieb, gruppierte oder eine Änderung wurde zurückgenommen.
  useEffect(() => {
    if (m.fassung === fassung.current || offen.current) return;
    zeigen(m.inhalt, m.fassung);
  }, [m.fassung, m.inhalt, zeigen]);

  // Verlässt die Person die Mitschrift oder die Seite, geht das Offene sofort weg.
  useEffect(() => {
    const weg = () => void speichern();
    window.addEventListener("pagehide", weg);
    return () => {
      window.removeEventListener("pagehide", weg);
      weg();
    };
  }, [speichern]);

  const { notizOeffnen } = useContext(VerlinktKontext);
  const links = useLinks(notizOeffnen, keinZiel);
  const einbettungen = useRef({ vorfahren: [m.notizId], Lesen: NotizLesen }).current;

  // Die Knöpfe "Rückgängig" stehen auf der Höhe des ersten Blocks ihres Eintrags.
  const textRef = useRef<HTMLDivElement>(null);
  const [knoepfe, setKnoepfe] = useState<Knopf[]>([]);
  const [takt, setTakt] = useState(0);
  useLayoutEffect(() => {
    const rahmen = textRef.current;
    if (!rahmen || props.nurLesen) return;
    const oben = rahmen.getBoundingClientRect().top;
    const neu: Knopf[] = [];
    for (const b of m.bloecke) {
      if (!b.aenderungId) continue;
      const el = rahmen.querySelector(`[data-id="${CSS.escape(b.id)}"]`);
      if (el) neu.push({ aenderungId: b.aenderungId, oben: el.getBoundingClientRect().top - oben });
    }
    setKnoepfe((alt) => (JSON.stringify(alt) === JSON.stringify(neu) ? alt : neu));
  }, [m.bloecke, takt, props.nurLesen]);
  useEffect(() => {
    const neu = () => {
      setTakt((x) => x + 1);
    };
    window.addEventListener("resize", neu);
    return () => {
      window.removeEventListener("resize", neu);
    };
  }, []);

  // Was nach dem Sperren dazukam, ist grün, wie im Mockup.
  const gruen = m.bloecke
    .filter((b) => b.angehaengt)
    .flatMap((b) => b.blockIds)
    .map((id) => `.mitschrift-text [data-id="${CSS.escape(id)}"] > .bn-block-content`)
    .join(",\n");
  const gruenStil = gruen === "" ? "" : gruen + " { background: #e6f4ee; box-shadow: -6px 0 0 #e6f4ee, -9px 0 0 var(--gruen-hell); }";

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
      <div className="notiz-text mitschrift-text" ref={textRef}>
        {gruenStil !== "" && <style>{gruenStil}</style>}
        <NotizLinkKontext value={links}>
          <EinbettungKontext value={einbettungen}>
            <BlockNoteView
              editor={editor}
              editable={!props.nurLesen}
              theme={notizTheme}
              formattingToolbar={false}
              sideMenu={false}
              slashMenu={false}
              filePanel={false}
              onChange={() => {
                setTakt((x) => x + 1);
                if (props.nurLesen || JSON.stringify(editor.document) === gezeigt.current) return;
                offen.current = true;
                setHinweis(null);
                window.clearTimeout(uhr.current);
                uhr.current = window.setTimeout(() => void speichern(), SPEICHERN_NACH_MS);
              }}
            >
              {!props.nurLesen && <NotizMenues />}
            </BlockNoteView>
          </EinbettungKontext>
        </NotizLinkKontext>
        {knoepfe.map((k) => (
          <button
            key={k.aenderungId}
            type="button"
            className="neben klein-knopf mitschrift-zurueck"
            style={{ top: k.oben }}
            title={t("mitschrift.rueckgaengig_hilfe")}
            onClick={() => {
              // Erst das Offene speichern, damit Rückgängig den Stand des Servers sieht.
              void speichern().then(() => {
                props.rueckgaengig(k.aenderungId);
              });
            }}
          >
            {t("mitschrift.rueckgaengig")}
          </button>
        ))}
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
          rueckgaengig={() => undefined}
          nurLesen
        />
      )}
    </main>
  );
}
