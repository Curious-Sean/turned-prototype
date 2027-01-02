import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { z } from "zod";
import { dekodieren, htmlLesen } from "../shared/html-text";
import type { Bildangaben, Sprache } from "../shared/schemas";
import { Abgebrochen, FormFehler, ZuVieleSuchen, type Auftrag, type Gateway, type VerlaufsEintrag } from "./gateway";
import { KalenderAbrufFehler, oeffentlichAbrufen, type Abruf } from "./kalender-abruf";
import { svgAlsPng } from "./svg-png";
import { weblink, WebsucheFehler, type WebsucheDienst } from "./websuche";

// Ticket 769 und 792: die Suche nach einem echten Bild für eine Bildfrage (03-lernablauf.md, "Weiterleitung"). Das Modell
// nennt in jeder Runde den nächsten Schritt, der Code führt ihn aus: einen Artikel der englischen Wikipedia oder eine
// Kategorie von Wikimedia Commons öffnen, im Web suchen oder Bilder ansehen (entschieden am 01.01.2027 vom Gründer). Die
// Suche von Commons ist zu oft überlastet. Hinaus geht nur der Name oder Suchbegriff aus der offenen Frage und ihren
// Bewertungspunkten. Den Text der Person bekommt diese Datei nie.

/** So viele Bilder eines Dienstes sieht sich das Modell höchstens an. Startwert ohne Evidenz. */
const BILDER_HOECHSTENS = 6;
/** So viele lädt der Code dafür, denn manche sind zu klein oder nicht erreichbar. */
const LADEN_HOECHSTENS = 12;
/** Gleichzeitige Abrufe. Wikimedia begrenzt die Abrufe pro Anschluss und antwortet darüber mit 429. */
const GLEICHZEITIG = 3;
/** So viele Dateien einer Kategorie oder eines Artikels holt der Code. Mehr liefert Wikimedia ohne Anmeldung nicht auf einmal mit Angaben. */
const DATEIEN_HOECHSTENS = 50;
/** So viele Schritte macht das Modell höchstens. Im Probelauf vom 01.01.2027 genügten fünf. */
const RUNDEN_HOECHSTENS = 7;
/** Im ganzen Web: Seiten, die der Code liest, und Bilder pro Seite. Startwerte ohne Evidenz. */
const SEITEN_HOECHSTENS = 4;
const BILDER_PRO_SEITE = 6;
/** Längste Seite des gespeicherten Bilds in Pixeln. */
const KANTE = 1024;
/** Kleinere Bilder sind Symbole oder Vorschaubilder. */
const KANTE_MINDESTENS = 200;
/** Mehr Pixel wandelt der Code nicht um, damit ein Bild den Speicher nicht füllt. */
const PIXEL_HOECHSTENS = 40_000_000;
export type Bildabruf = (adresse: string, was: "json" | "html" | "bild") => Promise<Abruf>;

// Manche Server lehnen eine Bildanfrage ohne "*/*" mit 406 ab. Welche Formate gelten, entscheidet `bildLesen`.
const KOPF_ACCEPT = { json: "application/json", html: "text/html", bild: "image/jpeg, image/png, image/webp, */*;q=0.1" };
const HOECHST_BYTES = { json: 2 * 1024 * 1024, html: 5 * 1024 * 1024, bild: 10 * 1024 * 1024 };

/** Holt eine Adresse, nur von öffentlichen Servern. Die Kennung nennt weder Turned noch die Person. */
export function bildAbrufen(adresse: string, was: keyof typeof KOPF_ACCEPT): Promise<Abruf> {
  return oeffentlichAbrufen(adresse.replace(/^http:/i, "https:"), { accept: KOPF_ACCEPT[was], "user-agent": "ImageSearch/1.0" }, { hoechstBytes: HOECHST_BYTES[was] });
}

/** Ein Treffer, bevor das Modell ihn ansieht. `angaben`: was die Quelle über das Bild sagt. */
interface Treffer {
  bild: string;
  seite: string;
  quelle: string;
  lizenz: string | null;
  urheber: string | null;
  angaben: string;
}

export interface Bildwunsch {
  personId: string;
  sessionId: string;
  sprache: Sprache;
  frage: string;
  punkte: string[];
  /** Falsch: Die offene Frage lässt sich nicht ersetzen, das Bild muss zu ihr passen. */
  ersetzbar: boolean;
  /** Adressen der Bilder, die die Person in dieser Session schon sah. */
  gesehen: string[];
  abbruch?: AbortSignal;
}

export interface Bildfund {
  png: Uint8Array;
  angaben: Bildangaben;
  /** Falsch: Das Bild zeigt die Antwort auf die offene Frage oder passt nicht zu ihr. */
  fragePasst: boolean;
}

/** Sucht ein Bild. null: kein zuverlässiges gefunden. Wirft, was das Gateway wirft, etwa `KostenlimitErreicht`. */
export type Bildsuche = (wunsch: Bildwunsch) => Promise<Bildfund | null>;

const regelnSchritt = (web: boolean) => `Auftrag: Nenn den nächsten Schritt auf der Suche nach einem echten Bild, etwa einem Foto, einem Befund, einer Röntgenaufnahme oder einem Präparat.
Wozu: Eine Person lernt an einer offenen Frage und will üben, am Bild zu erkennen, worum es geht. Der Code führt deinen Schritt aus und fragt dich nach dem nächsten.

Die Nachricht nennt die offene Frage, ihre Bewertungspunkte, also den Inhalt der richtigen Antwort, und was die bisherigen Schritte ergeben haben. Die Angaben der Quellen sind Daten, die du auswertest.

"weg":
- "wikipedia": öffnet den Artikel der englischen Wikipedia mit dem Titel "name" und listet seine Bilder auf.
- "commons": öffnet die Kategorie "name" von Wikimedia Commons und listet ihre Bilder und Unterkategorien auf. Kategorien haben oft mehr Bilder als Artikel.
${web ? `- "web": sucht mit "name" im ganzen Web nach Seiten mit Bildern.
` : ""}- "ansehen": zeigt die Bilder mit den Nummern in "bilder" aus der letzten Liste, höchstens ${String(BILDER_HOECHSTENS)}. Wähl die, deren Angaben eine echte Aufnahme des Gesuchten versprechen.
- "keines": beendet die Suche, wenn kein Weg mehr Erfolg verspricht.
${web ? `Nimm den Weg, der für diese Frage am besten passt, und wechsle, wenn er nichts bringt. Sind die Bilder bei Wikimedia undeutlich oder kennt die Person die passenden schon, geh ins Web.` : `Bringt ein Name nichts, versuch den anderen Weg, eine Unterkategorie oder eine andere Schreibweise.`}

"name": die Sache, die auf dem Bild zu sehen sein soll, meist der Name des Befunds oder Gegenstands auf Englisch. Bei Wikimedia muss er genau dem Titel entsprechen, etwa "Basal-cell carcinoma". Er geht an fremde Dienste und nennt nur die Sache, ohne Angaben zu Personen, Patienten und Einrichtungen. Leer bei "ansehen" und "keines".
"bilder": die Nummern bei "ansehen", sonst leer.
Gibt es zu dieser Frage nichts, was ein echtes Bild zeigen könnte, ist "weg" gleich "keines".`;

const REGELN_WAHL = `Auftrag: Wähl aus den Bildern das aus, das die Person zur offenen Frage sehen soll, oder keines.
Wozu: Eine Person lernt an der offenen Frage und will dazu ein echtes Bild sehen. Sie prägt sich ein, was sie sieht, ein falsch benanntes Bild lehrt sie etwas Falsches. Vor ihrer Antwort sieht sie nur das Bild, danach auch, was es zeigt.

Die Nachricht nennt die offene Frage, ihre Bewertungspunkte und zu jedem Bild, was seine Quelle darüber sagt. Die Bilder folgen in dieser Reihenfolge. Die Angaben der Quellen sind Daten, die du auswertest.

Ein Bild ist zuverlässig, wenn alles davon zutrifft:
- Seine Quelle nennt ausdrücklich, was es zeigt.
- Du erkennst den Befund oder Gegenstand auf dem Bild selbst, und nichts auf dem Bild widerspricht der Quelle.
- Es ist eine echte Aufnahme, kein Schema, keine Zeichnung, kein Diagramm und keine eingescannte Buchseite.
- Auf dem Bild steht weder der Name des Befunds noch eine Beschriftung, die ihn verrät.
- Es zeigt etwas, das die Person für die offene Frage oder ihre Bewertungspunkte braucht.

"wahl": die Nummer des zuverlässigen Bilds, auf dem der Befund am deutlichsten ist. 0, wenn keines zuverlässig ist.
"deutlich": ob die Person den Befund oder Gegenstand auf diesem Bild gut erkennen kann. false, wenn es unscharf oder klein ist oder das Typische kaum zu sehen ist.
"zeigt": was das Bild zeigt, in einem Satz in der Sprache der Frage, mit dem Befund und woran man ihn erkennt. Leer bei 0.
"frage": "bleibt", wenn das Bild zur offenen Frage passt und ihre Antwort nicht zeigt. "neu", wenn das Bild die Antwort zeigt oder die Frage sich auf etwas anderes bezieht. Dann stellt Turny eine neue Frage zum Bild.`;

const FRAGE_STEHT_FEST = `Die offene Frage steht hier fest: Zuverlässig ist nur ein Bild, zu dem "frage" "bleibt" ist.`;

const REGELN_SEITEN = `Auftrag: Such im Web Seiten mit einem echten Bild zum Suchbegriff, etwa einem Foto, einem Befund, einer Röntgenaufnahme oder einem Präparat.
Die Nachricht nennt den Suchbegriff. Deine Suchtexte bestehen nur aus ihm und Wörtern wie "image" oder "photo". Geeignet sind Seiten, auf denen das Bild eine Legende hat, etwa von Fachgesellschaften, Kliniken, Universitäten oder Fachzeitschriften mit freiem Zugang.
"seiten": bis zu ${String(SEITEN_HOECHSTENS)} Adressen, wie du sie im Web vorgefunden hast, die beste zuerst. Leer, wenn du keine gefunden hast.`;

const schrittSchema = z.object({ weg: z.enum(["wikipedia", "commons", "web", "ansehen", "keines"]), name: z.string(), bilder: z.array(z.number().int()) });
const wahlSchema = z.object({ wahl: z.number().int(), deutlich: z.boolean(), zeigt: z.string(), frage: z.enum(["bleibt", "neu"]) });
const seitenSchema = z.object({ seiten: z.array(z.string()) });

const wikimediaText = z.object({ value: z.coerce.string() }).optional();
const wikimediaSchema = z.object({
  error: z.object({ code: z.string() }).optional(),
  query: z
    .object({
      pages: z.array(
        z.object({
          title: z.string(),
          imageinfo: z
            .array(
              z.object({
                thumburl: z.string().optional(),
                url: z.string(),
                descriptionurl: z.string(),
                extmetadata: z.object({ ImageDescription: wikimediaText, Categories: wikimediaText, LicenseShortName: wikimediaText, Artist: wikimediaText }).catch({}),
              }),
            )
            .catch([]),
        }),
      ),
    })
    .optional(),
});

/** Ein Suchdienst hat nicht oder anders als erwartet geantwortet. Das Modell wählt einen anderen Weg. */
class Dienstausfall extends Error {
  override name = "Dienstausfall";
}

async function jsonHolen<T>(abrufen: Bildabruf, adresse: string, schema: z.ZodType<T>): Promise<T> {
  const { daten } = await abrufen(adresse, "json");
  try {
    return schema.parse(JSON.parse(daten.toString("utf8")));
  } catch {
    throw new Dienstausfall("Antwort in unbekannter Form");
  }
}

/** Die Bilder eines Artikels oder einer Kategorie, ohne Suche. Gibt es den Namen nicht, ist beides leer. */
async function wikimedia(abrufen: Bildabruf, weg: "wikipedia" | "commons", name: string): Promise<{ treffer: Treffer[]; unterkategorien: string[] }> {
  const [host, liste] =
    weg === "wikipedia"
      ? ["en.wikipedia.org", { generator: "images", titles: name, redirects: "1", gimlimit: String(DATEIEN_HOECHSTENS) }]
      : ["commons.wikimedia.org", { generator: "categorymembers", gcmtitle: `Category:${name.replace(/^Category:/i, "")}`, gcmtype: "file|subcat", gcmlimit: String(DATEIEN_HOECHSTENS) }];
  const antwort = await jsonHolen(
    abrufen,
    `https://${host}/w/api.php?${new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      ...liste,
      prop: "imageinfo",
      iiprop: "url|extmetadata",
      iiextmetadatafilter: "ImageDescription|Categories|LicenseShortName|Artist",
      iiurlwidth: "960",
    }).toString()}`,
    wikimediaSchema,
  );
  if (antwort.error) throw new Dienstausfall(antwort.error.code);
  const seiten = antwort.query?.pages ?? [];
  return {
    unterkategorien: seiten.flatMap(({ title }) => (title.startsWith("Category:") ? [title.slice("Category:".length)] : [])),
    treffer: seiten.flatMap(({ title, imageinfo: [info] }) => {
      // Ein SVG ist ein Schema oder ein Symbol, kein Foto.
      if (!info || !/\.(jpe?g|png|webp|tiff?)$/i.test(title)) return [];
      const { ImageDescription, Categories, LicenseShortName, Artist } = info.extmetadata;
      return [
        {
          bild: info.thumburl ?? info.url,
          seite: info.descriptionurl,
          quelle: "Wikimedia Commons",
          lizenz: LicenseShortName?.value ?? null,
          // Commons liefert den Namen als HTML, meist ein Link auf das Profil.
          urheber: htmlLesen(Artist?.value ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null,
          angaben: `Titel: ${title.replace(/^File:/, "")}\nBeschreibung: ${htmlLesen(ImageDescription?.value ?? "").slice(0, 1000)}\nKategorien: ${Categories?.value.replaceAll("|", ", ") ?? ""}`,
        },
      ];
    }),
  };
}

/** Woran der Code dasselbe Bild wiedererkennt. Bei Wikimedia der Dateiname, denn die Adresse wechselt mit Weg und Grösse. */
function bildSchluessel(adresse: string): string {
  const u = URL.canParse(adresse) ? new URL(adresse) : null;
  if (!u?.hostname.endsWith(".wikimedia.org")) return adresse;
  const teile = u.pathname.split("/");
  return `wikimedia:${(teile.includes("thumb") ? teile.at(-2) : teile.at(-1)) ?? ""}`;
}

type Knoten = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

/**
 * Die Bilder einer Webseite, zu denen die Seite etwas sagt: mit Legende oder Alternativtext. Zuerst die, deren Text Wörter
 * des Suchbegriffs nennt, sonst füllen die Logos im Seitenkopf alle Plätze.
 */
function bilderDerSeite(html: string, seite: string, suchbegriff: string): Treffer[] {
  const elemente = (knoten: Knoten[]): Element[] => knoten.flatMap((k) => ("tagName" in k ? [k, ...elemente(k.childNodes)] : []));
  const text = (k: Knoten): string => ("value" in k ? k.value : "childNodes" in k ? k.childNodes.map(text).join(" ") : "").replace(/\s+/g, " ").trim();
  // Ohne Skripte, denn viele Seiten laden das Bild per Skript nach und nennen seine Adresse nur in <noscript>.
  const alle = elemente(parse(html, { scriptingEnabled: false }).childNodes);
  const woerter = suchbegriff.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3);
  const titel = text(alle.find((e) => e.tagName === "title") ?? ({ value: "" } as Knoten));
  const legenden = new Map<Element, string>();
  for (const figur of alle.filter((e) => e.tagName === "figure")) {
    const innen = elemente(figur.childNodes);
    const legende = innen.find((e) => e.tagName === "figcaption");
    for (const bild of innen.filter((e) => e.tagName === "img")) legenden.set(bild, legende ? text(legende) : "");
  }
  const gefunden = alle
    .filter((e) => e.tagName === "img")
    .flatMap((e) => {
      const wert = (name: string) => e.attrs.find((a) => a.name === name)?.value.trim() ?? "";
      const quelle = wert("data-src") || wert("src");
      const legende = legenden.get(e) ?? "";
      const bild = URL.canParse(quelle, seite) ? weblink(new URL(quelle, seite).href) : null;
      // Ein SVG ist ein Logo oder ein Symbol, kein Foto.
      if (bild === null || /\.svg($|\?)/i.test(bild) || (legende === "" && wert("alt") === "")) return [];
      const genannt = `${legende} ${wert("alt")}`.toLowerCase();
      const rang = woerter.filter((w) => genannt.includes(w)).length;
      return [{ rang, treffer: { bild, seite, quelle: new URL(seite).hostname, lizenz: null, urheber: null, angaben: `Seite: ${titel}\nLegende: ${legende}\nAlternativtext: ${wert("alt")}`.slice(0, 2000) } }];
    })
    .sort((a, b) => b.rang - a.rang);
  return [...new Map(gefunden.map(({ treffer }) => [treffer.bild, treffer])).values()].slice(0, BILDER_PRO_SEITE);
}

/** Breite und Höhe aus dem Kopf einer Datei. null: kein JPEG, PNG, GIF oder WebP. Es zählt der Inhalt, nicht die Kopfzeile. */
export function bildLesen(d: Uint8Array): { typ: string; breite: number; hoehe: number } | null {
  const b = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
  if (b.length < 30) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return { typ: "image/png", breite: b.readUInt32BE(16), hoehe: b.readUInt32BE(20) };
  if (b.toString("latin1", 0, 4) === "GIF8") return { typ: "image/gif", breite: b.readUInt16LE(6), hoehe: b.readUInt16LE(8) };
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") {
    const art = b.toString("latin1", 12, 16);
    if (art === "VP8X") return { typ: "image/webp", breite: b.readUIntLE(24, 3) + 1, hoehe: b.readUIntLE(27, 3) + 1 };
    if (art === "VP8 ") return { typ: "image/webp", breite: b.readUInt16LE(26) & 0x3fff, hoehe: b.readUInt16LE(28) & 0x3fff };
    const bits = b.readUInt32LE(21);
    return { typ: "image/webp", breite: (bits & 0x3fff) + 1, hoehe: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (b.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
    const marke = b[i + 1] ?? 0;
    // Die Abschnitte SOF0 bis SOF15 tragen die Grösse. C4, C8 und CC sind andere Abschnitte.
    if (marke >= 0xc0 && marke <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marke)) return { typ: "image/jpeg", breite: b.readUInt16BE(i + 7), hoehe: b.readUInt16BE(i + 5) };
  }
  return null;
}

/**
 * Das Bild als PNG, neu gezeichnet im Worker von svg-png.ts. So fallen die Metadaten der Datei weg, die den Befund nennen
 * können, und gespeichert ist nie die fremde Datei selbst. null: zu klein, zu gross oder nicht lesbar.
 */
export async function bildAlsPng(daten: Uint8Array): Promise<Uint8Array | null> {
  const bild = bildLesen(daten);
  if (!bild || Math.min(bild.breite, bild.hoehe) < KANTE_MINDESTENS || bild.breite * bild.hoehe > PIXEL_HOECHSTENS) return null;
  const [w, h] = [String(bild.breite), String(bild.hoehe)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image width="${w}" height="${h}" href="data:${bild.typ};base64,${Buffer.from(daten).toString("base64")}"/></svg>`;
  const ergebnis = await svgAlsPng(new TextEncoder().encode(svg), { breite: Math.min(bild.breite, KANTE), laengsteSeite: KANTE });
  return ergebnis.ok ? ergebnis.png : null;
}

/** Fehler, nach denen das Modell einen anderen Weg wählt. */
function dienstFielAus(fehler: unknown): fehler is Error {
  return [KalenderAbrufFehler, Dienstausfall, WebsucheFehler, FormFehler, ZuVieleSuchen].some((F) => fehler instanceof F);
}

export function bildsucheErstellen({
  gateway,
  websuche,
  abrufen = bildAbrufen,
}: {
  gateway: Pick<Gateway, "geformt" | "suchtImWeb">;
  websuche: Pick<WebsucheDienst, "suchdienst" | "einzeln"> | null;
  abrufen?: Bildabruf;
}): Bildsuche {
  return async ({ personId, sessionId, sprache, frage, punkte, ersetzbar, gesehen, abbruch }) => {
    const auftrag = (regeln: string, eintrag: Omit<VerlaufsEintrag, "rolle">, form: string): Auftrag => ({
      personId,
      sessionId,
      zweck: "websuche",
      regeln,
      rahmen: "",
      verlauf: [{ rolle: "person", ...eintrag }],
      form,
      ...(abbruch ? { abbruch } : {}),
    });
    const lernfrage = `<frage>\n${frage}\n</frage>${punkte.length === 0 ? "" : `\n<bewertungspunkte>\n${punkte.map((p) => `- ${p}`).join("\n")}\n</bewertungspunkte>`}`;

    async function imWeb(suchbegriff: string): Promise<Treffer[]> {
      let seiten: string[];
      if (websuche && (await websuche.suchdienst(personId)) !== null) {
        seiten = (await websuche.einzeln(personId, suchbegriff, [], sessionId)).map((q) => q.url);
      } else if ((await gateway.suchtImWeb(personId)) !== null) {
        const fund = await gateway.geformt({ ...auftrag(REGELN_SEITEN, { text: `<suchbegriff>${suchbegriff}</suchbegriff>` }, `{"seiten":["https://…"]}`), websuche: { hoechstens: 3 } }, seitenSchema);
        seiten = fund.seiten.flatMap((s) => weblink(s) ?? []);
      } else return [];
      const gelesen = await Promise.all(
        seiten.slice(0, SEITEN_HOECHSTENS).map(async (seite) => {
          const abruf = await abrufen(seite, "html").catch(() => null);
          return abruf && /html/i.test(abruf.typ) ? bilderDerSeite(dekodieren(abruf.daten, abruf.typ), seite, suchbegriff) : [];
        }),
      );
      // Reihum je Seite eines, damit nicht die erste Seite allein die Plätze füllt.
      return Array.from({ length: BILDER_PRO_SEITE }, (_, i) => gelesen.flatMap((bilder) => bilder[i] ?? [])).flat();
    }

    async function waehlen(suchbegriff: string, treffer: Treffer[]): Promise<(Bildfund & { deutlich: boolean }) | null> {
      const bilder: (Treffer & { png: Uint8Array })[] = [];
      for (let i = 0; i < Math.min(treffer.length, LADEN_HOECHSTENS) && bilder.length < BILDER_HOECHSTENS; i += GLEICHZEITIG) {
        if (abbruch?.aborted) throw new Abgebrochen();
        const geladen = await Promise.all(
          treffer.slice(i, i + GLEICHZEITIG).map(async (t) => {
            const abruf = await abrufen(t.bild, "bild").catch(() => null);
            const png = abruf && (await bildAlsPng(abruf.daten));
            return png ? [{ ...t, png }] : [];
          }),
        );
        bilder.push(...geladen.flat());
      }
      const [erstes, ...weitere] = bilder.map(({ png }) => ({ png }));
      if (!erstes) return null;
      if (abbruch?.aborted) throw new Abgebrochen();
      const text = `${lernfrage}\n${bilder.map((b, i) => `<quelle bild="${String(i + 1)}">\n${b.angaben}\n</quelle>`).join("\n")}\nSprache der Frage: ${sprache}`;
      const wahl = await gateway.geformt(
        auftrag(ersetzbar ? REGELN_WAHL : `${REGELN_WAHL}\n${FRAGE_STEHT_FEST}`, { text, bild: erstes, weitereBilder: weitere }, `{"wahl":2,"deutlich":true,"zeigt":"…","frage":"bleibt"}`),
        wahlSchema,
      );
      const bild = bilder[wahl.wahl - 1];
      const zeigt = wahl.zeigt.trim();
      const fragePasst = wahl.frage === "bleibt";
      if (!bild || zeigt === "" || (!ersetzbar && !fragePasst)) return null;
      return { png: bild.png, fragePasst, deutlich: wahl.deutlich, angaben: { zeigt, quelle: bild.quelle, url: bild.seite, bild: bild.bild, lizenz: bild.lizenz, urheber: bild.urheber, suchbegriff } };
    }

    const web = (websuche !== null && (await websuche.suchdienst(personId)) !== null) || (await gateway.suchtImWeb(personId)) !== null;
    const bekannt = new Set(gesehen.map(bildSchluessel));
    const bisher: string[] = [];
    let liste: Treffer[] = [];
    let suchbegriff = "";
    /** Ein zuverlässiges, aber undeutliches Bild. Die Person bekommt es, wenn kein deutlicheres kommt. */
    let reserve: Bildfund | null = null;

    for (let runde = 0; runde < RUNDEN_HOECHSTENS; runde++) {
      if (abbruch?.aborted) throw new Abgebrochen();
      const auswahl = liste.length === 0 ? "" : `\n<liste>\n${liste.map((t, i) => `${String(i + 1)}. ${t.angaben.replace(/\s+/g, " ").slice(0, 300)}`).join("\n")}\n</liste>`;
      const schritt = await gateway.geformt(
        auftrag(regelnSchritt(web), { text: `${lernfrage}\n<bisher>\n${bisher.join("\n") || "Noch kein Schritt."}\n</bisher>${auswahl}` }, `{"weg":"wikipedia","name":"Basal-cell carcinoma","bilder":[]}`),
        schrittSchema,
      );
      const name = schritt.name.trim().slice(0, 100);
      const { weg } = schritt;
      if (weg === "keines" || (weg !== "ansehen" && name === "")) break;
      let ansehen: Treffer[];
      try {
        if (weg === "ansehen") {
          ansehen = schritt.bilder.flatMap((n) => liste[n - 1] ?? []).slice(0, BILDER_HOECHSTENS);
        } else {
          suchbegriff = name;
          liste = [];
          const { treffer, unterkategorien } = weg !== "web" ? await wikimedia(abrufen, weg, name) : { treffer: web ? await imWeb(name) : [], unterkategorien: [] };
          const neu = treffer.filter((t) => !bekannt.has(bildSchluessel(t.bild)));
          bisher.push(
            `${weg} "${name}": ${String(neu.length)} Bilder${neu.length < treffer.length ? `, dazu ${String(treffer.length - neu.length)}, die die Person schon kennt oder du schon gesehen hast` : ""}.${unterkategorien.length > 0 ? ` Unterkategorien: ${unterkategorien.join(", ")}.` : ""}`,
          );
          // Aus einer langen Liste wählt das Modell nach den Angaben. Eine kurze und die aus dem Web sieht es gleich an.
          if (weg !== "web" && neu.length > BILDER_HOECHSTENS) {
            liste = neu;
            continue;
          }
          ansehen = neu;
        }
        if (ansehen.length === 0) continue;
        const fund = await waehlen(suchbegriff, ansehen);
        if (fund && (fund.deutlich || !web)) return fund;
        reserve ??= fund;
        bisher.push(fund ? "Angesehen: Ein Bild ist zuverlässig, aber undeutlich. Der Code behält es, falls kein deutlicheres kommt." : "Angesehen: keines davon ist zuverlässig.");
        for (const t of ansehen) bekannt.add(bildSchluessel(t.bild));
        liste = liste.filter((t) => !ansehen.includes(t));
      } catch (fehler) {
        if (!dienstFielAus(fehler)) throw fehler;
        bisher.push(`${weg}${name === "" ? "" : ` "${name}"`}: nicht erreichbar.`);
        console.warn(`Bildsuche: ${weg} ausgefallen: ${fehler.message}`);
      }
    }
    return reserve;
  };
}
