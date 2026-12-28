import { spawn } from "node:child_process";

// Ticket 560: führt ein eigenes Programm aus, das mit nicht vertrauenswürdiger Eingabe rechnet, etwa mit Text vom Modell.

export interface Auftrag {
  /** Pfad der JavaScript-Datei. Sie liest ihre Eingabe von stdin und schreibt ihr Ergebnis nach stdout. */
  skript: string;
  eingabe: string;
  /** Ordner, die das Programm ausser seiner eigenen Datei lesen darf. */
  leseordner?: string[];
  zeitlimitMs: number;
  /** Grenze für den Speicher von JavaScript. Was WebAssembly und Puffer belegen, begrenzt das Skript selbst. */
  speicherMb: number;
  ausgabeMaxBytes: number;
}

/**
 * Startet das Programm als eigenen Prozess und gibt zurück, was es schreibt. Es bekommt keine Umgebungsvariablen, also
 * keine Schlüssel. Das Rechtemodell von Node (`--permission`) sperrt ihm fremde Dateien, Schreiben, weitere Prozesse und
 * Worker. Das Netz sperrt Node 22 nicht. Wirft, wenn das Programm scheitert oder eine Grenze erreicht.
 */
export function eingesperrtAusfuehren({ skript, eingabe, leseordner = [], zeitlimitMs, speicherMb, ausgabeMaxBytes }: Auftrag): Promise<string> {
  return new Promise((fertig, scheitern) => {
    const rechte = [skript, ...leseordner].map((pfad) => `--allow-fs-read=${pfad}`);
    const prozess = spawn(process.execPath, ["--permission", ...rechte, `--max-old-space-size=${speicherMb}`, skript], {
      // In der Desktop-App (Ticket 585) ist `process.execPath` Electron. Ohne diese Variable ginge ein Fenster auf.
      env: process.versions.electron === undefined ? {} : { ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    const beenden = () => prozess.kill("SIGKILL");
    // Endet der Server, soll kein rechnendes Programm zurückbleiben.
    process.once("exit", beenden);
    let grund = "Programm endete ohne Ergebnis";
    const abbrechen = (warum: string) => {
      grund = warum;
      beenden();
    };
    const uhr = setTimeout(() => {
      abbrechen("Zeitlimit erreicht");
    }, zeitlimitMs);
    const stuecke: Buffer[] = [];
    let laenge = 0;
    prozess.stdout.on("data", (stueck: Buffer) => {
      laenge += stueck.length;
      if (laenge > ausgabeMaxBytes) abbrechen("Ausgabe zu lang");
      else stuecke.push(stueck);
    });
    const ende = (ergebnis: () => void) => {
      clearTimeout(uhr);
      process.off("exit", beenden);
      ergebnis();
    };
    prozess.once("error", (fehler) => {
      ende(() => {
        scheitern(fehler);
      });
    });
    prozess.once("close", (code) => {
      ende(() => {
        if (code === 0 && laenge > 0 && laenge <= ausgabeMaxBytes) fertig(Buffer.concat(stuecke).toString("utf8"));
        else scheitern(new Error(grund));
      });
    });
    // Endet das Programm vor dem Lesen, meldet "close" den Grund.
    prozess.stdin.on("error", () => undefined);
    prozess.stdin.end(eingabe);
  });
}
