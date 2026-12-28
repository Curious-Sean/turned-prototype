import type { InhaltEintrag, Planung, PlanungLerntermin, PlanungTeil, PlanungZeit, Termin, TerminArt } from "./schemas";
import { isoDatum, letzterTag, plusTage, tageBis } from "./termine";

// Planung, Ticket 583 (04-oberflaeche.md, "Planung", entschieden am 27.12.2026 vom Gründer): Der Vorschlag für
// Lerntermine und der Vergleich der Stunden sind gerechnet, ohne Modell. Gerechnet wird in halben Stunden.

/**
 * Diese Termine beenden die Planung ihres Themas: jede Art ausser dem Lerntermin (Ticket 594, entschieden am 27.12.2026
 * vom Gründer).
 */
export const PLANUNG_TERMINARTEN: readonly TerminArt[] = ["pruefung", "abgabe", "meilenstein", "uebrige"];

const STUNDEN_JE_TAG = 24;
const SLOTS_JE_TAG = 48;

/**
 * Vorauswahl, bis die Person etwas anderes wählt: frei von 8 bis 22 Uhr, höchstens zwei Stunden am Tag (Ticket 595,
 * entschieden am 27.12.2026 vom Gründer).
 */
export const STANDARD_ZEIT: PlanungZeit = {
  von: null,
  bis: null,
  gesperrt: Array.from({ length: 7 * STUNDEN_JE_TAG }, (_, i) => i).filter((i) => i % STUNDEN_JE_TAG < 8 || i % STUNDEN_JE_TAG >= 22),
  maxStunden: 2,
  ausnahmen: [],
  reserve: true,
};

/** Anteil der Lernzeit, der als Reserve dazukommt (Ticket 598, gewünscht am 27.12.2026 vom Gründer). */
const RESERVE = 0.2;

/** Auf Zehntelstunden: Halbe Stunden mal 20 Prozent geben immer Zehntel, nur nicht in Gleitkommazahlen. */
function zehntel(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Ohne Termin und ohne gewähltes Ende reicht die Planung so weit. */
const TAGE_OHNE_TERMIN = 28;

/** Wochentag ab Montag, 0 bis 6. */
function wochentag(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

function minuten(uhrzeit: string): number {
  const [h = 0, m = 0] = uhrzeit.split(":").map(Number);
  return h * 60 + m;
}

/** Anfang des halbstündigen Slots als hh:mm. Das Ende des Tages heisst 23:59, weil 24:00 keine Uhrzeit ist. */
function uhrzeit(slot: number): string {
  if (slot >= SLOTS_JE_TAG) return "23:59";
  return `${String(Math.floor(slot / 2)).padStart(2, "0")}:${slot % 2 === 0 ? "00" : "30"}`;
}

/** Ob der Lerntermin eine gesperrte Stunde berührt oder an einem Tag liegt, an dem die Person gar nicht lernt. */
export function inGesperrterZeit(zeit: PlanungZeit, l: Pick<PlanungLerntermin, "datum" | "uhrzeit" | "endeUhrzeit">): boolean {
  if (hoechstens(zeit, l.datum) === 0) return true;
  const beginn = wochentag(l.datum) * STUNDEN_JE_TAG;
  const letzte = Math.floor((minuten(l.endeUhrzeit) - 1) / 60);
  return zeit.gesperrt.some((g) => g >= beginn + Math.floor(minuten(l.uhrzeit) / 60) && g <= beginn + letzte);
}

/** Höchststunden an diesem Tag. Ohne Grenze der ganze Tag. */
function hoechstens(zeit: PlanungZeit, datum: string): number {
  return zeit.ausnahmen.find((a) => a.datum === datum)?.stunden ?? zeit.maxStunden ?? STUNDEN_JE_TAG;
}

/** Ob die Person mindestens eine Stunde der Woche freigegeben hat. */
export function etwasFrei(zeit: PlanungZeit | null): boolean {
  return zeit !== null && new Set(zeit.gesperrt).size < 7 * STUNDEN_JE_TAG;
}

/** Der letzte Termin des Themas ab `heute`. An ihm endet das Lernen für das Thema. */
export function zieltermin(termine: Termin[], themaId: string, heute: string): Termin | null {
  return (
    termine
      .filter((t) => t.themaId === themaId && PLANUNG_TERMINARTEN.includes(t.art) && letzterTag(t) >= heute)
      .sort((a, b) => letzterTag(b).localeCompare(letzterTag(a)))[0] ?? null
  );
}

/**
 * Der Tag, vor dem das Lernen für diesen Termin endet: sein Anfang. Läuft eine Spanne schon, etwa ein Kurs über mehrere
 * Wochen, ist es ihr letzter Tag, sonst bliebe keine Lernzeit (Ticket 594, entschieden nach Rückfrage bei Fable).
 */
export function lernende(t: Termin, heute: string): string {
  return t.datum <= heute ? letzterTag(t) : t.datum;
}

/** Vergleich der Stunden bis zu einem Tag. */
export interface PlanungBilanz {
  /** Lernzeit nach der Schätzung der Person. */
  lernen: number;
  /** Reserve dazu, null, wenn sie ausgeschaltet ist. Sie wird kein Lerntermin (Ticket 598). */
  reserve: number;
  /** Lernzeit und Reserve. */
  noetig: number;
  frei: number;
  /** Stunden der Lernzeit, die keinen Platz haben. */
  fehlt: number;
  /** Stunden der Reserve, die keinen Platz haben. */
  reserveFehlt: number;
}

/** Über alle gewählten Themen. `frei` reicht bis zum Ende des Zeitraums. */
export interface PlanungLage extends PlanungBilanz {
  /** Je Zieltermin, frühester zuerst: alle Themen, die bis dahin fertig sein müssen. */
  jeTermin: (PlanungBilanz & { termin: Termin; ende: string })[];
  von: string;
  bis: string;
  vorschlag: Omit<PlanungLerntermin, "name">[];
}

/** Ein Tag der Planung mit den freien Slots, die noch keiner nutzt, und dem, was die Höchststunden noch zulassen. */
interface Tag {
  datum: string;
  frei: boolean[];
  rest: number;
}

/** Wie viele Slots an diesem Tag noch gehen. */
function platz(tag: Tag): number {
  return Math.min(tag.rest, tag.frei.filter(Boolean).length);
}

/** Nimmt bis zu `anzahl` Slots, möglichst am Stück: die früheste Lücke, die reicht, sonst die grösste. */
function nehmen(tag: Tag, anzahl: number): { von: number; bis: number }[] {
  const stuecke: { von: number; bis: number }[] = [];
  let offen = Math.min(anzahl, platz(tag));
  while (offen > 0) {
    const luecken: { von: number; laenge: number }[] = [];
    for (let i = 0; i < SLOTS_JE_TAG; i++) {
      if (!tag.frei[i]) continue;
      const letzte = luecken.at(-1);
      if (letzte && letzte.von + letzte.laenge === i) letzte.laenge++;
      else luecken.push({ von: i, laenge: 1 });
    }
    const gesucht = offen;
    const luecke = luecken.find((l) => l.laenge >= gesucht) ?? luecken.sort((a, b) => b.laenge - a.laenge)[0];
    if (!luecke) break;
    const laenge = Math.min(offen, luecke.laenge);
    tag.frei.fill(false, luecke.von, luecke.von + laenge);
    tag.rest -= laenge;
    offen -= laenge;
    stuecke.push({ von: luecke.von, bis: luecke.von + laenge });
  }
  return stuecke;
}

/** Etwas mit Datum und Uhrzeit, das Zeit belegt: ein eigener oder externer Termin oder ein eingeplantes Todo. */
export type Belegung = Pick<Termin, "datum" | "uhrzeit" | "endeDatum" | "endeUhrzeit">;

/** Die eingeplanten Zeiten der Todos, die noch nicht erledigt sind. Die Fälligkeit allein belegt nichts. */
export function todoBelegungen(eintraege: InhaltEintrag[]): Belegung[] {
  return eintraege.flatMap(({ todo }) =>
    todo?.anfang && todo.zustand !== "erledigt"
      ? [{ datum: todo.anfang, uhrzeit: todo.anfangUhrzeit, endeDatum: todo.ende, endeUhrzeit: todo.endeUhrzeit }]
      : [],
  );
}

/** Sperrt die Slots, auf denen `b` liegt. Ohne Ende gilt eine Stunde, auch über Mitternacht. Ganztägiges belegt nichts. */
function belegen(tage: Tag[], von: string, b: Belegung): void {
  if (b.uhrzeit === null) return;
  // Minuten seit dem Anfang des ersten Tages der Planung.
  const amTag = (datum: string, min: number) => tageBis(datum, von) * 24 * 60 + min;
  const anfang = amTag(b.datum, minuten(b.uhrzeit));
  const mehrtaegig = b.endeDatum !== null && b.endeDatum > b.datum;
  const ende = b.endeUhrzeit ? amTag(letzterTag(b), minuten(b.endeUhrzeit)) : mehrtaegig ? amTag(letzterTag(b), 24 * 60) : anfang + 60;
  const bis = Math.min(Math.ceil(ende / 30), tage.length * SLOTS_JE_TAG);
  for (let s = Math.max(0, Math.floor(anfang / 30)); s < bis; s++) {
    const tag = tage[Math.floor(s / SLOTS_JE_TAG)];
    if (tag) tag.frei[s % SLOTS_JE_TAG] = false;
  }
}

/**
 * Vergleicht nötige mit freien Stunden und schlägt Lerntermine vor. Das Thema mit dem frühesten Zieltermin kommt zuerst
 * dran; seine Lerntermine liegen verteilt über die Tage bis zum Tag vor dem Termin. So bleibt nur Zeit unverplant, die
 * es bis dahin wirklich nicht gibt. Ein Thema ohne Termin hat Zeit bis zum Ende des Zeitraums. `andere` sind Termine
 * aus externen Kalendern und eingeplante Todos, sie belegen Zeit wie eigene Termine (Ticket 594).
 */
export function planungRechnen(planung: Planung, alleTermine: Termin[], andere: Belegung[], jetzt: Date): PlanungLage {
  const zeit = planung.zeit ?? STANDARD_ZEIT;
  const heute = isoDatum(jetzt);
  // Künftige Lerntermine der Planung ersetzt der neue Vorschlag, sie belegen darum nichts.
  const eigene = new Set(planung.lerntermine);
  const termine = alleTermine.filter((t) => !eigene.has(t.id));
  const teile = planung.teile
    .filter((t): t is PlanungTeil & { stunden: number } => t.stunden !== null)
    .map((t) => {
      const termin = zieltermin(termine, t.themaId, heute);
      // Der Tag des Termins selbst zählt nicht mehr zur Lernzeit.
      return { ...t, termin, grenze: termin && lernende(termin, heute) };
    });

  const von = zeit.von !== null && zeit.von > heute ? zeit.von : heute;
  const spaetester = teile.flatMap((t) => (t.grenze ? [t.grenze] : [])).sort().at(-1);
  // Ohne gewähltes Ende, oder wenn es vorbei ist, bis zum Tag vor dem spätesten Termin.
  const bis = zeit.bis !== null && zeit.bis >= heute ? zeit.bis : isoDatum(spaetester ? plusTage(new Date(`${spaetester}T00:00:00`), -1) : plusTage(new Date(`${von}T00:00:00`), TAGE_OHNE_TERMIN));
  const jetztSlot = Math.ceil((jetzt.getHours() * 60 + jetzt.getMinutes() + 1) / 30);

  const gesperrt = new Set(zeit.gesperrt);
  const tage: Tag[] = [];
  // Ein Zeitraum von mehr als zwei Jahren ist ein Tippfehler im Datum.
  const anzahl = Math.min(730, tageBis(bis, von) + 1);
  for (let i = 0; i < anzahl; i++) {
    const datum = isoDatum(plusTage(new Date(`${von}T00:00:00`), i));
    const beginn = wochentag(datum) * STUNDEN_JE_TAG;
    const frei = Array.from(
      { length: SLOTS_JE_TAG },
      (_, s) => !gesperrt.has(beginn + Math.floor(s / 2)) && (datum !== heute || s >= jetztSlot),
    );
    tage.push({ datum, frei, rest: hoechstens(zeit, datum) * 2 });
  }
  for (const b of [...termine, ...andere]) belegen(tage, von, b);
  const freiVor = (grenze: string | null) => tage.filter((t) => grenze === null || t.datum < grenze).reduce((n, t) => n + platz(t), 0) / 2;

  teile.sort((a, b) => (a.grenze ?? "9999").localeCompare(b.grenze ?? "9999"));
  const bilanz = (lernen: number, frei: number): PlanungBilanz => {
    const reserve = zeit.reserve ? zehntel(lernen * RESERVE) : 0;
    const noetig = zehntel(lernen + reserve);
    const fehlt = Math.max(0, lernen - frei);
    return { lernen, reserve, noetig, frei, fehlt, reserveFehlt: zehntel(Math.max(0, noetig - frei) - fehlt) };
  };
  const jeTermin: PlanungLage["jeTermin"] = [];
  for (const { termin, grenze } of teile) {
    if (!termin || !grenze || jeTermin.some((j) => j.termin.id === termin.id)) continue;
    const lernen = teile.filter((t) => (t.grenze ?? "9999") <= grenze).reduce((n, t) => n + t.stunden, 0);
    jeTermin.push({ termin, ende: grenze, ...bilanz(lernen, freiVor(grenze)) });
  }
  const gesamt = bilanz(teile.reduce((n, t) => n + t.stunden, 0), freiVor(null));
  // Bis zu einem frühen Termin kann mehr fehlen als über den ganzen Zeitraum.
  const luecke = Math.max(...[gesamt, ...jeTermin].map((b) => b.fehlt + b.reserveFehlt));

  const vorschlag: PlanungLage["vorschlag"] = [];
  let fehlt = 0;
  for (const teil of teile) {
    const g = teil.grenze;
    const moeglich = tage.filter((t) => g === null || t.datum < g);
    let offen = teil.stunden * 2;
    const eintragen = (tag: Tag, wunsch: number) => {
      for (const s of nehmen(tag, wunsch)) {
        offen -= s.bis - s.von;
        vorschlag.push({ themaId: teil.themaId, datum: tag.datum, uhrzeit: uhrzeit(s.von), endeUhrzeit: uhrzeit(s.bis) });
      }
    };
    // Erst gleichmässig verteilt, mindestens eine Stunde am Stück, dann füllt der Rest die Tage mit dem meisten Platz.
    const offeneTage = moeglich.filter((t) => platz(t) > 0);
    const jeTag = Math.max(2, Math.ceil(offen / Math.max(1, offeneTage.length)));
    const mal = Math.ceil(offen / jeTag);
    for (let i = 0; i < mal && offeneTage.length > 0; i++) {
      const tag = offeneTage[mal === 1 ? 0 : Math.round((i * (offeneTage.length - 1)) / (mal - 1))];
      if (tag) eintragen(tag, Math.min(jeTag, offen));
    }
    while (offen > 0) {
      const tag = moeglich.reduce<Tag | null>((bester, t) => (platz(t) > (bester ? platz(bester) : 0) ? t : bester), null);
      if (!tag) break;
      eintragen(tag, Math.min(2, offen));
    }
    fehlt += offen / 2;
  }
  vorschlag.sort((a, b) => a.datum.localeCompare(b.datum) || a.uhrzeit.localeCompare(b.uhrzeit));
  return { ...gesamt, fehlt, reserveFehlt: Math.max(0, zehntel(luecke - fehlt)), jeTermin, von, bis, vorschlag };
}
