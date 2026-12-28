import { useEffect, useRef, useState } from "react";
import {
  TAGEBUCH_STUFEN,
  type InhaltEintrag,
  type Sprache,
  type TagebuchAendern,
  type TagebuchAntworten,
  type TagebuchArt,
  type TagebuchBlatt,
  type TagebuchStufe,
} from "../shared/schemas";
import { isoDatum, kalenderwoche, plusTage } from "../shared/termine";
import type { Schluessel } from "../shared/woerterbuch";
import { inhalteLaden, inPapierkorbLegen, tagebuchLaden, tagebuchSpeichern } from "./api";
import { Fehlermeldung } from "./Meldefenster";
import { Loeschen } from "./Loeschen";
import { Icon } from "./Icon";
import { useSelbstspeicher } from "./selbstspeicher";
import { useSprache, useT } from "./sprache";
import { minutenText } from "./themenstand";

// Tagebuch, Ticket 582 (04-oberflaeche.md, "Tagebuch"): Rückblick auf einen Tag oder eine Woche. Dasselbe Formular steht
// unter der Heatmap (Ticket 601) und unter Inhalte. Nichts davon geht an ein Modell.

type T = ReturnType<typeof useT>;

/** Ein Tag oder eine Woche, bei der Woche nennt `datum` ihren Montag. */
export interface TagebuchWahl {
  art: TagebuchArt;
  datum: string;
}

const LEER: TagebuchAntworten = { stufe: null, satz: "", prioritaeten: "", fokus: "", gelungen: "", hindernis: "", vorhaben: "" };

/** Die Fragen der Woche in der Reihenfolge des Gründers. */
const FRAGEN_WOCHE = ["fokus", "gelungen", "hindernis", "vorhaben"] as const;

export function stufeText(t: T, stufe: TagebuchStufe): string {
  return t(`tagebuch.stufe.${String(stufe) as `${TagebuchStufe}`}`);
}

/** "Mittwoch, 2. Dezember 2026" oder "Woche 49, 30. November bis 6. Dezember 2026". */
export function tagebuchTitel(t: T, sprache: Sprache, { art, datum }: TagebuchWahl): string {
  const tag = new Date(`${datum}T00:00:00`);
  const lang = new Intl.DateTimeFormat(sprache === "de" ? "de-CH" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
  if (art === "tag") return `${new Intl.DateTimeFormat(sprache, { weekday: "long" }).format(tag)}, ${lang.format(tag)}`;
  const kurz = new Intl.DateTimeFormat(sprache === "de" ? "de-CH" : "en-GB", { day: "numeric", month: "long" });
  return t("tagebuch.woche_titel", { nr: String(kalenderwoche(datum)), von: kurz.format(tag), bis: lang.format(plusTage(tag, 6)) });
}

/** Der Eintrag mit Tag oder Woche und Stufe als Titel, für die Liste und die Suche (Ticket 587). Andere Arten bleiben gleich. */
export function mitTagebuchTitel(t: T, sprache: Sprache, e: InhaltEintrag): InhaltEintrag {
  if (!e.tagebuch) return e;
  const stufe = e.tagebuch.stufe === null ? "" : stufeText(t, e.tagebuch.stufe);
  return { ...e, titel: [tagebuchTitel(t, sprache, e.tagebuch), stufe].filter(Boolean).join(" · ") };
}

/** Ob das Tagebuch einen Eintrag zu diesem Tag oder dieser Woche hat. */
export function eintragZu(eintraege: InhaltEintrag[], art: TagebuchArt, datum: string): InhaltEintrag["tagebuch"] {
  return eintraege.find((e) => e.tagebuch?.art === art && e.tagebuch.datum === datum)?.tagebuch;
}

/** Alle Einträge der Person, für die Marken der Heatmap. Lädt neu, wenn `stand` sich ändert. */
export function useTagebuch(stand: number): InhaltEintrag[] {
  const [eintraege, setEintraege] = useState<InhaltEintrag[]>([]);
  useEffect(() => {
    let gueltig = true;
    void inhalteLaden("tagebuch").then((e) => {
      if (gueltig && e.ok) setEintraege(e.wert);
    });
    return () => {
      gueltig = false;
    };
  }, [stand]);
  return eintraege;
}

/** Was der Code zum Tag oder zur Woche zählt: "20 Minuten, 1 Session, 12 Karten". Was null ist, fehlt. */
function ueberblickText(t: T, u: TagebuchBlatt["ueberblick"]): string {
  const teile = (["minuten", "sessions", "karten", "gefestigt"] as const)
    .filter((was) => u[was] > 0)
    .map((was) => t(`tagebuch.${was}${u[was] === 1 ? "_eins" : ""}` as Schluessel, { n: String(u[was]) }));
  return teile.length > 0 ? teile.join(", ") : t("tagebuch.nichts_gelernt");
}

/**
 * Die Fragen zu einem Tag oder einer Woche mit dem gerechneten Überblick darüber. Jede Antwort ist freiwillig und
 * speichert sich selbst. Mit `key` aus Art und Datum einsetzen, damit ein anderer Tag neu lädt.
 */
export function TagebuchFormular(props: TagebuchWahl & {
  /** Ein Eintrag ist gespeichert oder im Papierkorb. */
  geaendert: () => void;
  geloescht: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const { art, datum } = props;
  const [blatt, setBlatt] = useState<TagebuchBlatt | null>(null);
  const [antworten, setAntworten] = useState<TagebuchAntworten>(LEER);
  const [stand, setStand] = useState<"laedt" | "ruhig" | "gespeichert" | "fehler" | "lade_fehler">("laedt");
  /** Zählt das Löschen, danach steht das Formular leer da. */
  const [geleert, setGeleert] = useState(0);
  const geaendert = useRef(props.geaendert);
  geaendert.current = props.geaendert;

  useEffect(() => {
    let gueltig = true;
    void tagebuchLaden(art, datum).then((e) => {
      if (!gueltig) return;
      if (!e.ok) {
        setStand("lade_fehler");
        return;
      }
      setBlatt(e.wert);
      setAntworten({ ...LEER, ...e.wert.eintrag });
      setStand("ruhig");
    });
    return () => {
      gueltig = false;
    };
  }, [art, datum, geleert]);

  const speicher = useSelbstspeicher<TagebuchAendern>(async (aenderung, verlassen) => {
    const e = await tagebuchSpeichern(art, datum, aenderung, verlassen);
    setStand(e.ok ? "gespeichert" : "fehler");
    if (e.ok) geaendert.current();
    return e.ok;
  });

  const aendern = (aenderung: TagebuchAendern) => {
    setAntworten((alt) => ({ ...alt, ...aenderung }));
    speicher.vormerken(aenderung);
  };

  if (stand === "lade_fehler") return <Fehlermeldung text={t("fehler.allgemein")} />;
  if (!blatt) return null;

  const feld = (was: Exclude<keyof TagebuchAntworten, "stufe">, name: string, sichtbar = true) => (
    <label className="tagebuch-frage">
      <span className={sichtbar ? undefined : "nur-vorlesen"}>{name}</span>
      <textarea
        rows={2}
        maxLength={was === "satz" ? 500 : 4000}
        value={antworten[was]}
        placeholder={was === "satz" ? t("tagebuch.satz") : undefined}
        onChange={(e) => {
          aendern({ [was]: e.target.value });
        }}
      />
    </label>
  );
  const hatEintrag = antworten.stufe !== null || Object.values(antworten).some((x) => typeof x === "string" && x.trim() !== "");
  const stufen = blatt.tage.flatMap(({ datum: d, stufe }) => (stufe === null ? [] : [{ d, stufe }]));
  const wochentag = new Intl.DateTimeFormat(sprache, { weekday: "short" });

  return (
    <section className="tagebuch" aria-label={t(`tagebuch.rueckblick_${art}`)}>
      <div className="tagebuch-kopf">
        <span className="tagebuch-titel">{t(`tagebuch.rueckblick_${art}`)}</span>
        {stand === "gespeichert" && <span className="klein leise">{t("notiz.gespeichert")}</span>}
      </div>
      {stand === "fehler" && <Fehlermeldung als="span" text={t("notiz.fehler_speichern")} />}
      <div className="tagebuch-ueberblick">
        <span>{ueberblickText(t, blatt.ueberblick)}</span>
        {blatt.themen.length > 0 && (
          <ul aria-label={t("tagebuch.je_thema")}>
            {blatt.themen.map((x) => (
              <li key={x.name ?? ""}>
                <span>{x.name ?? t("lernziel.ohne_thema")}</span>
                <span>{minutenText(x.minuten)}</span>
              </li>
            ))}
          </ul>
        )}
        {stufen.length > 0 && (
          <ul aria-label={t("tagebuch.stufen")}>
            {stufen.map(({ d, stufe }) => (
              <li key={d}>
                <span>{wochentag.format(new Date(`${d}T00:00:00`))}</span>
                <span>{stufeText(t, stufe)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {art === "tag" ? (
        <>
          <div className="tagebuch-frage" role="group" aria-label={t("tagebuch.frage.stufe")}>
            <span>{t("tagebuch.frage.stufe")}</span>
            <div className="wahl tagebuch-stufen">
              {TAGEBUCH_STUFEN.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={antworten.stufe === s ? "an" : undefined}
                  aria-pressed={antworten.stufe === s}
                  onClick={() => {
                    // Nochmals antippen nimmt die Stufe zurück, denn auch sie ist freiwillig.
                    aendern({ stufe: antworten.stufe === s ? null : s });
                  }}
                >
                  {stufeText(t, s)}
                </button>
              ))}
            </div>
          </div>
          {feld("satz", t("tagebuch.satz"), false)}
          {(blatt.prioritaeten.trim() !== "" || antworten.prioritaeten !== "") && (
            <>
              {blatt.prioritaeten.trim() !== "" && (
                <div className="tagebuch-prioritaeten">
                  <span className="klein leise">{t("tagebuch.deine_prioritaeten")}</span>
                  <span>{blatt.prioritaeten}</span>
                </div>
              )}
              {feld("prioritaeten", t("tagebuch.frage.prioritaeten"))}
            </>
          )}
        </>
      ) : (
        FRAGEN_WOCHE.map((was) => <div key={was}>{feld(was, t(`tagebuch.frage.${was}`))}</div>)
      )}
      <div className="tagebuch-fuss">
        {hatEintrag && (
          <Loeschen
            nurIcon
            frage="tagebuch.loeschen_frage"
            loeschen={async () => {
              // Erst das Offene speichern, damit es mit in den Papierkorb kommt.
              await speicher.speichern();
              const aktuell = await tagebuchLaden(art, datum);
              if (!aktuell.ok) return aktuell;
              return aktuell.wert.eintrag ? inPapierkorbLegen("tagebuch", aktuell.wert.eintrag.id) : { ok: true, wert: null };
            }}
            geloescht={() => {
              setGeleert((n) => n + 1);
              props.geaendert();
              props.geloescht();
            }}
          />
        )}
      </div>
    </section>
  );
}

/** Ein Tagebucheintrag unter Inhalte, geöffnet wie eine Notiz. */
export function TagebuchSeite(props: TagebuchWahl & { geaendert: () => void; geloescht: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  return (
    <main className="start tagebuch-seite">
      <h1>{tagebuchTitel(t, sprache, props)}</h1>
      <TagebuchFormular {...props} />
    </main>
  );
}

/** Der Montag der Woche, in der `iso` liegt. */
export function montagVon(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return isoDatum(plusTage(d, -((d.getDay() + 6) % 7)));
}

/**
 * Ticket 601, entschieden am 27.12.2026 vom Gründer: Der Rückblick klappt unter der Heatmap auf statt im Kalender.
 * Oben wechselt die Person zwischen Tag und Woche, die Pfeile gehen einen Schritt zurück oder vor, höchstens bis `heute`.
 */
export function RueckblickKasten(props: {
  wahl: TagebuchWahl;
  heute: string;
  waehlen: (wahl: TagebuchWahl | null) => void;
  geaendert: () => void;
  geloescht: () => void;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const { wahl, heute, waehlen } = props;
  const kasten = useRef<HTMLDivElement>(null);
  useEffect(() => {
    kasten.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const verschoben = (schritt: number) =>
    isoDatum(plusTage(new Date(`${wahl.datum}T00:00:00`), schritt * (wahl.art === "tag" ? 1 : 7)));
  const wechseln = (art: TagebuchArt) => {
    if (art === wahl.art) return;
    if (art === "woche") waehlen({ art, datum: montagVon(wahl.datum) });
    // Aus der laufenden Woche führt "Tag" zu heute, sonst zu ihrem Montag.
    else waehlen({ art, datum: montagVon(heute) === wahl.datum ? heute : wahl.datum });
  };
  const symbol = (name: "chevron_left" | "chevron_right" | "close", text: string, tun: () => void, aus = false) => (
    <button type="button" className="symbol" title={text} aria-label={text} disabled={aus} onClick={tun}>
      <Icon name={name} groesse={20} />
    </button>
  );
  return (
    <div className="rueckblick-kasten" ref={kasten}>
      <div className="rueckblick-kopf">
        <div className="wahl" role="radiogroup" aria-label={t("tagebuch.ansicht")}>
          {(["tag", "woche"] as const).map((art) => (
            <button key={art} type="button" role="radio" aria-checked={art === wahl.art} className={art === wahl.art ? "an" : undefined} onClick={() => { wechseln(art); }}>
              {t(art === "tag" ? "tagebuch.ein_tag" : "tagebuch.eine_woche")}
            </button>
          ))}
        </div>
        {symbol("chevron_left", t("kalender.zurueck"), () => { waehlen({ ...wahl, datum: verschoben(-1) }); })}
        {symbol("chevron_right", t("kalender.weiter"), () => { waehlen({ ...wahl, datum: verschoben(1) }); }, verschoben(1) > heute)}
        {symbol("close", t("kalender.schliessen"), () => { waehlen(null); })}
      </div>
      <strong>{tagebuchTitel(t, sprache, wahl)}</strong>
      <TagebuchFormular key={`${wahl.art}-${wahl.datum}`} {...wahl} geaendert={props.geaendert} geloescht={props.geloescht} />
    </div>
  );
}
