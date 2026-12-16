import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { de as bnDe, en as bnEn } from "@blocknote/core/locales";
import "@blocknote/mantine/style.css";
import type { Notiz, NotizAendern, VerlinktVon } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { inPapierkorbLegen, linkZieleLaden, notizBildHochladen, notizenLaden, papierkorbLaden, wiederherstellen, notizLaden, notizObsidianPfad, notizSpeichern, verlinktVonLaden } from "./api";
import { inhaltFuerEditor } from "./notiz-inhalt";
import { ueberschriftenIn, type ZielLink } from "../shared/notiz-links";
import type { LinkZiele } from "../shared/schemas";
import { editorSchema, NotizLesen, NotizMenues, notizTheme } from "./NotizEditor";
import { EinbettungKontext } from "./NotizEinbettung";
import { type LinkZiel, NotizLinkKontext, type NotizLinks } from "./NotizLink";
import { useSprache, useT } from "./sprache";
import { Loeschen } from "./Loeschen";
import { VerlinktKontext } from "./Verlinkt";
import { Icon } from "./Icon";

/** So lange nach der letzten Änderung speichert die Ansicht. Kurz genug, dass beim Neuladen kaum etwas fehlt. */
const SPEICHERN_NACH_MS = 500;

/**
 * Eine eigene Notiz zum Schreiben (Ticket 96), aufgebaut wie die Ansicht "Notiz" im Mockup: Zeile mit Art und Ort,
 * Titel als grosses Eingabefeld, darunter der Text. Der Text ist der Editor BlockNote mit Blöcken, Menüs und Aussehen
 * von turned (Ticket 97, `NotizEditor.tsx`). Bilder lädt der Editor beim Einfügen sofort hoch, auch aus der
 * Zwischenablage, und speichert im Text nur ihre Adresse (Ticket 112). Gespeichert wird ohne eigenen Knopf, kurz nach jeder Änderung,
 * und sofort, wenn die Person die Ansicht verlässt oder die Seite neu lädt. "Löschen" aus dem Mockup legt die Notiz
 * nach einer Rückfrage in den Papierkorb (Ticket 99). Export (Ticket 107): "Als PDF" öffnet das Drucken des Browsers, der Druckstil in `stil.css` zeigt
 * nur die Notiz. "Als MD und PNG" lädt ein ZIP mit Markdown, Skizzen und Bildern. Verlässt die Person die Notiz ohne Titel,
 * vergibt der Server "Unbenannt" mit der nächsten freien Nummer (Ticket 153).
 */
export function Notizansicht(props: {
  id: string;
  /** Ticket 100: Die Ansicht scrollt zu dieser Überschrift, der ID ihres Blocks. */
  ueberschriftId?: string;
  /** Zeigt eine kurze Meldung, hier nur, wenn Speichern scheitert. */
  melden: (text: string, stoerung?: boolean) => void;
  /**
   * Ticket 104: öffnet das Gespräch, aus dem die Notiz über "Speichern" entstand, bei dieser Antwort von Turny. Fehlt
   * es, steht der Verweis nicht da, etwa im Reiter "Notizen" der Session (Ticket 103).
   */
  herkunftOeffnen?: (sessionId: string, nachrichtId: string) => void;
  /** Ticket 100: öffnet die Notiz, auf die ein Link zeigt, bei einem Link auf eine Überschrift an dieser Stelle. */
  notizOeffnen: (id: string, ueberschriftId: string | null) => void;
  /**
   * Ticket 101: öffnet das Lernziel, die Mitschrift oder das PDF an der Seite, auf die ein Link zeigt. Fehlt es, bleibt
   * ein Klick auf einen solchen Link ohne Wirkung, etwa im Reiter "Notizen" der Session (Ticket 103).
   */
  zielOeffnen?: (link: ZielLink, ziele: LinkZiele) => void;
  /** Ticket 103: Im Reiter "Notizen" der Session steht die Notiz in einem `div`, die Seite hat schon ein `main`. */
  eingebettet?: boolean;
  /** Ticket 103: meldet jeden neuen Titel, etwa für die Liste im Reiter "Notizen". */
  titelGeaendert?: (titel: string) => void;
  /** Ticket 99: Die Notiz liegt nach "Löschen" im Papierkorb. Fehlt es, steht "Löschen" nicht da (Reiter "Notizen", Ticket 103). */
  geloescht?: () => void;
}) {
  const t = useT();
  const [notiz, setNotiz] = useState<Notiz | null>(null);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let aktuell = true;
    void notizLaden(props.id).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setNotiz(ergebnis.wert);
      else setFehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.id]);

  if (fehler) return <p className="mitte fehler">{t("fehler.allgemein")}</p>;
  if (!notiz) return <p className="mitte leise">{t("notiz.laedt")}</p>;
  return (
    <Editor
      notiz={notiz}
      melden={props.melden}
      notizOeffnen={props.notizOeffnen}
      {...(props.zielOeffnen ? { zielOeffnen: props.zielOeffnen } : {})}
      {...(props.herkunftOeffnen ? { herkunftOeffnen: props.herkunftOeffnen } : {})}
      {...(props.eingebettet ? { eingebettet: true } : {})}
      {...(props.titelGeaendert ? { titelGeaendert: props.titelGeaendert } : {})}
      {...(props.geloescht ? { geloescht: props.geloescht } : {})}
      {...(props.ueberschriftId ? { ueberschriftId: props.ueberschriftId } : {})}
    />
  );
}

function Editor(props: {
  notiz: Notiz;
  melden: (text: string, stoerung?: boolean) => void;
  herkunftOeffnen?: (sessionId: string, nachrichtId: string) => void;
  notizOeffnen: (id: string, ueberschriftId: string | null) => void;
  zielOeffnen?: (link: ZielLink, ziele: LinkZiele) => void;
  geloescht?: () => void;
  ueberschriftId?: string;
  eingebettet?: boolean;
  titelGeaendert?: (titel: string) => void;
}) {
  const t = useT();
  const links = useLinks(props.notizOeffnen, props.zielOeffnen ?? keinZiel);
  const textRef = useRef<HTMLDivElement>(null);

  // Ticket 100: Ein Link auf eine Überschrift öffnet die Notiz dort. BlockNote trägt die ID jedes Blocks in `data-id`.
  useEffect(() => {
    if (props.ueberschriftId === undefined) return;
    const ziel = props.ueberschriftId;
    const bild = window.requestAnimationFrame(() => {
      textRef.current?.querySelector(`[data-id="${CSS.escape(ziel)}"]`)?.scrollIntoView({ block: "start" });
    });
    return () => {
      window.cancelAnimationFrame(bild);
    };
  }, [props.ueberschriftId]);
  const { sprache } = useSprache();
  const { id, herkunft } = props.notiz;
  const [titel, setTitel] = useState(props.notiz.titel);
  const bnWoerterbuch = sprache === "en" ? bnEn : bnDe;
  // Meldet ein gescheitertes Hochladen. Als Ref, weil BlockNote `uploadFile` nur beim Anlegen des Editors übernimmt.
  const bildFehler = useRef<(schluessel: Schluessel) => void>(() => undefined);
  bildFehler.current = (schluessel) => {
    props.melden(t(schluessel), schluessel === "notiz.bild.fehler");
  };
  const editor = useCreateBlockNote({
    schema: editorSchema,
    dictionary: {
      ...bnWoerterbuch,
      placeholders: { ...bnWoerterbuch.placeholders, emptyDocument: t("notiz.platzhalter") },
      suggestion_menu: { ...bnWoerterbuch.suggestion_menu, no_items_title: t("notiz.menue.leer") },
    },
    // BlockNote verlangt mindestens einen Block oder nichts. Die Blöcke stammen aus BlockNote selbst.
    initialContent: props.notiz.inhalt.length > 0 ? (inhaltFuerEditor(props.notiz.inhalt) as never) : undefined,
    uploadFile: async (datei) => {
      const ergebnis = await notizBildHochladen(id, datei);
      if (ergebnis.ok) return ergebnis.wert.url;
      const schluessel: Schluessel =
        ergebnis.code === "format_unbekannt"
          ? "notiz.bild.fehler.format"
          : ergebnis.code === "datei_zu_gross"
            ? "notiz.bild.fehler.gross"
            : ergebnis.code === "svg_unlesbar"
              ? "notiz.bild.fehler.svg"
              : "notiz.bild.fehler";
      bildFehler.current(schluessel);
      throw new Error(`Bild nicht hochgeladen: ${String(ergebnis.status)}`);
    },
  });
  const { melden } = props;
  // Die Meldung als Ref: `t` ist bei jeder Darstellung neu, und das Speichern soll nicht jedes Mal neu entstehen.
  const fehlerText = useRef("");
  fehlerText.current = t("notiz.fehler_speichern");

  /** Was seit dem letzten Speichern geändert ist. Leer heisst: alles gespeichert. */
  const offen = useRef<NotizAendern>({});
  const uhr = useRef<number | undefined>(undefined);

  /** Speichert das Offene. `keepalive` heisst: Die Person verlässt die Notiz, die Anfrage schliesst sie auch (Ticket 153). */
  const speichern = useCallback(
    (keepalive: boolean) => {
      window.clearTimeout(uhr.current);
      const aenderung: NotizAendern = keepalive ? { ...offen.current, schliessen: true } : offen.current;
      if (aenderung.titel === undefined && aenderung.inhalt === undefined && !aenderung.schliessen) return;
      offen.current = {};
      void notizSpeichern(id, aenderung, keepalive).then((ergebnis) => {
        if (ergebnis.ok) return;
        // Beim nächsten Speichern noch einmal, ohne neuere Änderungen zu überschreiben.
        offen.current = { titel: aenderung.titel, inhalt: aenderung.inhalt, ...offen.current };
        if (!keepalive) melden(fehlerText.current, true);
      });
    },
    [id, melden],
  );

  const vormerken = useCallback(
    (aenderung: NotizAendern) => {
      offen.current = { ...offen.current, ...aenderung };
      window.clearTimeout(uhr.current);
      uhr.current = window.setTimeout(() => {
        speichern(false);
      }, SPEICHERN_NACH_MS);
    },
    [speichern],
  );

  // Verlässt die Person die Ansicht oder die Seite, geht das Offene sofort weg, auch beim Neuladen.
  useEffect(() => {
    const weg = () => {
      speichern(true);
    };
    window.addEventListener("pagehide", weg);
    return () => {
      window.removeEventListener("pagehide", weg);
      weg();
    };
  }, [speichern]);

  const { herkunftOeffnen, geloescht } = props;
  // Ticket 106: Die offene Notiz ist die erste Vorfahrin jeder Einbettung darin.
  const einbettungen = useMemo(() => ({ vorfahren: [id], Lesen: NotizLesen }), [id]);
  const Rahmen = props.eingebettet ? "div" : "main";
  return (
    <Rahmen className={props.eingebettet ? "notiz eingebettet" : "notiz"}>
      {/* Export (Ticket 107) rechts in der Zeile mit Art und Ort, daneben "Löschen" wie im Mockup (Ticket 99). */}
      <div className="notiz-kopf">
        <span className="notiz-art">
          {props.notiz.thema ? t("notiz.art_im_thema", { thema: props.notiz.thema.name.toLocaleUpperCase(sprache) }) : t("notiz.art")}
        </span>
        {/* Eingebettet ohne Export: Der Druckstil zeigt nur eine Notiz als ganze Seite. */}
        {!props.eingebettet && (
          <>
            <button
              type="button"
              className="notiz-export"
              onClick={() => {
                window.print();
              }}
            >
              <Icon name="picture_as_pdf" groesse={16} />
              {t("notiz.als_pdf")}
            </button>
            <a className="notiz-export" href={notizObsidianPfad(id)} download>
              <Icon name="download" groesse={16} />
              {t("notiz.als_md_png")}
            </a>
          </>
        )}
        {geloescht && (
          <Loeschen
            frage="notiz.loeschen_frage"
            loeschen={() => {
              // Erst das Offene speichern, damit es mit der Notiz im Papierkorb liegt und wiederkommt.
              speichern(false);
              return inPapierkorbLegen("notiz", id);
            }}
            geloescht={geloescht}
          />
        )}
      </div>
      {herkunft && herkunftOeffnen && (
        <button
          type="button"
          className="notiz-herkunft"
          onClick={() => {
            herkunftOeffnen(herkunft.sessionId, herkunft.nachrichtId);
          }}
        >
          <Icon name="undo" groesse={16} />
          {t("notiz.herkunft", { session: herkunft.session })}
        </button>
      )}
      <input
        className="notiz-titel"
        value={titel}
        maxLength={300}
        placeholder={t("notiz.titel")}
        aria-label={t("notiz.titel")}
        onChange={(e) => {
          setTitel(e.target.value);
          vormerken({ titel: e.target.value });
          props.titelGeaendert?.(e.target.value);
        }}
      />
      <div className="notiz-text" ref={textRef}>
        {/* Ausserhalb des Editors, damit auch die Links im Text (eigene React-Knoten von BlockNote) den Kontext sehen. */}
        <NotizLinkKontext value={links}>
        <EinbettungKontext value={einbettungen}>
        <BlockNoteView
          editor={editor}
          theme={notizTheme}
          formattingToolbar={false}
          sideMenu={false}
          slashMenu={false}
          filePanel={false}
          onChange={() => {
            vormerken({ inhalt: editor.document });
          }}
        >
          <NotizMenues />
        </BlockNoteView>
        </EinbettungKontext>
        </NotizLinkKontext>
      </div>
      <VerlinktVonListe id={id} oeffnen={props.notizOeffnen} />
    </Rahmen>
  );
}

/**
 * Ziele der Links im Text (Ticket 100): die eigenen Notizen mit ihrem aktuellen Titel. Ticket 101: dazu Lernziele,
 * Mitschriften, PDFs und Markierungen. Geladen beim Öffnen und jedes Mal, wenn die Person "[[" tippt. Ticket 99: dazu
 * die Notizen im Papierkorb, für "Im Papierkorb" am Link.
 */
/** Ticket 101: Ohne `zielOeffnen` bleibt ein Klick auf einen Link zu Lernziel, Mitschrift oder Dokument ohne Wirkung. */
function keinZiel(): void {}

export function useLinks(oeffnen: NotizLinks["oeffnen"], zielOeffnen: (link: ZielLink, ziele: LinkZiele) => void): NotizLinks {
  const [ziele, setZiele] = useState<ReadonlyMap<string, LinkZiel> | null>(null);
  const [andere, setAndere] = useState<LinkZiele | null>(null);

  const andereLaden = useCallback(async () => {
    const ergebnis = await linkZieleLaden();
    if (!ergebnis.ok) return null;
    setAndere(ergebnis.wert);
    return ergebnis.wert;
  }, []);

  const laden = useCallback(async () => {
    const ergebnis = await notizenLaden();
    if (!ergebnis.ok) return [];
    setZiele((alt) => new Map(ergebnis.wert.map((n) => [n.id, { ...alt?.get(n.id), titel: n.titel }])));
    return ergebnis.wert;
  }, []);

  const ueberschriftenLaden = useCallback(async (notizId: string) => {
    const ergebnis = await notizLaden(notizId);
    if (!ergebnis.ok) return [];
    const liste = ueberschriftenIn(ergebnis.wert.inhalt);
    const { titel } = ergebnis.wert;
    setZiele((alt) => new Map(alt).set(notizId, { titel, ueberschriften: new Map(liste.map((u) => [u.id, u.text])) }));
    return liste;
  }, []);

  const [imPapierkorb, setImPapierkorb] = useState<ReadonlyMap<string, string>>(new Map());
  const papierkorbAbfragen = useCallback(async () => {
    const ergebnis = await papierkorbLaden();
    if (ergebnis.ok) setImPapierkorb(new Map(ergebnis.wert.filter((e) => e.art === "notiz").map((e) => [e.id, e.titel])));
  }, []);

  const zurueckholen = useCallback(
    async (notizId: string) => {
      const ergebnis = await wiederherstellen("notiz", notizId);
      if (ergebnis.ok) await Promise.all([laden(), papierkorbAbfragen()]);
    },
    [laden, papierkorbAbfragen],
  );

  const dokumentZurueckholen = useCallback(
    async (dokumentId: string) => {
      const ergebnis = await wiederherstellen("dokument", dokumentId);
      if (ergebnis.ok) await andereLaden();
    },
    [andereLaden],
  );

  const andereZurueckholen = useCallback(
    async (art: "session" | "thema" | "ordner" | "diagramm", id: string) => {
      const ergebnis = await wiederherstellen(art, id);
      if (ergebnis.ok) await andereLaden();
    },
    [andereLaden],
  );

  useEffect(() => {
    void laden();
    void andereLaden();
    void papierkorbAbfragen();
  }, [laden, andereLaden, papierkorbAbfragen]);

  const zielOeffnenMitListe = useCallback(
    (link: ZielLink) => {
      if (andere) zielOeffnen(link, andere);
    },
    [andere, zielOeffnen],
  );

  return useMemo(
    () => ({
      ziele,
      oeffnen,
      notizenLaden: laden,
      ueberschriftenLaden,
      andere,
      andereLaden,
      zielOeffnen: zielOeffnenMitListe,
      imPapierkorb,
      wiederherstellen: zurueckholen,
      dokumentWiederherstellen: dokumentZurueckholen,
      andereWiederherstellen: andereZurueckholen,
    }),
    [ziele, oeffnen, laden, ueberschriftenLaden, andere, andereLaden, zielOeffnenMitListe, imPapierkorb, zurueckholen, dokumentZurueckholen, andereZurueckholen],
  );
}

/** Ticket 100: "Verlinkt von" unter der Notiz, Regel "Links" in 02-datenmodell.md. Geladen beim Öffnen der Notiz. */
function VerlinktVonListe(props: { id: string; oeffnen: (id: string, ueberschriftId: string | null) => void }) {
  const t = useT();
  const { mitschriftOeffnen } = useContext(VerlinktKontext);
  const [liste, setListe] = useState<VerlinktVon | null>(null);
  useEffect(() => {
    let aktuell = true;
    void verlinktVonLaden(props.id).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setListe(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [props.id]);

  return (
    <section className="notiz-verlinkt" aria-label={t("notiz.verlinkt_von")}>
      <h2>{t("notiz.verlinkt_von")}</h2>
      {liste !== null && liste.length === 0 && <p className="leise">{t("notiz.verlinkt_von.leer")}</p>}
      {liste !== null && liste.length > 0 && (
        <ul>
          {liste.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => {
                  // Ticket 204: Eine Mitschrift öffnet sich in ihrer Session.
                  if (n.art === "mitschrift" && n.sessionId) mitschriftOeffnen(n.sessionId);
                  else props.oeffnen(n.id, null);
                }}
              >
                {n.titel || t("notiz.unbenannt")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
