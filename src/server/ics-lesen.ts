/**
 * Ticket 393: Termine aus einer ICS-Datei (RFC 5545) für den Kalender. Gelesen werden nur Titel und Zeit: Ort,
 * Beschreibung und Teilnehmer enthalten oft Daten Dritter und braucht die graue Anzeige nicht. Uhrzeiten kommen in die
 * Ortszeit der Person, ohne Zone, wie die eigenen Termine gespeichert sind. Eine unbekannte Zone, etwa die
 * Windows-Namen von Outlook, gilt als Ortszeit.
 */
export interface ExternerTerminDaten {
  name: string;
  datum: string;
  uhrzeit: string | null;
  endeDatum: string | null;
  endeUhrzeit: string | null;
}

/** Übernommen werden Termine von so vielen Tagen vor heute bis so vielen Tagen danach (Vorschlag von Fable). */
export const TAGE_ZURUECK = 31;
export const TAGE_VORAUS = 365;
/** Höchstens so viele Termine je Kalender. Bei mehr bleiben die nächsten ab heute. */
export const HOECHST_TERMINE = 2000;
/** Länge des Kalendernamens und eines Titels. */
const NAME_LAENGE = 40;
const TITEL_LAENGE = 300;
/** Obergrenze der Schritte beim Ausrollen einer Wiederholung, auch wenn kein Termin ins Fenster fällt. */
const HOECHST_SCHRITTE = 20_000;

/** Eine Wanduhrzeit: Datum und Uhrzeit ohne Zone. `zeit` fehlt bei ganztägigen Werten. */
interface Wand {
  datum: string;
  zeit: string | null;
}
/** Ein Wert aus der Datei: Wanduhrzeit und ihre Zone, "UTC", eine TZID oder null für Ortszeit. */
interface Zeitwert extends Wand {
  zone: string | null;
}

interface Ereignis {
  uid: string;
  titel: string;
  beginn: Zeitwert | null;
  ende: Zeitwert | null;
  dauer: string | null;
  regel: Map<string, string> | null;
  ausnahmen: Zeitwert[];
  wiederholungVon: Zeitwert | null;
  abgesagt: boolean;
}

/** Liest Name und Termine des Kalenders, oder null, wenn der Text kein Kalender ist. */
export function icsLesen(
  text: string,
  { zeitzone, heute }: { zeitzone: string; heute: string },
): { name: string | null; termine: ExternerTerminDaten[] } | null {
  const zeilen = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  if (!zeilen.some((z) => z.trim().toUpperCase() === "BEGIN:VCALENDAR")) return null;
  const von = isoPlus(heute, -TAGE_ZURUECK);
  const bis = isoPlus(heute, TAGE_VORAUS);

  let name: string | null = null;
  const ereignisse: Ereignis[] = [];
  const stapel: string[] = [];
  let e: Ereignis | null = null;
  for (const zeile of zeilen) {
    const p = eigenschaft(zeile);
    if (!p) continue;
    if (p.name === "BEGIN") {
      stapel.push(p.wert.toUpperCase());
      if (p.wert.toUpperCase() === "VEVENT")
        e = { uid: "", titel: "", beginn: null, ende: null, dauer: null, regel: null, ausnahmen: [], wiederholungVon: null, abgesagt: false };
      continue;
    }
    if (p.name === "END") {
      if (stapel.pop() === "VEVENT" && e) {
        ereignisse.push(e);
        e = null;
      }
      continue;
    }
    const ort = stapel.at(-1);
    if (ort === "VCALENDAR" && p.name === "X-WR-CALNAME") name = textWert(p.wert).trim().slice(0, NAME_LAENGE) || null;
    if (ort !== "VEVENT" || !e) continue;
    if (p.name === "UID") e.uid = p.wert;
    else if (p.name === "SUMMARY") e.titel = textWert(p.wert).trim().slice(0, TITEL_LAENGE);
    else if (p.name === "DTSTART") e.beginn = zeitwert(p.wert, p.parameter);
    else if (p.name === "DTEND") e.ende = zeitwert(p.wert, p.parameter);
    else if (p.name === "DURATION") e.dauer = p.wert;
    else if (p.name === "RRULE") e.regel = new Map(p.wert.split(";").map((t) => t.split("=") as [string, string | undefined]).map(([k, w]) => [k.toUpperCase(), w ?? ""]));
    else if (p.name === "EXDATE") for (const w of p.wert.split(",")) e.ausnahmen.push(...[zeitwert(w, p.parameter)].filter((x) => x !== null));
    else if (p.name === "RECURRENCE-ID") e.wiederholungVon = zeitwert(p.wert, p.parameter);
    else if (p.name === "STATUS") e.abgesagt = p.wert.toUpperCase() === "CANCELLED";
  }

  // Einzeln verschobene oder abgesagte Wiederholungen ersetzen den Termin ihrer Reihe am ursprünglichen Zeitpunkt.
  const ersetzt = new Map<string, Set<string>>();
  for (const x of ereignisse) {
    if (x.wiederholungVon) ersetzt.set(x.uid, (ersetzt.get(x.uid) ?? new Set()).add(schluessel(inOrtszeit(x.wiederholungVon, zeitzone))));
  }

  const termine: ExternerTerminDaten[] = [];
  for (const x of ereignisse) {
    if (!x.beginn || x.abgesagt) continue;
    const beginn = x.beginn;
    const ende = x.ende ?? endeAusDauer(beginn, x.dauer);
    const ohneDiese = new Set([...(ersetzt.get(x.uid) ?? []), ...x.ausnahmen.map((a) => schluessel(inOrtszeit(a, zeitzone)))]);
    const vorkommen = x.regel && !x.wiederholungVon ? ausrollen(beginn, x.regel, isoPlus(bis, 1)) : [beginn];
    for (const v of vorkommen) {
      const start = inOrtszeit(v, zeitzone);
      if (ohneDiese.has(schluessel(start)) || (start.zeit !== null && ohneDiese.has(start.datum))) continue;
      const t = termin(x.titel, beginn, ende, v, zeitzone);
      if (t.datum <= bis && (t.endeDatum ?? t.datum) >= von) termine.push(t);
    }
  }
  termine.sort((a, b) => `${a.datum} ${a.uhrzeit ?? ""}`.localeCompare(`${b.datum} ${b.uhrzeit ?? ""}`));
  return { name, termine: gekuerzt(termine, heute) };
}

/** Bei zu vielen Terminen die nächsten ab heute, danach die jüngsten davor. */
function gekuerzt(termine: ExternerTerminDaten[], heute: string): ExternerTerminDaten[] {
  if (termine.length <= HOECHST_TERMINE) return termine;
  const kommend = termine.filter((t) => (t.endeDatum ?? t.datum) >= heute);
  if (kommend.length >= HOECHST_TERMINE) return kommend.slice(0, HOECHST_TERMINE);
  const vorher = termine.filter((t) => (t.endeDatum ?? t.datum) < heute);
  return [...vorher.slice(vorher.length - (HOECHST_TERMINE - kommend.length)), ...kommend];
}

/** Ein Vorkommen `v` der Reihe mit `beginn` und `ende` als Termin. Die Dauer bleibt wie beim ersten Vorkommen. */
function termin(titel: string, beginn: Zeitwert, ende: Zeitwert | null, v: Zeitwert, zeitzone: string): ExternerTerminDaten {
  const start = inOrtszeit(v, zeitzone);
  const leer = { name: titel, datum: start.datum, uhrzeit: start.zeit, endeDatum: null, endeUhrzeit: null };
  if (beginn.zeit === null) {
    // Ganztägig: DTEND ist der Tag nach dem letzten Tag (RFC 5545, 3.6.1).
    const tage = ende ? tageZwischen(beginn.datum, ende.datum) : 1;
    return tage > 1 ? { ...leer, endeDatum: isoPlus(start.datum, tage - 1) } : leer;
  }
  if (!ende || ende.zeit === null) return leer;
  const dauerMs = msVon(ende, zeitzone) - msVon(beginn, zeitzone);
  if (dauerMs <= 0) return leer;
  const e = wandAus(msVon(v, zeitzone) + dauerMs, zeitzone);
  return { ...leer, endeDatum: e.datum, endeUhrzeit: (e.zeit ?? "").slice(0, 5) };
}

function eigenschaft(zeile: string): { name: string; parameter: Map<string, string>; wert: string } | null {
  let inAnfuehrung = false;
  let doppelpunkt = -1;
  for (let i = 0; i < zeile.length; i++) {
    if (zeile[i] === '"') inAnfuehrung = !inAnfuehrung;
    else if (zeile[i] === ":" && !inAnfuehrung) {
      doppelpunkt = i;
      break;
    }
  }
  if (doppelpunkt < 1) return null;
  const [name = "", ...teile] = zeile.slice(0, doppelpunkt).split(";");
  const parameter = new Map(
    teile.map((t) => {
      const i = t.indexOf("=");
      return [t.slice(0, i).toUpperCase(), t.slice(i + 1).replace(/^"|"$/g, "")] as const;
    }),
  );
  return { name: name.toUpperCase(), parameter, wert: zeile.slice(doppelpunkt + 1) };
}

/** Text nach RFC 5545, 3.3.11: \\, \; \, und \n. */
function textWert(wert: string): string {
  return wert.replace(/\\([\\;,nN])/g, (_, z: string) => (z === "n" || z === "N" ? " " : z));
}

function zeitwert(wert: string, parameter: Map<string, string>): Zeitwert | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(wert.trim());
  if (!m) return null;
  const datum = `${m[1] ?? ""}-${m[2] ?? ""}-${m[3] ?? ""}`;
  if (m[4] === undefined || parameter.get("VALUE") === "DATE") return { datum, zeit: null, zone: null };
  const zeit = `${m[4]}:${m[5] ?? "00"}:${m[6] ?? "00"}`;
  return { datum, zeit, zone: m[7] === "Z" ? "UTC" : (parameter.get("TZID") ?? null) };
}

/** Ende aus DURATION (RFC 5545, 3.3.6), etwa P1D, PT1H30M oder P2W. Ohne Dauer kein Ende. */
function endeAusDauer(beginn: Zeitwert, dauer: string | null): Zeitwert | null {
  const m = dauer ? /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(dauer) : null;
  if (!m) return null;
  const [w, d, h, mi, s] = (m.slice(1) as (string | undefined)[]).map((x) => Number(x ?? 0)) as [number, number, number, number, number];
  const tage = w * 7 + d;
  if (beginn.zeit === null) return { ...beginn, datum: isoPlus(beginn.datum, tage) };
  const ms = Date.parse(`${beginn.datum}T${beginn.zeit}Z`) + ((tage * 24 + h) * 60 * 60 + mi * 60 + s) * 1000;
  const iso = new Date(ms).toISOString();
  return { ...beginn, datum: iso.slice(0, 10), zeit: iso.slice(11, 19) };
}

const WOCHENTAGE = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** Wochentag 0 = Montag. */
function wochentag(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/**
 * Die Vorkommen einer Wiederholung (RFC 5545, 3.3.10) in der Wanduhrzeit ihrer Zone, bis vor `grenze`. Unterstützt
 * FREQ DAILY, WEEKLY, MONTHLY und YEARLY mit INTERVAL, COUNT, UNTIL, BYDAY und bei MONTHLY BYMONTHDAY. Andere Regeln
 * sind selten, der Termin steht dann nur einmal da.
 */
function ausrollen(beginn: Zeitwert, regel: Map<string, string>, grenze: string): Zeitwert[] {
  const freq = regel.get("FREQ");
  const unbekannt = [...regel.keys()].some((k) => !["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "WKST"].includes(k));
  const nurMonat = regel.has("BYMONTHDAY") && freq !== "MONTHLY";
  if (!freq || !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq) || unbekannt || nurMonat || (freq === "YEARLY" && regel.has("BYDAY")))
    return [beginn];
  const intervall = Math.max(1, Number(regel.get("INTERVAL") ?? 1) || 1);
  const anzahl = regel.has("COUNT") ? Number(regel.get("COUNT")) : Infinity;
  const bis = bisSchluessel(regel.get("UNTIL"), beginn);
  const tage = (regel.get("BYDAY") ?? "")
    .split(",")
    .filter(Boolean)
    .map((t) => /^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(t.toUpperCase()))
    .filter((m) => m !== null)
    .map((m) => ({ nr: m[1] ? Number(m[1]) : null, tag: WOCHENTAGE.indexOf(m[2] ?? "") }));
  const monatstage = (regel.get("BYMONTHDAY") ?? "").split(",").filter(Boolean).map(Number);

  /** Die Kandidaten einer Periode `k`, aufsteigend. */
  const periode = (k: number): string[] => {
    const [j, mo, t] = beginn.datum.split("-").map(Number) as [number, number, number];
    if (freq === "DAILY") return [isoPlus(beginn.datum, k * intervall)];
    if (freq === "WEEKLY") {
      const montag = isoPlus(beginn.datum, -wochentag(beginn.datum) + k * intervall * 7);
      const wahl = tage.length > 0 ? tage.map((x) => x.tag) : [wochentag(beginn.datum)];
      return [...new Set(wahl)].sort((a, b) => a - b).map((x) => isoPlus(montag, x));
    }
    if (freq === "YEARLY") return [gueltig(j + k * intervall, mo, t)].filter((x) => x !== null);
    const index = mo - 1 + k * intervall;
    const jahr = j + Math.floor(index / 12);
    const monat = (index % 12) + 1;
    const laenge = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
    const imMonat = Array.from({ length: laenge }, (_, i) => iso(jahr, monat, i + 1));
    if (tage.length > 0) {
      const treffer = tage.flatMap(({ nr, tag }) => {
        const passend = imMonat.filter((x) => wochentag(x) === tag);
        if (nr === null) return passend;
        const x = nr > 0 ? passend[nr - 1] : passend[passend.length + nr];
        return x ? [x] : [];
      });
      return [...new Set(treffer)].sort();
    }
    const wahl = monatstage.length > 0 ? monatstage : [t];
    return [...new Set(wahl.map((d) => (d > 0 ? d : laenge + d + 1)).filter((d) => d >= 1 && d <= laenge))]
      .sort((a, b) => a - b)
      .map((d) => iso(jahr, monat, d));
  };

  const ergebnis: Zeitwert[] = [];
  let gezaehlt = 0;
  for (let k = 0, schritte = 0; schritte < HOECHST_SCHRITTE; k++) {
    for (const datum of periode(k)) {
      schritte++;
      if (datum < beginn.datum) continue;
      const v = { ...beginn, datum };
      if (gezaehlt >= anzahl || datum >= grenze || (bis !== null && schluessel(v) > bis)) return ergebnis;
      gezaehlt++;
      ergebnis.push(v);
    }
    if (periode(k).length === 0) schritte++;
  }
  return ergebnis;
}

/** UNTIL in der Wanduhrzeit des Beginns, vergleichbar mit `schluessel`. UNTIL in UTC wird in die Zone des Beginns umgerechnet. */
function bisSchluessel(until: string | undefined, beginn: Zeitwert): string | null {
  if (!until) return null;
  const w = zeitwert(until, new Map());
  if (!w) return null;
  if (w.zeit === null) return `${w.datum} 23:59:59`;
  if (w.zone === "UTC" && beginn.zone !== null && beginn.zone !== "UTC" && zoneGueltig(beginn.zone)) {
    return schluessel(wandAus(Date.parse(`${w.datum}T${w.zeit}Z`), beginn.zone));
  }
  return schluessel(w);
}

function gueltig(j: number, m: number, t: number): string | null {
  const d = new Date(Date.UTC(j, m - 1, t));
  return d.getUTCMonth() === m - 1 ? iso(j, m, t) : null;
}

function iso(j: number, m: number, t: number): string {
  return `${String(j).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(t).padStart(2, "0")}`;
}

function isoPlus(datum: string, tage: number): string {
  return new Date(Date.parse(`${datum}T12:00:00Z`) + tage * 86_400_000).toISOString().slice(0, 10);
}

function tageZwischen(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const schluessel = (w: Wand) => (w.zeit === null ? w.datum : `${w.datum} ${w.zeit}`);

function zoneGueltig(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Die Wanduhrzeit des Zeitpunkts `ms` in `zone`. */
function wandAus(ms: number, zone: string): Wand {
  const teile = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const t = (art: string) => teile.find((x) => x.type === art)?.value ?? "00";
  return { datum: `${t("year")}-${t("month")}-${t("day")}`, zeit: `${t("hour")}:${t("minute")}:${t("second")}` };
}

/** Der Zeitpunkt eines Werts mit Uhrzeit. Ohne Zone oder mit unbekannter gilt `ortszeit`. */
function msVon(w: Zeitwert, ortszeit: string): number {
  const alsUtc = Date.parse(`${w.datum}T${w.zeit ?? "00:00:00"}Z`);
  if (w.zone === "UTC") return alsUtc;
  const zone = w.zone !== null && zoneGueltig(w.zone) ? w.zone : ortszeit;
  // Zweimal angleichen, so stimmt der Versatz auch nahe am Wechsel der Sommerzeit.
  let ms = alsUtc;
  for (let i = 0; i < 2; i++) {
    const wand = wandAus(ms, zone);
    ms += alsUtc - Date.parse(`${wand.datum}T${wand.zeit ?? "00:00:00"}Z`);
  }
  return ms;
}

/** Der Wert in der Ortszeit der Person, Uhrzeit als hh:mm. Ganztägige Werte bleiben, wie sie sind. */
function inOrtszeit(w: Zeitwert, zeitzone: string): Wand {
  if (w.zeit === null) return { datum: w.datum, zeit: null };
  const wand = w.zone === null || (w.zone !== "UTC" && !zoneGueltig(w.zone)) ? w : wandAus(msVon(w, zeitzone), zeitzone);
  return { datum: wand.datum, zeit: (wand.zeit ?? "").slice(0, 5) };
}
