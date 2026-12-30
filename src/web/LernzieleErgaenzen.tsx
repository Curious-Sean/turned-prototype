import { useState } from "react";
import { einlesestand } from "../shared/einlesestand";
import { NACHSCHAUEN_MS, useThemaDokumente } from "./Dokumente";
import { lernzielVorschlagListeSchema, type Lernziel, type LernzielVorschlag } from "../shared/schemas";
import { useImHintergrund } from "./hintergrund";
import type { Ergebnis } from "./api";
import type { Schluessel } from "../shared/woerterbuch";
import { Wartehinweis } from "./Atemuebung";
import { lernzieleSpeichern, lernzielVorschlagHolen } from "./api";
import {
  DokumentAuswahl,
  EigenesZielFeld,
  gewaehlteDokumente,
  eigenesZiel,
  ZielListe,
  zumSpeichern,
  type ZielEntwurf,
} from "./LernzielWahl";
import { Icon } from "./Icon";
import { Fehlermeldung } from "./Meldefenster";
import { useT } from "./sprache";
import { DialogHintergrund } from "./DialogHintergrund";

/** Ticket 704: Wird ein Dokument noch eingelesen, wartet der Vorschlag darauf, bis die Person abbricht. */
export async function vorschlagNachEinlesen(themaId: string, dokumentIds: string[], signal: AbortSignal): Promise<Ergebnis<LernzielVorschlag[]>> {
  for (;;) {
    const e = await lernzielVorschlagHolen(themaId, dokumentIds.length > 0 ? { dokumentIds } : {}, signal);
    if (e.ok || e.code !== "material_wird_eingelesen" || signal.aborted) return e;
    await new Promise((weiter) => setTimeout(weiter, NACHSCHAUEN_MS));
  }
}

type Vorschlag =
  | { art: "ruht" }
  | { art: "laedt" }
  | { art: "keine" }
  | { art: "fehler"; text: Schluessel };

/**
 * Ticket 274: Fenster hinter dem "+" im Kopf von "Lernziele" der Themenseite. Die Person trägt eigene Lernziele ein
 * wie in "Neues Thema" und lässt Turny auf Klick weitere vorschlagen, weil jeder Vorschlag einen Modellaufruf kostet.
 * Der Server lässt dabei weg, was ein vorhandenes Lernziel wiederholt. Erst "Speichern" legt die angekreuzten an,
 * dazu einen Text, der noch im Feld steht. Abbrechen lässt nichts im Thema zurück. Ausnahme vom Mockup, entschieden
 * am 20.12.2026 vom Gründer.
 */
export function LernzieleErgaenzen(props: {
  themaId: string;
  schliessen: () => void;
  gespeichert: (alle: Lernziel[]) => void;
}) {
  const t = useT();
  const [ziele, setZiele] = useState<ZielEntwurf[]>([]);
  const [eigenes, setEigenes] = useState("");
  const [vorschlag, setVorschlag] = useState<Vorschlag>({ art: "ruht" });
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState(false);
  const neue = zumSpeichern(ziele, eigenes);
  const dokumente = useThemaDokumente(props.themaId).liste ?? [];
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string>>(new Set());
  const gewaehlt = gewaehlteDokumente(dokumente, abgewaehlt);
  const wartet = gewaehlt.some((d) => einlesestand(d.status) === "wartet");

  // Ticket 650: Ein Vorschlag, der nach dem Schliessen ankommt, steht beim nächsten Öffnen da.
  const hintergrund = useImHintergrund(`/themen/${props.themaId}/lernziele/vorschlag`, lernzielVorschlagListeSchema, (e) => {
    vorschlagAngekommen(e);
  });
  const laedt = vorschlag.art === "laedt" || hintergrund.laeuft;

  function eigenesAnfuegen() {
    if (eigenes.trim() === "") return;
    setZiele((alt) => [...alt, eigenesZiel(eigenes)]);
    setEigenes("");
  }

  /** Ein neuer Vorschlag ersetzt den alten, eigene Lernziele bleiben darunter stehen. */
  async function vorschlagen() {
    setVorschlag({ art: "laedt" });
    const ergebnis = await hintergrund.starten((signal) => vorschlagNachEinlesen(props.themaId, gewaehlt.map((d) => d.id), signal), {
      fertig: "hintergrund.lernziele_da",
      fehler: "lernziele.weitere_fehler",
      aufheben: true,
    });
    if (ergebnis) vorschlagAngekommen(ergebnis);
  }

  function vorschlagAngekommen(ergebnis: Ergebnis<LernzielVorschlag[]>) {
    if (ergebnis.ok) {
      const neu = ergebnis.wert.map((v) => ({ ...v, an: true, eigen: false }));
      setZiele((alt) => [...neu, ...alt.filter((z) => z.eigen)]);
      setVorschlag({ art: neu.length === 0 ? "keine" : "ruht" });
      return;
    }
    const text: Schluessel =
      ergebnis.code === "kostenlimit_erreicht"
        ? "lernziele.kostenlimit"
        : ergebnis.code === "kein_schluessel"
          ? "lernziele.kein_schluessel"
          : ergebnis.code === "datei_unlesbar"
            ? "lernziele.auswahl_ohne_text"
            : "lernziele.weitere_fehler";
    setVorschlag({ art: "fehler", text });
  }

  async function speichern() {
    setSpeichert(true);
    setFehler(false);
    const ergebnis = await lernzieleSpeichern(props.themaId, {
      lernziele: neue,
    });
    if (ergebnis.ok) {
      props.gespeichert(ergebnis.wert);
      return;
    }
    setSpeichert(false);
    setFehler(true);
  }

  return (
    <DialogHintergrund>
      <div
        className="dialog schmal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lernziele-ergaenzen-titel"
      >
        <div className="dialog-kopf">
          <h3 id="lernziele-ergaenzen-titel">{t("lernziele.ergaenzen")}</h3>
          <button
            type="button"
            className="symbol"
            onClick={props.schliessen}
            aria-label={t("karten.schliessen")}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <span className="erklaerung">{t("lernziele.ergaenzen_hilfe")}</span>
        <ZielListe ziele={ziele} setZiele={setZiele} />
        <EigenesZielFeld
          wert={eigenes}
          setWert={setEigenes}
          anfuegen={eigenesAnfuegen}
        />
        {!laedt && (
          <DokumentAuswahl themaId={props.themaId} dokumente={dokumente} abgewaehlt={abgewaehlt} setAbgewaehlt={setAbgewaehlt} />
        )}
        <div>
          <button
            type="button"
            className="neben klein-knopf"
            disabled={laedt || (gewaehlt.length === 0 && abgewaehlt.size > 0)}
            onClick={() => void vorschlagen()}
          >
            {t("lernziele.weitere_vorschlagen")}
          </button>
        </div>
        {laedt && (
          <Wartehinweis
            satz={t(wartet ? "lernziele.wartet_auf_einlesen" : "lernziele.weitere_laedt")}
            abbrechen={() => {
              hintergrund.abbrechen();
              setVorschlag({ art: "ruht" });
            }}
          />
        )}
        {vorschlag.art === "keine" && (
          <span className="erklaerung" role="status">
            {t("lernziele.weitere_keine")}
          </span>
        )}
        {vorschlag.art === "fehler" && (
          <Fehlermeldung
            text={t(vorschlag.text)}
            meldbar={vorschlag.text === "lernziele.weitere_fehler"}
          />
        )}
        {fehler && <Fehlermeldung text={t("fehler.allgemein")} />}
        <div className="dialog-fuss rechts">
          <button type="button" className="neben" onClick={props.schliessen}>
            {t(laedt ? "karten.schliessen" : "karten.abbrechen")}
          </button>
          <button
            type="button"
            className="haupt"
            disabled={neue.length === 0 || speichert}
            onClick={() => void speichern()}
          >
            {t("karten.speichern")}
          </button>
        </div>
      </div>
    </DialogHintergrund>
  );
}
