import { useCallback, useEffect, useState } from "react";
import {
  ABFRAGE_STANDARD,
  eLearningTeilSchema,
  fokusSchema,
  startregler,
  type AbfrageAbstand,
  type ELearningAuswahl,
  type ELearningEintrag,
  type ELearningTeil,
  type ELearningVorgabe,
  type Fokus,
  type Lernziel,
  type ThemenSession,
  type Tiefe,
} from "../shared/schemas";
import {
  eLearningAuswahlLaden,
  eLearningErstellen,
  eLearningFassungSpeichern,
  eLearningLoeschen,
  eLearningOeffnen,
  eLearningsLaden,
  eLearningVorgabeLaden,
  lernzieleLaden,
  themenLaden,
  themenSessionsLaden,
} from "./api";
import { Platzhalter, useAttrappe } from "./Attrappe";
import { DialogHintergrund } from "./DialogHintergrund";
import { SCHAUFENSTER } from "./fassung";
import { Icon } from "./Icon";
import type { ELearningMaterial, ZumELearning } from "./Leistensuche";
import { Fehlermeldung } from "./Meldefenster";
import { useSprache, useT } from "./sprache";
import { Steuerwahl, Wahl } from "./Steuerfelder";

// Ticket 42: E-Learning erstellen, öffnen und löschen (03-lernablauf.md, "E-Learning erstellen", Tabelle "Was gebaut
// wird"). Die Karte steht in "Gemeinsam lernen", der Assistent mit drei Schritten ist eine eigene Ansicht wie im Mockup.
// Ticket 483: Material sucht die Person frei über alle ihre Themen, mit "Aus der Suche" wie im Mockup. Die Suche der
// Seitenleiste öffnet dafür im Vollbild, siehe `ZumELearning`. Lernziele und Sessions kommen weiter aus dem gewählten Thema.

type Melden = (text: string, stoerung?: boolean) => void;

/** Der Link zu einem Token, mit der Adresse, unter der die App gerade läuft. */
export function eLearningLink(token: string): string {
  return `${window.location.origin}/e/${token}`;
}

/** Das Token aus einem eingefügten Link oder das Eingegebene selbst. */
function tokenAus(eingabe: string): string {
  const text = eingabe.trim();
  const stelle = text.lastIndexOf("/e/");
  return (stelle >= 0 ? text.slice(stelle + 3) : text).replace(/[/?#].*$/, "");
}

/** Ein Passwort im Format xxxxx-xxxxx ohne verwechselbare Zeichen, wie "Erzeugen" im Mockup. */
function passwortErzeugen(): string {
  const zeichen = "abcdefghjkmnpqrstuvwxyz23456789";
  const zufall = crypto.getRandomValues(new Uint32Array(10));
  const teil = (von: number) => Array.from(zufall.slice(von, von + 5), (z) => zeichen[z % zeichen.length]).join("");
  return `${teil(0)}-${teil(5)}`;
}

/** Die Karte "E-Learning" in "Gemeinsam lernen" mit der Liste "Deine E-Learnings". Ticket 698: "Link öffnen" geht nur im Schaufenster auf. */
export function ELearningKarte(props: { erstellen: () => void; aendern: (id: string) => void; melden: Melden; geoeffnet: (themaId: string) => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [liste, setListe] = useState<ELearningEintrag[]>([]);
  const [dialog, setDialog] = useState(false);
  const [loeschenFrage, setLoeschenFrage] = useState<string | null>(null);

  const laden = useCallback(async () => {
    const ergebnis = await eLearningsLaden();
    if (ergebnis.ok) setListe(ergebnis.wert);
  }, []);
  useEffect(() => {
    void laden();
  }, [laden]);

  async function loeschen(id: string) {
    const ergebnis = await eLearningLoeschen(id);
    setLoeschenFrage(null);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    props.melden(t("e_learning.geloescht"));
    void laden();
  }

  const datum = (iso: string) => new Intl.DateTimeFormat(sprache, { dateStyle: "medium" }).format(new Date(iso));

  return (
    <section className="streak-karte" aria-label={t("e_learning.titel")}>
      <h2>{t("e_learning.titel")}</h2>
      <span>{t("e_learning.beschreibung")}</span>
      <div className="knopfreihe">
        <button type="button" className="haupt" onClick={props.erstellen}>
          <Icon name="add_link" groesse={17} />
          {t("e_learning.erstellen")}
        </button>
        {SCHAUFENSTER && (
          <button
            type="button"
            className="neben"
            onClick={() => {
              setDialog(true);
            }}
          >
            <Icon name="link" groesse={17} />
            {t("e_learning.link_oeffnen")}
          </button>
        )}
      </div>
      {!SCHAUFENSTER && <Platzhalter attrappe="e_learning_link" icon="link" text={t("e_learning.link_oeffnen")} />}
      {liste.length > 0 && (
        <>
          <h3 className="feldname">{t("e_learning.deine")}</h3>
          <ul className="e-learning-liste">
            {liste.map((e) => (
              <li key={e.id}>
                <span className="wachsen">{e.titel}</span>
                <span className="leise klein">{datum(e.angelegtAm)}</span>
                {loeschenFrage === e.id ? (
                  <span className="rueckfrage-knoepfe" role="alert">
                    <span className="klein">{t("e_learning.loeschen_frage")}</span>
                    <button
                      type="button"
                      className="neben"
                      onClick={() => {
                        setLoeschenFrage(null);
                      }}
                    >
                      {t("e_learning.loeschen_nein")}
                    </button>
                    <button type="button" className="loeschen" onClick={() => void loeschen(e.id)}>
                      {t("e_learning.loeschen")}
                    </button>
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      className="neben"
                      onClick={() => {
                        props.aendern(e.id);
                      }}
                    >
                      {t("e_learning.aendern")}
                    </button>
                    <button
                      type="button"
                      className="neben"
                      onClick={() => {
                        setLoeschenFrage(e.id);
                      }}
                    >
                      {t("e_learning.loeschen")}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {dialog && (
        <LinkOeffnen
          schliessen={() => {
            setDialog(false);
          }}
          geoeffnet={props.geoeffnet}
        />
      )}
    </section>
  );
}

/** Dialog "Link öffnen": Link und Passwort. Jedes Öffnen legt eine neue Kopie an. */
function LinkOeffnen(props: { schliessen: () => void; geoeffnet: (themaId: string) => void }) {
  const t = useT();
  const [link, setLink] = useState("");
  const [passwort, setPasswort] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  async function oeffnen() {
    const token = tokenAus(link);
    if (!token) return;
    setLaeuft(true);
    setFehler(null);
    const ergebnis = await eLearningOeffnen(token, passwort);
    setLaeuft(false);
    if (ergebnis.ok) {
      props.geoeffnet(ergebnis.wert.themaId);
      return;
    }
    setFehler(
      ergebnis.code === "falsches_passwort"
        ? t("e_learning.falsches_passwort")
        : ergebnis.code === "e_learning_gesperrt"
          ? t("e_learning.gesperrt")
          : ergebnis.code === "nicht_gefunden"
            ? t("e_learning.unbekannt")
            : t("fehler.allgemein"),
    );
  }

  return (
    <DialogHintergrund beiEscape={props.schliessen}>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="link-oeffnen-titel">
        <div className="dialog-kopf">
          <h3 id="link-oeffnen-titel">{t("e_learning.link_oeffnen")}</h3>
          <button type="button" className="symbol" onClick={props.schliessen} aria-label={t("e_learning.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <label className="feld">
          <span className="feldname">{t("e_learning.link")}</span>
          <input
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
            }}
          />
        </label>
        <label className="feld">
          <span className="feldname">{t("e_learning.passwort")}</span>
          <input
            value={passwort}
            placeholder={t("e_learning.passwort_leer")}
            onChange={(e) => {
              setPasswort(e.target.value);
            }}
          />
        </label>
        {fehler && <Fehlermeldung text={fehler} meldbar={false} />}
        <div className="dialog-fuss rechts">
          <button type="button" className="neben" onClick={props.schliessen}>
            {t("e_learning.abbrechen")}
          </button>
          <button type="button" className="haupt" disabled={laeuft || tokenAus(link) === ""} onClick={() => void oeffnen()}>
            {t("e_learning.oeffnen")}
          </button>
        </div>
      </div>
    </DialogHintergrund>
  );
}

/** Was im Thema zur Wahl steht. */
interface Auswahl extends ELearningAuswahl {
  lernziele: Lernziel[];
  sessions: ThemenSession[];
}

/** Ticket 489: eine Karteikarte zum Ankreuzen, mit der Kurznummer ihres Lernziels. */
function KartenZeile(props: { karte: ELearningAuswahl["karten"][number]; kurznummer: string | undefined; an: boolean; setzen: (ids: string[], an: boolean) => void }) {
  return (
    <li>
      <label className="wachsen">
        <input
          type="checkbox"
          checked={props.an}
          onChange={(e) => {
            props.setzen([props.karte.id], e.target.checked);
          }}
        />
        <span className="kennung">{props.kurznummer}</span>
        <span className="ziel-text">{props.karte.frage}</span>
      </label>
    </li>
  );
}

/** Ticket 483: das Symbol einer Marke im Feld "Material". */
const MATERIAL_SYMBOL = { dokument: "picture_as_pdf", notiz: "sticky_note_2", mitschrift: "description" } as const satisfies Record<ELearningMaterial["art"], string>;

/**
 * Die Ansicht "Neues E-Learning" mit drei Schritten wie im Mockup: Inhalt, Ablauf, Teilen. Mit `aendern` (Ticket 155)
 * steht darin die gespeicherte Auswahl dieses E-Learnings, und am Ende entsteht eine neue Fassung unter demselben Link.
 * Ticket 698: In der App ist das Teilen ein Platzhalter. Dort öffnet die Person ihr E-Learning gleich selbst als Thema.
 */
export function ELearningErstellen(props: { aendern?: string; zurueck: () => void; melden: Melden; ausDerSuche: (z: ZumELearning) => void; geoeffnet: (themaId: string) => void }) {
  const t = useT();
  const [schritt, setSchritt] = useState(0);
  const [themen, setThemen] = useState<{ id: string; name: string }[]>([]);
  const [titel, setTitel] = useState("");
  const [themaId, setThemaId] = useState<string | null>(null);
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  /** Die gewählten Lernziele in ihrer Reihenfolge; abgewählte stehen in `aus`. */
  const [reihenfolge, setReihenfolge] = useState<string[]>([]);
  const [aus, setAus] = useState<ReadonlySet<string>>(new Set());
  /** Ticket 483: Material aus der Suche, aus jedem Thema. Bleibt beim Wechsel des Themas stehen, wie im Mockup. */
  const [material, setMaterial] = useState<ELearningMaterial[]>([]);
  /** Ticket 489: die gewählten Karteikarten. Es zählen nur die zu gewählten Lernzielen, siehe `karten`. */
  const [kartenAn, setKartenAn] = useState<ReadonlySet<string>>(new Set());
  const [teile, setTeile] = useState<Record<string, ELearningTeil[]>>({});
  const [rechte, setRechte] = useState(false);
  const [fokus, setFokus] = useState<Fokus>("verstehen");
  const [tiefe, setTiefe] = useState<Tiefe>("standard");
  const [abfrageAbstand, setAbfrageAbstand] = useState<AbfrageAbstand>(ABFRAGE_STANDARD);
  const [weglassen, setWeglassen] = useState("");
  const [tiefenfilter, setTiefenfilter] = useState("");
  const [passwortAn, setPasswortAn] = useState(SCHAUFENSTER);
  const [passwort, setPasswort] = useState("");
  const [erstellt, setErstellt] = useState<{ link: string; passwort: string | null } | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [vorgabe, setVorgabe] = useState<ELearningVorgabe | null>(null);
  const [ladefehler, setLadefehler] = useState(false);

  const schenken = useAttrappe("woche_schenken");
  const { aendern } = props;

  useEffect(() => {
    let gilt = true;
    void Promise.all([themenLaden(), aendern === undefined ? null : eLearningVorgabeLaden(aendern)]).then(([ergebnis, v]) => {
      if (!gilt) return;
      if (!ergebnis.ok || v?.ok === false) {
        setLadefehler(true);
        return;
      }
      if (v) {
        setVorgabe(v.wert);
        setTitel(v.wert.titel);
        setMaterial(v.wert.material);
        const a = v.wert.auswahl;
        if (a) {
          setFokus(a.fokus);
          setTiefe(a.tiefe);
          setAbfrageAbstand(a.abfrageAbstand);
          setWeglassen(a.weglassen);
          setTiefenfilter(a.tiefenfilter);
        }
      }
      setThemen(ergebnis.wert.themen);
      setThemaId((alt) => alt ?? v?.wert.themaId ?? ergebnis.wert.themen[0]?.id ?? null);
    });
    return () => {
      gilt = false;
    };
  }, [aendern]);

  // Lädt, was im Thema zur Wahl steht. Lernziele sind vorgewählt, Karteikarten und Sessions nicht.
  // Ticket 155: Beim Ändern gilt im Thema des E-Learnings die gespeicherte Auswahl.
  useEffect(() => {
    setAuswahl(null);
    setTeile({});
    setKartenAn(new Set());
    setAus(new Set());
    if (themaId === null) return;
    let gilt = true;
    void Promise.all([lernzieleLaden(themaId), themenSessionsLaden(themaId), eLearningAuswahlLaden(themaId)]).then(([l, s, a]) => {
      if (!gilt || !l.ok || !s.ok || !a.ok) return;
      setAuswahl({ lernziele: l.wert, sessions: s.wert, ...a.wert });
      const ids = l.wert.map((x) => x.id);
      const alt = vorgabe?.themaId === themaId ? vorgabe.auswahl : null;
      if (!alt) {
        setReihenfolge(ids);
        return;
      }
      const uebrige = ids.filter((id) => !alt.lernziele.includes(id));
      setReihenfolge([...alt.lernziele.filter((id) => ids.includes(id)), ...uebrige]);
      setAus(new Set(uebrige));
      setKartenAn(new Set(alt.karten));
      setTeile(Object.fromEntries(alt.sessions.map((x) => [x.id, x.teile])));
    });
    return () => {
      gilt = false;
    };
  }, [themaId, vorgabe]);

  const lernziele = reihenfolge.filter((id) => !aus.has(id));
  const sessions = Object.entries(teile).filter(([, x]) => x.length > 0);
  /** Die Karteikarten zu den gewählten Lernzielen, in deren Reihenfolge, und davon die gewählten. */
  const kartenZurWahl = lernziele.flatMap((id) => auswahl?.karten.filter((k) => k.lernzielId === id) ?? []);
  const kurznummer = (id: string) => auswahl?.lernziele.find((l) => l.id === id)?.kurznummer;
  const karten = kartenZurWahl.filter((k) => kartenAn.has(k.id)).map((k) => k.id);
  // Turnys Fragen werden in der Kopie zu Karteikarten, darum zählen sie hier mit (Ticket 487).
  const mitKarten = karten.length > 0 || sessions.some(([, x]) => x.includes("fragen"));
  const idsDer = (art: ELearningMaterial["art"]) => material.filter((m) => m.art === art).map((m) => m.id);
  const dokumente = idsDer("dokument");
  const fehlt = lernziele.length === 0
    ? t("e_learning.fehlt_lernziel")
    : dokumente.length > 0 && !rechte
      ? t("e_learning.fehlt_rechte")
      : aendern === undefined && passwortAn && passwort.trim() === ""
        ? t("e_learning.fehlt_passwort")
        : titel.trim() === ""
          ? t("e_learning.fehlt_titel")
          : null;

  function verschieben(stelle: number, richtung: number) {
    const ziel = stelle + richtung;
    if (ziel < 0 || ziel >= reihenfolge.length) return;
    setReihenfolge((alt) => {
      const neu = [...alt];
      [neu[stelle], neu[ziel]] = [neu[ziel] ?? "", neu[stelle] ?? ""];
      return neu;
    });
  }

  async function erstellen() {
    if (fehlt || themaId === null) return;
    setLaeuft(true);
    const eingabe = {
      titel: titel.trim(),
      themaId,
      lernziele,
      dokumente,
      notizen: idsDer("notiz"),
      mitschriften: idsDer("mitschrift"),
      karten,
      sessions: sessions.map(([id, x]) => ({ id, teile: x })),
      rechte,
      fokus,
      tiefe,
      abfrageAbstand,
      weglassen,
      tiefenfilter,
    };
    if (aendern !== undefined) {
      const gespeichert = await eLearningFassungSpeichern(aendern, eingabe);
      setLaeuft(false);
      if (gespeichert.ok) props.zurueck();
      props.melden(t(gespeichert.ok ? "e_learning.fassung_gespeichert" : "fehler.allgemein"), !gespeichert.ok);
      return;
    }
    const pw = passwortAn ? passwort.trim() : null;
    const ergebnis = await eLearningErstellen({ ...eingabe, passwort: pw });
    if (ergebnis.ok && !SCHAUFENSTER) {
      const kopie = await eLearningOeffnen(ergebnis.wert.token, "");
      if (kopie.ok) {
        props.geoeffnet(kopie.wert.themaId);
        return;
      }
      props.zurueck();
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setLaeuft(false);
    if (!ergebnis.ok) {
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    setErstellt({ link: eLearningLink(ergebnis.wert.token), passwort: pw });
  }

  function kopieren() {
    if (!erstellt) return;
    const text = erstellt.passwort === null ? erstellt.link : `${erstellt.link}\n${t("e_learning.passwort_zeile", { passwort: erstellt.passwort })}`;
    void navigator.clipboard.writeText(text).then(() => {
      props.melden(t("e_learning.kopiert"));
    });
  }

  function kartenSetzen(ids: string[], an: boolean) {
    setKartenAn((alt) => {
      const neu = new Set(alt);
      for (const id of ids) {
        if (an) neu.add(id);
        else neu.delete(id);
      }
      return neu;
    });
  }

  function dokumenteSetzen(liste: { id: string; titel: string }[], an: boolean) {
    const ids = new Set(liste.map((d) => d.id));
    setMaterial((alt) => [
      ...alt.filter((m) => !(m.art === "dokument" && ids.has(m.id))),
      ...(an ? liste.map((d) => ({ art: "dokument" as const, id: d.id, titel: d.titel })) : []),
    ]);
  }

  /** Ticket 489: fragt nach Dokumenten und Karteikarten einer Session, sobald etwas aus ihr gewählt ist. */
  function mitgebenFrage(sessionId: string) {
    const docs = auswahl?.dokumente.filter((d) => d.sessionId === sessionId) ?? [];
    const ihre = kartenZurWahl.filter((k) => k.sessionId === sessionId);
    if ((teile[sessionId]?.length ?? 0) === 0 || docs.length + ihre.length === 0) return null;
    const alle = docs.every((d) => dokumente.includes(d.id)) && ihre.every((k) => kartenAn.has(k.id));
    return (
      <div className="e-learning-mitgeben" role="group" aria-label={t("e_learning.mitgeben_frage")}>
        <span className="klein">{t("e_learning.mitgeben_frage")}</span>
        <ul className="ziel-wahl">
          {docs.map((d) => (
            <li key={d.id}>
              <label className="wachsen">
                <input
                  type="checkbox"
                  checked={dokumente.includes(d.id)}
                  onChange={(e) => {
                    dokumenteSetzen([d], e.target.checked);
                  }}
                />
                <Icon name="picture_as_pdf" groesse={16} className="gruen-symbol" />
                <span className="ziel-text">{d.titel}</span>
              </label>
            </li>
          ))}
          {ihre.map((k) => (
            <KartenZeile key={k.id} karte={k} kurznummer={kurznummer(k.lernzielId)} an={kartenAn.has(k.id)} setzen={kartenSetzen} />
          ))}
        </ul>
        <button
          type="button"
          className="neben klein-knopf"
          disabled={alle}
          onClick={() => {
            dokumenteSetzen(docs, true);
            kartenSetzen(ihre.map((k) => k.id), true);
          }}
        >
          {t("e_learning.mitgeben_alle")}
        </button>
      </div>
    );
  }

  const umschalten = <W,>(liste: W[], w: W) => (liste.includes(w) ? liste.filter((x) => x !== w) : [...liste, w]);

  return (
    <main className="e-learning-seite">
      <div className="dialog">
        <div className="dialog-kopf">
          <div className="wachsen">
            <span className="dialog-schritt">{t(`e_learning.schritt_${String(schritt)}` as "e_learning.schritt_0")}</span>
            <h3>{t(aendern === undefined ? "e_learning.neu" : "e_learning.aendern_titel")}</h3>
          </div>
          <button type="button" className="symbol" onClick={props.zurueck} aria-label={t("e_learning.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>

        {schritt === 0 && (
          <>
            {ladefehler && <Fehlermeldung text={t("fehler.allgemein")} />}
            {vorgabe && vorgabe.auswahl === null && <p className="hinweis">{t("e_learning.auswahl_fehlt")}</p>}
            {vorgabe && vorgabe.fehlend.length > 0 && (
              <p className="hinweis">{t("e_learning.fehlend", { namen: vorgabe.fehlend.join(", ") })}</p>
            )}
            <label className="feld">
              <span className="feldname">{t("e_learning.feld_titel")}</span>
              <input
                value={titel}
                maxLength={50}
                onChange={(e) => {
                  setTitel(e.target.value);
                }}
              />
            </label>
            <label className="thema-zeile">
              <span className="feldname">{t("e_learning.aus_thema")}</span>
              <select
                value={themaId ?? ""}
                onChange={(e) => {
                  setThemaId(e.target.value || null);
                }}
              >
                {themen.map((th) => (
                  <option key={th.id} value={th.id}>
                    {th.name}
                  </option>
                ))}
              </select>
            </label>
            {auswahl && (
              <>
                <div className="feld">
                  <span className="feldname">{t("e_learning.lernziele")}</span>
                  {auswahl.lernziele.length === 0 ? (
                    <span className="leise klein">{t("e_learning.lernziele_keine")}</span>
                  ) : (
                    <ul className="ziel-wahl">
                      {reihenfolge.map((id, stelle) => {
                        const l = auswahl.lernziele.find((x) => x.id === id);
                        if (!l) return null;
                        return (
                          <li key={id}>
                            <label className="wachsen">
                              <input
                                type="checkbox"
                                checked={!aus.has(id)}
                                onChange={() => {
                                  setAus((alt) => {
                                    const neu = new Set(alt);
                                    if (neu.has(id)) neu.delete(id);
                                    else neu.add(id);
                                    return neu;
                                  });
                                }}
                              />
                              <span className="kennung">{l.kurznummer}</span>
                              <span className="ziel-text">{l.wortlaut}</span>
                            </label>
                            <button
                              type="button"
                              className="symbol"
                              disabled={stelle === 0}
                              title={t("e_learning.hoch")}
                              aria-label={t("e_learning.hoch")}
                              onClick={() => {
                                verschieben(stelle, -1);
                              }}
                            >
                              <Icon name="arrow_upward" groesse={18} />
                            </button>
                            <button
                              type="button"
                              className="symbol"
                              disabled={stelle === reihenfolge.length - 1}
                              title={t("e_learning.runter")}
                              aria-label={t("e_learning.runter")}
                              onClick={() => {
                                verschieben(stelle, 1);
                              }}
                            >
                              <Icon name="arrow_downward" groesse={18} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <span className="leise klein">{t("e_learning.lernziele_anzahl", { n: String(lernziele.length) })}</span>
                </div>

                <div className="feld">
                  <span className="feldname">{t("e_learning.material")}</span>
                  {material.length === 0 && <span className="leise klein">{t("e_learning.material_keins")}</span>}
                  <div className="wahl material-wahl">
                    {material.map((m) => (
                      <span key={`${m.art}-${m.id}`} className="material-marke">
                        <Icon name={MATERIAL_SYMBOL[m.art]} groesse={15} className="gruen-symbol" />
                        <span className="material-name">{m.titel}</span>
                        <button
                          type="button"
                          title={t("e_learning.material_entfernen")}
                          aria-label={`${t("e_learning.material_entfernen")}: ${m.titel}`}
                          onClick={() => {
                            setMaterial((alt) => alt.filter((x) => !(x.art === m.art && x.id === m.id)));
                          }}
                        >
                          <Icon name="close" groesse={15} />
                        </button>
                      </span>
                    ))}
                    <button
                      type="button"
                      className="hochladen-knopf"
                      onClick={() => {
                        props.ausDerSuche({ gewaehlt: material, geaendert: setMaterial });
                      }}
                    >
                      <Icon name="add" groesse={15} />
                      {t("e_learning.aus_der_suche")}
                    </button>
                  </div>
                  {dokumente.length > 0 && (
                    <label className="zustimmung e-learning-rechte">
                      <input
                        type="checkbox"
                        checked={rechte}
                        onChange={(e) => {
                          setRechte(e.target.checked);
                        }}
                      />
                      <span>{t("zustimmung.material_weitergeben.text")}</span>
                    </label>
                  )}
                </div>

                <div className="feld" role="group" aria-label={t("e_learning.karten")}>
                  <span className="feldname">{t("e_learning.karten")}</span>
                  {kartenZurWahl.length === 0 ? (
                    <span className="leise klein">{t("e_learning.karten_keine")}</span>
                  ) : (
                    <>
                      <ul className="ziel-wahl">
                        {kartenZurWahl.map((k) => (
                          <KartenZeile key={k.id} karte={k} kurznummer={kurznummer(k.lernzielId)} an={kartenAn.has(k.id)} setzen={kartenSetzen} />
                        ))}
                      </ul>
                      <div className="knopfreihe">
                        <span className="leise klein wachsen">
                          {t("e_learning.karten_anzahl", { n: String(karten.length), alle: String(kartenZurWahl.length) })}
                        </span>
                        <button
                          type="button"
                          className="neben klein-knopf"
                          onClick={() => {
                            kartenSetzen(kartenZurWahl.map((k) => k.id), karten.length < kartenZurWahl.length);
                          }}
                        >
                          {t(karten.length < kartenZurWahl.length ? "e_learning.karten_alle" : "e_learning.karten_nichts")}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {auswahl.sessions.length > 0 && (
                  <div className="feld">
                    <span className="feldname">{t("e_learning.sessions")}</span>
                    {auswahl.sessions.map((s) => (
                      <details key={s.id} className="aufklapp">
                        <summary>
                          <Icon name="expand_more" />
                          {s.name}
                          {(teile[s.id]?.length ?? 0) > 0 && <Icon name="check_circle" groesse={16} className="gruen-symbol" />}
                        </summary>
                        {eLearningTeilSchema.options.map((teil) => (
                          <label key={teil} className="zustimmung klein">
                            <input
                              type="checkbox"
                              checked={teile[s.id]?.includes(teil) ?? false}
                              onChange={() => {
                                setTeile((alt) => ({ ...alt, [s.id]: umschalten(alt[s.id] ?? [], teil) }));
                              }}
                            />
                            <span>{t(`e_learning.teil.${teil}`)}</span>
                          </label>
                        ))}
                        {mitgebenFrage(s.id)}
                      </details>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {schritt === 1 && (
          <>
            <div className="feld">
              <span className="feldname">{t("e_learning.ziel")}</span>
              <Wahl
                name={t("e_learning.ziel")}
                werte={fokusSchema.options}
                wert={fokus}
                text={(w) => t(`neue_session.fokus.${w}`)}
                hilfe={(w) => t(`neue_session.fokus.${w}_hilfe`)}
                waehlen={setFokus}
              />
            </div>
            <Steuerwahl
              werte={{ fokus, tiefe, abfrageAbstand, regler: startregler(fokus) }}
              aendern={(neu) => {
                setTiefe(neu.tiefe);
                setAbfrageAbstand(neu.abfrageAbstand);
              }}
            />
            <details className="aufklapp">
              <summary>
                <Icon name="expand_more" />
                {t("neue_session.weglassen_filter")}
              </summary>
              <label className="feld">
                <span className="feldname">{t("rahmen.weglassen")}</span>
                <textarea
                  rows={2}
                  value={weglassen}
                  placeholder={t("rahmen.weglassen_beispiel")}
                  onChange={(e) => {
                    setWeglassen(e.target.value);
                  }}
                />
              </label>
              <label className="feld">
                <span className="feldname">{t("rahmen.tiefenfilter")}</span>
                <textarea
                  rows={2}
                  value={tiefenfilter}
                  placeholder={t("rahmen.tiefenfilter_beispiel")}
                  onChange={(e) => {
                    setTiefenfilter(e.target.value);
                  }}
                />
              </label>
            </details>
          </>
        )}

        {schritt === 2 && (
          <>
            {SCHAUFENSTER ? (
              <div className="feld e-learning-schenken">
                <span className="klein">{t("e_learning.schenken_frage")}</span>
                <div className="knopfreihe">
                  <input className="wachsen" placeholder={t("e_learning.schenken_feld")} />
                  <button type="button" className="haupt" onClick={schenken.klicken}>
                    {t("e_learning.schenken")}
                  </button>
                </div>
                {schenken.hinweis}
              </div>
            ) : (
              <>
                <Platzhalter attrappe="e_learning_teilen" icon="link" text={t("e_learning.teilen")} />
                <Platzhalter attrappe="woche_schenken" icon="person_add" text={t("e_learning.schenken")} />
              </>
            )}
            {aendern !== undefined ? (
              <p className="hinweis">{t("e_learning.link_bleibt")}</p>
            ) : SCHAUFENSTER && (
              <div className="feld">
                <label className="zustimmung">
                  <input
                    type="checkbox"
                    checked={passwortAn}
                    disabled={erstellt !== null}
                    onChange={(e) => {
                      setPasswortAn(e.target.checked);
                    }}
                  />
                  <span className="feldname">{t("e_learning.passwort_verlangen")}</span>
                </label>
                {passwortAn && (
                  <div className="knopfreihe">
                    <input
                      className="wachsen"
                      value={passwort}
                      disabled={erstellt !== null}
                      placeholder={t("e_learning.passwort")}
                      onChange={(e) => {
                        setPasswort(e.target.value);
                      }}
                    />
                    <button
                      type="button"
                      className="neben"
                      disabled={erstellt !== null}
                      onClick={() => {
                        setPasswort(passwortErzeugen());
                      }}
                    >
                      <Icon name="key" groesse={16} />
                      {t("e_learning.erzeugen")}
                    </button>
                  </div>
                )}
              </div>
            )}
            <span className="leise klein">
              {t("e_learning.summe", {
                lernziele: String(lernziele.length),
                material: String(material.length),
                karten: String(karten.length),
                sessions: String(sessions.length),
              })}
            </span>
            {SCHAUFENSTER && !mitKarten && erstellt === null && <span className="klein">{t("e_learning.ohne_karten")}</span>}
            {fehlt && erstellt === null && <span className="warnung klein">{fehlt}</span>}
            {erstellt && (
              <div className="e-learning-link">
                <div className="knopfreihe">
                  <span className="wachsen e-learning-adresse">{erstellt.link}</span>
                  <button type="button" className="haupt" onClick={kopieren}>
                    {t("e_learning.kopieren")}
                  </button>
                </div>
                <span className="klein">
                  {erstellt.passwort === null ? t("e_learning.ohne_passwort") : t("e_learning.passwort_zeile", { passwort: erstellt.passwort })}
                </span>
              </div>
            )}
          </>
        )}

        <div className="dialog-fuss rechts">
          {schritt === 0 ? (
            <button type="button" className="neben" onClick={props.zurueck}>
              {t("e_learning.abbrechen")}
            </button>
          ) : (
            erstellt === null && (
              <button
                type="button"
                className="neben"
                onClick={() => {
                  setSchritt(schritt - 1);
                }}
              >
                {t("e_learning.zurueck")}
              </button>
            )
          )}
          {schritt < 2 ? (
            <button
              type="button"
              className="haupt"
              disabled={auswahl === null}
              onClick={() => {
                setSchritt(schritt + 1);
              }}
            >
              {t("e_learning.weiter")}
            </button>
          ) : erstellt === null ? (
            <button type="button" className="haupt" disabled={fehlt !== null || laeuft} onClick={() => void erstellen()}>
              <Icon name={aendern === undefined && SCHAUFENSTER ? "link" : "check"} groesse={16} />
              {t(aendern === undefined ? (SCHAUFENSTER ? "e_learning.link_erstellen" : "e_learning.erstellen_und_oeffnen") : "e_learning.fassung_speichern")}
            </button>
          ) : (
            <button type="button" className="haupt" onClick={props.zurueck}>
              {t("e_learning.fertig")}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
