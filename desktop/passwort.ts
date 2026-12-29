// Ticket 659: fragt im Terminal nach dem Passwort, ohne es anzuzeigen. Es kommt nie aus einem Argument, einer Variable oder
// einer Datei, sonst stünde es im Verlauf des Terminals.
import { StringDecoder } from "node:string_decoder";

export function passwortFragen(frage: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error("Dieses Skript fragt nach einem Passwort und läuft darum nur in einem Terminal, das du selbst geöffnet hast.");
  stdout.write(frage);
  return new Promise((fertig, abbruch) => {
    let passwort = "";
    const lesbar = new StringDecoder("utf8");
    const ende = () => {
      stdin.off("data", lesen);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const lesen = (stueck: Buffer) => {
      for (const zeichen of lesbar.write(stueck)) {
        if (zeichen === "\r" || zeichen === "\n") {
          ende();
          fertig(passwort);
          return;
        }
        if (zeichen === "\u0003") {
          ende();
          abbruch(new Error("Abgebrochen."));
          return;
        }
        if (zeichen === "\u007f" || zeichen === "\b") passwort = Array.from(passwort).slice(0, -1).join("");
        else if (zeichen >= " ") passwort += zeichen;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", lesen);
  });
}

/** Zeigt nur die Meldung, ohne den Weg durch den Code. */
export function befehl(ablauf: () => Promise<void>): void {
  ablauf().catch((fehler: unknown) => {
    console.error(fehler instanceof Error ? fehler.message : fehler);
    process.exitCode = 1;
  });
}
