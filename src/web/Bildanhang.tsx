import { useEffect, useRef, type ClipboardEvent } from "react";
import { skizzeBildAdresse, skizzeSpeichern } from "./api";
import type { Handyfotoablage } from "./FotoVomHandy";
import { Icon } from "./Icon";
import { JPEG_QUALITAET, zeichnen } from "./bildVerkleinern";
import { seitenSzene } from "./seitenskizze";
import { useT } from "./sprache";

type Uebersetzer = ReturnType<typeof useT>;

// Ticket 264: ein Bild aus der Zwischenablage, mit Ctrl+V in den Hauptchat oder in die Nebenfrage eingefügt. Bis zum
// Senden liegt es nur im Browser. Beim Senden wird es eine Skizze der Session und geht ihren Weg. Ticket 278: Die
// Person fügt beliebig viele ein, turned setzt keine Obergrenze.

/** `dataURL` ist das Bild der Szene, zum Bearbeiten in der Zeichenfläche. `png` liest Turny. */
export interface Bildanhang {
  png: Blob;
  dataURL: string;
  breite: number;
  hoehe: number;
}

/**
 * Ticket 502, entschieden am 25.12.2026 vom Gründer: Eine Skizze aus dem Editor ist ein Anhang wie ein eingefügtes Bild.
 * Sie ist beim Anhängen schon gespeichert. `ergaenzt`: eine bearbeitete Skizze, ohne Text steht dann "Skizze ergänzt".
 */
export interface Skizzenanhang {
  skizzeId: string;
  ergaenzt: boolean;
}

export type Anhang = Bildanhang | Skizzenanhang;

function istSkizze(anhang: Anhang): anhang is Skizzenanhang {
  return "skizzeId" in anhang;
}

/**
 * Was über dem Eingabefeld steht (Ticket 278): die Anhänge in der Reihenfolge des Anhängens, ohne Obergrenze, und der
 * Grund, warum das letzte Einfügen nichts brachte.
 */
export interface Bildstand {
  bilder: Anhang[];
  grund: "ohne_modell" | "unlesbar" | null;
}

export const OHNE_BILDER: Bildstand = { bilder: [], grund: null };

/**
 * Passt den Stand an das Modell an: Wählt die Person in den Einstellungen ein anderes, gilt der Grund nicht mehr, oder
 * schon eingefügte Bilder gehen nicht mehr mit.
 */
export function bildstandNachModell(stand: Bildstand, ohneBilder: boolean): Bildstand {
  const eingefuegte = stand.bilder.filter((b) => !istSkizze(b));
  if (ohneBilder) return eingefuegte.length > 0 ? { bilder: stand.bilder.filter(istSkizze), grund: "ohne_modell" } : stand;
  return stand.grund === "ohne_modell" ? { ...stand, grund: null } : stand;
}

/** Der Stand ohne die Bilder `gesendet`. Was die Person seither eingefügt hat, bleibt liegen. */
export function ohneGesendete(stand: Bildstand, gesendet: Anhang[]): Bildstand {
  return { ...stand, bilder: stand.bilder.filter((b) => !gesendet.includes(b)) };
}

async function aufbereiten(datei: Blob): Promise<Bildanhang> {
  const canvas = await zeichnen(datei);
  const png = await new Promise<Blob | null>((fertig) => {
    canvas.toBlob(fertig, "image/png");
  });
  if (!png) throw new Error("Kein PNG");
  return { png, dataURL: canvas.toDataURL("image/jpeg", JPEG_QUALITAET), breite: canvas.width, hoehe: canvas.height };
}

/** Hängt Bilder an die schon eingefügten. Was sich nicht lesen lässt, meldet der Grund. */
export async function bilderAnhaengen(dateien: Blob[], aendern: (neu: (alt: Bildstand) => Bildstand) => void) {
  const ergebnisse = await Promise.allSettled(dateien.map(aufbereiten));
  const neue = ergebnisse.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  aendern((alt) => ({ bilder: [...alt.bilder, ...neue], grund: neue.length < ergebnisse.length ? "unlesbar" : null }));
}

/** Ticket 702: Hängt wartende Fotos vom Handy an, sobald das Eingabefeld `da` ist. */
export function useHandyfotos({ fotos, uebernommen }: Handyfotoablage, da: boolean, aendern: (neu: (alt: Bildstand) => Bildstand) => void) {
  const anhaengen = useRef(aendern);
  useEffect(() => {
    anhaengen.current = aendern;
  });
  useEffect(() => {
    if (!da || fotos.length === 0) return;
    void bilderAnhaengen(fotos, (neu) => { anhaengen.current(neu); });
    uebernommen();
  }, [fotos, da, uebernommen]);
}

/**
 * Nimmt die Bilder aus der Zwischenablage an und hängt sie an die schon eingefügten. Liegt auch Text darin, etwa aus
 * Word, fügt der Browser wie gewohnt den Text ein. `ohneBilder`: Das gewählte Modell liest keine Bilder, dann steht der
 * Grund da.
 */
export function bildEinfuegen(e: ClipboardEvent, ohneBilder: boolean, aendern: (neu: (alt: Bildstand) => Bildstand) => void) {
  const dateien = [...e.clipboardData.files].filter((d) => d.type.startsWith("image/"));
  if (dateien.length === 0 || e.clipboardData.getData("text/plain").trim() !== "") return;
  e.preventDefault();
  if (ohneBilder) {
    aendern((alt) => ({ ...alt, grund: "ohne_modell" }));
    return;
  }
  void bilderAnhaengen(dateien, aendern);
}

/**
 * Legt die eingefügten Bilder als Skizzen der Person ab, eines nach dem andern. Angehängte Skizzen liegen schon. Die
 * Antwort nennt die Kennungen, mit denen die Nachricht sie mitschickt. null: Eines liess sich nicht speichern.
 */
export async function bilderSpeichern(bilder: Anhang[], titel: string): Promise<string[] | null> {
  const ids: string[] = [];
  for (const bild of bilder) {
    if (istSkizze(bild)) {
      ids.push(bild.skizzeId);
      continue;
    }
    const gespeichert = await skizzeSpeichern({ titel, szene: seitenSzene(bild), bild: bild.png }).catch(() => null);
    if (!gespeichert?.ok) return null;
    ids.push(gespeichert.wert.id);
  }
  return ids;
}

/**
 * Der Text der Nachricht, wenn die Person nichts schreibt: "Skizze" oder "Skizze ergänzt" bei einer einzelnen Skizze,
 * sonst "Bild" (Ticket 264). Ohne Anhang leer.
 */
export function anhangText(bilder: Anhang[], t: Uebersetzer): string {
  const [erstes] = bilder;
  if (!erstes) return "";
  if (bilder.length === 1 && istSkizze(erstes)) return t(erstes.ergaenzt ? "skizze.text_ergaenzt" : "skizze.text");
  return t("bild.text");
}

/**
 * Ticket 264: Nur eingefügte Bilder mit eigenem Text können auch eine Frage oder ein Wunsch sein. Ist eine gezeichnete
 * Skizze dabei, gilt die Nachricht wie jede Skizze als Antwort.
 */
export function nurEingefuegtMitText(bilder: Anhang[], text: string, t: Uebersetzer): boolean {
  return bilder.length > 0 && !bilder.some(istSkizze) && text !== t("bild.text");
}

/** Was die Nachricht von den gespeicherten Bildern mitschickt: das erste als `skizzeId`, die übrigen dahinter. */
export function alsAnhang(ids: string[]): { skizzeId?: string; weitereSkizzen?: string[] } {
  const [skizzeId, ...weitereSkizzen] = ids;
  return { ...(skizzeId ? { skizzeId } : {}), ...(weitereSkizzen.length > 0 ? { weitereSkizzen } : {}) };
}

/** Die Vorschau über dem Eingabefeld: je Bild ein Kärtchen mit Kreuz wie ein Zitat, nebeneinander. Dazu der Grund. */
export function Bildkarte(props: { stand: Bildstand; entfernen: (stelle: number) => void; grundSchliessen: () => void }) {
  const t = useT();
  const { bilder, grund } = props.stand;
  if (bilder.length === 0 && grund === null) return null;
  return (
    <>
      {bilder.length > 0 && (
        <div className="bild-karten">
          {bilder.map((bild, stelle) => (
            <div key={stelle} className="zitat-karte" role="group" aria-label={t(istSkizze(bild) ? "skizze.karte" : "bild.karte")}>
              <span className="zitat-inhalt">
                <img
                  className="bild-vorschau"
                  src={istSkizze(bild) ? skizzeBildAdresse(bild.skizzeId) : bild.dataURL}
                  alt={t(istSkizze(bild) ? "skizze.karte" : "bild.karte")}
                />
              </span>
              <button
                type="button"
                className="symbol"
                title={t("bild.entfernen")}
                aria-label={t("bild.entfernen")}
                onClick={() => {
                  props.entfernen(stelle);
                }}
              >
                <Icon name="close" groesse={18} />
              </button>
            </div>
          ))}
        </div>
      )}
      {grund !== null && (
        <div className="zitat-karte" role="status" aria-label={t("bild.karte")}>
          <span className="zitat-inhalt klein">{t(`bild.${grund}`)}</span>
          <button type="button" className="symbol" title={t("bild.hinweis_schliessen")} aria-label={t("bild.hinweis_schliessen")} onClick={props.grundSchliessen}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
      )}
    </>
  );
}
