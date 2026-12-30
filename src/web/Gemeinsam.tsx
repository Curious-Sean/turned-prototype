import { useCallback, useEffect, useState } from "react";
import type { Challenge, Freund, Lernziel, ThemenUebersicht } from "../shared/schemas";
import {
  blockieren,
  challengeAendern,
  challengeAktion,
  challengeAnlegen,
  challengeEinladen,
  challengeLernzielAendern,
  challengeLernzielEntfernen,
  challengeLernzieleHinzufuegen,
  challengesLaden,
  freundeLaden,
  lernzieleLaden,
  themenLaden,
} from "./api";
import { Platzhalter } from "./Attrappe";
import { ELearningKarte } from "./ELearning";
import { SCHAUFENSTER } from "./fassung";
import { Info } from "./Rahmenfelder";
import { useSprache, useT } from "./sprache";
import { Icon } from "./Icon";
import { Zurueck } from "./Zurueck";

// Ticket 39: die Ansicht "Gemeinsam lernen" mit der Karte "Challenge" wie im Mockup, als XP-Challenge: Balken und
// "XP/Ziel XP" statt "6/8" Lernziele (04-oberflaeche.md, "Challenge"; 00-ueberblick.md, "Challenge"). Die Karte
// "E-Learning" kam mit Ticket 42, siehe `ELearning.tsx`. Ticket 169: daneben die Lernziel-Challenge wie im Mockup, "Drachenkunde ·
// alle Lernziele bis 12.12." und "6/8". Ihre Liste steht aufklappbar in der Karte, getrennt von den Themen der Person.

/** Ein Tag in `tage` Tagen ab heute, im Format JJJJ-MM-TT, nach der Uhr des Browsers. */
function inTagen(tage: number): string {
  const d = new Date();
  d.setDate(d.getDate() + tage);
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "12.12." aus JJJJ-MM-TT. */
function tagKurz(tag: string): string {
  const [, monat, t] = tag.split("-");
  return `${String(Number(t))}.${String(Number(monat))}.`;
}

type Melden = (text: string, stoerung?: boolean) => void;

export function Gemeinsam(props: {
  zurueck: () => void;
  melden: Melden;
  themenGeaendert: () => void;
  eLearningErstellen: () => void;
  eLearningAendern: (id: string) => void;
  eLearningGeoeffnet: (themaId: string) => void;
}) {
  const t = useT();
  return (
    <main className="gemeinsam-seite">
      <Zurueck ziel="profil.zurueck" zurueck={props.zurueck} />
      <div className="streak-kopf">
        <Icon name="groups-fill" groesse={38} className="gruppen-symbol" />
        <h1>{t("gemeinsam.titel")}</h1>
      </div>
      <span className="klein">{t("gemeinsam.beschreibung")}</span>
      {/* Ticket 698: Die App hat nur ein Konto. Im Schaufenster bleibt die Ansicht, wie sie war. */}
      {SCHAUFENSTER ? (
        <Challenges {...props} />
      ) : (
        <section className="streak-karte" aria-label={t("challenge.titel")}>
          <Platzhalter attrappe="challenge" icon="groups-fill" text={t("challenge.titel")} />
        </section>
      )}
      <ELearningKarte
        erstellen={props.eLearningErstellen}
        aendern={props.eLearningAendern}
        melden={props.melden}
        geoeffnet={props.eLearningGeoeffnet}
      />
    </main>
  );
}

function Challenges(props: { melden: Melden; themenGeaendert: () => void }) {
  const t = useT();
  const [liste, setListe] = useState<Challenge[] | null>(null);
  const [freunde, setFreunde] = useState<Freund[]>([]);

  const laden = useCallback(async () => {
    const [c, f] = await Promise.all([challengesLaden(), freundeLaden()]);
    if (c.ok) setListe(c.wert);
    if (f.ok) setFreunde(f.wert);
  }, []);
  useEffect(() => {
    void laden();
  }, [laden]);

  return (
    <>
      {liste?.length === 0 && <p className="klein leise">{t("challenge.leer")}</p>}
      {liste?.map((c) => (
        <ChallengeKarte
          key={c.id}
          challenge={c}
          freunde={freunde}
          geaendert={() => void laden()}
          themenGeaendert={props.themenGeaendert}
          melden={props.melden}
        />
      ))}
      <NeueChallenge
        geaendert={() => {
          void laden();
          props.themenGeaendert();
        }}
        melden={props.melden}
      />
    </>
  );
}

function ChallengeKarte(props: {
  challenge: Challenge;
  freunde: Freund[];
  geaendert: () => void;
  themenGeaendert: () => void;
  melden: Melden;
}) {
  const t = useT();
  const { sprache } = useSprache();
  const c = props.challenge;
  const [wahl, setWahl] = useState("");
  const [aendert, setAendert] = useState(false);
  const [blockierenFrage, setBlockierenFrage] = useState<string | null>(null);
  const ich = c.teilnehmende.find((p) => p.du);
  const zahl = (n: number) => new Intl.NumberFormat(sprache === "de" ? "de-CH" : "en").format(n);
  // Wer schon dabei ist, steht nicht mehr zur Wahl. Eingeladene sieht die Karte nicht, der Server meldet sie mit 409.
  const waehlbar = props.freunde.filter((f) => !c.teilnehmende.some((p) => p.benutzername === f.benutzername));

  async function aktion(was: "beitreten" | "austreten") {
    const ergebnis = await challengeAktion(c.id, was);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    if (was === "austreten" && c.beigetreten) props.melden(t("challenge.ausgetreten"));
    // Ticket 169: Der Beitritt in eine Lernziel-Challenge legt ein neues Thema an.
    if (was === "beitreten" && c.art === "lernziele") props.themenGeaendert();
    props.geaendert();
  }

  async function einladen() {
    if (!wahl) return;
    const ergebnis = await challengeEinladen(c.id, wahl);
    if (!ergebnis.ok && ergebnis.code !== "schon_dabei") {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    props.melden(t("challenge.eingeladen", { name: wahl }));
    setWahl("");
  }

  async function jaBlockieren(name: string) {
    const ergebnis = await blockieren(name);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setBlockierenFrage(null);
    props.melden(t("freunde.blockiert", { name }));
    props.geaendert();
  }

  return (
    <section className="streak-karte challenge-karte" aria-label={t("challenge.titel")}>
      <h2>{t("challenge.titel")}</h2>
      <span>
        {c.zielXp === null
          ? t("challenge.zeile_lernziele", { name: c.name, ende: tagKurz(c.ende), xp: zahl(ich?.xp ?? 0) })
          : t("challenge.zeile", { ziel: zahl(c.zielXp), ende: tagKurz(c.ende), xp: zahl(ich?.xp ?? 0) })}
      </span>
      <ul className="challenge-tafel">
        {c.teilnehmende.map((p) => {
          // XP gegen das XP-Ziel, in einer Lernziel-Challenge erreichte Lernziele gegen die Länge der Liste.
          const [wert, ziel] = c.zielXp === null ? [p.erreicht, c.lernziele.length] : [p.xp, c.zielXp];
          const prozent = wert === null || ziel === 0 ? 0 : Math.min(100, (wert / ziel) * 100);
          const stand =
            wert === null
              ? ""
              : c.zielXp === null
                ? t("challenge.stand_lernziele", { erreicht: zahl(wert), gesamt: zahl(ziel) })
                : t("challenge.stand", { xp: zahl(wert), ziel: zahl(ziel) });
          return (
            <li key={p.benutzername} className={p.du ? "du" : undefined}>
              <span className="challenge-name">{p.du ? t("challenge.du") : p.benutzername}</span>
              <span className="challenge-balken">
                <span style={{ width: `${String(prozent)}%` }} />
              </span>
              <span className="challenge-stand">{stand}</span>
              {!p.du && (
                <button
                  type="button"
                  className="blockieren"
                  onClick={() => { setBlockierenFrage(p.benutzername); }}
                  aria-label={`${t("freunde.blockieren")} ${p.benutzername}`}
                >
                  {t("freunde.blockieren")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {blockierenFrage && (
        <div className="blockieren-frage">
          <span>{t("freunde.blockieren_frage", { name: blockierenFrage })}</span>
          <div className="knoepfe">
            <button type="button" onClick={() => { setBlockierenFrage(null); }}>
              {t("freunde.abbrechen")}
            </button>
            <button type="button" className="gefahr" onClick={() => void jaBlockieren(blockierenFrage)}>
              {t("freunde.blockieren_ja")}
            </button>
          </div>
        </div>
      )}
      {c.art === "lernziele" && <ChallengeListe challenge={c} geaendert={props.geaendert} melden={props.melden} />}
      <span className="klein leise sichtbar-hinweis">
        <Icon name="visibility" groesse={15} />
        {c.beigetreten ? t("challenge.hinweis") : t("challenge.hinweis_vorher")}
      </span>
      {c.eigene && (
        <div className="challenge-einladen">
          {waehlbar.length === 0 ? (
            <span className="klein leise">{t("challenge.keine_freunde")}</span>
          ) : (
            <>
              <select aria-label={t("challenge.freund_waehlen")} value={wahl} onChange={(e) => { setWahl(e.target.value); }}>
                <option value="" />
                {waehlbar.map((f) => (
                  <option key={f.benutzername} value={f.benutzername}>
                    {f.benutzername}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => void einladen()} disabled={!wahl}>
                {t("challenge.einladen")}
              </button>
            </>
          )}
        </div>
      )}
      {aendert && c.aenderbar && (
        <ChallengeAendern
          challenge={c}
          fertig={() => {
            setAendert(false);
            props.geaendert();
            // Der neue Name einer Lernziel-Challenge gilt auch für ihr Thema in der Leiste.
            if (c.art === "lernziele") props.themenGeaendert();
          }}
          abbrechen={() => { setAendert(false); }}
          melden={props.melden}
        />
      )}
      <div className="knoepfe">
        {c.aenderbar && !aendert && (
          <button type="button" onClick={() => { setAendert(true); }}>
            {t("challenge.aendern")}
          </button>
        )}
        {c.beigetreten ? (
          <button type="button" onClick={() => void aktion("austreten")}>
            {t("challenge.austreten")}
          </button>
        ) : (
          <>
            <button type="button" onClick={() => void aktion("beitreten")}>
              {t("challenge.beitreten")}
            </button>
            <button type="button" onClick={() => void aktion("austreten")}>
              {t("challenge.ablehnen")}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * Ticket 273: Name oder XP-Ziel und letzter Tag der eigenen Challenge, mit den Feldern von "Neue Challenge". Tritt
 * jemand bei, während das Formular offen ist, lehnt der Server ab; die Person liest den Grund und die Karte lädt neu.
 */
function ChallengeAendern(props: { challenge: Challenge; fertig: () => void; abbrechen: () => void; melden: Melden }) {
  const t = useT();
  const c = props.challenge;
  const [ziel, setZiel] = useState(String(c.zielXp ?? ""));
  const [name, setName] = useState(c.name);
  const [ende, setEnde] = useState(c.ende);
  const zielXp = Number(ziel);
  const vollstaendig = ende !== "" && (c.art === "xp" ? Number.isInteger(zielXp) && zielXp >= 1 : name.trim() !== "");

  async function speichern() {
    const ergebnis = await challengeAendern(c.id, c.art === "xp" ? { zielXp, ende } : { name: name.trim(), ende });
    if (!ergebnis.ok && ergebnis.code !== "schon_beigetreten") {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    if (ergebnis.ok) props.melden(t("challenge.geaendert"));
    else props.melden(t("challenge.schon_beigetreten"), true);
    props.fertig();
  }

  return (
    <form
      className="challenge-felder"
      aria-label={t("challenge.aendern")}
      onSubmit={(e) => {
        e.preventDefault();
        void speichern();
      }}
    >
      {c.art === "xp" ? (
        <label>
          {t("challenge.ziel")}
          <input type="number" min={1} max={100_000} value={ziel} onChange={(e) => { setZiel(e.target.value); }} />
        </label>
      ) : (
        <label>
          {t("challenge.name")}
          <input value={name} maxLength={120} onChange={(e) => { setName(e.target.value); }} />
        </label>
      )}
      <label>
        {t("challenge.ende")}
        <input type="date" min={inTagen(0)} value={ende} onChange={(e) => { setEnde(e.target.value); }} />
      </label>
      <button type="submit" disabled={!vollstaendig}>
        {t("challenge.lernziel_speichern")}
      </button>
      <button type="button" onClick={props.abbrechen}>
        {t("freunde.abbrechen")}
      </button>
    </form>
  );
}

/**
 * Ticket 169: die Liste der Lernziel-Challenge, aufklappbar. Alle sehen den Wortlaut. Die erstellende Person ändert,
 * entfernt und ergänzt hier, getrennt von ihren eigenen Themen.
 */
function ChallengeListe(props: { challenge: Challenge; geaendert: () => void; melden: Melden }) {
  const t = useT();
  const c = props.challenge;
  const [bearbeitet, setBearbeitet] = useState<{ id: string; wortlaut: string } | null>(null);
  const [neue, setNeue] = useState<Map<string, string>>(new Map());

  async function speichern() {
    if (!bearbeitet || bearbeitet.wortlaut.trim() === "") return;
    const ergebnis = await challengeLernzielAendern(c.id, bearbeitet.id, bearbeitet.wortlaut);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setBearbeitet(null);
    props.geaendert();
  }

  async function entfernen(id: string) {
    const ergebnis = await challengeLernzielEntfernen(c.id, id);
    if (!ergebnis.ok) {
      props.melden(ergebnis.code === "letztes_lernziel" ? t("challenge.letztes_lernziel") : t("fehler.allgemein"), true);
      return;
    }
    props.geaendert();
  }

  async function hinzufuegen() {
    if (neue.size === 0) return;
    const ergebnis = await challengeLernzieleHinzufuegen(c.id, [...neue.keys()]);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setNeue(new Map());
    props.melden(t("challenge.lernziele_hinzugefuegt"));
    props.geaendert();
  }

  return (
    <details className="challenge-liste">
      <summary>
        {t("challenge.lernziele")} ({String(c.lernziele.length)}) <Info text={t("challenge.lernziele_hilfe")} />
      </summary>
      <ol>
        {c.lernziele.map((l) =>
          bearbeitet?.id === l.id ? (
            <li key={l.id}>
              <input
                aria-label={t("challenge.lernziel_wortlaut")}
                value={bearbeitet.wortlaut}
                maxLength={300}
                onChange={(e) => {
                  setBearbeitet({ id: l.id, wortlaut: e.target.value });
                }}
              />
              <button type="button" onClick={() => void speichern()}>
                {t("challenge.lernziel_speichern")}
              </button>
              <button type="button" onClick={() => { setBearbeitet(null); }}>
                {t("freunde.abbrechen")}
              </button>
            </li>
          ) : (
            <li key={l.id}>
              <span>{l.wortlaut}</span>
              {c.eigene && (
                <>
                  <button type="button" className="klein-knopf" onClick={() => { setBearbeitet({ id: l.id, wortlaut: l.wortlaut }); }}>
                    {t("challenge.lernziel_bearbeiten")}
                  </button>
                  <button type="button" className="klein-knopf" onClick={() => void entfernen(l.id)}>
                    {t("challenge.lernziel_entfernen")}
                  </button>
                </>
              )}
            </li>
          ),
        )}
      </ol>
      {!c.beigetreten && <span className="klein leise">{t("challenge.beitritt_thema", { name: c.name })}</span>}
      {c.eigene && (
        <>
          <span className="klein leise">{t("challenge.aenderung_hinweis")}</span>
          <LernzielAuswahl gewaehlt={neue} setGewaehlt={setNeue} />
          <button type="button" onClick={() => void hinzufuegen()} disabled={neue.size === 0}>
            {t("challenge.lernziele_hinzufuegen")}
          </button>
        </>
      )}
    </details>
  );
}

/**
 * Ticket 169: Lernziele aus den eigenen Themen wählen, Thema für Thema. Die Wahl bleibt beim Wechsel des Themas.
 * `gewaehlt` ordnet jeder gewählten Lernziel-ID ihren Wortlaut zu, in der Reihenfolge der Wahl.
 */
function LernzielAuswahl(props: { gewaehlt: Map<string, string>; setGewaehlt: (neu: Map<string, string>) => void }) {
  const t = useT();
  const [themen, setThemen] = useState<ThemenUebersicht["themen"]>([]);
  const [themaId, setThemaId] = useState("");
  const [lernziele, setLernziele] = useState<Lernziel[] | null>(null);

  useEffect(() => {
    void themenLaden().then((ergebnis) => {
      if (ergebnis.ok) setThemen(ergebnis.wert.themen);
    });
  }, []);

  useEffect(() => {
    if (!themaId) return;
    let aktuell = true;
    void lernzieleLaden(themaId).then((ergebnis) => {
      if (aktuell && ergebnis.ok) setLernziele(ergebnis.wert);
    });
    return () => {
      aktuell = false;
    };
  }, [themaId]);

  function umschalten(l: Lernziel) {
    const neu = new Map(props.gewaehlt);
    if (neu.has(l.id)) neu.delete(l.id);
    else neu.set(l.id, l.wortlaut);
    props.setGewaehlt(neu);
  }

  return (
    <div className="challenge-auswahl">
      <label>
        {t("challenge.thema_waehlen")}
        <select
          value={themaId}
          onChange={(e) => {
            setLernziele(null);
            setThemaId(e.target.value);
          }}
        >
          <option value="" />
          {themen.map((th) => (
            <option key={th.id} value={th.id}>
              {th.name}
            </option>
          ))}
        </select>
      </label>
      {themaId && lernziele?.length === 0 && <span className="klein leise">{t("challenge.thema_ohne_lernziele")}</span>}
      {themaId &&
        lernziele?.map((l) => (
          <label key={l.id} className="challenge-haken">
            <input type="checkbox" checked={props.gewaehlt.has(l.id)} onChange={() => { umschalten(l); }} />
            {l.kurznummer} {l.wortlaut}
          </label>
        ))}
      {props.gewaehlt.size > 0 && <span className="klein leise">{t("challenge.gewaehlt", { n: String(props.gewaehlt.size) })}</span>}
    </div>
  );
}

function NeueChallenge(props: { geaendert: () => void; melden: Melden }) {
  const t = useT();
  const [art, setArt] = useState<Challenge["art"]>("xp");
  const [ziel, setZiel] = useState("500");
  const [ende, setEnde] = useState(inTagen(7));
  const [name, setName] = useState("");
  const [gewaehlt, setGewaehlt] = useState<Map<string, string>>(new Map());

  async function erstellen() {
    let ergebnis;
    if (art === "xp") {
      const zielXp = Number(ziel);
      if (!Number.isInteger(zielXp) || zielXp < 1 || !ende) {
        props.melden(t("fehler.allgemein"), true);
        return;
      }
      ergebnis = await challengeAnlegen({ zielXp, ende });
    } else {
      if (name.trim() === "" || gewaehlt.size === 0 || !ende) {
        props.melden(t("challenge.lernziele_fehlen"), true);
        return;
      }
      ergebnis = await challengeAnlegen({ name: name.trim(), ende, lernziele: [...gewaehlt.keys()] });
    }
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setName("");
    setGewaehlt(new Map());
    props.melden(t("challenge.erstellt"));
    props.geaendert();
  }

  return (
    <section className="streak-karte challenge-neu" aria-labelledby="challenge-neu-titel">
      <h2 id="challenge-neu-titel">{t("challenge.neu")}</h2>
      <div className="wahl" role="radiogroup" aria-label={t("challenge.art")}>
        {(["xp", "lernziele"] as const).map((w) => (
          <button
            key={w}
            type="button"
            role="radio"
            aria-checked={art === w}
            className={art === w ? "an" : undefined}
            onClick={() => {
              setArt(w);
            }}
          >
            {w === "xp" ? t("challenge.art_xp") : t("challenge.art_lernziele")}
          </button>
        ))}
      </div>
      {art === "lernziele" && (
        <>
          <span className="klein leise">{t("challenge.kopie_hinweis")}</span>
          <div className="challenge-felder">
            <label>
              {t("challenge.name")}
              <input value={name} maxLength={120} onChange={(e) => { setName(e.target.value); }} />
            </label>
          </div>
          <LernzielAuswahl gewaehlt={gewaehlt} setGewaehlt={setGewaehlt} />
        </>
      )}
      <div className="challenge-felder">
        {art === "xp" && (
          <label>
            {t("challenge.ziel")}
            <input type="number" min={1} step={50} value={ziel} onChange={(e) => { setZiel(e.target.value); }} />
          </label>
        )}
        <label>
          {t("challenge.ende")}
          <input type="date" min={inTagen(0)} value={ende} onChange={(e) => { setEnde(e.target.value); }} />
        </label>
        <button type="button" onClick={() => void erstellen()}>
          {t("challenge.erstellen")}
        </button>
      </div>
    </section>
  );
}
