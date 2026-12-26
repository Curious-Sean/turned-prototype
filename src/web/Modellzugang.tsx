import { useState, type SyntheticEvent } from "react";
import { anbieterSchema, claudeCodeModellSchema, type Anbieter, type ClaudeCodeCli, type ClaudeCodeModell, type Dienst, type DienstschluesselStand, type Modellzugang, type StandardModell } from "../shared/schemas";
import { claudeCodeAusschalten, claudeCodeSpeichern, dienstschluesselLoeschen, dienstschluesselSpeichern, modellzugangLaden, modellzugangLoeschen, modellzugangSpeichern } from "./api";
import { Icon } from "./Icon";
import { ANBIETERNAME, anbietername, Modellwahl } from "./Modellwahl";
import { useT } from "./sprache";
import { STATION_ICON, Weg, type Station } from "./Weg";

/** Meldet einer offenen Session, dass ein anderes Modell gilt. Davon hängt ab, ob sie Bilder annimmt (Ticket 264). */
export const MODELL_GEWECHSELT = "turned:modell-gewechselt";

/**
 * Ticket 332, entschieden am 21.12.2026 vom Gründer: Bereich "Modelle und Schlüssel" der Einstellungen mit derselben
 * Übersicht wie die Verwaltung (Ticket 318), ohne Monitoring. Ein Klick auf eine Station zeigt darunter ihre Tafel. Jede
 * Station zeigt die Wahl der Verwaltung als Standard, bis die Person einen eigenen Schlüssel speichert. "Zurück zum
 * Standard" löscht ihn nach einer Rückfrage.
 */
export function Modellbereich(props: {
  zugang: Modellzugang;
  geaendert: (neu: Modellzugang) => void;
  dienste: DienstschluesselStand;
  diensteGeaendert: (neu: DienstschluesselStand) => void;
}) {
  const t = useT();
  const [station, setStation] = useState<Station>("sprach");
  const { zugang, dienste } = props;
  /** Eine Station ist an, wenn ein Schlüssel gilt: der eigene oder der von turned. */
  const an = (s: Station) =>
    s === "sprach" ? zugang.stand.modus !== "turned" || zugang.standard?.schluessel === true : dienste[s] !== null || dienste.vorgabe[s];
  const zweck = station === "sprach" ? t("modellzugang.einleitung") : t(`${TEXTE[station]}.einleitung`);
  return (
    <>
      <span className="klein leise">{t("modellzugang.weg_einleitung")}</span>
      <Weg an={an} gewaehlt={station} waehlen={setStation} />
      <section className="admin-tafel einstellungen-tafel" aria-label={t(`modelle.station.${station}.name`)}>
        <div>
          <h3>
            <Icon name={STATION_ICON[station]} groesse={20} />
            {t(`modelle.station.${station}.name`)}
          </h3>
          <span className="klein leise">{zweck}</span>
        </div>
        {station === "sprach" ? (
          <>
            {zugang.claudeCode && <ClaudeCode cli={zugang.claudeCode} zugang={zugang} geaendert={props.geaendert} />}
            {/* Läuft Turny über Claude Code, gilt kein Schlüssel. */}
            {zugang.stand.modus !== "claudeCode" && <Sprachmodelle zugang={zugang} geaendert={props.geaendert} />}
          </>
        ) : (
          <Dienstschluesselbereich key={station} dienst={station} stand={dienste} geaendert={props.diensteGeaendert} inTafel />
        )}
      </section>
    </>
  );
}

/** Eigennamen der Modelle, in jeder Sprache gleich. */
const CLAUDE_MODELL: Record<ClaudeCodeModell, string> = { opus: "Claude Opus", sonnet: "Claude Sonnet", haiku: "Claude Haiku", fable: "Claude Fable" };

/**
 * Ticket 466, ADR 0012: Turny über die Claude Code CLI, wie bei LearnHarness. Nur für Administratoren. Der Bereich sagt, ob
 * turned die CLI gefunden hat, und schaltet sie ein und aus. Angemeldet wird ausserhalb von turned, in Claude Code selbst.
 */
function ClaudeCode(props: { cli: ClaudeCodeCli; zugang: Modellzugang; geaendert: (neu: Modellzugang) => void }) {
  const t = useT();
  const { cli } = props;
  const stand = props.zugang.stand.modus === "claudeCode" ? props.zugang.stand : null;
  const [gut, setGut] = useState<ClaudeCodeModell>(stand?.gut ?? "opus");
  const [guenstig, setGuenstig] = useState<ClaudeCodeModell>(stand?.guenstig ?? "haiku");
  const [laeuft, setLaeuft] = useState<"speichern" | "anderes" | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);

  async function ausfuehren(art: "speichern" | "anderes", aufruf: () => ReturnType<typeof modellzugangLaden>) {
    setLaeuft(art);
    setMeldung(null);
    const ergebnis = await aufruf();
    setLaeuft(null);
    if (!ergebnis.ok) {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
      return;
    }
    props.geaendert(ergebnis.wert);
    window.dispatchEvent(new Event(MODELL_GEWECHSELT));
  }

  const wahl = (art: "gut" | "guenstig", wert: ClaudeCodeModell, waehlen: (m: ClaudeCodeModell) => void) => (
    <Modellwahl
      bezeichnung={t(`modelle.sprach.${art}`)}
      gruppen={[{ name: t("claudecode.titel"), eintraege: claudeCodeModellSchema.options.map((m) => ({ wert: m, name: CLAUDE_MODELL[m], preis: null })) }]}
      wert={wert}
      waehlen={(m) => {
        const geprueft = claudeCodeModellSchema.safeParse(m);
        if (geprueft.success) waehlen(geprueft.data);
      }}
    />
  );

  return (
    <form
      className="modellzugang-form"
      aria-label={t("claudecode.titel")}
      onSubmit={(e) => {
        e.preventDefault();
        void ausfuehren("speichern", () => claudeCodeSpeichern({ gut, guenstig }));
      }}
    >
      <h3>
        <Icon name="key" groesse={20} />
        {t("claudecode.titel")}
      </h3>
      <span className="klein leise">{t("claudecode.einleitung")}</span>
      <div className="einstellungen-zeile">
        <span className="wachsen klein schluessel-gilt" role="status">
          {stand && `${t("claudecode.an")} `}
          {t(`claudecode.stand.${cli.stand}`, { version: cli.version ?? "", mindestens: cli.mindestens })}
        </span>
        <button type="button" className="einstellungen-abbrechen" disabled={laeuft !== null} onClick={() => void ausfuehren("anderes", modellzugangLaden)}>
          {t("claudecode.erneut")}
        </button>
      </div>
      {cli.stand !== "bereit" && <span className="klein leise">{t("claudecode.anleitung")}</span>}
      {cli.stand === "bereit" && (
        <>
          <div className="admin-zwei">
            {wahl("gut", gut, setGut)}
            {wahl("guenstig", guenstig, setGuenstig)}
          </div>
          <span className="klein leise">{t("claudecode.hinweis")}</span>
          <button type="submit" className="haupt" disabled={laeuft !== null || (stand?.gut === gut && stand.guenstig === guenstig)}>
            {laeuft === "speichern" ? t("modellzugang.prueft") : t(stand ? "modellzugang.speichern" : "claudecode.einschalten")}
          </button>
        </>
      )}
      {meldung && <span className="klein" role="alert">{meldung}</span>}
      {stand && (
        <button type="button" className="einstellungen-loeschen" disabled={laeuft !== null} onClick={() => void ausfuehren("anderes", claudeCodeAusschalten)}>
          {t("claudecode.ausschalten")}
        </button>
      )}
    </form>
  );
}

/** Die Überschrift über dem Schlüssel einer Tafel, wie in der Verwaltung. */
function SchluesselTitel() {
  const t = useT();
  return (
    <h3>
      <Icon name="key" groesse={20} />
      {t("modelle.schluessel.titel")}
    </h3>
  );
}

/** Anbieter und Modelle, mit denen das Formular beginnt: die gespeicherten, sonst die der Verwaltung, soweit wählbar. */
function startwahl(zugang: Modellzugang): { anbieter: Anbieter; gut: string; guenstig: string | null } {
  const { stand, auswahl, standard } = zugang;
  if (stand.modus === "eigenerSchluessel") return { anbieter: stand.anbieter, gut: stand.gut, guenstig: stand.guenstig };
  const bekannt = anbieterSchema.safeParse(standard?.gut.anbieter);
  const anbieter = bekannt.success ? bekannt.data : "anthropic";
  const modelle = (art: "gut" | "guenstig") => auswahl[art].find((a) => a.anbieter === anbieter)?.modelle ?? [];
  const gut = modelle("gut").some((m) => m.id === standard?.gut.modell) ? (standard?.gut.modell ?? "") : (modelle("gut")[0]?.id ?? "");
  const guenstig =
    standard?.guenstig.anbieter === anbieter && modelle("guenstig").some((m) => m.id === standard.guenstig.modell) ? standard.guenstig.modell : null;
  return { anbieter, gut, guenstig };
}

/**
 * Tafel "Sprachmodell" (ADR 0007, Tickets 51 und 332). Ohne eigenen Schlüssel zeigt sie das starke und das günstigere
 * Modell der Verwaltung, gesperrt, und ein Satz sagt, dass ein eigener Schlüssel die Wahl freigibt. Sobald die Person
 * einen Schlüssel eingibt, wählt sie Anbieter und Modelle im Suchfenster aus Ticket 331. Vor dem Speichern sagt ein
 * Hinweis, wohin die Inhalte gehen. Ein gespeicherter Schlüssel erscheint nur mit den letzten vier Zeichen.
 */
function Sprachmodelle(props: { zugang: Modellzugang; geaendert: (neu: Modellzugang) => void }) {
  const geaendert = (neu: Modellzugang) => {
    props.geaendert(neu);
    window.dispatchEvent(new Event(MODELL_GEWECHSELT));
  };
  const t = useT();
  const { stand, auswahl, verfuegbar, standard } = props.zugang;
  const gespeichert = stand.modus === "eigenerSchluessel" ? stand : null;
  const [start] = useState(() => startwahl(props.zugang));
  const [anbieter, setAnbieter] = useState<Anbieter>(start.anbieter);
  const modelle = (art: "gut" | "guenstig") => auswahl[art].find((a) => a.anbieter === anbieter)?.modelle ?? [];
  const [gut, setGut] = useState(start.gut);
  const [guenstig, setGuenstig] = useState<string | null>(start.guenstig);
  const [schluessel, setSchluessel] = useState("");
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [loeschenFragen, setLoeschenFragen] = useState(false);
  /** Ticket 287: Ein neuer Schlüssel ersetzt den gespeicherten erst nach einer Rückfrage. */
  const [ersetzenFragen, setErsetzenFragen] = useState(false);

  /** Ticket 332: Abweichen nur mit eigenem Schlüssel, gespeichert oder gerade eingegeben. */
  const frei = gespeichert !== null || schluessel.trim() !== "" || standard === null;
  // Ticket 264: Ein Modell ohne Bilder ist wählbar, der Hinweis sagt, was dann fehlt.
  const gutesOhneBilder = frei && modelle("gut").some((m) => m.id === gut && !m.bilder);
  const neuerAnbieter = gespeichert === null || gespeichert.anbieter !== anbieter;
  /** Ticket 331: Der Preis steht nur da, wenn er bekannt ist. */
  const preis = (m: { eingabe: number | null; ausgabe: number | null }) =>
    m.eingabe === null || m.ausgabe === null ? null : t("modellzugang.preis", { eingabe: String(m.eingabe), ausgabe: String(m.ausgabe) });
  const eintrag = (m: { id: string; name: string; eingabe: number | null; ausgabe: number | null }) => ({ wert: m.id, name: m.name, preis: preis(m) });
  /** Ticket 332: die Wahl der Verwaltung, gesperrt. */
  const vorgabe = (art: "gut" | "guenstig", m: StandardModell) => (
    <Modellwahl
      key={art}
      bezeichnung={t(art === "gut" ? "modelle.sprach.gut" : "modelle.sprach.guenstig")}
      gruppen={[{ name: anbietername(m.anbieter), eintraege: [{ wert: m.modell, name: m.name, preis: preis(m) }] }]}
      wert={m.modell}
      waehlen={() => undefined}
      gesperrt
    />
  );

  async function speichern(e: SyntheticEvent) {
    e.preventDefault();
    if (gespeichert && schluessel.trim() !== "" && !ersetzenFragen) {
      setErsetzenFragen(true);
      return;
    }
    setErsetzenFragen(false);
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await modellzugangSpeichern({
      anbieter,
      gut,
      guenstig,
      ...(schluessel.trim() === "" ? {} : { schluessel: schluessel.trim() }),
    });
    setLaeuft(false);
    if (ergebnis.ok) {
      setSchluessel("");
      geaendert(ergebnis.wert);
      setMeldung(t("modellzugang.gespeichert"));
    } else {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
    }
  }

  async function loeschen() {
    setLaeuft(true);
    const ergebnis = await modellzugangLoeschen();
    setLaeuft(false);
    setLoeschenFragen(false);
    if (ergebnis.ok) {
      // Zurück zum Standard: Das Formular beginnt wieder bei der Wahl der Verwaltung.
      const neu = startwahl(ergebnis.wert);
      setAnbieter(neu.anbieter);
      setGut(neu.gut);
      setGuenstig(neu.guenstig);
      setSchluessel("");
      setMeldung(null);
      geaendert(ergebnis.wert);
    } else {
      setMeldung(t("fehler.allgemein"));
    }
  }

  return (
    <form className="modellzugang-form" aria-label={t("modelle.station.sprach.name")} onSubmit={(e) => void speichern(e)}>
      {/* Ticket 284: welcher Schlüssel gilt, die Vorgabe der Verwaltung oder der eigene. */}
      <span className="klein schluessel-gilt" role="status">
        {t(gespeichert ? "schluessel.gilt_eigener" : standard?.schluessel === false ? "schluessel.gilt_keiner" : "schluessel.gilt_vorgabe")}
      </span>
      <div className="admin-zwei">
        {frei ? (
          <>
            <Modellwahl
              bezeichnung={t("modelle.sprach.gut")}
              gruppen={[{ name: ANBIETERNAME[anbieter], eintraege: modelle("gut").map(eintrag) }]}
              wert={gut}
              waehlen={setGut}
            />
            <Modellwahl
              bezeichnung={t("modelle.sprach.guenstig")}
              gruppen={[
                { eintraege: [{ wert: "", name: t("modellzugang.wie_gut"), preis: null }] },
                { name: ANBIETERNAME[anbieter], eintraege: modelle("guenstig").map(eintrag) },
              ]}
              wert={guenstig ?? ""}
              waehlen={(wert) => { setGuenstig(wert === "" ? null : wert); }}
            />
          </>
        ) : (
          <>
            {vorgabe("gut", standard.gut)}
            {vorgabe("guenstig", standard.guenstig)}
          </>
        )}
      </div>
      {!frei && verfuegbar && <span className="klein leise">{t("modellzugang.freigeben")}</span>}
      {gutesOhneBilder && (
        <span className="klein" role="status">
          {t("modellzugang.ohne_bilder")}
          {guenstig === null && ` ${t("modellzugang.ohne_bildbeschreibung")}`}
        </span>
      )}

      {(verfuegbar || gespeichert) && <SchluesselTitel />}
      {loeschenFragen && (
        <div className="einstellungen-loeschen-frage" role="group" aria-label={t("modellzugang.loeschen")}>
          <span>{t("modellzugang.loeschen_frage")}</span>
          <div className="einstellungen-loeschen-knoepfe">
            <button type="button" className="einstellungen-abbrechen" onClick={() => { setLoeschenFragen(false); }}>
              {t("einstellungen.abbrechen")}
            </button>
            <button type="button" className="einstellungen-loeschen-ja" disabled={laeuft} onClick={() => void loeschen()}>
              {t("modellzugang.loeschen")}
            </button>
          </div>
        </div>
      )}
      {gespeichert && !loeschenFragen && (
        <div className="einstellungen-zeile">
          <span className="wachsen">{t("modellzugang.gespeichert_endung", { endung: gespeichert.endung || "????" })}</span>
          <button type="button" className="einstellungen-loeschen" onClick={() => { setLoeschenFragen(true); }}>
            {t("modellzugang.standard")}
          </button>
        </div>
      )}
      {verfuegbar && (
        <>
          <label>
            {t("modelle.anbieter")}
            <select
              value={anbieter}
              onChange={(e) => {
                const neu = auswahl.gut.find((a) => a.anbieter === e.target.value);
                if (!neu) return;
                setAnbieter(neu.anbieter);
                setGut(neu.modelle[0]?.id ?? "");
                setGuenstig(null);
              }}
            >
              {auswahl.gut.map((a) => (
                <option key={a.anbieter} value={a.anbieter}>
                  {ANBIETERNAME[a.anbieter]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("modellzugang.schluessel")}
            <input
              type="password"
              autoComplete="off"
              value={schluessel}
              placeholder={neuerAnbieter ? "" : t("modellzugang.schluessel_behalten")}
              onChange={(e) => { setSchluessel(e.target.value); }}
            />
          </label>
          <span className="klein leise">{t("modellzugang.hinweis", { anbieter: ANBIETERNAME[anbieter] })}</span>
          {meldung && <span className="klein">{meldung}</span>}
          <button type="submit" className="haupt" disabled={laeuft || ersetzenFragen || gut === "" || (neuerAnbieter && schluessel.trim() === "")}>
            {laeuft ? t("modellzugang.prueft") : t("modellzugang.speichern")}
          </button>
          {ersetzenFragen && <ErsetzenFrage abbrechen={() => { setErsetzenFragen(false); }} />}
        </>
      )}
      {!verfuegbar && meldung && <span className="klein">{meldung}</span>}
    </form>
  );
}

/**
 * Ticket 287, entschieden am 20.12.2026 vom Gründer: Rückfrage, bevor ein neuer Schlüssel den gespeicherten ersetzt, denn
 * der alte ist danach endgültig gelöscht. Steht im Formular, "Schlüssel ersetzen" schickt es ab.
 */
function ErsetzenFrage(props: { abbrechen: () => void }) {
  const t = useT();
  return (
    <div className="einstellungen-loeschen-frage" role="group" aria-label={t("modellzugang.ersetzen")}>
      <span>{t("modellzugang.ersetzen_frage")}</span>
      <div className="einstellungen-loeschen-knoepfe">
        <button type="button" className="einstellungen-abbrechen" onClick={props.abbrechen}>
          {t("einstellungen.abbrechen")}
        </button>
        <button type="submit" className="einstellungen-loeschen-ja">
          {t("modellzugang.ersetzen")}
        </button>
      </div>
    </div>
  );
}

/** Textschlüssel im Wörterbuch pro Dienst: Jev, Deepgram, Tavily (Websuche), Mistral OCR (Ticket 344) und Cohere (Ticket 332). */
const TEXTE = {
  typesafe: "jevschluessel",
  deepgram: "deepgramschluessel",
  tavily: "websucheschluessel",
  mistral: "mistralschluessel",
  cohere: "cohereschluessel",
} as const;

/**
 * Eigener Schlüssel für einen Dienst (Tickets 202 und 203). Die Person kann ihn speichern, ersetzen und löschen,
 * unabhängig vom Sprachmodell. Vor dem Speichern sagt ein Hinweis, dass die Aufrufe dann unter ihrem Vertrag mit dem
 * Anbieter laufen und nicht zum Kostenlimit zählen. Ein gespeicherter Schlüssel erscheint nur mit den letzten vier Zeichen.
 * `inTafel` (Ticket 332): in der Tafel einer Station, ohne eigene Überschrift und Einleitung, Löschen heisst "Zurück zum
 * Standard". Ohne Schlüssel sagt die Tafel dann trotzdem, was gilt. Mistral OCR steht nicht im Weg und bleibt ein Bereich.
 */
export function Dienstschluesselbereich(props: {
  dienst: Dienst;
  stand: DienstschluesselStand;
  geaendert: (neu: DienstschluesselStand) => void;
  inTafel?: boolean;
}) {
  const t = useT();
  const text = (k: string) => t(`${TEXTE[props.dienst]}.${k}` as Parameters<typeof t>[0]);
  const gespeichert = props.stand[props.dienst];
  const verfuegbar = props.stand.verfuegbar[props.dienst];
  const [schluessel, setSchluessel] = useState("");
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [loeschenFragen, setLoeschenFragen] = useState(false);
  const [ersetzenFragen, setErsetzenFragen] = useState(false);

  // Ohne Geheimnis, bei Jev auch ohne Jev auf dem Server, bietet turned den Schlüssel nicht an. Ein gespeicherter lässt sich löschen.
  if (!verfuegbar && !gespeichert && !props.inTafel) return null;

  async function speichern(e: SyntheticEvent) {
    e.preventDefault();
    if (gespeichert && !ersetzenFragen) {
      setErsetzenFragen(true);
      return;
    }
    setErsetzenFragen(false);
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await dienstschluesselSpeichern(props.dienst, schluessel.trim());
    setLaeuft(false);
    if (ergebnis.ok) {
      setSchluessel("");
      props.geaendert(ergebnis.wert);
      setMeldung(text("gespeichert"));
    } else {
      setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
    }
  }

  async function loeschen() {
    setLaeuft(true);
    const ergebnis = await dienstschluesselLoeschen(props.dienst);
    setLaeuft(false);
    setLoeschenFragen(false);
    if (ergebnis.ok) {
      setMeldung(null);
      props.geaendert(ergebnis.wert);
    } else {
      setMeldung(t("fehler.allgemein"));
    }
  }

  const inhalt = (
    <>
        {/* Ticket 284: welcher Schlüssel gilt. Von der Vorgabe erfährt die Person nur, ob es sie gibt. */}
        <span className="klein schluessel-gilt" role="status">
          {t(gespeichert ? "schluessel.gilt_eigener" : props.stand.vorgabe[props.dienst] ? "schluessel.gilt_vorgabe" : "schluessel.gilt_keiner")}
        </span>
        {loeschenFragen && (
          <div className="einstellungen-loeschen-frage" role="group" aria-label={text("loeschen")}>
            <span>{text("loeschen_frage")}</span>
            <div className="einstellungen-loeschen-knoepfe">
              <button type="button" className="einstellungen-abbrechen" onClick={() => { setLoeschenFragen(false); }}>
                {t("einstellungen.abbrechen")}
              </button>
              <button type="button" className="einstellungen-loeschen-ja" disabled={laeuft} onClick={() => void loeschen()}>
                {text("loeschen")}
              </button>
            </div>
          </div>
        )}
        {gespeichert && !loeschenFragen && (
          <div className="einstellungen-zeile">
            <span className="wachsen">{t("modellzugang.gespeichert_endung", { endung: gespeichert.endung || "????" })}</span>
            <button type="button" className="einstellungen-loeschen" onClick={() => { setLoeschenFragen(true); }}>
              {props.inTafel ? t("modellzugang.standard") : text("loeschen")}
            </button>
          </div>
        )}
        {verfuegbar && (
          <form className="modellzugang-form" aria-label={text("bereich")} onSubmit={(e) => void speichern(e)}>
            <label>
              {gespeichert ? text("ersetzen") : text("schluessel")}
              <input type="password" autoComplete="off" value={schluessel} onChange={(e) => { setSchluessel(e.target.value); }} />
            </label>
            <span className="klein leise">{text("hinweis")}</span>
            {meldung && <span className="klein">{meldung}</span>}
            <button type="submit" className="haupt" disabled={laeuft || ersetzenFragen || schluessel.trim() === ""}>
              {laeuft ? t("modellzugang.prueft") : t("modellzugang.speichern")}
            </button>
            {ersetzenFragen && <ErsetzenFrage abbrechen={() => { setErsetzenFragen(false); }} />}
          </form>
        )}
        {!verfuegbar && meldung && <span className="klein">{meldung}</span>}
    </>
  );
  if (props.inTafel) {
    return (
      <div className="modellzugang-form">
        {(verfuegbar || gespeichert) && <SchluesselTitel />}
        {inhalt}
      </div>
    );
  }
  return (
    <>
      <span className="einstellungen-bereich">{text("bereich")}</span>
      <div className="einstellungen-karte modellzugang">
        <span className="klein leise">{text("einleitung")}</span>
        {inhalt}
      </div>
    </>
  );
}
