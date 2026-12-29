// Ticket 662: schreibt Tonaufnahmen mit einem Modell auf diesem Rechner um, in einem eigenen Prozess. umschrift-lokal.ts
// startet ihn mit Node, das die Typen beim Laden entfernt. Das Modell belegt mehrere hundert MB, und stürzt die Laufzeit ab, etwa wegen einer
// alten Visual-C++-Laufzeit unter Windows, läuft der Server weiter.
import { TranscribeModel } from "transcribe-cpp";
import type { AnUmschrift, VonUmschrift } from "./umschrift-lokal";

const datei = process.argv[2] ?? "";
delete process.env.ELECTRON_RUN_AS_NODE;

function senden(nachricht: VonUmschrift): void {
  if (process.connected) process.send?.(nachricht);
}

// "auto": die Grafikkarte, wo die Laufzeit eine findet, sonst der Prozessor.
const modell = TranscribeModel.load(datei, { backend: "auto" });
modell.catch(() => undefined);

process.once("disconnect", () => { process.exit(0); });
process.on("message", ({ nr, ton, sprache }: AnUmschrift) => {
  void (async () => {
    try {
      const { text } = await (await modell).transcribe(ton, { language: sprache });
      senden({ nr, text: text.trim() });
    } catch (fehler) {
      senden({ nr, fehler: fehler instanceof Error ? fehler.message : String(fehler) });
    }
  })();
});
