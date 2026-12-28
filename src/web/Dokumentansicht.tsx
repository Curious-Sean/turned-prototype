import {
  CanvasLayer,
  Page,
  Pages,
  Root,
  Search,
  TextLayer,
  calculateHighlightRects,
  usePDFPageNumber,
  usePdf,
  usePdfJump,
  useSearch,
  type HighlightRect,
} from "@anaralabs/lector";
import "pdfjs-dist/web/pdf_viewer.css";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Dokument, Seite, Suchtreffer, VerlinktVonNachZiel } from "../shared/schemas";
import { viewerBereich, type Zeichenbereich } from "../shared/seitentext";
import { zeilenTeilen } from "../shared/zeilenumbruch";
import { dokumentDatei, dokumentInhaltLaden, suchen as suchenImServer, verlinktVonDokument } from "./api";
import { VerlinktVonAbschnitt } from "./Verlinkt";
import { MarkierungenAnbieter, Markierungsflaechen, Markierungsliste, Markierungsmenue } from "./Markierungen";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";
import { Skizzeneditor, type Vorlage } from "./Skizzeneditor";
import { seiteAlsBild, seitenSzene } from "./seitenskizze";
import { SeitenlageKontext } from "./seitenversatz";
import { alleOriginalseiten, dateiseite, originalseite, seitenAlsText, type Seitenlage } from "../shared/seitenbereich";

const GANZE_DATEI: Seitenlage = { ersteSeite: 1 };
import { PDFJS_DATEIEN } from "./pdfjs";
import { Icon } from "./Icon";
import { Zurueck, type ZurueckZiel } from "./Zurueck";

/** Höchstens so viele Treffer zeigt die Liste. Startwert ohne Evidenz. */
const HOECHSTENS_TREFFER = 50;

/** Zeichen Text vor und nach einem Treffer im Ausschnitt. */
const UMFELD_VOR = 30;
const UMFELD_NACH = 50;

/**
 * Ein Dokument zum Lesen: PDFs im Viewer Lector mit Suche nach Wortlaut, Text mit Seiten und Transkripte mit
 * Zeitmarken in einer eigenen Textansicht (01-architektur.md, "PDF-Viewer"). Aufbau wie die Ansicht "Lesen" im Mockup: Name als Titel, darunter das Dokument.
 * Im PDF markiert die Person Text und schreibt Notizen dazu, siehe Markierungen.tsx.
 */
export function Dokumentansicht(props: {
  dokument: Gezeigt;
  /** Ein Treffer der Suche auf dem Server: Das Dokument öffnet an dieser Stelle, im PDF kräftig gelb (Ticket 14). */
  fundstelle?: Fundstelle;
  /** Ticket 101: Ein Link auf eine Seite oder Markierung öffnet das Dokument an dieser Seite, gezählt wie im Viewer. */
  seite?: number;
  /** Ticket 101: "Verlinkt von" bei der Seite, die gerade offen ist. */
  verlinktZeigen?: boolean;
  zurueck: () => void;
  /** Ziel im Tooltip des Pfeils. Vorgabe "Zurück zum Thema", bei "Nicht zugeordnet" die Übersicht (Ticket 81). */
  zurueckText?: ZurueckZiel;
}) {
  /** Ticket 396: Ein Treffer aus "Alle Dokumente" öffnet im selben Viewer, die Ansicht bleibt. */
  const [gewaehlt, setGewaehlt] = useState<Treffergewaehlt | null>(null);
  const suchstand = useState<Suchstand>(SUCHE_LEER);
  const dokument = gewaehlt?.dokument ?? props.dokument;
  const fundstelle = gewaehlt ? gewaehlt.fundstelle : props.fundstelle;
  return (
    <main className="seite">
      <div className="seiten-kopf">
        <div className="titel-mit-pfeil">
          <Zurueck ziel={props.zurueckText ?? "dokument.zurueck"} zurueck={props.zurueck} />
          <div className="seiten-titel">
            <h1>{dokument.dateiname}</h1>
          </div>
        </div>
      </div>
      {dokument.art === "pdf" ? (
        <PdfViewer
          key={schluesselVon(dokument, fundstelle)}
          dokument={dokument}
          suchstand={suchstand}
          trefferOeffnen={(tr) => {
            setGewaehlt(trefferZiel(tr));
          }}
          {...(fundstelle ? { fundstelle } : !gewaehlt && props.seite !== undefined ? { ziel: { seite: props.seite } } : {})}
          {...(props.verlinktZeigen ? { verlinktZeigen: true } : {})}
        />
      ) : (
        <Textansicht key={schluesselVon(dokument, fundstelle)} dokument={dokument} {...(fundstelle ? { ziel: { seite: fundstelle.seite } } : {})} />
      )}
    </main>
  );
}

/** Was die Ansichten vom Dokument brauchen. */
export type Gezeigt = Pick<Dokument, "id" | "dateiname" | "art">;

/**
 * Das Dokument ohne Seitenkopf der Ansicht "Lesen", etwa im Reiter "Dokumente" einer Session. `ziel`: Ein Beleg öffnet es
 * an dieser Seite oder Zeitmarke. Ein neues Ziel braucht eine neue Instanz, etwa über `key`. `fundstelle`: die Stelle
 * des Belegs als Zeichenbereich (Ticket 130). Ein PDF springt dann dorthin und markiert sie gelb wie ein Suchtreffer.
 */
export function Quellansicht(props: { dokument: Gezeigt; ziel: Sprungziel; fundstelle?: Fundstelle }) {
  // Ticket 396: Ein Treffer aus "Alle Dokumente" öffnet im selben Viewer, ohne die Session zu verlassen.
  const [gewaehlt, setGewaehlt] = useState<Treffergewaehlt | null>(null);
  const suchstand = useState<Suchstand>(SUCHE_LEER);
  const dokument = gewaehlt?.dokument ?? props.dokument;
  const fundstelle = gewaehlt ? gewaehlt.fundstelle : props.fundstelle;
  return dokument.art === "pdf" ? (
    <PdfViewer
      key={schluesselVon(dokument, fundstelle)}
      dokument={dokument}
      suchstand={suchstand}
      trefferOeffnen={(tr) => {
        setGewaehlt(trefferZiel(tr));
      }}
      {...(fundstelle ? { fundstelle } : !gewaehlt ? { ziel: props.ziel } : {})}
    />
  ) : (
    <Textansicht
      key={schluesselVon(dokument, fundstelle)}
      dokument={dokument}
      ziel={fundstelle ? { seite: fundstelle.seite } : props.ziel}
    />
  );
}

/** Das Dokument und die Stelle, die ein Treffer aus "Alle Dokumente" im Viewer öffnet. */
type Treffergewaehlt = { dokument: Gezeigt; fundstelle: Fundstelle | undefined };

/** Ein Treffer im Dateinamen hat keine Stelle im Text, der Viewer öffnet Seite 1 (Ticket 82). */
function trefferZiel(tr: Suchtreffer): Treffergewaehlt {
  return {
    dokument: { id: tr.dokumentId, dateiname: tr.dateiname, art: tr.art },
    fundstelle: tr.fundort === "name" ? undefined : { seite: tr.seite, von: tr.von, bis: tr.bis },
  };
}

/** Ein neues Dokument oder eine neue Stelle braucht eine neue Instanz des Viewers. */
function schluesselVon(dokument: Gezeigt, fundstelle: Fundstelle | undefined): string {
  return `${dokument.id}-${fundstelle ? `${String(fundstelle.seite)}:${String(fundstelle.von)}` : ""}`;
}

/** Reiter und Anfrage der Suchleiste. Sie liegen beim Host, damit sie beim Wechsel des Dokuments bleiben. */
type Suchstand = { art: Suchart; anfrage: string };
const SUCHE_LEER: Suchstand = { art: "wortlaut", anfrage: "" };

/** Eine gelbe Fläche im PDF. `aktuell` heisst: kräftig gelb, sonst hellgelb. */
type Marke = HighlightRect & { aktuell: boolean };

/** Die Marken aller Treffer, von der Suche zu den Seiten. */
const MarkenKontext = createContext<Marke[]>([]);


/** Eine Fundstelle der Suche auf dem Server: Seite ab 1 und Zeichenbereich im Seitentext. */
export type Fundstelle = Zeichenbereich & { seite: number };

function PdfViewer(props: {
  dokument: Gezeigt;
  ziel?: Sprungziel;
  fundstelle?: Fundstelle;
  /** Reiter und Anfrage der Suchleiste, vom Host, damit sie beim Wechsel des Dokuments bleiben (Ticket 396). */
  suchstand: readonly [Suchstand, (s: Suchstand) => void];
  /** Ein Treffer aus "Alle Dokumente" öffnet im selben Viewer (Ticket 396). */
  trefferOeffnen: (treffer: Suchtreffer) => void;
  verlinktZeigen?: boolean;
}) {
  const t = useT();
  const [fehler, setFehler] = useState(false);
  const [marken, setMarken] = useState<Marke[]>([]);
  const { fundstelle } = props;
  const [fundstellenMarken, setFundstellenMarken] = useState<Marke[]>([]);
  /** Ticket 105: Nach "Seite skizzieren" lädt "Verlinkt von" neu, die neue Skizze steht dann bei der Seite. */
  const [skizzenStand, setSkizzenStand] = useState(0);
  const alleMarken = useMemo(() => [...marken, ...fundstellenMarken], [marken, fundstellenMarken]);
  // Die erste Seite im Original steht am Dokument. Bis sie da ist, springt der Viewer nirgends hin.
  const [lage, setLage] = useState<(Seitenlage & { seitenzahl: number }) | null>(null);
  useEffect(() => {
    let aktuell = true;
    void dokumentInhaltLaden(props.dokument.id).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setLage(ergebnis.wert.dokument);
      else setFehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.dokument.id]);
  /** Die Fundstelle mit der Seite der Datei, die Lector zählt. Gleich bleibend, sonst springt der Viewer bei jedem Rendern. */
  const inDatei = useMemo(
    () => (fundstelle && lage !== null ? { ...fundstelle, seite: dateiseite(lage, fundstelle.seite) ?? 1 } : null),
    [fundstelle, lage],
  );
  if (fehler) return <Fehlermeldung text={t("dokument.fehler")} />;
  return (
    <SeitenlageKontext.Provider value={lage ?? GANZE_DATEI}>
      <MarkenKontext.Provider value={alleMarken}>
        <MarkierungenAnbieter dokumentId={props.dokument.id}>
          <Root
            className="viewer"
            source={dokumentDatei(props.dokument.id)}
            documentOptions={PDFJS_DATEIEN}
            isZoomFitWidth
            loader={<p className="leise">{t("dokument.laedt")}</p>}
            onError={() => {
              setFehler(true);
            }}
          >
            <Search loading={<p className="leise klein">{t("dokument.suche.bereitet")}</p>}>
              <Suchleiste markieren={setMarken} suchstand={props.suchstand} trefferOeffnen={props.trefferOeffnen} />
              {inDatei && <Fundstellenmarke fundstelle={inDatei} markieren={setFundstellenMarken} />}
              {props.ziel && "seite" in props.ziel && lage !== null && <Seitensprung seite={dateiseite(lage, props.ziel.seite) ?? 1} />}
            </Search>
            <Seitenkopf
              name={props.dokument.dateiname}
              skizzieren={
                <SeiteSkizzieren
                  dokument={props.dokument}
                  gespeichert={() => {
                    setSkizzenStand((n) => n + 1);
                  }}
                />
              }
            />
            {/* Markierungen und Notizen in einer Liste neben dem PDF (04-oberflaeche.md). */}
            <div className="viewer-rumpf">
              {/* Pages setzt seine Höhe auf 100 %, die feste Höhe kommt darum vom Rahmen drumherum. */}
              <div className="viewer-seiten">
                <Pages>
                  <Page>
                    <CanvasLayer />
                    <TextLayer />
                    <Markierungsflaechen />
                    <Treffermarken />
                  </Page>
                </Pages>
              </div>
              <Markierungsliste>
                {props.verlinktZeigen && <SeiteVerlinkt dokumentId={props.dokument.id} stand={skizzenStand} />}
              </Markierungsliste>
            </div>
            <Markierungsmenue />
          </Root>
        </MarkierungenAnbieter>
      </MarkenKontext.Provider>
    </SeitenlageKontext.Provider>
  );
}

/** Die Marken einer Seite, über dem Text. Aufbau wie `HighlightLayer` von Lector, aber mit zwei Gelbtönen. */
function Treffermarken() {
  const seite = usePDFPageNumber();
  const marken = useContext(MarkenKontext);
  return (
    <>
      {marken
        .filter((m) => m.pageNumber === seite)
        .map((m) => {
          const einheit = m.type === "percent" ? "%" : "px";
          return (
            <div
              key={`${String(m.top)}-${String(m.left)}-${String(m.width)}`}
              className={m.aktuell ? "fundstelle aktuell" : "fundstelle"}
              style={{
                position: "absolute",
                top: `${String(m.top)}${einheit}`,
                left: `${String(m.left)}${einheit}`,
                width: `${String(m.width)}${einheit}`,
                height: `${String(m.height)}${einheit}`,
                pointerEvents: "none",
                zIndex: 30,
              }}
            />
          );
        })}
    </>
  );
}

/**
 * Springt an die Seite eines Belegs. Wie bei der Fundstelle erst, wenn die Suche den Text hat: Dann hat Lector die
 * Seiten in ihrer endgültigen Grösse angelegt, und der Sprung landet oben auf der Seite.
 */
function Seitensprung(props: { seite: number }) {
  const { jumpToPage } = usePdfJump();
  const bereit = useSearch().textContent.length > 0;
  useEffect(() => {
    if (bereit) jumpToPage(props.seite, { behavior: "auto" });
  }, [bereit, jumpToPage, props.seite]);
  return null;
}

/**
 * Ticket 101: "Verlinkt von" bei der Seite, die gerade offen ist, unter der Liste der Markierungen. Ein Link auf eine
 * Markierung zählt bei ihrer Seite. Geladen beim Öffnen des Dokuments.
 */
function SeiteVerlinkt(props: { dokumentId: string; stand: number }) {
  const seite = usePdf((s) => s.currentPage);
  const lage = useContext(SeitenlageKontext);
  const [nachSeite, setNachSeite] = useState<VerlinktVonNachZiel>({});
  useEffect(() => {
    let aktuell = true;
    void verlinktVonDokument(props.dokumentId).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setNachSeite(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [props.dokumentId, props.stand]);
  return <VerlinktVonAbschnitt liste={nachSeite[String(originalseite(lage, seite))]} />;
}

/**
 * Zeile über dem PDF wie im Mockup: Name, Seite, Fundstellen gelb, dazu Blättern. Bei einem Seitenbereich mit den
 * Seitenzahlen des Originals und dem Bereich, "S. 22 (22 bis 37)": So sieht die Person, dass das Dokument ein Ausschnitt
 * ist (Ticket 194). Ein Bereich ab Seite 1 zählt als ganzes Dokument, wie bei `seitenAngabe`: Am Dokument steht nur
 * die erste Seite im Original.
 */
function Seitenkopf(props: { name: string; skizzieren: ReactNode }) {
  const t = useT();
  const seite = usePdf((s) => s.currentPage);
  const seiten = usePdf((s) => s.pdfDocumentProxy.numPages);
  const lage = useContext(SeitenlageKontext);
  const { jumpToPage } = usePdfJump();
  return (
    <div className="viewer-kopf">
      <span className="wachsen">
        {lage.ersteSeite > 1 || lage.originalseiten
          ? t("dokument.kopf_bereich", {
              name: props.name,
              n: String(originalseite(lage, seite)),
              seiten: seitenAlsText(alleOriginalseiten({ ...lage, seitenzahl: seiten }), ` ${t("dokument.kopf_bis")} `),
            })
          : t("dokument.kopf", { name: props.name, n: String(seite), von: String(seiten) })}
      </span>
      {props.skizzieren}
      <button
        type="button"
        className="blaettern"
        title={t("dokument.vorherige")}
        aria-label={t("dokument.vorherige")}
        disabled={seite <= 1}
        onClick={() => {
          jumpToPage(seite - 1);
        }}
      >
        <Icon name="chevron_left" groesse={16} />
      </button>
      <button
        type="button"
        className="blaettern"
        title={t("dokument.naechste")}
        aria-label={t("dokument.naechste")}
        disabled={seite >= seiten}
        onClick={() => {
          jumpToPage(seite + 1);
        }}
      >
        <Icon name="chevron_right" groesse={16} />
      </button>
    </div>
  );
}

/**
 * Ticket 105: "Seite skizzieren". Der Browser rendert die offene Seite mit pdf.js zu einem Bild und öffnet damit eine
 * neue Skizze. Die Seite ist darin gesperrt, die Person zeichnet darüber. Das PDF bleibt unverändert. Gespeichert liegt
 * die Skizze unter Skizzen, wo das Dokument liegt, und verlinkt auf die Seite.
 */
function SeiteSkizzieren(props: { dokument: Gezeigt; gespeichert: () => void }) {
  const t = useT();
  const seite = usePdf((s) => s.currentPage);
  const seiteHolen = usePdf((s) => s.getPdfPageProxy);
  const lage = useContext(SeitenlageKontext);
  const [offen, setOffen] = useState<{ vorlage: Vorlage; seite: number } | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(false);

  async function oeffnen() {
    setLaeuft(true);
    setFehler(false);
    const bild = await seiteAlsBild(seiteHolen(seite)).catch(() => null);
    setLaeuft(false);
    if (!bild) {
      setFehler(true);
      return;
    }
    const imViewer = originalseite(lage, seite);
    setOffen({
      vorlage: { titel: t("dokument.skizze_titel", { name: props.dokument.dateiname, n: String(imViewer) }), szene: seitenSzene(bild) },
      seite: imViewer,
    });
  }

  return (
    <>
      {fehler && (
        <span className="klein" role="alert">
          {t("dokument.skizzieren_fehler")}
        </span>
      )}
      <button type="button" className="neben klein seite-skizzieren" disabled={laeuft} onClick={() => void oeffnen()}>
        {t("dokument.skizzieren")}
      </button>
      {offen && (
        <Skizzeneditor
          vorlage={offen.vorlage}
          neu
          ablage={{ unterSkizzen: true, seite: { dokumentId: props.dokument.id, seite: offen.seite } }}
          knopf="skizze.speichern"
          gesendet={() => {
            setOffen(null);
            props.gespeichert();
          }}
          abbrechen={() => {
            setOffen(null);
          }}
        />
      )}
    </>
  );
}

/** Woran der Viewer merkt, dass die Person selbst liest: Dann springt er nicht mehr zur Fundstelle. */
const EINGABEN = ["wheel", "pointerdown", "keydown"] as const;

/**
 * Markiert eine Fundstelle aus dem Seitentext kräftig gelb und springt hin. Der Seitentext hat an jedem Zeilenende
 * ein "\n", der Text von Lector nicht. `viewerBereich` rechnet den Bereich darum mit Lectors eigenen Zeilenenden um.
 *
 * Ticket 517: Lector passt die Seiten kurz nach dem Öffnen an die Breite an und setzt dabei die Rollhöhe. Das bricht ein
 * weiches Rollen ab, der Viewer bliebe auf Seite 1. Darum springt er ohne Rollen und nach jeder Anpassung nochmals,
 * bis die Person selbst etwas tut.
 */
function Fundstellenmarke(props: { fundstelle: Fundstelle; markieren: (marken: Marke[]) => void }) {
  const { textContent } = useSearch();
  const seiteHolen = usePdf((s) => s.getPdfPageProxy);
  const zoom = usePdf((s) => s.zoom);
  const { scrollToHighlightRects } = usePdfJump();
  const { fundstelle, markieren } = props;
  const [rechtecke, setRechtecke] = useState<HighlightRect[]>([]);
  const selbstBewegt = useRef(false);

  useEffect(() => {
    const merken = () => {
      selbstBewegt.current = true;
    };
    for (const e of EINGABEN) window.addEventListener(e, merken, { capture: true, passive: true });
    return () => {
      for (const e of EINGABEN) window.removeEventListener(e, merken, { capture: true });
    };
  }, []);

  useEffect(() => {
    const seite = textContent.find((s) => s.pageNumber === fundstelle.seite);
    if (!seite) return;
    const { von, bis } = viewerBereich(fundstelle, seite.lineBreaks ?? []);
    let gueltig = true;
    void calculateHighlightRects(seiteHolen(seite.pageNumber), {
      pageNumber: seite.pageNumber,
      text: seite.text.slice(von, bis),
      matchIndex: von,
      matchLength: bis - von,
    }).then((r) => {
      if (!gueltig) return;
      markieren(r.map((flaeche) => ({ ...flaeche, aktuell: true })));
      // Der erste Sprung gilt immer, auch wenn die Person während des Ladens schon geklickt hat.
      selbstBewegt.current = false;
      setRechtecke(r);
    });
    return () => {
      gueltig = false;
    };
  }, [fundstelle, textContent, seiteHolen, markieren]);

  useEffect(() => {
    if (!selbstBewegt.current) scrollToHighlightRects(rechtecke, "pixels", "center", 0, "auto");
  }, [rechtecke, zoom, scrollToHighlightRects]);

  return null;
}

/**
 * Ausschnitt um einen Treffer: etwas Text davor, der Treffer selbst, etwas danach. PDF.js hängt die Zeilen einer Seite
 * ohne Trennzeichen aneinander. Für die Anzeige steht an jedem Zeilenende (`zeilenenden`) ein Leerzeichen.
 */
function ausschnitt(
  text: string,
  start: number,
  laenge: number,
  zeilenenden: readonly number[] = [],
): { vor: string; treffer: string; nach: string } {
  const teil = (von: number, bis: number) => {
    let s = "";
    for (let i = von; i < bis; i++) s += (zeilenenden.includes(i) ? " " : "") + (text[i] ?? "");
    return s.replace(/\s+/g, " ");
  };
  const anfang = Math.max(0, start - UMFELD_VOR);
  const ende = Math.min(text.length, start + laenge + UMFELD_NACH);
  return {
    vor: (anfang > 0 ? "… " : "") + teil(anfang, start) + (zeilenenden.includes(start) ? " " : ""),
    treffer: text.slice(start, start + laenge),
    nach: teil(start + laenge, ende) + (ende < text.length ? " …" : ""),
  };
}

/** Die Reiter der Suchleiste im Viewer. */
type Suchart = "wortlaut" | "alle";

/**
 * Suchleiste über dem PDF mit zwei Reitern (04-oberflaeche.md, PDF-Viewer).
 * "Wortlaut" sucht im offenen PDF, ganz im Browser mit `useSearch` von Lector. Findet auch Teilwörter,
 * "insuffizienz" findet "Herzinsuffizienz" (S12 Nr. 1). Nur genaue Treffer, keine ähnlichen Wörter.
 * Im PDF sind alle Treffer hellgelb. Klick in der Liste oder ‹ › machen einen Treffer zum
 * aktuellen: Er wird kräftig gelb und das PDF springt hin.
 * "Alle Dokumente" fragt mit Enter die Suche auf dem Server (Ticket 124, 396). Steht beim Wechsel auf den Reiter
 * schon eine Anfrage im Feld, geht sie sofort los. Die Treffer stehen als Liste mit Dokument, Seite und Ausschnitt im
 * Viewer, ein Klick öffnet das Dokument an der Stelle im selben Viewer.
 */
function Suchleiste(props: {
  markieren: (marken: Marke[]) => void;
  suchstand: readonly [Suchstand, (s: Suchstand) => void];
  trefferOeffnen: (treffer: Suchtreffer) => void;
}) {
  const t = useT();
  const [{ art, anfrage }, suchstandSetzen] = props.suchstand;
  /** Ticket 396: die Treffer aus allen Dokumenten. `null` heisst: Der Server hat nicht geantwortet. */
  const [alle, setAlle] = useState<{ anfrage: string; treffer: Suchtreffer[] | null } | null>(null);
  const { search, searchResults, textContent } = useSearch();
  const seiteHolen = usePdf((s) => s.getPdfPageProxy);
  const { scrollToHighlightRects } = usePdfJump();
  const gesucht = art === "wortlaut" && anfrage.trim() !== "";
  const treffer = useMemo(() => (gesucht ? searchResults.exactMatches : []), [gesucht, searchResults.exactMatches]);
  /** Die Flächen jedes Treffers, in der Reihenfolge der Liste. */
  const [flaechen, setFlaechen] = useState<HighlightRect[][]>([]);
  const [aktuell, setAktuell] = useState<number | null>(null);
  const { markieren } = props;
  const lage = useContext(SeitenlageKontext);

  useEffect(() => {
    let gueltig = true;
    void Promise.all(treffer.map((tr) => calculateHighlightRects(seiteHolen(tr.pageNumber), tr))).then((f) => {
      if (gueltig) setFlaechen(f);
    });
    return () => {
      gueltig = false;
    };
  }, [treffer, seiteHolen]);

  useEffect(() => {
    markieren(flaechen.flatMap((f, i) => f.map((r) => ({ ...r, aktuell: i === aktuell }))));
  }, [flaechen, aktuell, markieren]);

  function suchen(text: string) {
    suchstandSetzen({ art, anfrage: text });
    setAktuell(null);
    if (art === "wortlaut") search(text, { threshold: 1, limit: HOECHSTENS_TREFFER });
  }

  function alleDokumenteSuchen(q: string = anfrage) {
    const frage = q.trim();
    if (frage === "") return;
    void suchenImServer(frage).then((antwort) => {
      setAlle({ anfrage: frage, treffer: antwort.ok ? antwort.wert.treffer : null });
    });
  }

  // Nach dem Wechsel auf ein anderes Dokument steht die Anfrage noch im Feld: Die Liste kommt wieder.
  useEffect(() => {
    if (art === "alle") alleDokumenteSuchen();
    else if (anfrage.trim() !== "") search(anfrage, { threshold: 1, limit: HOECHSTENS_TREFFER });
    // Nur beim Öffnen des Viewers.
  }, []);

  function reiterWaehlen(neu: Suchart) {
    suchstandSetzen({ art: neu, anfrage });
    setAktuell(null);
    if (neu === "wortlaut") search(anfrage, { threshold: 1, limit: HOECHSTENS_TREFFER });
    else alleDokumenteSuchen();
  }

  async function oeffnen(nr: number) {
    const tr = treffer[nr];
    if (!tr) return;
    setAktuell(nr);
    const rechtecke = await calculateHighlightRects(seiteHolen(tr.pageNumber), tr);
    scrollToHighlightRects(rechtecke, "pixels", "center");
  }

  /** Zum nächsten (`schritt` 1) oder vorherigen (-1) Treffer. Nach dem letzten kommt wieder der erste. */
  function weiter(schritt: 1 | -1) {
    const n = treffer.length;
    if (aktuell === null) void oeffnen(schritt === 1 ? 0 : n - 1);
    else void oeffnen((aktuell + schritt + n) % n);
  }

  return (
    <div className="suchleiste">
      <div className="suche-reiter" role="tablist" aria-label={t("dokument.suche.art")}>
        {SUCHARTEN.map((a) => (
          <button
            key={a}
            type="button"
            role="tab"
            aria-selected={art === a}
            onClick={() => {
              reiterWaehlen(a);
            }}
          >
            {t(`dokument.suche.${a}`)}
          </button>
        ))}
      </div>
      <div className="suchzeile">
        <input
          type="search"
          value={anfrage}
          placeholder={t("dokument.suche")}
          aria-label={t("dokument.suche")}
          onChange={(e) => {
            suchen(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && art === "alle") alleDokumenteSuchen();
          }}
        />
        {treffer.length > 0 && (
          <>
            {aktuell !== null && (
              <span className="klein leise">
                {String(aktuell + 1)} / {String(treffer.length)}
              </span>
            )}
            <button
              type="button"
              className="blaettern"
              title={t("dokument.suche.vorheriger")}
              aria-label={t("dokument.suche.vorheriger")}
              onClick={() => {
                weiter(-1);
              }}
            >
              <Icon name="chevron_left" groesse={16} />
            </button>
            <button
              type="button"
              className="blaettern"
              title={t("dokument.suche.naechster")}
              aria-label={t("dokument.suche.naechster")}
              onClick={() => {
                weiter(1);
              }}
            >
              <Icon name="chevron_right" groesse={16} />
            </button>
          </>
        )}
      </div>
      {art === "alle" && alle && alle.treffer === null && <span className="klein leise">{t("leiste.suche.fehler")}</span>}
      {art === "alle" && alle?.treffer?.length === 0 && <span className="klein leise">{t("dokument.suche.keine")}</span>}
      {art === "alle" && alle?.treffer && alle.treffer.length > 0 && (
        <ul className="treffer" aria-label={t("dokument.suche.treffer_liste")}>
          {alle.treffer.map((tr) => (
            <li key={`${tr.dokumentId}-${String(tr.seite)}-${String(tr.von)}`}>
              <button type="button" onClick={() => { props.trefferOeffnen(tr); }}>
                <span className="treffer-seite">{t("dokument.suche.seite", { n: String(tr.seite) })}</span>
                <span>
                  <strong>{tr.dateiname}</strong>
                  {tr.fundort === "inhalt" && (
                    <>
                      <br />
                      {tr.ausschnitt.vor}
                      <mark>{tr.ausschnitt.treffer}</mark>
                      {tr.ausschnitt.nach}
                    </>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {gesucht && treffer.length === 0 && <span className="klein leise">{t("dokument.suche.keine")}</span>}
      {treffer.length > 0 && (
        <ul className="treffer" aria-label={t("dokument.suche.treffer_liste")}>
          {treffer.map((tr, nr) => {
            const seite = textContent.find((s) => s.pageNumber === tr.pageNumber);
            const laenge = tr.matchLength ?? tr.searchText?.length ?? anfrage.length;
            const a = ausschnitt(seite?.text ?? "", tr.matchIndex, laenge, seite?.lineBreaks);
            return (
              <li key={`${String(tr.pageNumber)}-${String(tr.matchIndex)}`}>
                <button type="button" aria-current={nr === aktuell} onClick={() => void oeffnen(nr)}>
                  <span className="treffer-seite">{t("dokument.suche.seite", { n: String(originalseite(lage, tr.pageNumber)) })}</span>
                  <span>
                    {a.vor}
                    <mark>{a.treffer}</mark>
                    {a.nach}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const SUCHARTEN: readonly Suchart[] = ["wortlaut", "alle"];

/** Wohin die Textansicht beim Öffnen springt: an eine Seite oder an eine Zeitmarke. */
export type Sprungziel = { seite: number } | { zeitmarke: string };

/** Sprungziel aus der Adresse: `#fundstelle=3` für Seite 3, `#zeitmarke=00:12:30` für eine Zeitmarke. */
function sprungzielAusAdresse(): Sprungziel | null {
  const hash = decodeURIComponent(window.location.hash);
  const seite = /^#fundstelle=(\d+)$/.exec(hash);
  if (seite) return Number(seite[1]) >= 1 ? { seite: Number(seite[1]) } : null;
  const zeitmarke = /^#zeitmarke=(.+)$/.exec(hash);
  return zeitmarke?.[1] ? { zeitmarke: zeitmarke[1] } : null;
}

/** Ein Stück einer Seite: Text ab einer Zeitmarke bis zur nächsten. `zeitmarke` null vor der ersten. */
interface Stueck {
  zeitmarke: string | null;
  /** Das Stück beginnt mit seiner Zeitmarke. Sonst setzt es eine Zeitmarke von der Seite davor fort. */
  anspringbar: boolean;
  text: string;
}

/** Teilt den Text einer Seite an ihren Zeitmarken. */
function stuecke(s: Seite): Stueck[] {
  const liste: Stueck[] = [];
  const erste = s.zeitmarken[0]?.stelle ?? s.text.length;
  if (erste > 0 || s.zeitmarken.length === 0) {
    liste.push({ zeitmarke: s.zeitmarke, anspringbar: false, text: s.text.slice(0, erste) });
  }
  s.zeitmarken.forEach((z, i) => {
    const ende = s.zeitmarken[i + 1]?.stelle ?? s.text.length;
    liste.push({ zeitmarke: z.zeitmarke, anspringbar: true, text: s.text.slice(z.stelle, ende) });
  });
  return liste;
}

/**
 * Der Text einer Seite mit einem Umbruch an jeder Stelle, an der die Seitenzählung eine lange Zeile umbricht
 * (`zeilenTeilen`, Ticket 62). Der Browser bricht selbst nie um, darum stehen die Zeilen wie auf dem A4-Blatt. Der
 * Text bleibt Zeichen für Zeichen derselbe, die Umbrüche sind `<br>`.
 */
function blattzeilen(text: string): ReactNode[] {
  return text.split("\n").flatMap((zeile, i) => [
    ...(i > 0 ? ["\n"] : []),
    ...zeilenTeilen(zeile).flatMap((teil, j) => (j > 0 ? [<br key={`${String(i)}-${String(j)}`} />, teil] : [teil])),
  ]);
}

/**
 * Text und Transkripte als Text, wie die Quellenansicht im Mockup. Text zeigt einen Abschnitt pro Seite mit "Seite n",
 * so breit wie eine Seite auf A4 und gleich breit in jedem Fenster, mit den Zeilen der Seitenzählung. Grössere Schrift
 * macht die Seite grösser wie ein Zoom.
 * Ein Transkript zeigt einen Abschnitt pro Zeitmarke, jede ist ein Link auf sich selbst. Ein Beleg öffnet die Ansicht
 * an der Seite oder an der Zeitmarke, siehe `sprungzielAusAdresse`.
 */
function Textansicht(props: { dokument: Gezeigt; ziel?: Sprungziel }) {
  const t = useT();
  const [seiten, setSeiten] = useState<Seite[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [ziel] = useState(() => props.ziel ?? sprungzielAusAdresse());
  const rahmen = useRef<HTMLDivElement>(null);
  const transkript = props.dokument.art === "transkript";

  useEffect(() => {
    let aktuell = true;
    void dokumentInhaltLaden(props.dokument.id).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setSeiten(ergebnis.wert.seiten);
      else setFehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.dokument.id]);

  useEffect(() => {
    // Das Sprungziel gilt nur für dieses Öffnen, nicht für das nächste Dokument.
    if (ziel) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [ziel]);

  useEffect(() => {
    if (!seiten || !ziel) return;
    const auswahl = "seite" in ziel ? `[data-seite="${String(ziel.seite)}"]` : `[data-zeitmarke="${CSS.escape(ziel.zeitmarke)}"]`;
    rahmen.current?.querySelector(auswahl)?.scrollIntoView({ block: "start" });
  }, [seiten, ziel]);

  /** Springt zu einer Zeitmarke und schreibt sie in die Adresse, so lässt sich die Stelle weitergeben. */
  function springen(zeitmarke: string) {
    window.history.replaceState(null, "", `#zeitmarke=${zeitmarke}`);
    rahmen.current?.querySelector(`[data-zeitmarke="${CSS.escape(zeitmarke)}"]`)?.scrollIntoView({ block: "start" });
  }

  if (fehler) return <Fehlermeldung text={t("fehler.allgemein")} />;
  return (
    <div className="transkript" ref={rahmen}>
      {(seiten ?? []).map((s) =>
        transkript ? (
          stuecke(s).map((st, i) => (
            <article
              key={`${String(s.nr)}-${String(i)}`}
              data-seite={i === 0 ? s.nr : undefined}
              data-zeitmarke={st.anspringbar ? st.zeitmarke : undefined}
            >
              {st.anspringbar && st.zeitmarke ? (
                <a
                  className="zeitmarke"
                  href={`#zeitmarke=${st.zeitmarke}`}
                  onClick={(e) => {
                    e.preventDefault();
                    springen(st.zeitmarke ?? "");
                  }}
                >
                  {st.zeitmarke}
                </a>
              ) : (
                <span className="zeitmarke">{st.zeitmarke ?? t("dokument.transkript.seite", { n: String(s.nr) })}</span>
              )}
              <p>{st.text.trim()}</p>
            </article>
          ))
        ) : (
          <article key={s.nr} data-seite={s.nr} className="textseite">
            <span className="zeitmarke">{t("dokument.text.seite", { n: String(s.nr) })}</span>
            <p>{blattzeilen(s.text)}</p>
          </article>
        ),
      )}
    </div>
  );
}
