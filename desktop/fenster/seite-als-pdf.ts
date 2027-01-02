// Ticket 723: Lehnt eine Seite den Abruf durch Turned ab oder baut sie ihren Inhalt erst im Browser auf, liest die App sie
// in einem unsichtbaren Fenster wie ein Browser und speichert sie als PDF. Der Dienst fragt danach (src/server/webseite.ts).
import { BrowserWindow, session } from "electron";
import { isIP } from "node:net";
import { adresseOeffentlich } from "../../src/server/kalender-abruf";

/** So lange darf eine Seite laden. Startwert ohne Evidenz. */
const LADEN_MS = 30_000;
/** So lange bekommt eine Seite nach dem Laden, um ihren Inhalt aufzubauen. Startwert ohne Evidenz. */
const AUFBAU_MS = 2_000;

/**
 * Ohne Anmeldungen der Person und nur im Speicher: Die Seite sieht weder Cookies noch das Merkmal von Turned. Sie erreicht
 * kein Gerät im eigenen Netz und bekommt keine Rechte.
 */
function sitzung(): Electron.Session {
  const s = session.fromPartition("turned-evidenz");
  if (!vorbereitet) {
    vorbereitet = true;
    s.webRequest.onBeforeRequest(({ url }, weiter) => {
      weiter({ cancel: !erlaubt(url) });
    });
    s.setPermissionRequestHandler((_inhalt, _recht, entscheiden) => { entscheiden(false); });
    s.setPermissionCheckHandler(() => false);
    s.on("will-download", (ereignis) => { ereignis.preventDefault(); });
  }
  return s;
}
let vorbereitet = false;

/**
 * Ticket 755: Dieses Fenster folgt Weiterleitungen selbst. Die Regel für fremde Adressen in haupt.ts gilt hier nicht, sie
 * öffnete den Browser der Person, ohne dass sie etwas angeklickt hat.
 */
export const imUnsichtbarenFenster = (inhalt: Electron.WebContents): boolean => inhalt.session === sitzung();

function erlaubt(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  if (protocol === "data:" || protocol === "blob:") return true;
  if (protocol !== "https:" && protocol !== "http:") return false;
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0) return adresseOeffentlich(host);
  return host !== "localhost" && !host.endsWith(".localhost") && !host.endsWith(".local") && host.includes(".");
}

/** Die Seite nach dem Laden und ihr PDF in Base64. null: nicht geladen. */
export async function seiteAlsPdf(adresse: string): Promise<{ html: string; pdf: string } | null> {
  if (!erlaubt(adresse)) return null;
  const fenster = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    width: 1280,
    height: 900,
    webPreferences: { session: sitzung(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true },
  });
  fenster.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const uhr = setTimeout(() => { fenster.webContents.stop(); }, LADEN_MS);
  try {
    await fenster.loadURL(adresse);
    await new Promise((weiter) => setTimeout(weiter, AUFBAU_MS));
    const html = String(await fenster.webContents.executeJavaScript("document.documentElement.outerHTML"));
    const pdf = await fenster.webContents.printToPDF({ printBackground: true });
    return { html, pdf: pdf.toString("base64") };
  } catch (fehler) {
    console.error("Seite im Fenster nicht gelesen", fehler);
    return null;
  } finally {
    clearTimeout(uhr);
    fenster.destroy();
  }
}
