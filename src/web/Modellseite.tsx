import { useEffect, useState, type SyntheticEvent } from "react";
import { MELDEKONTEXT_FELDER } from "../shared/schemas";
import type { Anbieterschluessel, DienstVonTurned, Meldung, ModelleSpeichern, Modellseite as Seite } from "../shared/schemas";
import { anbieterschluesselLoeschen, anbieterschluesselSpeichern, dienstVonTurnedLoeschen, dienstVonTurnedSpeichern, einbettenStarten, meldungAnhangAdresse, meldungenLaden, meldungLoeschen, modelleLaden, modelleSpeichern, type Ergebnis } from "./api";
import { Icon, type IconName } from "./Icon";
import { Konten } from "./Konten";
import { ANBIETERNAME, anbietername, Modellwahl } from "./Modellwahl";
import { STATION_ICON, Weg, type Station } from "./Weg";
import { useT } from "./sprache";

type Art = keyof ModelleSpeichern;
const ARTEN: Art[] = ["gut", "guenstig"];

/** Ticket 318: die zwei Bereiche der Navigation links. */
type Bereich = "einrichtung" | "konten" | "monitoring";

/** Eigennamen, in jeder Sprache gleich. */
const DIENSTNAME: Record<DienstVonTurned, string> = { cohere: "Cohere", typesafe: "Jev", deepgram: "Deepgram", tavily: "Tavily" };

/** Wert einer Option in der Modellwahl: Anbieter und Modell, getrennt durch den ersten senkrechten Strich. */
const optionswert = (anbieter: string, modell: string) => `${anbieter}|${modell}`;

/**
 * Die Seite des Administrators unter /admin (ADR 0007, Ticket 50). Aufbau nach dem Prototyp `work/prototyp-admin-modelle.html`,
 * bestätigt am 21.12.2026 vom Gründer (Ticket 318): links die Navigation mit "Einrichtung", "Konten" (Ticket 540) und "Monitoring". Die Einrichtung
 * zeigt den Weg einer Eingabe durch die Dienste. Ein Klick auf eine Station öffnet darunter ihre Tafel mit dem API-Schlüssel,
 * beim Sprachmodell dazu die Wahl der zwei Modelle für den Modus "Modell von Turned".
 */
export function Modellseite() {
  const t = useT();
  const [bereich, setBereich] = useState<Bereich>("einrichtung");
  const [station, setStation] = useState<Station>("sprach");
  const [seite, setSeite] = useState<Seite | null>(null);
  const [meldungen, setMeldungen] = useState<Meldung[] | null>(null);
  const [verboten, setVerboten] = useState(false);
  const [ladefehler, setLadefehler] = useState(false);

  // Nur einmal laden. `t` gehört nicht in die Abhängigkeiten: useT gibt bei jedem Rendern eine neue Funktion zurück.
  useEffect(() => {
    void modelleLaden().then((ergebnis) => {
      if (ergebnis.ok) setSeite(ergebnis.wert);
      else if (ergebnis.status === 403) setVerboten(true);
      else setLadefehler(true);
    });
    // Die Navigation zeigt die Zahl der Meldungen, darum laden sie mit der Seite.
    void meldungenLaden().then((ergebnis) => {
      if (ergebnis.ok) setMeldungen(ergebnis.wert);
    });
  }, []);

  if (verboten) return <p className="mitte fehler">{t("modelle.verboten")}</p>;

  const punkt = (b: Bereich, icon: IconName, zahl?: number) => (
    <button type="button" aria-current={bereich === b ? "page" : undefined} onClick={() => { setBereich(b); }}>
      <Icon name={icon} groesse={20} />
      {t(`modelle.menue.${b}`)}
      {zahl ? <span className="admin-menue-zahl">{zahl}</span> : null}
    </button>
  );

  return (
    <div className="adminseite">
      <nav className="admin-menue" aria-label={t("modelle.titel")}>
        <a href="/" className="admin-zurueck">
          <Icon name="arrow_back" groesse={18} />
          {t("modelle.zurueck")}
        </a>
        {punkt("einrichtung", "key")}
        {punkt("konten", "person")}
        {punkt("monitoring", "monitoring", meldungen?.length)}
      </nav>
      <main className="admin-inhalt">
        {bereich === "einrichtung" ? (
          <>
            <div className="admin-kopf">
              <h1>{t("modelle.menue.einrichtung")}</h1>
              <p className="leise">{t("modelle.einrichtung.einleitung")}</p>
            </div>
            {ladefehler ? <p className="fehler">{t("fehler.allgemein")}</p> : null}
            {seite ? (
              <>
                <Weg an={(s) => hatSchluessel(seite, s)} gewaehlt={station} waehlen={setStation} />
                <Tafel key={station} station={station} seite={seite} neueSeite={setSeite} />
              </>
            ) : null}
          </>
        ) : bereich === "konten" ? (
          <Konten />
        ) : (
          <>
            <h1>{t("modelle.menue.monitoring")}</h1>
            <Meldungen meldungen={meldungen} geloescht={(id) => { setMeldungen((alt) => alt && alt.filter((x) => x.id !== id)); }} />
          </>
        )}
      </main>
    </div>
  );
}

/** Ob eine Station einen geltenden Schlüssel hat. Das Sprachmodell hat einen, sobald ein Anbieter einen hat. */
function hatSchluessel(seite: Seite, station: Station): boolean {
  if (station === "sprach") return seite.schluessel.some((s) => s.gilt !== null);
  return seite.dienste.some((d) => d.dienst === station && d.gilt !== null);
}

/** Ticket 318: die Tafel der gewählten Station, oben Name und Zweck, darunter Modelle und API-Schlüssel. */
function Tafel(props: { station: Station; seite: Seite; neueSeite: (neu: Seite) => void }) {
  const t = useT();
  const { station, seite, neueSeite } = props;
  return (
    <section className="admin-tafel" aria-label={t(`modelle.station.${station}.name`)}>
      <div>
        <h2>
          <Icon name={STATION_ICON[station]} groesse={20} />
          {t(`modelle.station.${station}.name`)}
        </h2>
        <p className="leise">{t(`modelle.station.${station}.zweck`)}</p>
      </div>
      {station === "sprach" ? <Sprachmodelle seite={seite} neueSeite={neueSeite} /> : <Dienst dienst={station} seite={seite} neueSeite={neueSeite} />}
    </section>
  );
}

/** Die Überschrift über den Schlüsseln einer Tafel, damit klar ist, dass hier API-Schlüssel hineinkommen. */
function SchluesselTitel() {
  const t = useT();
  return (
    <h2>
      <Icon name="key" groesse={20} />
      {t("modelle.schluessel.titel")}
    </h2>
  );
}

/**
 * Ticket 318: das starke und das günstigere Modell, gewählt aus den Modellen aller Anbieter mit Schlüssel, darunter die
 * Schlüssel. Anbieter ohne Schlüssel stehen eingeklappt unter "Weitere Anbieter". Die Wahl schickt erst "Auswahl speichern"
 * (Ticket 288), denn sie gilt sofort für alle Personen im Modus "Modell von Turned".
 */
function Sprachmodelle(props: { seite: Seite; neueSeite: (neu: Seite) => void }) {
  const t = useT();
  const { seite } = props;
  const [wahl, setWahl] = useState<ModelleSpeichern>(seite.wahl);
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean } | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const geaendert = ARTEN.some((art) => wahl[art].anbieter !== seite.wahl[art].anbieter || wahl[art].modell !== seite.wahl[art].modell);
  /** Ein Anbieter steht oben, sobald er einen Schlüssel hat, auch einen nicht mehr lesbaren, damit er sich ersetzen lässt. */
  const mitSchluessel = seite.schluessel.filter((s) => s.umgebung !== null || s.gespeichert !== null);
  const ohneSchluessel = seite.schluessel.filter((s) => s.umgebung === null && s.gespeichert === null);

  async function speichern(e: SyntheticEvent) {
    e.preventDefault();
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await modelleSpeichern(wahl);
    setLaeuft(false);
    if (ergebnis.ok) {
      props.neueSeite(ergebnis.wert);
      setWahl(ergebnis.wert.wahl);
    }
    setMeldung(ergebnis.ok ? { text: t("modelle.gespeichert"), fehler: false } : { text: ergebnis.meldung ?? t("fehler.allgemein"), fehler: true });
  }

  /** Nach einem neuen oder gelöschten Schlüssel kann ein Anbieter wählbar werden oder wegfallen. */
  function nachSchluessel(neu: Seite) {
    props.neueSeite(neu);
    setWahl(neu.wahl);
  }

  const zeile = (s: Anbieterschluessel) => (
    <Schluesselzeile
      key={s.anbieter}
      eintrag={{ ...s, id: s.anbieter, name: ANBIETERNAME[s.anbieter] }}
      speichern={anbieterschluesselSpeichern}
      loeschen={anbieterschluesselLoeschen}
      neueSeite={nachSchluessel}
    />
  );

  return (
    <>
      <form className="admin-modellwahl" aria-label={t("modelle.station.sprach.name")} onSubmit={(e) => void speichern(e)}>
        <div className="admin-zwei">
          {ARTEN.map((art) => {
            const gewaehlt = seite.auswahl[art].find((a) => a.anbieter === wahl[art].anbieter)?.modelle.find((m) => m.id === wahl[art].modell);
            return (
              <div key={art} className="admin-modellwahl-art">
                <Modellwahl
                  bezeichnung={t(art === "gut" ? "modelle.sprach.gut" : "modelle.sprach.guenstig")}
                  gruppen={seite.auswahl[art].map((a) => ({
                    name: ANBIETERNAME[a.anbieter],
                    eintraege: a.modelle.map((m) => ({
                      wert: optionswert(a.anbieter, m.id),
                      name: m.name,
                      preis: t("modellzugang.preis", { eingabe: String(m.eingabe), ausgabe: String(m.ausgabe) }),
                    })),
                  }))}
                  wert={optionswert(wahl[art].anbieter, wahl[art].modell)}
                  waehlen={(wert) => {
                    const strich = wert.indexOf("|");
                    setMeldung(null);
                    setWahl({ ...wahl, [art]: { anbieter: wert.slice(0, strich), modell: wert.slice(strich + 1) } });
                  }}
                  // Eine gespeicherte Wahl, die keiner der Anbieter mit Schlüssel mehr führt, bleibt sichtbar, ohne Preis.
                  fremd={{ wert: optionswert(wahl[art].anbieter, wahl[art].modell), name: `${wahl[art].modell} (${anbietername(wahl[art].anbieter)})`, preis: null }}
                />
                {gewaehlt && !gewaehlt.bilder ? <span className="klein">{t("modellzugang.ohne_bilder")}</span> : null}
              </div>
            );
          })}
        </div>
        {meldung ? <p className={meldung.fehler ? "fehler" : "leise"}>{meldung.text}</p> : null}
        <button type="submit" className="haupt" disabled={laeuft || !geaendert}>
          {t("modelle.sprach.speichern")}
        </button>
      </form>
      <div>
        <SchluesselTitel />
        <div className="admin-zeilen">{mitSchluessel.map(zeile)}</div>
        {ohneSchluessel.length > 0 ? (
          <details className="admin-weitere">
            <summary>
              {t("modelle.schluessel.weitere", { anzahl: String(ohneSchluessel.length) })}
              <Icon name="expand_more" groesse={20} />
            </summary>
            <div className="admin-zeilen">{ohneSchluessel.map(zeile)}</div>
          </details>
        ) : null}
      </div>
    </>
  );
}

/** Ticket 318: die Tafel eines Dienstes, sein Schlüssel und bei Cohere die Frage zum Einbetten und die festen Modelle. */
function Dienst(props: { dienst: DienstVonTurned; seite: Seite; neueSeite: (neu: Seite) => void }) {
  const t = useT();
  const { dienst, seite, neueSeite } = props;
  const stand = seite.dienste.find((d) => d.dienst === dienst);
  if (!stand) return null;
  return (
    <>
      <div>
        <SchluesselTitel />
        <div className="admin-zeilen">
          <Schluesselzeile
            eintrag={{ ...stand, id: dienst, name: DIENSTNAME[dienst] }}
            speichern={dienstVonTurnedSpeichern}
            loeschen={dienstVonTurnedLoeschen}
            neueSeite={neueSeite}
          />
        </div>
      </div>
      {dienst === "cohere" ? <Einbettenfrage seite={seite} neueSeite={neueSeite} /> : null}
      {dienst === "cohere" && seite.festpreise.length > 0 ? (
        <details className="admin-weitere">
          <summary>
            {t("modelle.festpreise.titel")}
            <Icon name="expand_more" groesse={20} />
          </summary>
          <ul>
            {seite.festpreise.map((f) => (
              <li key={f.modell}>
                {t("modelle.festpreise.eintrag", { aufgabe: t(`modelle.festpreise.${f.aufgabe}`), modell: f.modell, eingabe: String(f.eingabe) })}
              </li>
            ))}
          </ul>
          <p className="leise">{t("modelle.festpreise.einleitung")}</p>
        </details>
      ) : null}
    </>
  );
}

/**
 * Ticket 279, entschieden am 20.12.2026 vom Gründer: Gibt es mit Cohere-Schlüssel Dokumente ohne Embeddings, fragt die
 * Seite, ob sie eingebettet werden sollen. Erst "Einbetten" schickt ihren Text an Cohere. "Nicht jetzt" blendet die Frage
 * bis zum nächsten Öffnen der Seite aus. Während das Einbetten läuft, fragt die Seite alle zwei Sekunden nach dem Stand.
 */
function Einbettenfrage(props: { seite: Seite; neueSeite: (neu: Seite) => void }) {
  const t = useT();
  const { offen, laeuft, eingebettet } = props.seite.einbetten;
  const [spaeter, setSpaeter] = useState(false);
  const [fehler, setFehler] = useState(false);
  const { neueSeite } = props;

  useEffect(() => {
    if (!laeuft) return;
    const uhr = setTimeout(() => {
      void modelleLaden().then((ergebnis) => {
        if (ergebnis.ok) neueSeite(ergebnis.wert);
      });
    }, 2000);
    return () => { clearTimeout(uhr); };
  }, [laeuft, eingebettet, neueSeite]);

  if (laeuft) {
    return (
      <p className="admin-einbetten" role="status">
        {t("modelle.einbetten.laeuft", { eingebettet: String(eingebettet), gesamt: String(eingebettet + offen) })}
      </p>
    );
  }
  if (offen === 0 || spaeter) return null;
  return (
    <div className="admin-einbetten" role="group" aria-label={t("modelle.einbetten.titel")}>
      <span>{t(offen === 1 ? "modelle.einbetten.frage_eins" : "modelle.einbetten.frage", { anzahl: String(offen) })}</span>
      {fehler ? <span className="fehler">{t("fehler.allgemein")}</span> : null}
      <div className="zeile">
        <button
          type="button"
          className="haupt"
          onClick={() => {
            void einbettenStarten().then((ergebnis) => {
              if (ergebnis.ok) neueSeite(ergebnis.wert);
              else setFehler(true);
            });
          }}
        >
          {t("modelle.einbetten.ja")}
        </button>
        <button type="button" className="neben" onClick={() => { setSpaeter(true); }}>
          {t("modelle.einbetten.nein")}
        </button>
      </div>
    </div>
  );
}

/**
 * Ticket 72: die Meldungen aus dem Feedback-Fenster, neueste zuerst, mit Tag, Ort, Kategorien, Freitext und Kontext.
 * Anonym: Nichts hier führt zur Person. Innerhalb eines Tages gibt es keine Reihenfolge, die Uhrzeit fehlt mit Absicht.
 * Ticket 318: unter "Monitoring", mit Fahnen-Symbol in der Überschrift.
 */
function Meldungen(props: { meldungen: Meldung[] | null; geloescht: (id: string) => void }) {
  const t = useT();
  const { meldungen } = props;
  // Ticket 367: Löschen mit Rückfrage, ein Anhang geht mit.
  const [frage, setFrage] = useState<string | null>(null);
  const [fehler, setFehler] = useState(false);
  const loeschen = async (id: string) => {
    const ergebnis = await meldungLoeschen(id);
    setFehler(!ergebnis.ok);
    if (ergebnis.ok) {
      setFrage(null);
      props.geloescht(id);
    }
  };
  return (
    <section className="admin-tafel" aria-label={t("meldungen.titel")}>
      <div>
        <h2>
          <Icon name="flag" groesse={20} />
          {t("meldungen.titel")}
        </h2>
        <p className="leise">{t("meldungen.beschreibung")}</p>
      </div>
      {meldungen ? (
        <div className="meldungen">
          {meldungen.length === 0 && <p className="leise">{t("meldungen.leer")}</p>}
          {meldungen.map((m) => (
            <article key={m.id} className="meldungen-eintrag">
              <div className="leise klein">
                {`${m.tag} · ${t(`meldungen.ort.${m.ort}`)}`}
                {m.kategorien.length > 0 && ` · ${m.kategorien.map((k) => t(`melden.kategorie.${k}`)).join(", ")}`}
              </div>
              {m.freitext && <p>{m.freitext}</p>}
              {m.kontext ? (
                <dl className="meldungen-kontext">
                  {MELDEKONTEXT_FELDER.filter((feld) => m.kontext?.[feld] !== undefined).map((feld) => (
                    <div key={feld}>
                      <dt>{t(`meldungen.feld.${feld}`)}</dt>
                      <dd>{m.kontext?.[feld]}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="leise klein">{t("meldungen.ohne_kontext")}</p>
              )}
              {m.anhang && (
                // Ticket 357: Ein Bild zeigt die Seite gleich, jede Datei lädt der Link herunter.
                <div className="meldungen-anhang">
                  {m.anhang.art.startsWith("image/") && <img src={meldungAnhangAdresse(m.id)} alt={t("meldungen.anhang")} />}
                  <a href={meldungAnhangAdresse(m.id)} download>
                    {t("meldungen.anhang_laden", { groesse: `${String(Math.max(1, Math.round(m.anhang.groesse / 1024)))} KB` })}
                  </a>
                </div>
              )}
              {frage === m.id ? (
                <div className="einstellungen-loeschen-frage" role="group" aria-label={t("meldungen.loeschen")}>
                  <span>{t("meldungen.loeschen_frage")}</span>
                  {fehler && <span className="fehler">{t("fehler.allgemein")}</span>}
                  <div className="einstellungen-loeschen-knoepfe">
                    <button type="button" className="einstellungen-abbrechen" onClick={() => { setFrage(null); setFehler(false); }}>
                      {t("einstellungen.abbrechen")}
                    </button>
                    <button type="button" className="einstellungen-loeschen-ja" onClick={() => void loeschen(m.id)}>
                      {t("meldungen.loeschen")}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="admin-link" onClick={() => { setFehler(false); setFrage(m.id); }}>
                  {t("meldungen.loeschen")}
                </button>
              )}
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** Der Eintrag einer `Schluesselzeile`: ein Modellanbieter (Ticket 70) oder ein Dienst (Ticket 261). */
interface Schluesseleintrag extends Pick<Anbieterschluessel, "umgebung" | "gespeichert"> {
  id: string;
  name: string;
}

/**
 * Ticket 318: eine Zeile je Schlüssel, Name, Stand und "Ändern" oder "Eintragen". Erst der Klick öffnet das Feld. Die Seite
 * bekommt vom Server nur die letzten vier Zeichen. Steht auch ein Schlüssel in der Umgebung, sagt die Zeile, welcher gilt.
 * Ersetzen und Löschen fragen nach (Ticket 287).
 */
function Schluesselzeile(props: {
  eintrag: Schluesseleintrag;
  speichern: (id: string, schluessel: string) => Promise<Ergebnis<Seite>>;
  loeschen: (id: string) => Promise<Ergebnis<Seite>>;
  neueSeite: (seite: Seite) => void;
}) {
  const t = useT();
  const e = props.eintrag;
  const [offen, setOffen] = useState(false);
  const [eingabe, setEingabe] = useState("");
  const [meldung, setMeldung] = useState<{ text: string; fehler: boolean } | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [loeschenFragen, setLoeschenFragen] = useState(false);
  const [ersetzenFragen, setErsetzenFragen] = useState(false);
  const vorhanden = e.umgebung !== null || e.gespeichert !== null;

  function stand(): string {
    if (e.umgebung && e.gespeichert) {
      return t("modelle.schluessel.beide", { umgebung: e.umgebung.endung || "????", gespeichert: e.gespeichert.endung || "????" });
    }
    if (e.umgebung) return t("modelle.schluessel.umgebung", { endung: e.umgebung.endung || "????" });
    if (e.gespeichert && !e.gespeichert.lesbar) return t("modelle.schluessel.unlesbar");
    if (e.gespeichert) return t("modelle.schluessel.gespeichert", { endung: e.gespeichert.endung || "????" });
    return t("modelle.schluessel.keiner");
  }

  function schliessen() {
    setOffen(false);
    setEingabe("");
    setLoeschenFragen(false);
    setErsetzenFragen(false);
  }

  async function ausfuehren(arbeit: () => Promise<Ergebnis<Seite>>, erfolg: string) {
    setLaeuft(true);
    setMeldung(null);
    const ergebnis = await arbeit();
    setLaeuft(false);
    if (ergebnis.ok) {
      props.neueSeite(ergebnis.wert);
      schliessen();
    }
    setMeldung(ergebnis.ok ? { text: erfolg, fehler: false } : { text: ergebnis.meldung ?? t("fehler.allgemein"), fehler: true });
  }

  async function speichern(ereignis: SyntheticEvent) {
    ereignis.preventDefault();
    const schluessel = eingabe.trim();
    if (schluessel === "") return;
    // Ticket 287: Der alte Schlüssel ist nach dem Speichern endgültig weg, darum erst fragen.
    if (e.gespeichert && !ersetzenFragen) {
      setLoeschenFragen(false);
      setErsetzenFragen(true);
      return;
    }
    setErsetzenFragen(false);
    await ausfuehren(() => props.speichern(e.id, schluessel), t("modelle.schluessel.fertig", { anbieter: e.name }));
  }

  return (
    <form className="admin-schluessel" aria-label={e.name} onSubmit={(ereignis) => void speichern(ereignis)}>
      <div className="admin-zeile">
        <span className="admin-zeile-name">{e.name}</span>
        <span className="admin-zeile-stand leise">{stand()}</span>
        {offen ? null : (
          <button type="button" className="admin-link" onClick={() => { setMeldung(null); setOffen(true); }}>
            {t(vorhanden ? "modelle.schluessel.aendern" : "modelle.schluessel.eintragen")}
          </button>
        )}
      </div>
      {offen ? (
        <div className="adminseite-eingabe">
          <label>
            {t("modelle.schluessel.neu", { anbieter: e.name })}
            <input type="password" autoComplete="off" value={eingabe} onChange={(ereignis) => { setEingabe(ereignis.target.value); }} />
          </label>
          <button type="submit" className="haupt" disabled={laeuft || ersetzenFragen || eingabe.trim() === ""}>
            {t("modelle.schluessel.speichern")}
          </button>
          <button type="button" onClick={schliessen}>
            {t("einstellungen.abbrechen")}
          </button>
          {e.gespeichert && !loeschenFragen ? (
            <button type="button" className="admin-link admin-loeschen" disabled={laeuft} onClick={() => { setErsetzenFragen(false); setLoeschenFragen(true); }}>
              {t("modelle.schluessel.loeschen_kurz")}
            </button>
          ) : null}
        </div>
      ) : null}
      {loeschenFragen ? (
        <div className="einstellungen-loeschen-frage" role="group" aria-label={t("modelle.schluessel.loeschen")}>
          <span>{t("modelle.schluessel.loeschen_frage", { anbieter: e.name })}</span>
          <div className="einstellungen-loeschen-knoepfe">
            <button type="button" className="einstellungen-abbrechen" onClick={() => { setLoeschenFragen(false); }}>
              {t("einstellungen.abbrechen")}
            </button>
            <button
              type="button"
              className="einstellungen-loeschen-ja"
              disabled={laeuft}
              onClick={() => void ausfuehren(() => props.loeschen(e.id), t("modelle.schluessel.geloescht", { anbieter: e.name }))}
            >
              {t("modelle.schluessel.loeschen")}
            </button>
          </div>
        </div>
      ) : null}
      {ersetzenFragen ? (
        <div className="einstellungen-loeschen-frage" role="group" aria-label={t("modelle.schluessel.ersetzen")}>
          <span>{t("modelle.schluessel.ersetzen_frage", { anbieter: e.name })}</span>
          <div className="einstellungen-loeschen-knoepfe">
            <button type="button" className="einstellungen-abbrechen" onClick={() => { setErsetzenFragen(false); }}>
              {t("einstellungen.abbrechen")}
            </button>
            <button type="submit" className="einstellungen-loeschen-ja" disabled={laeuft}>
              {t("modelle.schluessel.ersetzen")}
            </button>
          </div>
        </div>
      ) : null}
      {meldung ? <p className={meldung.fehler ? "fehler" : "leise"}>{meldung.text}</p> : null}
    </form>
  );
}
