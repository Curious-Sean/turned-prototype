import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { anbieterSchema, claudeCodeModellSchema, type Anbieter, type ClaudeCodeCli, type ClaudeCodeModell, type ClaudeCodeVorgang, type Dienst, type DienstschluesselStand, type Entscheidermodell, type MikrofonStand, type Modellzugang, type StandardModell } from "../shared/schemas";
import { claudeCodeAbbrechen, claudeCodeAnmelden, claudeCodeAusschalten, claudeCodeHolen, claudeCodeImFenster, claudeCodeSpeichern, claudeCodeVorgangLaden, dienstschluesselLoeschen, dienstschluesselSpeichern, entscheidermodelleLaden, mikrofonLaden, modellzugangLaden, modellzugangLoeschen, modellzugangSpeichern } from "./api";
import { ChatGpt } from "./ChatGpt";
import { Icon } from "./Icon";
import { LokaleKi } from "./LokaleKi";
import { Mikrofonweg } from "./Mikrofonweg";
import { ANBIETERNAME, anbietername, Modellwahl } from "./Modellwahl";
import { useT } from "./sprache";
import { STATION_ICON, Weg, type Station } from "./Weg";

/** Meldet einer offenen Session, dass ein anderes Modell gilt. Davon hängt ab, ob sie Bilder annimmt (Ticket 264). */
export const MODELL_GEWECHSELT = "turned:modell-gewechselt";

/** Die Wege, auf denen eine Person Turny selbst verbindet (Ticket 610). */
export type Verbindungsweg = Exclude<Modellzugang["stand"]["modus"], "turned">;

/** Ticket 610: die Wege, die für diese Person gehen. Claude Code in der Desktop-App für jedes Konto, sonst nur für Administratoren (Ticket 684), ChatGPT und eine eigene Adresse nur lokal (ADR 0012, ADR 0014, Ticket 634). */
export function verbindungswege(zugang: Modellzugang): Verbindungsweg[] {
  return [
    ...(zugang.claudeCode ? (["claudeCode"] as const) : []),
    ...(zugang.chatgpt?.nutzbar ? (["chatgpt"] as const) : []),
    ...(zugang.verfuegbar ? (["eigenerSchluessel"] as const) : []),
    ...(zugang.lokal?.nutzbar ? (["lokal"] as const) : []),
  ];
}

/** Was der Selbsttest über Text mit dem starken Modell im ChatGPT-Abo sagt. null: nicht getestet. */
const chatgptText = ({ stand, chatgpt }: Modellzugang) =>
  (stand.modus === "chatgpt" && chatgpt?.test.ergebnisse.find((e) => e.modell === stand.gut && e.punkt === "text")?.geht) || null;

/** Ticket 610: Hat Turny für diese Person ein Modell, das antworten kann? Ohne startet die Demo nicht. */
export function turnyVerbunden(zugang: Modellzugang): boolean {
  const { stand, chatgpt } = zugang;
  switch (stand.modus) {
    case "turned":
      return zugang.standard?.schluessel === true;
    case "eigenerSchluessel":
      return zugang.verfuegbar;
    case "lokal":
      return zugang.lokal?.nutzbar === true;
    case "claudeCode":
      return zugang.claudeCode?.stand === "bereit" && zugang.claudeCode.desktop?.angemeldet !== false;
    case "chatgpt":
      return chatgpt?.stand === "angemeldet" && stand.gut !== null && !chatgpt.test.laeuft && chatgptText(zugang) !== "nein";
  }
}

/** Ticket 610: Beim Einrichten geht es von selbst weiter. Konnte der Selbsttest von ChatGPT Text nicht prüfen, liest die Person erst, warum. */
export function geprueftVerbunden(zugang: Modellzugang): boolean {
  return turnyVerbunden(zugang) && (zugang.stand.modus !== "chatgpt" || chatgptText(zugang) === "ja");
}

/** Der Bereich eines Weges, in den Einstellungen und beim Einrichten (Ticket 610). `kurz` kürzt dort den Text zu ChatGPT. */
export function Zugangsbereich(props: { weg: Verbindungsweg; zugang: Modellzugang; kurz?: boolean; geaendert: (neu: Modellzugang) => void }) {
  const { weg, zugang, geaendert } = props;
  switch (weg) {
    case "claudeCode":
      return zugang.claudeCode && <ClaudeCode cli={zugang.claudeCode} zugang={zugang} geaendert={geaendert} />;
    case "chatgpt":
      return (
        zugang.chatgpt && (
          <ChatGpt
            chatgpt={zugang.chatgpt}
            zugang={zugang}
            kurz={props.kurz}
            geaendert={(neu) => {
              geaendert(neu);
              window.dispatchEvent(new Event(MODELL_GEWECHSELT));
            }}
          />
        )
      );
    case "eigenerSchluessel":
      return <Sprachmodelle zugang={zugang} geaendert={geaendert} />;
    case "lokal":
      return (
        zugang.lokal && (
          <LokaleKi
            lokal={zugang.lokal}
            zugang={zugang}
            geaendert={(neu) => {
              geaendert(neu);
              window.dispatchEvent(new Event(MODELL_GEWECHSELT));
            }}
          />
        )
      );
  }
}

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
  // Ob das angebundene Modell Ton versteht, hängt vom Zugang ab.
  const [mikrofon, setMikrofon] = useState<MikrofonStand | null>(null);
  useEffect(() => {
    let da = true;
    void mikrofonLaden().then((ergebnis) => { if (da && ergebnis.ok) setMikrofon(ergebnis.wert); });
    return () => { da = false; };
  }, [zugang]);
  const ueberDeepgram = mikrofon === null || mikrofon.weg === "deepgram";
  /** Eine Station ist an, wenn ein Schlüssel gilt: der eigene oder der von turned. Die Spracherkennung auch ohne Deepgram. */
  const an = (s: Station) =>
    s === "deepgram" && !ueberDeepgram ? (mikrofon.weg === "modell" ? mikrofon.modell !== null : mikrofon.rechner?.modelle.some((m) => m.id === mikrofon.rechner?.modell && m.geladen) === true) : s === "sprach" ? zugang.stand.modus !== "turned" || zugang.standard?.schluessel === true : dienste[s] !== null || dienste.vorgabe[s];
  const zweck = station === "sprach" ? t("modellzugang.einleitung") : station === "deepgram" && !ueberDeepgram ? t("mikrofonweg.einleitung") : t(`${TEXTE[station]}.einleitung`);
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
            <Zugangsbereich weg="claudeCode" zugang={zugang} geaendert={props.geaendert} />
            {/* Claude Code geht vor. Eine Anmeldung mit ChatGPT bleibt sichtbar, damit die Person sich abmelden kann. */}
            {zugang.chatgpt && (zugang.stand.modus !== "claudeCode" || zugang.chatgpt.stand !== "abgemeldet") && (
              <Zugangsbereich weg="chatgpt" zugang={zugang} geaendert={props.geaendert} />
            )}
            {/* Läuft Turny über ein Abo oder eine eigene Adresse, gilt kein Schlüssel. */}
            {(zugang.stand.modus === "turned" || zugang.stand.modus === "eigenerSchluessel") && <Zugangsbereich weg="eigenerSchluessel" zugang={zugang} geaendert={props.geaendert} />}
            {zugang.stand.modus !== "claudeCode" && zugang.stand.modus !== "chatgpt" && <Zugangsbereich weg="lokal" zugang={zugang} geaendert={props.geaendert} />}
          </>
        ) : (
          <>
            {station === "deepgram" && mikrofon && <Mikrofonweg stand={mikrofon} geaendert={setMikrofon} />}
            {/* Ein gespeicherter Deepgram-Schlüssel bleibt sichtbar, damit die Person ihn löschen kann. */}
            {(station !== "deepgram" || ueberDeepgram || dienste.deepgram) && <Dienstschluesselbereich key={station} dienst={station} stand={dienste} geaendert={props.diensteGeaendert} inTafel />}
          </>
        )}
      </section>
    </>
  );
}

/** Eigennamen der Modelle, in jeder Sprache gleich. */
const CLAUDE_MODELL: Record<ClaudeCodeModell, string> = { opus: "Claude Opus", sonnet: "Claude Sonnet", haiku: "Claude Haiku", fable: "Claude Fable" };

/**
 * Ticket 466, ADR 0012: Turny über die Claude Code CLI, wie bei LearnHarness. Auf einem Server nur für Administratoren, in der Desktop-App für jedes Konto (Ticket 684). Der Bereich sagt, ob
 * turned die CLI gefunden hat, und schaltet sie ein und aus. Angemeldet wird ausserhalb von turned, in Claude Code selbst.
 * Ticket 618: Die Desktop-App holt Claude Code auf Klick und startet dessen Anmeldung. Danach schaltet sie es von selbst ein,
 * der Hinweis dazu steht schon über dem ersten Knopf.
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

  const { desktop } = cli;
  const bereit = cli.stand === "bereit" && desktop?.angemeldet !== false;
  // Nach dem Holen ist Claude Code da, auch wenn die Anmeldung noch läuft oder scheitert.
  const standNachladen = () => {
    void modellzugangLaden().then((neu) => {
      if (neu.ok) props.geaendert(neu.wert);
    });
  };
  const { vorgang, ausfuehren: vorgangStarten } = useClaudeCodeVorgang(desktop?.vorgang ?? null, setMeldung, standNachladen, () => {
    void ausfuehren("speichern", async () => {
      const neu = await modellzugangLaden();
      if (!neu.ok || neu.wert.claudeCode?.stand !== "bereit" || neu.wert.claudeCode.desktop?.angemeldet === false || neu.wert.stand.modus === "claudeCode") return neu;
      props.geaendert(neu.wert);
      return claudeCodeSpeichern({ gut, guenstig });
    });
  });
  const beschaeftigt = laeuft !== null || vorgang !== null;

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
          {t(cli.stand === "bereit" && !bereit ? "claudecode.stand.nicht_angemeldet" : `claudecode.stand.${cli.stand}`, { version: cli.version ?? "", mindestens: cli.mindestens })}
        </span>
        <button type="button" className="einstellungen-abbrechen" disabled={beschaeftigt} onClick={() => void ausfuehren("anderes", modellzugangLaden)}>
          {t("claudecode.erneut")}
        </button>
      </div>
      {cli.stand !== "bereit" && !desktop && <span className="klein leise">{t("claudecode.anleitung")}</span>}
      {bereit && (
        <div className="admin-zwei">
          {wahl("gut", gut, setGut)}
          {wahl("guenstig", guenstig, setGuenstig)}
        </div>
      )}
      {(bereit || desktop) && <span className="klein leise">{t("claudecode.hinweis")}</span>}
      {vorgang ? (
        <VorgangAnzeige vorgang={vorgang} abbrechen={() => void vorgangStarten(claudeCodeAbbrechen)} imFenster={() => void vorgangStarten(claudeCodeImFenster)} />
      ) : bereit ? (
        <button type="submit" className="haupt" disabled={laeuft !== null || (stand?.gut === gut && stand.guenstig === guenstig)}>
          {laeuft === "speichern" ? t("modellzugang.prueft") : t(stand ? "modellzugang.speichern" : "claudecode.einschalten")}
        </button>
      ) : (
        desktop &&
        (cli.stand === "bereit" ? (
          <>
            <button type="button" className="haupt" disabled={beschaeftigt} onClick={() => void vorgangStarten(() => claudeCodeAnmelden(false))}>
              {t("claudecode.anmelden")}
            </button>
            <button type="button" className="einstellungen-abbrechen" disabled={beschaeftigt} onClick={() => void vorgangStarten(() => claudeCodeAnmelden(true))}>
              {t("claudecode.anmelden_konsole")}
            </button>
          </>
        ) : (
          <>
            <span className="klein leise">{t(cli.stand === "fehlt" ? "claudecode.holen_folge" : "claudecode.holen_folge_neben")}</span>
            <button type="button" className="haupt" disabled={beschaeftigt} onClick={() => void vorgangStarten(claudeCodeHolen)}>
              {t(cli.stand === "fehlt" ? "claudecode.holen" : "claudecode.holen_neu", { mb: String(desktop.mb) })}
            </button>
          </>
        ))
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

/** Abstand, in dem die Seite nachfragt, solange Turned Claude Code holt oder die Anmeldung offen ist. */
const NACHFRAGEN_MS = 700;

/**
 * Ticket 618: der laufende Vorgang der Desktop-App, null, wenn keiner läuft. Endet er hier unter den Augen der Person, ruft
 * der Hook `fertig` auf oder gibt den Grund an `melden`. `standNachladen` ruft er auf, wenn die Anmeldung beginnt und bei
 * jedem anderen Ende. Ein Vorgang von vorher zeigt keine alte Meldung mehr.
 */
function useClaudeCodeVorgang(anfang: ClaudeCodeVorgang | null, melden: (text: string | null) => void, standNachladen: () => void, fertig: () => void) {
  const t = useT();
  const [vorgang, setVorgang] = useState(anfang?.art === "ruht" ? null : anfang);
  const uebernehmen = (neu: ClaudeCodeVorgang) => {
    if (neu.art !== "ruht") {
      if (neu.art === "anmelden" && vorgang?.art !== "anmelden") standNachladen();
      setVorgang(neu);
      return;
    }
    setVorgang(null);
    if (neu.ergebnis === "fertig") {
      fertig();
      return;
    }
    standNachladen();
    if (neu.ergebnis !== null && neu.ergebnis !== "abgebrochen") melden(t(`claudecode.fehler.${neu.ergebnis}`));
  };
  const letzte = useRef(uebernehmen);
  useEffect(() => {
    letzte.current = uebernehmen;
  });
  useEffect(() => {
    if (vorgang === null) return;
    let aktiv = true;
    const uhr = setTimeout(() => {
      void claudeCodeVorgangLaden().then((ergebnis) => {
        if (!aktiv) return;
        // Ohne Antwort fragt die Seite weiter, der Vorgang läuft im Server.
        if (ergebnis.ok) letzte.current(ergebnis.wert);
        else setVorgang({ ...vorgang });
      });
    }, NACHFRAGEN_MS);
    return () => {
      aktiv = false;
      clearTimeout(uhr);
    };
  }, [vorgang]);
  return {
    vorgang,
    ausfuehren: async (aufruf: () => ReturnType<typeof claudeCodeHolen>) => {
      melden(null);
      const ergebnis = await aufruf();
      if (ergebnis.ok) letzte.current(ergebnis.wert);
      else melden(ergebnis.meldung ?? t("fehler.allgemein"));
    },
  };
}

function VorgangAnzeige(props: { vorgang: ClaudeCodeVorgang; abbrechen: () => void; imFenster: () => void }) {
  const t = useT();
  const { vorgang } = props;
  const mb = (bytes: number) => String(Math.round(bytes / 1_000_000));
  const text =
    vorgang.art === "holen"
      ? vorgang.groesse === null
        ? t("claudecode.laedt")
        : t("claudecode.laedt_mb", { geladen: mb(vorgang.geladen), groesse: mb(vorgang.groesse) })
      : vorgang.art === "pruefen"
        ? t("claudecode.prueft")
        : t(vorgang.art === "anmelden" && vorgang.fenster === "offen" ? "claudecode.wartet_fenster" : "claudecode.wartet");
  return (
    <>
      {vorgang.art === "holen" && (
        <progress className="claudecode-fortschritt" aria-label={t("claudecode.laedt")} {...(vorgang.groesse === null ? {} : { value: vorgang.geladen, max: vorgang.groesse })} />
      )}
      <div className="einstellungen-zeile">
        {/* Die Zahl ändert sich laufend, ein Bildschirmleser liest sie am Balken ab. */}
        <span className="wachsen klein" role={vorgang.art === "holen" ? undefined : "status"}>
          {text}
        </span>
        <button type="button" className="einstellungen-abbrechen" onClick={props.abbrechen}>
          {t("einstellungen.abbrechen")}
        </button>
      </div>
      {vorgang.art === "anmelden" && vorgang.fenster === "moeglich" && (
        <button type="button" className="einstellungen-abbrechen" onClick={props.imFenster}>
          {t("claudecode.im_fenster")}
        </button>
      )}
    </>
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
 * Ticket 683: Modell für den Entscheider bei OpenRouter, Gratismodelle zuoberst. Die Liste lädt erst, wenn die Person
 * OpenRouter wählt.
 */
function Entscheidermodellwahl(props: { wert: string; waehlen: (modell: string) => void }) {
  const t = useT();
  const [modelle, setModelle] = useState<Entscheidermodell[] | "fehler" | null>(null);
  useEffect(() => {
    let da = true;
    void entscheidermodelleLaden().then((ergebnis) => { if (da) setModelle(ergebnis.ok ? ergebnis.wert.modelle : "fehler"); });
    return () => { da = false; };
  }, []);
  if (modelle === "fehler") return <span className="klein fehler" role="status">{t("openrouterentscheider.liste_fehlt")}</span>;
  const liste = modelle ?? [];
  const eintrag = (m: Entscheidermodell) => ({
    wert: m.id,
    name: m.name,
    preis: m.gratis ? null : t("openrouterentscheider.preis", { eingabe: String(Number(m.eingabeDollar.toPrecision(3))) }),
  });
  const gewaehlt = liste.find((m) => m.id === props.wert);
  return (
    <>
      <Modellwahl
        bezeichnung={t("openrouterentscheider.modell")}
        gruppen={[
          { name: t("openrouterentscheider.gruppe_gratis"), eintraege: liste.filter((m) => m.gratis).map(eintrag) },
          { name: t("openrouterentscheider.gruppe_bezahlt"), eintraege: liste.filter((m) => !m.gratis).map(eintrag) },
        ]}
        wert={props.wert}
        waehlen={props.waehlen}
        fremd={{ wert: props.wert, name: props.wert === "" ? t(modelle === null ? "openrouterentscheider.laedt" : "openrouterentscheider.waehlen") : props.wert, preis: null }}
        gesperrt={modelle === null}
      />
      {gewaehlt?.gratis && <span className="klein leise">{t("openrouterentscheider.gratis_grenze")}</span>}
      {gewaehlt && !gewaehlt.bilder && <span className="klein leise">{t("openrouterentscheider.ohne_bilder")}</span>}
    </>
  );
}

/**
 * Eigener Schlüssel für einen Dienst (Tickets 202 und 203). Die Person kann ihn speichern, ersetzen und löschen,
 * unabhängig vom Sprachmodell. Vor dem Speichern sagt ein Hinweis, dass die Aufrufe dann unter ihrem Vertrag mit dem
 * Anbieter laufen und nicht zum Kostenlimit zählen. Ein gespeicherter Schlüssel erscheint nur mit den letzten vier Zeichen.
 * `inTafel` (Ticket 332): in der Tafel einer Station, ohne eigene Überschrift und Einleitung, Löschen heisst "Zurück zum
 * Standard". Ohne Schlüssel sagt die Tafel dann trotzdem, was gilt. Mistral OCR steht nicht im Weg und bleibt ein Bereich.
 * `schalter` (Ticket 562): Zeile zuoberst im Bereich, mit der die Person den Dienst ausschaltet. Aus blendet alles aus bis
 * auf einen Satz und den gespeicherten Schlüssel, er lässt sich dann weiter löschen.
 * Ticket 683: Beim Entscheider wählt die Person zuerst, ob sie Jev bei TypeSafe oder ein Modell bei OpenRouter nimmt.
 */
export function Dienstschluesselbereich(props: {
  dienst: Dienst;
  stand: DienstschluesselStand;
  geaendert: (neu: DienstschluesselStand) => void;
  inTafel?: boolean;
  schalter?: { an: boolean; zeile: ReactNode };
}) {
  const t = useT();
  const gespeichert = props.stand[props.dienst];
  const gespeichertesModell = props.dienst === "typesafe" ? (props.stand.typesafe?.modell ?? null) : null;
  const [ueberOpenRouter, setUeberOpenRouter] = useState(gespeichertesModell !== null);
  const [modell, setModell] = useState(gespeichertesModell ?? "");
  const text = (k: string) => t(`${ueberOpenRouter ? "openrouterentscheider" : TEXTE[props.dienst]}.${k}` as Parameters<typeof t>[0]);
  const verfuegbar = props.stand.verfuegbar[props.dienst];
  const [schluessel, setSchluessel] = useState("");
  const [meldung, setMeldung] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [loeschenFragen, setLoeschenFragen] = useState(false);
  const [ersetzenFragen, setErsetzenFragen] = useState(false);
  const aus = props.schalter?.an === false;
  const neuerSchluessel = schluessel.trim();
  // Bei OpenRouter lässt sich das Modell wechseln, ohne den Schlüssel nochmals einzugeben.
  const vollstaendig = ueberOpenRouter ? modell !== "" && (neuerSchluessel !== "" || gespeichertesModell !== null) : neuerSchluessel !== "";

  // Ohne Geheimnis, bei Jev auch ohne Jev auf dem Server, bietet turned den Schlüssel nicht an. Ein gespeicherter lässt sich
  // löschen, und was über den Schlüssel von turned läuft, lässt sich mit `schalter` ausschalten.
  if (!verfuegbar && !gespeichert && !props.inTafel && !(props.schalter && props.stand.vorgabe[props.dienst])) return null;

  async function speichern(e: SyntheticEvent) {
    e.preventDefault();
    if (gespeichert && neuerSchluessel !== "" && !ersetzenFragen) {
      setErsetzenFragen(true);
      return;
    }
    setErsetzenFragen(false);
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await dienstschluesselSpeichern(props.dienst, {
      ...(neuerSchluessel === "" ? {} : { schluessel: neuerSchluessel }),
      modell: ueberOpenRouter ? modell : null,
    });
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
        {!aus && (
          <span className="klein schluessel-gilt" role="status">
            {t(gespeichert ? "schluessel.gilt_eigener" : props.stand.vorgabe[props.dienst] ? "schluessel.gilt_vorgabe" : "schluessel.gilt_keiner")}
          </span>
        )}
        {loeschenFragen && (
          <div className="einstellungen-loeschen-frage" role="group" aria-label={text("loeschen")}>
            <span>{text(aus ? "loeschen_frage_aus" : "loeschen_frage")}</span>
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
            <span className="wachsen">
              {t("modellzugang.gespeichert_endung", { endung: gespeichert.endung || "????" })}
              {gespeichertesModell !== null && <span className="klein leise entscheider-modell">{gespeichertesModell}</span>}
            </span>
            <button type="button" className="einstellungen-loeschen" onClick={() => { setLoeschenFragen(true); }}>
              {props.inTafel ? t("modellzugang.standard") : text("loeschen")}
            </button>
          </div>
        )}
        {verfuegbar && !aus && (
          <form className="modellzugang-form" aria-label={text("bereich")} onSubmit={(e) => void speichern(e)}>
            {props.dienst === "typesafe" && (
              <label>
                {t("modelle.anbieter")}
                <select
                  value={ueberOpenRouter ? "openrouter" : "typesafe"}
                  onChange={(e) => {
                    setUeberOpenRouter(e.target.value === "openrouter");
                    // Ein halb eingegebener Schlüssel des einen Anbieters soll nicht an den anderen gehen.
                    setSchluessel("");
                    setMeldung(null);
                    setErsetzenFragen(false);
                  }}
                >
                  <option value="typesafe">{t("openrouterentscheider.typesafe")}</option>
                  <option value="openrouter">{ANBIETERNAME.openrouter}</option>
                </select>
              </label>
            )}
            {ueberOpenRouter && <Entscheidermodellwahl wert={modell} waehlen={setModell} />}
            <label>
              {gespeichert ? text("ersetzen") : text("schluessel")}
              <input type="password" autoComplete="off" value={schluessel} onChange={(e) => { setSchluessel(e.target.value); }} />
            </label>
            <span className="klein leise">{text("hinweis")}</span>
            {meldung && <span className="klein">{meldung}</span>}
            <button type="submit" className="haupt" disabled={laeuft || ersetzenFragen || !vollstaendig}>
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
        {props.schalter?.zeile}
        <span className="klein leise">{text(aus ? "aus" : "einleitung")}</span>
        {inhalt}
      </div>
    </>
  );
}
