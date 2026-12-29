import { describe, expect, test } from "vitest";
import type { Gespraech } from "../src/shared/schemas";
import { LAGE_AM_ANFANG, naechsteLage, nebenstand, type Nebenereignis, type Nebenlage } from "../src/web/nebenlage";

// Ticket 668: was neben dem Lerngespräch offen ist, was sperrt und wohin die Eingabe geht (Tickets 222, 321, 475, 476, 554).

type Nachricht = Partial<Gespraech["nachrichten"][number]> & { id: string; rolle: "person" | "turny" };
type Nebenfrage = NonNullable<Gespraech["nebenfragen"]>[number];

function gespraech(teil: { nachrichten?: Nachricht[]; grobfragen?: Gespraech["grobfragen"]; nebenfragen?: Partial<Nebenfrage>[]; ohneFrage?: true; abgeschlossen?: true } = {}): Gespraech {
  const nachrichten = teil.nachrichten ?? [
    { id: "t1", rolle: "turny" as const },
    { id: "p1", rolle: "person" as const },
    { id: "t2", rolle: "turny" as const },
  ];
  return {
    nachrichten: nachrichten.map((n, i) => ({ text: "Text", sicherheit: null, zeitpunkt: `2026-12-29T10:0${String(i)}:00Z`, ...n })),
    offen: teil.ohneFrage ? null : { art: "lernzielfrage", text: "Was zeigt das EKG?" },
    dokumente: [],
    bewertungen: [],
    grobfragen: teil.grobfragen ?? [],
    hinweise: [],
    nebenfragen: (teil.nebenfragen ?? []) as Nebenfrage[],
    ...(teil.abgeschlossen ? { abschluss: {} as NonNullable<Gespraech["abschluss"]> } : {}),
  };
}
const SESSION = { planmodus: false, frei: false, zwischenfrage: false };
const stand = (lage: Nebenlage, g: Gespraech, session: Partial<typeof SESSION> = {}) => nebenstand(lage, g, { ...SESSION, ...session });
const nach = (...ereignisse: Nebenereignis[]) => ereignisse.reduce(naechsteLage, LAGE_AM_ANFANG);

const grob = (mehr: Partial<Gespraech["grobfragen"][number]>) => gespraech({ grobfragen: [{ nachrichtId: "p1", gewaehlt: null, feinfrage: null, laeuft: false, ...mehr }] });
/** Turny hat zur Nebenfrage zurückgefragt, nach der letzten Eingabe der Person. */
const rueckfrage = gespraech({ nebenfragen: [{ id: "n1", rueckfrage: "Was denkst du?", gedanke: null, zeitpunkt: "2026-12-29T11:00:00Z" }] });
const ruhig = gespraech();

describe("was wartet und wohin die Eingabe geht", () => {
  test("ohne Nebenkontext geht sie ins Lerngespräch, und die Nebenfrage ist möglich", () => {
    expect(stand(LAGE_AM_ANFANG, ruhig)).toEqual({ wartet: null, schliessenGibtFrei: false, imBlock: false, gesperrt: false, feld: null, nebenfrageMoeglich: true });
    expect(nebenstand(LAGE_AM_ANFANG, null, SESSION)).toMatchObject({ wartet: null, gesperrt: false, nebenfrageMoeglich: false });
  });

  test.each([
    ["Planmodus", ruhig, { planmodus: true }, "plan", "plan"],
    ["laufende Abweichung", grob({ gewaehlt: "angst", laeuft: true }), {}, "abweichung", "abweichung"],
    ["Feinfrage", grob({ feinfrage: { text: "Woran liegt es?", vermutungen: [] } }), {}, "fein-p1", "abweichung"],
    ["Grobfrage", grob({}), {}, "grob-p1", null],
  ] as const)("%s sperrt im Block, auch wenn nichts offen ist (Ticket 554)", (_, g, session, wartet, feld) => {
    expect(stand(LAGE_AM_ANFANG, g, session)).toEqual({ wartet, schliessenGibtFrei: false, imBlock: true, gesperrt: true, feld, nebenfrageMoeglich: false });
  });

  test("schreibt die Person im Lerngespräch weiter, wartet die Grobfrage nicht mehr (Ticket 222)", () => {
    const g = { ...grob({}), nachrichten: gespraech({ nachrichten: [{ id: "p1", rolle: "person" }, { id: "p2", rolle: "person" }] }).nachrichten };
    expect(stand(LAGE_AM_ANFANG, g)).toMatchObject({ wartet: null, nebenfrageMoeglich: true });
  });

  test("eine liegengebliebene Rückfrage sperrt nichts, ebenso nach dem Abschluss", () => {
    const alt = gespraech({ nebenfragen: [{ id: "n1", rueckfrage: "Was denkst du?", gedanke: null, zeitpunkt: "2026-12-29T09:00:00Z" }] });
    expect(stand(LAGE_AM_ANFANG, alt).wartet).toBeNull();
    expect(stand(LAGE_AM_ANFANG, gespraech({ abgeschlossen: true }), { planmodus: true }).wartet).toBeNull();
  });

  test("die Nebenfrage gibt es nur an einer Frage und nicht beim freien Lernen", () => {
    expect(stand(LAGE_AM_ANFANG, gespraech({ ohneFrage: true })).nebenfrageMoeglich).toBe(false);
    expect(stand(LAGE_AM_ANFANG, ruhig, { frei: true }).nebenfrageMoeglich).toBe(false);
  });
});

describe("Karte und Nebenfenster", () => {
  const wartet = (g: Gespraech, session: Partial<typeof SESSION> = {}): Nebenereignis => ({ art: "wartet", stand: stand(LAGE_AM_ANFANG, g, session), gespraech: g });
  const fragen: Nebenereignis = { art: "nebenfrage", gespraech: ruhig };

  test("Turnys Rückfrage öffnet die Karte und sperrt, Schliessen gibt frei (Tickets 321 und 475)", () => {
    const offen = nach(wartet(rueckfrage));
    expect(offen).toMatchObject({ karte: { anker: "t2" }, marke: "t2", fenster: "zu" });
    expect(stand(offen, rueckfrage)).toMatchObject({ wartet: "neben-n1", schliessenGibtFrei: true, imBlock: false, gesperrt: true });

    const zu = naechsteLage(offen, { art: "karte_schliessen" });
    expect(stand(zu, rueckfrage).gesperrt).toBe(false);
    // Die Marke bleibt, bis die Person weiterschreibt.
    expect(zu.marke).toBe("t2");
    expect(naechsteLage(zu, { art: "weitergeschrieben" }).marke).toBeNull();
  });

  test("nach dem Schliessen öffnet eine Rückfrage nichts von selbst, der Hinweis schon (Ticket 475)", () => {
    const zu = nach(fragen, { art: "karte_schliessen" }, wartet(rueckfrage));
    expect(zu.karte).toBeNull();
    const wieder = naechsteLage(zu, { art: "hinweis", stand: stand(zu, rueckfrage), gespraech: rueckfrage });
    expect(wieder).toMatchObject({ karte: { anker: "t2" }, geschlossen: false });
  });

  test("eine offene Karte bleibt an ihrer Nachricht", () => {
    const weiter = gespraech({ nachrichten: [{ id: "t2", rolle: "turny" }, { id: "t3", rolle: "turny" }] });
    expect(nach(fragen, { art: "nebenfrage", gespraech: weiter }).karte).toEqual({ anker: "t2" });
  });

  test("der Anker überspringt Nebenkontext und Übersprungenes", () => {
    const g = gespraech({ nachrichten: [{ id: "t1", rolle: "turny" }, { id: "x", rolle: "turny", neben: "plan" }, { id: "p1", rolle: "person", uebersprungen: true }] });
    expect(nach({ art: "nebenfrage", gespraech: g }).karte).toEqual({ anker: "t1" });
  });

  test("angedockt steht die Nebenfrage rechts, bis die Person das Fenster schliesst (Ticket 321)", () => {
    const rechts = nach(fragen, { art: "anheften" });
    expect(rechts).toMatchObject({ karte: null, fenster: "normal" });
    expect(naechsteLage(rechts, fragen).karte).toBeNull();
    expect(naechsteLage(rechts, wartet(rueckfrage)).karte).toBeNull();
    const zu = naechsteLage(rechts, { art: "fenster", groesse: "zu" });
    expect(naechsteLage(zu, fragen)).toMatchObject({ karte: { anker: "t2" }, fenster: "zu" });
  });

  test("was im Block wartet, öffnet weder Karte noch Fenster (Ticket 554)", () => {
    expect(nach(wartet(ruhig, { planmodus: true }))).toEqual(LAGE_AM_ANFANG);
    expect(nach(wartet(grob({})))).toEqual(LAGE_AM_ANFANG);
  });

  test("das grosse Fenster macht Viewer und Reiter Platz, ein normales bleibt (Ticket 476)", () => {
    expect(nach({ art: "fenster", groesse: "gross" }, { art: "platz_machen" }).fenster).toBe("normal");
    expect(nach({ art: "platz_machen" }).fenster).toBe("zu");
  });
});

describe("Zwischenfrage im Nebenfenster (Ticket 222)", () => {
  const da: Nebenereignis = { art: "zwischenfrage", da: true, stand: stand(LAGE_AM_ANFANG, ruhig) };
  const weg: Nebenereignis = { ...da, da: false };

  test("sie öffnet das Fenster und schliesst es, wenn sie ungenutzt verschwindet", () => {
    expect(nach(da).fenster).toBe("normal");
    expect(nach(da, weg).fenster).toBe("zu");
  });

  test("das Fenster bleibt offen, wenn die Person es stellte oder schon offen hatte", () => {
    expect(nach(da, { art: "fenster", groesse: "gross" }, weg).fenster).toBe("gross");
    expect(nach({ art: "fenster", groesse: "normal" }, da, weg).fenster).toBe("normal");
  });

  test("behalten sperrt sie bei offenem Fenster, geschlossen geht es mit der Lernfrage weiter (Ticket 475)", () => {
    const offen = nach(da);
    expect(stand(offen, ruhig, { zwischenfrage: true })).toMatchObject({ wartet: "zwischen", gesperrt: true });
    expect(stand(naechsteLage(offen, { art: "fenster", groesse: "zu" }), ruhig, { zwischenfrage: true }).gesperrt).toBe(false);
  });
});
