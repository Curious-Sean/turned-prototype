// Ticket 611: Die Aufgabenplanung von Windows startet Turned zur gewählten Zeit kurz, dazwischen läuft nichts. Belege von
// Microsoft im Ticket. Die Aufgabe gehört dem Konto der Person und braucht keine Administratorrechte. Beim Deinstallieren
// entfernt sie desktop/windows/deinstallieren.nsh, dort steht derselbe Name.
import { execFile } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { alsTag } from "../dienst/lernstand-datei";
import { alsXmlText, ERINNERN, type Aufgabe } from "./erinnerung";

/** Mit dem Konto im Namen: Die Namen gelten für den ganzen Computer, und jedes Konto hat sein eigenes Turned. */
const aufgabenname = () => `Turned (${process.env.USERNAME ?? ""})`;

/**
 * Die Aufgabe als XML: jeden Tag um `uhrzeit`, nach Verpassen beim nächsten Einschalten, auch im Akkubetrieb. Sie beginnt
 * beim nächsten `uhrzeit` nach `jetzt`, sonst könnte Windows die heutige schon als verpasst nachholen. Ein Klick auf die
 * Mitteilung öffnet Turned in diesem Prozess. Darum läuft er ohne Zeitlimit, mit normaler Priorität statt der niedrigen
 * Vorgabe 7 und neben dem Start vom nächsten Tag.
 */
export function aufgabeAlsXml(programm: string, uhrzeit: string, jetzt: Date): string {
  const [stunde, minute] = uhrzeit.split(":").map(Number);
  const vorbei = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate(), stunde, minute) <= jetzt;
  const beginn = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + (vorbei ? 1 : 0));
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Turned study reminder</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>${alsTag(beginn)}T${uhrzeit}:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay>
        <DaysInterval>1</DaysInterval>
      </ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>4</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${alsXmlText(programm)}</Command>
      <Arguments>${ERINNERN}</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

/** `daten`: Ordner für die XML-Datei, die nur während des Anlegens besteht. `programm`: Pfad von Turned.exe. */
export function windowsAufgabe(daten: string, programm: string): Aufgabe {
  // Voller Pfad und Argumente als Liste: Keine Shell liest sie, und kein fremdes schtasks.exe im PATH springt ein.
  const schtasks = async (...argumente: string[]) => {
    await promisify(execFile)(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "schtasks.exe"), argumente, { windowsHide: true, timeout: 30_000 });
  };
  return {
    setzen: async (uhrzeit) => {
      const datei = join(daten, "erinnerung-aufgabe.xml");
      writeFileSync(datei, `\uFEFF${aufgabeAlsXml(programm, uhrzeit, new Date())}`, "utf16le");
      try {
        await schtasks("/Create", "/TN", aufgabenname(), "/XML", datei, "/F");
      } finally {
        rmSync(datei, { force: true });
      }
    },
    entfernen: () => schtasks("/Delete", "/TN", aufgabenname(), "/F"),
    vorhanden: () =>
      schtasks("/Query", "/TN", aufgabenname()).then(
        () => true,
        () => false,
      ),
  };
}
