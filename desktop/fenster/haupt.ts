// Ticket 585 und 613: Turned als Programm für Windows und den Mac. Dieser Prozess zeigt nur Fenster. Server und Datenbank laufen im Dienst
// (desktop/dienst/dienst.ts), den er mit dem Node aus Electron startet und beim Schliessen beendet.
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, Notification, powerMonitor, screen, session, shell, systemPreferences, type IpcMainInvokeEvent, type MenuItemConstructorOptions, type WebContents } from "electron";
import { fork, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { UHRZEIT, type Erinnerung } from "../../src/shared/erinnerung";
import { alsTag } from "../dienst/lernstand-datei";
import type { AnDienst, VomDienst } from "../dienst/nachrichten";
import { aktualisierer, QUELLE } from "./aktualisierung";
import { macAufgabe } from "./aufgabe-mac";
import { windowsAufgabe } from "./aufgabe-windows";
import { ERINNERN, ERINNERUNGSTEXTE, istFaellig, lernstandLesen, merkzettelLesen, merkzettelSchreiben, sollErinnern, textWaehlen } from "./erinnerung";
import { textKopieren } from "./kopieren";
import { texteFuer } from "./texte";

/** Etwas länger als die Geduld des Dienstes und das Stoppen der Datenbank. */
const ENDE_MS = 80_000;
const MAC = process.platform === "darwin";

/**
 * Unter Windows `%LOCALAPPDATA%\Turned`: im Profil der Person, aber nicht in dem Teil, den Firmen und Hochschulen beim
 * Anmelden über das Netz abgleichen. Auf dem Mac `~/Library/Application Support/Turned`. TURNED_DATEN nennt für Versuche
 * einen anderen Ordner.
 */
const DATEN = process.env.TURNED_DATEN ?? join(process.env.LOCALAPPDATA ?? app.getPath("appData"), "Turned");
/** Server, Oberfläche und Postgres, im Installationsordner. */
const TURNED = join(process.resourcesPath, "turned");
/** "Einstellungen öffnen" im Hinweis "Ablenkungen" (src/web/Ablenkungen.tsx): die Mitteilungen von Windows, auf dem Mac "Fokus". */
const MITTEILUNGEN = MAC ? "x-apple.systempreferences:com.apple.Focus-Settings.extension" : "ms-settings:notifications";
const PROTOKOLL = join(DATEN, "protokoll", "turned.log");
const umgebung = { ...process.env, ELECTRON_RUN_AS_NODE: "1", TURNED_DATEN: DATEN, TURNED_PROGRAMME: join(TURNED, "postgres", "bin") };
const DIENST = join(TURNED, "desktop", "dienst", "dienst.js");

mkdirSync(join(DATEN, "protokoll"), { recursive: true });
app.setPath("userData", join(DATEN, "fenster"));
if (process.platform === "win32") {
  // Windows ordnet Mitteilungen über die Kennung der Verknüpfung zu (appId in bauen.ts). Über die CLSID startet ein Klick
  // auf eine alte Mitteilung Turned. Sie bleibt fest, damit das Deinstallieren sie findet (windows/deinstallieren.nsh).
  app.setAppUserModelId("ch.turned.app");
  app.setToastActivatorCLSID("{6B0C1B0E-4C0B-4B7E-9D1F-2F6E61D0A611}");
}

/** Ticket 633. Null: Dieses Turned kam nicht vom Installationshelfer, also kann er es auch nicht ersetzen. */
const aktualisierung =
  MAC || (process.platform === "win32" && existsSync(join(dirname(process.execPath), "Uninstall Turned.exe")))
    ? aktualisierer({
        daten: DATEN,
        version: app.getVersion(),
        system: MAC ? "mac" : "windows",
        prozessor: process.arch,
        quelle: QUELLE,
        // Über das Netz von Chromium, damit der Proxy des Computers gilt. Ohne Cookies.
        holen: (url) => net.fetch(url, { credentials: "omit", cache: "no-store" }),
        melden: (neu) => turnedFenster?.webContents.send("aktualisierung", neu),
      })
    : null;
const TAG_MS = 24 * 60 * 60 * 1000;

/** Startet Turned täglich zum Erinnern (Ticket 611). Null: Für dieses System gibt es die Erinnerung nicht. */
const aufgabe = process.platform === "win32" ? windowsAufgabe(DATEN, process.execPath) : MAC ? macAufgabe(app.getPath("home"), process.execPath) : null;
const ZUM_ERINNERN = process.argv.includes(ERINNERN);
// Auf dem Mac ohne Symbol im Dock, bis die Person Turned öffnet.
if (MAC && ZUM_ERINNERN) app.once("will-finish-launching", () => { app.setActivationPolicy("accessory"); });
/** So lange wartet ein Start zum Erinnern höchstens auf einen Klick. Danach öffnet das System Turned bei einem Klick neu. */
const MITTEILUNG_MS = 60_000;

let texte = texteFuer("en");
let dienst: ChildProcess | null = null;
let adresse: string | null = null;
let turnedFenster: BrowserWindow | null = null;
let startfenster: BrowserWindow | null = null;
let formular: "konto" | "passwort" = "konto";
let endet = false;
let danachNeu = false;
/** Die geprüfte Installationsdatei, die nach dem Beenden startet (Ticket 633). */
let installation: string | null = null;
let gestartet = false;
/** Der Mac meldet die Person ab oder fährt herunter. */
let macEndet = false;
/** Wartet auf die Antwort des Dienstes auf das Formular. */
let antwort: ((nachricht: VomDienst) => void) | null = null;

const anDienst = (nachricht: AnDienst) => dienst?.connected && dienst.send(nachricht);
const eigene = (url: string) => adresse !== null && URL.parse(url)?.origin === adresse;

/**
 * Öffnet eine fremde Adresse im normalen Browser und die eine Seite der Systemeinstellungen. Andere Adressen,
 * etwa `file:` oder der Rest von `ms-settings:`, bleiben zu, sie könnten Programme starten.
 */
function draussenOeffnen(url: string): void {
  if (url === MITTEILUNGEN || ["http:", "https:", "mailto:"].includes(URL.parse(url)?.protocol ?? "")) void shell.openExternal(url);
}

app.on("web-contents-created", (_ereignis, inhalt) => {
  inhalt.setWindowOpenHandler(({ url }) => {
    draussenOeffnen(url);
    return { action: "deny" };
  });
  const pruefen = (ereignis: { preventDefault: () => void; url: string }) => {
    if (eigene(ereignis.url)) return;
    ereignis.preventDefault();
    draussenOeffnen(ereignis.url);
  };
  inhalt.on("will-navigate", pruefen);
  inhalt.on("will-redirect", pruefen);
  inhalt.on("will-attach-webview", (ereignis) => { ereignis.preventDefault(); });
  inhalt.on("context-menu", (_e, { isEditable, selectionText, editFlags }) => {
    const eintraege: MenuItemConstructorOptions[] = [];
    if (isEditable) eintraege.push({ role: "cut", label: texte.menue.ausschneiden, enabled: editFlags.canCut });
    if (isEditable || selectionText !== "") eintraege.push({ role: "copy", label: texte.menue.kopieren, enabled: editFlags.canCopy });
    if (isEditable) eintraege.push({ role: "paste", label: texte.menue.einfuegen, enabled: editFlags.canPaste });
    if (eintraege.length > 0) Menu.buildFromTemplate(eintraege).popup();
  });
});

/** Mit `sichtbar: false` bleibt das Fenster verborgen, bis der Aufrufer es zeigt. */
function startfensterZeigen(sichtbar = true): Promise<void> {
  const fenster = new BrowserWindow({
    show: sichtbar,
    width: 480,
    height: 460,
    resizable: false,
    maximizable: false,
    title: "Turned",
    autoHideMenuBar: true,
    // Auf dem Mac hinge ein modales Fenster ohne Knopf zum Schliessen am anderen.
    ...(turnedFenster ? { parent: turnedFenster, modal: !MAC } : {}),
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  // Auf dem Mac gehört das Menü zum Programm, nicht zum Fenster.
  if (!MAC) fenster.removeMenu();
  startfenster = fenster;
  fenster.on("closed", () => {
    if (startfenster === fenster) startfenster = null;
  });
  return fenster.loadFile(join(import.meta.dirname, "start.html"));
}

function formularZeigen(art: "konto" | "passwort"): void {
  formular = art;
  startfenster?.webContents.send("formular", { art, texte: texte.seite });
}

async function turnedZeigen(): Promise<void> {
  if (adresse === null) return;
  if (turnedFenster) {
    startfenster?.close();
    await turnedFenster.loadURL(adresse);
    return;
  }
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const fenster = new BrowserWindow({
    width: Math.min(1400, width),
    height: Math.min(900, height),
    show: false,
    title: "Turned",
    // Das Preload gibt der Seite nur die Erinnerung und das Aktualisieren, sonst hat sie keinen Weg zu Node oder Electron.
    // Die Rechtschreibprüfung lüde Wörterbücher bei Google.
    webPreferences: { ...(aufgabe ? { preload: join(import.meta.dirname, "preload-turned.cjs") } : {}), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  turnedFenster = fenster;
  fenster.on("closed", () => (turnedFenster = null));
  // Windows meldet sich ab oder fährt herunter: Der Dienst stoppt die Datenbank, soweit die Zeit reicht.
  fenster.on("session-end", () => anDienst({ art: "beenden" }));
  // Ticket 621: Nach dem Aktualisieren käme sonst die Oberfläche der alten Version. Die Anmeldung bleibt.
  await session.defaultSession.clearCache();
  await fenster.loadURL(adresse);
  fenster.show();
  startfenster?.close();
}

function menueSetzen(): void {
  const m = texte.menue;
  const trenner = { type: "separator" } as const;
  // Auf dem Mac steht das Beenden im Menü mit dem Namen des Programms, und die Fenster haben ein eigenes Menü.
  const programm: MenuItemConstructorOptions = {
    label: "Turned",
    submenu: [
      { role: "about", label: m.ueber },
      trenner,
      { role: "hide", label: m.ausblenden },
      { role: "hideOthers", label: m.andereAusblenden },
      { role: "unhide", label: m.alleEinblenden },
      trenner,
      { role: "quit", label: m.turnedBeenden },
    ],
  };
  const fenster: MenuItemConstructorOptions = {
    role: "window",
    label: m.fenster,
    submenu: [{ role: "minimize", label: m.minimieren }, { role: "zoom", label: m.zoomen }, trenner, { role: "front", label: m.alleNachVorn }],
  };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(MAC ? [programm] : []),
      {
        label: m.datei,
        submenu: [{ label: m.daten, click: () => void shell.openPath(DATEN) }, trenner, MAC ? { role: "close", label: m.schliessen } : { role: "quit", label: m.beenden }],
      },
      {
        label: m.bearbeiten,
        submenu: [
          { role: "undo", label: m.rueckgaengig },
          { role: "redo", label: m.wiederholen },
          { type: "separator" },
          { role: "cut", label: m.ausschneiden },
          { role: "copy", label: m.kopieren },
          { role: "paste", label: m.einfuegen },
          { role: "selectAll", label: m.alles },
        ],
      },
      {
        label: m.ansicht,
        submenu: [
          // Auf dem Mac gilt das Menü auch im Startfenster. Neu geladen verlöre es sein Formular.
          MAC
            ? { label: m.neuLaden, accelerator: "Command+R", click: () => turnedFenster?.webContents.reload() }
            : { role: "reload", label: m.neuLaden },
          { type: "separator" },
          { role: "zoomIn", label: m.groesser, accelerator: "CommandOrControl+Plus" },
          { role: "zoomOut", label: m.kleiner },
          { role: "resetZoom", label: m.normal },
          { type: "separator" },
          { role: "togglefullscreen", label: m.vollbild },
        ],
      },
      ...(MAC ? [fenster] : []),
      {
        role: "help",
        label: m.hilfe,
        submenu: [
          { label: m.passwort, click: () => { if (!startfenster) void startfensterZeigen(false).then(() => { formularZeigen("passwort"); startfenster?.show(); }); } },
          { label: m.lizenzen, click: () => void shell.openPath(join(process.resourcesPath, "lizenzen")) },
          { label: m.version.replace("{version}", app.getVersion()), enabled: false },
        ],
      },
    ]),
  );
}

/** Das Mikrofon, die Zwischenablage zum Schreiben und Vollbild, nur für Turned selbst. Electron erlaubte sonst alles. */
function rechteSetzen(): void {
  const erlaubt = (recht: string, medien: readonly (string | undefined)[]) =>
    recht === "fullscreen" || recht === "clipboard-sanitized-write" || (recht === "media" && medien.every((art) => art === "audio"));
  session.defaultSession.setPermissionRequestHandler((_inhalt, recht, entscheiden, angaben) => {
    const ja = eigene(angaben.requestingUrl) && erlaubt(recht, "mediaTypes" in angaben ? (angaben.mediaTypes ?? ["video"]) : []);
    // Auf dem Mac erlaubt auch das System das Mikrofon. Die erste Aufnahme löst seine Frage an die Person aus.
    if (ja && MAC && recht === "media") void systemPreferences.askForMediaAccess("microphone").then(entscheiden, () => { entscheiden(false); });
    else entscheiden(ja);
  });
  session.defaultSession.setPermissionCheckHandler((_inhalt, recht, herkunft, angaben) => eigene(herkunft) && erlaubt(recht, [angaben.mediaType ?? "audio"]));
}

async function fehlerZeigen(titel: string, meldung: string): Promise<void> {
  if (endet) return;
  const { response } = await dialog.showMessageBox({ type: "error", title: "Turned", message: titel, detail: meldung, buttons: [texte.nochmals, texte.protokoll, texte.menue.beenden], cancelId: 2 });
  if (response === 1) shell.showItemInFolder(PROTOKOLL);
  danachNeu = response === 0;
  app.quit();
}

function dienstStarten(): void {
  if (existsSync(PROTOKOLL)) renameSync(PROTOKOLL, `${PROTOKOLL}.alt`);
  const protokoll = createWriteStream(PROTOKOLL);
  const prozess = fork(DIENST, [], { cwd: TURNED, env: umgebung, execArgv: [], stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true });
  dienst = prozess;
  prozess.stdout?.pipe(protokoll, { end: false });
  prozess.stderr?.pipe(protokoll, { end: false });
  let gemeldet = false;
  prozess.on("message", (nachricht: VomDienst) => {
    if (nachricht.art === "schritt") startfenster?.webContents.send("stand", texte.schritt[nachricht.schritt]);
    else if (nachricht.art === "bereit") {
      adresse = nachricht.adresse;
      if (nachricht.kontoFehlt) formularZeigen("konto");
      else void turnedZeigen();
    } else if (nachricht.art === "fehler") {
      gemeldet = true;
      void fehlerZeigen(texte.fehlerTitel, `${texte.startfehler[nachricht.grund]}\n${nachricht.einzelheit}`.trim());
    } else if (nachricht.art === "lernstand") erinnern(nachricht.sessionOffen);
    else antwort?.(nachricht);
  });
  prozess.once("exit", (code) => {
    dienst = null;
    protokoll.end();
    if (endet || gemeldet) return;
    console.error(`Dienst endete mit ${String(code)}`);
    void fehlerZeigen(adresse === null ? texte.fehlerTitel : texte.abgestuerzt, "");
  });
}

/** Beendet Server und Datenbank und wartet darauf. */
async function dienstBeenden(): Promise<void> {
  const prozess = dienst;
  if (prozess) {
    const ende = new Promise<void>((fertig) => prozess.once("exit", () => { fertig(); }));
    // Was die Seite beim Schliessen noch speichert, soll den Server erreichen.
    await new Promise((weiter) => setTimeout(weiter, 300));
    anDienst({ art: "beenden" });
    const uhr = setTimeout(() => prozess.kill("SIGKILL"), ENDE_MS);
    await ende;
    clearTimeout(uhr);
  }
  // Endete der Dienst mit Gewalt, läuft die Datenbank noch.
  if (existsSync(join(DATEN, "datenbank", "postmaster.pid"))) {
    spawnSync(process.execPath, [DIENST, "--aufraeumen"], { cwd: TURNED, env: umgebung, windowsHide: true, stdio: "ignore" });
  }
}

/** Postgres und das Lesen von PDFs brauchen die Laufzeit von Visual C++. Viele Programme bringen sie mit, Windows nicht. */
function laufzeitFehlt(): boolean {
  if (process.platform !== "win32") return false;
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  return ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"].some((datei) => !existsSync(join(system, datei)));
}

function nurStartfenster<T>(tun: (wert: string) => T) {
  return (ereignis: IpcMainInvokeEvent, wert: unknown): T | undefined => {
    const absender: WebContents = ereignis.sender;
    return absender === startfenster?.webContents ? tun(String(wert)) : undefined;
  };
}
ipcMain.handle("absenden", nurStartfenster(async (benutzername) => {
  const nachricht = await new Promise<VomDienst>((fertig) => {
    antwort = fertig;
    anDienst({ art: formular, benutzername });
  });
  antwort = null;
  return nachricht.art === "abgelehnt" ? { ablehnung: texte.ablehnung[nachricht.grund] } : nachricht;
}));
ipcMain.handle("kopieren", nurStartfenster((text) => textKopieren(clipboard, text)));
ipcMain.handle("weiter", nurStartfenster(() => turnedZeigen()));

/** Nur das Hauptfenster mit Turned selbst, kein eingebetteter Inhalt. */
function vonTurned({ sender, senderFrame }: IpcMainInvokeEvent): boolean {
  return sender === turnedFenster?.webContents && senderFrame === sender.mainFrame && eigene(senderFrame.url);
}

/** Eine Änderung nach der anderen, damit die Aufgabe am Ende zur letzten passt. */
let letzteAenderung: Promise<unknown> = Promise.resolve();
async function erinnerungSetzen(an: boolean, uhrzeit: string): Promise<Erinnerung | null> {
  try {
    // Auf dem Mac löst das schon hier die Frage aus, ob Turned Mitteilungen zeigen darf, nicht erst die erste Erinnerung.
    if (an && MAC) Notification.isSupported();
    if (an) await aufgabe?.setzen(uhrzeit);
    merkzettelSchreiben(DATEN, { ...merkzettelLesen(DATEN), an, uhrzeit, geprueft: new Date().toISOString() });
    if (!an && (await aufgabe?.vorhanden())) await aufgabe?.entfernen();
    return { an, uhrzeit };
  } catch (fehler) {
    console.error(fehler);
    return null;
  }
}
ipcMain.handle("erinnerung-lesen", (ereignis): Erinnerung | null => {
  if (!vonTurned(ereignis)) return null;
  const { an, uhrzeit } = merkzettelLesen(DATEN);
  return { an, uhrzeit };
});
ipcMain.handle("erinnerung-setzen", (ereignis, an: unknown, uhrzeit: unknown) => {
  if (!aufgabe || !vonTurned(ereignis) || typeof an !== "boolean" || typeof uhrzeit !== "string" || !UHRZEIT.test(uhrzeit)) return null;
  const aenderung = letzteAenderung.then(() => erinnerungSetzen(an, uhrzeit));
  letzteAenderung = aenderung;
  return aenderung;
});

ipcMain.handle("aktualisierung-lesen", (ereignis) => (aktualisierung && vonTurned(ereignis) ? aktualisierung.lesen() : null));
ipcMain.handle("aktualisierung-setzen", (ereignis, an: unknown) => {
  if (vonTurned(ereignis) && typeof an === "boolean") aktualisierung?.setzen(an);
});
ipcMain.handle("aktualisierung-suchen", async (ereignis) => {
  if (vonTurned(ereignis)) await aktualisierung?.suchen();
});
ipcMain.handle("aktualisierung-ausfuehren", async (ereignis): Promise<boolean> => {
  if (!aktualisierung || !vonTurned(ereignis)) return false;
  if (MAC) {
    const adresse = aktualisierung.adresse();
    if (adresse !== null) await shell.openExternal(adresse);
    return adresse !== null;
  }
  installation = await aktualisierung.installationsdatei();
  if (installation === null) return false;
  app.quit();
  return true;
});

/**
 * Startet den Installationshelfer ohne Fenster. Er ersetzt die alte Version und öffnet Turned wieder. `--updated` heisst
 * für ihn: Daten, Verknüpfungen und Erinnerung bleiben. false: Windows liess ihn nicht starten.
 */
function installieren(datei: string): Promise<boolean> {
  return new Promise((fertig) => {
    // Nicht aus dem Programmordner, sonst hielte der Helfer ihn selbst fest.
    const helfer = spawn(datei, ["--updated", "/S", "--force-run"], { cwd: tmpdir(), detached: true, stdio: "ignore" });
    helfer.once("spawn", () => { helfer.unref(); fertig(true); });
    helfer.once("error", (fehler) => { console.error(fehler); fertig(false); });
  });
}

/** Zeigt die Mitteilung, falls heute eine fällig ist. Ein Klick öffnet Turned. */
function erinnern(sessionOffen: boolean): Notification | null {
  const bisher = merkzettelLesen(DATEN);
  const stand = lernstandLesen(DATEN);
  const jetzt = new Date();
  const zettel = { ...bisher, geprueft: jetzt.toISOString() };
  if (zettel.an) merkzettelSchreiben(DATEN, zettel);
  // Der Mac startet Turned auch bei jedem Anmelden, siehe aufgabe-mac.ts.
  if (MAC && !istFaellig(bisher, jetzt)) return null;
  if (!sollErinnern({ ...zettel, ...stand, sessionOffen, jetzt })) return null;
  const liste = ERINNERUNGSTEXTE[stand.sprache ?? (app.getLocale().startsWith("de") ? "de" : "en")];
  const zuletztText = textWaehlen(liste.length, zettel.zuletztText);
  merkzettelSchreiben(DATEN, { ...zettel, zuletztAm: alsTag(jetzt), zuletztText });
  const neu = new Notification({ title: "Turned", body: liste[zuletztText] ?? "" });
  neu.on("click", oeffnen);
  neu.show();
  gezeigte.add(neu);
  return neu;
}
/** Festgehalten, sonst räumte JavaScript sie weg und der Klick ginge verloren. */
const gezeigte = new Set<Notification>();

/** Der Start durch das Betriebssystem: prüfen, höchstens die Mitteilung zeigen, enden. Ohne Fenster, Server und Datenbank. */
function nurErinnern(): void {
  // Öffnet die Person Turned in der Zwischenzeit, läuft es in diesem Prozess weiter.
  const ende = () => {
    if (gestartet) return;
    // Auf dem Mac nähme Electron beim geordneten Beenden die Mitteilung aus der Mitteilungszentrale.
    if (MAC && gezeigte.size > 0) {
      app.releaseSingleInstanceLock();
      process.kill(process.pid, "SIGKILL");
    } else app.exit(0);
  };
  const gezeigt = erinnern(false);
  if (!gezeigt) {
    ende();
    return;
  }
  gezeigt.on("close", ende);
  gezeigt.on("failed", ende);
  setTimeout(ende, MITTEILUNG_MS);
}

async function starten(): Promise<void> {
  if (MAC && ZUM_ERINNERN) {
    app.setActivationPolicy("regular");
    app.focus({ steal: true });
  }
  menueSetzen();
  rechteSetzen();
  if (laufzeitFehlt()) {
    const { response } = await dialog.showMessageBox({ type: "warning", title: "Turned", message: texte.laufzeitTitel, detail: texte.laufzeit, buttons: [texte.laufzeitHolen, texte.menue.beenden], cancelId: 1 });
    if (response === 0) await shell.openExternal("https://aka.ms/vs/17/release/vc_redist.x64.exe");
    app.quit();
    return;
  }
  await startfensterZeigen();
  dienstStarten();
  const vonSelbstSuchen = () => { if (aktualisierung?.lesen().an) void aktualisierung.suchen(true); };
  vonSelbstSuchen();
  setInterval(vonSelbstSuchen, TAG_MS);
  // Fehlt die Aufgabe, etwa nach einem Umzug der Daten, entsteht sie neu. Eine vorhandene bleibt, sonst ginge eine
  // verpasste Erinnerung verloren, die das System noch nachholt.
  const { an, uhrzeit } = merkzettelLesen(DATEN);
  if (aufgabe && an && !(await aufgabe.vorhanden())) await erinnerungSetzen(an, uhrzeit);
}

/** Startet Turned oder holt es nach vorn. */
function oeffnen(): void {
  // Startet die Person Turned, während es gerade endet, geht es danach neu auf.
  if (endet) danachNeu = true;
  else if (!gestartet) {
    gestartet = true;
    void app.whenReady().then(starten);
    return;
  }
  const fenster = turnedFenster ?? startfenster;
  if (fenster?.isMinimized()) fenster.restore();
  fenster?.focus();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_ereignis, argumente) => {
    // Turned läuft schon: Der Dienst sagt, ob gerade jemand lernt, danach folgt höchstens die Mitteilung.
    if (argumente.includes(ERINNERN)) anDienst({ art: "lernstand" });
    else oeffnen();
  });
  // Auf dem Mac startet ein Klick auf das Symbol kein zweites Turned, er meldet sich hier.
  app.on("activate", oeffnen);
  // Auch auf dem Mac endet Turned mit seinem Fenster, sonst liefen Server und Datenbank unsichtbar weiter.
  app.on("window-all-closed", () => { app.quit(); });
  app.on("before-quit", (ereignis) => {
    // Wer hier wartet, bricht auf dem Mac das Abmelden ab. Der Dienst stoppt die Datenbank selbst, sobald das Fenster weg ist.
    if (macEndet) {
      endet = true;
      anDienst({ art: "beenden" });
      return;
    }
    ereignis.preventDefault();
    if (endet) return;
    endet = true;
    for (const fenster of BrowserWindow.getAllWindows()) fenster.destroy();
    void dienstBeenden().catch(console.error).then(async () => {
      if (installation !== null) danachNeu = !(await installieren(installation));
      if (danachNeu) app.relaunch({ args: process.argv.slice(1).filter((argument) => argument !== ERINNERN) });
      app.exit(0);
    });
  });
  void app.whenReady().then(() => {
    texte = texteFuer(app.getLocale());
    if (MAC) powerMonitor.on("shutdown", () => { macEndet = true; });
    // Auch der Klick auf eine Mitteilung, deren Prozess schon endete. Auf dem Mac startet er Turned von selbst.
    if (process.platform === "win32") Notification.handleActivation(oeffnen);
    if (ZUM_ERINNERN) nurErinnern();
    else oeffnen();
  });
}
