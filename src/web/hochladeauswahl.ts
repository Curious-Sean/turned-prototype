import { dateitext, folien } from "../shared/dateitext";
import { pdfSeitenzahl } from "../shared/pdf-schneiden";
import { seitenAufteilen } from "../shared/seitenumbruch";

// Ticket 395: Was die Person im Dialog zum Hochladen gewählt hat, eine Datei oder einen ganzen Ordner, per Auswahl oder
// per Ziehen. Aus einem Ordner nimmt der Upload nur Dateien, die turned liest, und überspringt versteckte Dateien.

/** Eine Datei zum Hochladen mit den Ordnern über ihr, vom gewählten Ordner an. Leer bei einer einzeln gewählten Datei. */
export interface Hochladedatei {
  datei: File;
  ordner: string[];
}

/** `ordner`: Die Person hat einen Ordner gewählt oder gezogen. `uebersprungen`: Namen der Dateien, die nicht mitgehen. */
export interface Auswahl {
  dateien: Hochladedatei[];
  uebersprungen: string[];
  ordner: boolean;
}

const LESBAR = /\.(pdf|txt|md|vtt|srt|docx|pptx|html?)$/i;

/** Eine einzeln gewählte Datei. Sie geht ungeprüft mit, ein falsches Format meldet der Server wie bisher. */
export function einzelneDatei(datei: File): Auswahl {
  return { dateien: [{ datei, ordner: [] }], uebersprungen: [], ordner: false };
}

/**
 * Dateien aus einem Ordner mit ihrem Pfad ab dem gewählten Ordner, etwa "Skripte/Teil 2/notizen.txt". Versteckt ist eine
 * Datei, wenn ihr Name oder einer ihrer Ordner mit einem Punkt beginnt.
 */
export function ausOrdner(liste: readonly { datei: File; pfad: string }[]): Auswahl {
  const dateien: Hochladedatei[] = [];
  const uebersprungen: string[] = [];
  for (const { datei, pfad } of liste) {
    const teile = pfad.split("/").filter((t) => t !== "");
    if (teile.some((t) => t.startsWith(".")) || !LESBAR.test(datei.name)) uebersprungen.push(datei.name);
    else dateien.push({ datei, ordner: teile.slice(0, -1) });
  }
  dateien.sort((a, b) => vergleichen([...a.ordner, a.datei.name].join("/"), [...b.ordner, b.datei.name].join("/")));
  uebersprungen.sort(vergleichen);
  return { dateien, uebersprungen, ordner: true };
}

function vergleichen(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Die Dateien aus `<input webkitdirectory>`. Jede trägt ihren Pfad in `webkitRelativePath`. */
export function ausOrdnerwahl(dateien: FileList): Auswahl {
  return ausOrdner([...dateien].map((datei) => ({ datei, pfad: datei.webkitRelativePath || datei.name })));
}

/**
 * Was die Person in das Feld gezogen hat. Eine einzelne Datei gilt wie gewählt, sonst liest es Ordner samt Unterordnern.
 * Null, wenn nichts Lesbares dabei war.
 */
export async function ausGezogenem(daten: DataTransfer): Promise<Auswahl | null> {
  const eintraege = [...daten.items].map((i) => i.webkitGetAsEntry()).filter((e): e is FileSystemEntry => e !== null);
  const einzeln = daten.files[0];
  if (eintraege.length === 1 && eintraege[0]?.isFile && einzeln) return einzelneDatei(einzeln);
  if (eintraege.length === 0) return einzeln ? einzelneDatei(einzeln) : null;
  const liste: { datei: File; pfad: string }[] = [];
  for (const eintrag of eintraege) await sammeln(eintrag, "", liste);
  return ausOrdner(liste);
}

async function sammeln(eintrag: FileSystemEntry, ueber: string, liste: { datei: File; pfad: string }[]): Promise<void> {
  const pfad = ueber === "" ? eintrag.name : `${ueber}/${eintrag.name}`;
  if (eintrag.isFile) {
    const datei = await new Promise<File>((gut, schlecht) => {
      (eintrag as FileSystemFileEntry).file(gut, schlecht);
    });
    liste.push({ datei, pfad });
    return;
  }
  const leser = (eintrag as FileSystemDirectoryEntry).createReader();
  // `readEntries` liefert die Einträge in Stücken, bis ein leeres kommt.
  for (;;) {
    const stueck = await new Promise<FileSystemEntry[]>((gut, schlecht) => {
      leser.readEntries(gut, schlecht);
    });
    if (stueck.length === 0) return;
    for (const e of stueck) await sammeln(e, pfad, liste);
  }
}

/** Eine Überschrift in Markdown, wie der Server sie beim Teilen in Seiten erkennt. */
const MD_UEBERSCHRIFT = /^#{1,6}\s/;

/**
 * Seiten einer Datei, wie der Server sie zählt: PDF nach PDF.js, PowerPoint nach Folien, Text wie A4 in Word, bei Word und HTML nur der Text. Bei .vtt und .srt zählen Kopf,
 * Nummern und Zeitmarken nicht mit. Eine Datei, die sich nicht lesen lässt, zählt 0, der Upload meldet sie danach.
 */
export async function seitenzahl(datei: File): Promise<number> {
  const name = datei.name.toLowerCase();
  if (name.endsWith(".pdf")) return (await pdfSeitenzahl(new Uint8Array(await datei.arrayBuffer()))) ?? 0;
  if (name.endsWith(".pptx")) return (await folien(new Uint8Array(await datei.arrayBuffer()))).length;
  let text = (await dateitext(name, new Uint8Array(await datei.arrayBuffer()))).replace(/\r\n?/g, "\n");
  if (name.endsWith(".vtt") || name.endsWith(".srt")) {
    text = text
      .split("\n")
      .filter((z) => !/-->/.test(z) && !/^\s*\d+\s*$/.test(z) && !/^WEBVTT/.test(z))
      .join("\n");
  }
  const md = name.endsWith(".md");
  return seitenAufteilen(text, (_stelle, zeile) => md && MD_UEBERSCHRIFT.test(zeile)).length;
}
