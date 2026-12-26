import { Excalidraw, MainMenu, exportToBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawInitialDataState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import type { SkizzeSzene, Sprache } from "../shared/schemas";

/**
 * Excalidraw lädt seine Schriften von hier statt von esm.sh. vite.config.ts legt sie unter /excalidraw/fonts/ ab.
 * Fehlt eine Datei dort, will Excalidraw esm.sh fragen. Das sperrt die Content Security Policy (Ticket 518).
 */
(window as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = "/excalidraw/";

/** Längste Kante des PNGs, das an Turny geht, wie LAENGSTE_KANTE auf dem Server. */
const LAENGSTE_KANTE = 1568;

/**
 * exportToBlob kommt aus @excalidraw/utils, dessen Typen das Paket nicht mitbringt. Die Signatur hier nennt nur, was
 * die Zeichenfläche braucht.
 */
const alsPng = exportToBlob as (optionen: {
  elements: readonly unknown[];
  files: unknown;
  appState: unknown;
  mimeType: "image/png";
  maxWidthOrHeight: number;
}) => Promise<Blob>;

/** Was "Als Bild senden" aus der Zeichenfläche holt. null: Die Fläche ist leer. */
export type Zeichnung = { szene: SkizzeSzene; bild: Blob } | null;

/**
 * Die Zeichenfläche einer Skizze (Ticket 24), Excalidraw ohne Menüpunkte, die Dateien öffnen, exportieren oder Inhalte
 * von fremden Servern holen. Das Modul lädt der Skizzeneditor erst beim Öffnen, Excalidraw ist gross.
 * `bereit` bekommt die Funktion, die Szene und PNG liefert.
 */
export default function Zeichenflaeche(props: {
  anfang: SkizzeSzene | null;
  sprache: Sprache;
  bereit: (holen: () => Promise<Zeichnung>) => void;
}) {
  function verbinden(api: ExcalidrawImperativeAPI) {
    props.bereit(async () => {
      const elemente = api.getSceneElements();
      if (elemente.length === 0) return null;
      const files = api.getFiles();
      const bild = await alsPng({
        elements: elemente,
        files,
        appState: { ...api.getAppState(), exportBackground: true, exportWithDarkMode: false },
        mimeType: "image/png",
        maxWidthOrHeight: LAENGSTE_KANTE,
      });
      return { szene: { elements: elemente.map((e) => ({ ...e })), files: { ...files } }, bild };
    });
  }

  return (
    <Excalidraw
      excalidrawAPI={verbinden}
      initialData={props.anfang as ExcalidrawInitialDataState | null}
      langCode={props.sprache === "de" ? "de-DE" : "en"}
      UIOptions={{
        canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, toggleTheme: false },
        tools: { image: true },
      }}
    >
      <MainMenu>
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
      </MainMenu>
    </Excalidraw>
  );
}
