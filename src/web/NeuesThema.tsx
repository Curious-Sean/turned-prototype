import { useEffect, useRef, useState } from "react";
import { rahmenSchema, zweckSchema, type DokumentHochgeladen, type Ordner, type Rahmen, type Zweck, type Thema } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import {
  dokumentHochladen,
  kurzbeschreibungSchreiben,
  lernzielVorschlagHolen,
  lernzieleSpeichern,
  probePdfsHinzufuegen,
  themaAnlegen,
  type Ergebnis,
} from "./api";
import { DeinHintergrund } from "./DeinHintergrund";
import { DateiWahl, hochgeladen, hochladenMeldungen, NichtVertraulich } from "./Dokumente";
import type { Auswahl } from "./hochladeauswahl";
import { ProbePdfWahl } from "./ProbePdfs";
import { demoLaeuft } from "./Demo";
import { LernzielWahl, zumSpeichern, type ZielEntwurf } from "./LernzielWahl";
import { Info, Rahmenfelder } from "./Rahmenfelder";
import { ExaktVorschlaege } from "./ExaktVorschlaege";
import { useT } from "./sprache";
import { abstandText, heuteIso, tageBis } from "../shared/termine";
import { useTermine } from "./Termine";
import { Fehlermeldung } from "./Meldefenster";
import { Icon } from "./Icon";
import { DialogHintergrund } from "./DialogHintergrund";

/** Schritte des Dialogs wie im Mockup: Thema, Rahmen, Material, Lernziele. */
const SCHRITTE: Schluessel[] = [
  "neues_thema.schritt.thema",
  "neues_thema.schritt.rahmen",
  "neues_thema.schritt.material",
  "neues_thema.schritt.lernziele",
];
const MATERIAL = 2;
const LERNZIELE = 3;

/** So lange fragt der Dialog nach dem Vorschlag, während der Server das Material noch einliest. */
const WARTEN_MS = 2000;
const VERSUCHE = 150;

/** Zustand des Vorschlags: Turny arbeitet, ist fertig oder meldet einen Fehler. */
type Vorschlag = { art: "ruht" } | { art: "laedt" } | { art: "fehler"; text: Schluessel };

/** Texte der drei Zwecke, auch auf der Themenseite (Ticket 236). */
export const ZWECK: Record<Zweck, Schluessel> = {
  pruefung: "neues_thema.zweck.pruefung",
  praxis: "neues_thema.zweck.praxis",
  beides: "neues_thema.zweck.beides",
};

/**
 * "Neues Thema": Schritt 1 Name, Ordner, erster Termin und Zweck, Schritt 2 der Rahmen, Schritt 3 optional ein Dokument,
 * Schritt 4 die Lernziele. Ein Datum unter "Prüfung oder Deadline" wird mit dem Thema zum Termin "Prüfung <Name>", wie
 * im Mockup. Über dem Rahmen steht "Dein Hintergrund", vorausgefüllt aus der Person und für alle Themen gültig. Ihn
 * speichert der Dialog sofort, nicht erst mit dem Thema.
 *
 * Turny braucht für den Vorschlag das Thema und sein Material. Deshalb legt "Weiter" nach dem Material das Thema an,
 * mit Termin und Dokument. Ab dann gibt es kein Zurück mehr, und Schliessen behält das Thema ohne Lernziele.
 * Ticket 515, entschieden am 26.12.2026 vom Gründer: Die Probe-PDFs zum Brotbacken, in der Oberfläche "Beispiel-PDFs",
 * gibt es nur während der Demo. Dann stehen sie in Schritt 3 vorgewählt, ein eigenes PDF geht auch. Ohne Demo fehlen sie.
 * "Thema anlegen" speichert die gewählten Lernziele, Turny schreibt danach die Kurzbeschreibung. `angelegt` bekommt
 * die Meldung des Uploads und, falls der erste Termin scheitert, einen Hinweis darauf.
 */
export function NeuesThema(props: {
  ordner: Ordner[];
  /** Ticket 309: vorgewählter Ordner, etwa vom Plus an einem Thema der Seitenleiste. */
  ordnerId?: string | null;
  hintergrund: string;
  hintergrundSpeichern: (neu: string) => Promise<boolean>;
  schliessen: () => void;
  angelegt: (thema: Thema, meldung?: string) => void;
}) {
  const t = useT();
  const [schritt, setSchritt] = useState(0);
  const [name, setName] = useState("");
  const [ordnerId, setOrdnerId] = useState<string | null>(props.ordnerId ?? null);
  /** Datum der Prüfung oder Deadline als JJJJ-MM-TT, leer heisst keine. */
  const [datum, setDatum] = useState("");
  const { anlegen: terminAnlegen } = useTermine();
  // Im Mockup ist "Beides" vorgewählt.
  const [zweck, setZweck] = useState<Zweck>("beides");
  const [rahmen, setRahmen] = useState<Rahmen>(() => rahmenSchema.parse({}));
  const [meldung, setMeldung] = useState<Schluessel | null>(null);
  const [sendet, setSendet] = useState(false);
  /** Ticket 395: eine Datei oder ein Ordner, dessen Dateien flach ins neue Thema gehen. */
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  const datei = (auswahl?.dateien.length ?? 0) > 0;
  const [nichtVertraulich, setNichtVertraulich] = useState(false);
  /** Ticket 515: Die Probe-PDFs gibt es nur in der Demo, dort sind sie vorgewählt. */
  const [demo] = useState(demoLaeuft);
  const [probe, setProbe] = useState(demo);
  /** Das angelegte Thema, ab Schritt 4. */
  const [thema, setThema] = useState<Thema | null>(null);
  /** Meldungen zu Termin und Upload, gesammelt beim Anlegen. */
  const [hinweis, setHinweis] = useState("");
  /** Namen der hochgeladenen Dateien. Null ohne Material oder wenn der Upload scheiterte. */
  const [material, setMaterial] = useState<string | null>(null);
  const [ziele, setZiele] = useState<ZielEntwurf[]>([]);
  const [eigenes, setEigenes] = useState("");
  const [vorschlag, setVorschlag] = useState<Vorschlag>({ art: "ruht" });
  const letzter = schritt === SCHRITTE.length - 1;

  // Ein Vorschlag, der nach dem Schliessen ankommt, ändert nichts mehr.
  const offen = useRef(true);
  useEffect(() => {
    offen.current = true;
    return () => {
      offen.current = false;
    };
  }, []);
  // Als Funktion, damit die Prüfung nach jedem await den aktuellen Wert liest.
  const geschlossen = () => !offen.current;

  function weiter() {
    if (schritt === 0 && name.trim() === "") {
      setMeldung("neues_thema.name_fehlt");
      return;
    }
    if (schritt === MATERIAL) {
      void themaErstellen();
      return;
    }
    setMeldung(null);
    setSchritt(schritt + 1);
  }

  /**
   * Holt den Vorschlag. Liest der Server das Material noch ein, fragt der Dialog alle zwei Sekunden erneut.
   * Eigene Lernziele, die die Person inzwischen geschrieben hat, bleiben unter dem Vorschlag stehen.
   */
  async function vorschlagHolen(themaId: string) {
    setVorschlag({ art: "laedt" });
    for (let versuch = 0; versuch < VERSUCHE; versuch++) {
      const ergebnis = await lernzielVorschlagHolen(themaId);
      if (geschlossen()) return;
      if (ergebnis.ok) {
        const neu = ergebnis.wert.map((v) => ({ ...v, an: true, eigen: false }));
        setZiele((alt) => [...neu, ...alt.filter((z) => z.eigen)]);
        setVorschlag({ art: "ruht" });
        return;
      }
      if (ergebnis.code !== "material_wird_eingelesen") {
        const text =
          ergebnis.code === "kostenlimit_erreicht"
            ? "lernziele.kostenlimit"
            : ergebnis.code === "kein_schluessel"
              ? "lernziele.kein_schluessel"
              : "lernziele.vorschlag_fehler";
        setVorschlag({ art: "fehler", text });
        return;
      }
      await new Promise((fertig) => setTimeout(fertig, WARTEN_MS));
      if (geschlossen()) return;
    }
    setVorschlag({ art: "fehler", text: "lernziele.vorschlag_fehler" });
  }

  /** Legt Thema, ersten Termin und Dokument an und geht zu den Lernzielen. Mit Dokument holt es gleich den Vorschlag. */
  async function themaErstellen() {
    // Mit Datei geht es nur mit Häkchen, wie im Dialog "Dokument hinzufügen".
    if (datei && !nichtVertraulich) {
      setMeldung("neues_thema.nicht_vertraulich_fehlt");
      return;
    }
    setSendet(true);
    const ergebnis = await themaAnlegen({ name, ordnerId, zweck, rahmen });
    if (!ergebnis.ok) {
      setSendet(false);
      setMeldung("fehler.allgemein");
      return;
    }
    // Scheitert nur der Termin, steht das Thema trotzdem. Die Meldung sagt es, den Termin legt die Person dann im
    // Kalender an.
    const terminOk =
      datum === "" ||
      (await terminAnlegen({
        themaId: ergebnis.wert.id,
        name: t("neues_thema.termin_name", { name: ergebnis.wert.name }),
        art: "pruefung",
        datum,
      }));
    const uploads: Ergebnis<DokumentHochgeladen>[] = [];
    if (probe) {
      const probePdfs = await probePdfsHinzufuegen(ergebnis.wert.id);
      if (probePdfs.ok) uploads.push(...probePdfs.wert.map((wert) => ({ ok: true as const, wert })));
      else uploads.push(probePdfs);
    }
    for (const { datei: d } of auswahl?.dateien ?? []) uploads.push(await dokumentHochladen(ergebnis.wert.id, d, true));
    setSendet(false);
    const meldungen = [terminOk ? null : t("neues_thema.termin_fehler"), uploads.length > 0 ? hochladenMeldungen(uploads, t).text : null];
    setHinweis(meldungen.filter((m) => m !== null).join(" "));
    setThema(ergebnis.wert);
    setMeldung(null);
    setSchritt(LERNZIELE);
    const namen = hochgeladen(uploads).map((d) => d.dateiname);
    if (namen.length > 0) {
      setMaterial(namen.join(", "));
      void vorschlagHolen(ergebnis.wert.id);
    }
  }

  /** Schliesst den Dialog. Ab Schritt 4 steht das Thema schon, dann gilt es als angelegt. */
  function fertig(angelegt: Thema) {
    props.angelegt(angelegt, hinweis === "" ? undefined : hinweis);
  }

  /** Speichert die gewählten und eigenen Lernziele. Danach schreibt Turny die Kurzbeschreibung, ohne dass der Dialog wartet. */
  async function anlegen() {
    if (!thema) return;
    const liste = zumSpeichern(ziele, eigenes);
    if (liste.length > 0) {
      setSendet(true);
      const ergebnis = await lernzieleSpeichern(thema.id, { lernziele: liste });
      setSendet(false);
      if (!ergebnis.ok) {
        setMeldung("fehler.allgemein");
        return;
      }
      void kurzbeschreibungSchreiben(thema.id);
    }
    fertig(thema);
  }

  /** Abstand zum gewählten Datum wie im Mockup: "in 12 Tagen", "morgen", oder ohne Datum "keine Prüfung oder Deadline". */
  function terminText(iso: string): string {
    if (iso === "") return t("neues_thema.termin_leer");
    const heute = heuteIso();
    return tageBis(iso, heute) < 0 ? t("neues_thema.termin_vorbei") : abstandText(iso, heute, t);
  }

  return (
    <DialogHintergrund>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="neues-thema-titel" data-schritt={schritt}>
        <div className="dialog-kopf">
          <h3 id="neues-thema-titel">{t("neues_thema.titel")}</h3>
          <button
            type="button"
            className="symbol"
            onClick={() => {
              if (thema) fertig(thema);
              else props.schliessen();
            }}
            aria-label={t("neues_thema.schliessen")}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <div className="schritte" style={{ gridTemplateColumns: `repeat(${String(SCHRITTE.length)}, minmax(0, 1fr))` }}>
          {SCHRITTE.map((s, i) => (
            <div key={s} className={i <= schritt ? "erreicht" : ""}>
              <div className="balken" />
              <span className={i === schritt ? "aktuell" : ""}>{t(s)}</span>
            </div>
          ))}
        </div>

        {schritt === 0 && (
          <>
            <label className="feld">
              <span className="feldname">{t("neues_thema.name")}</span>
              <input
                value={name}
                placeholder={t("neues_thema.name_beispiel")}
                autoFocus
                onChange={(e) => {
                  setName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") weiter();
                }}
              />
            </label>
            {props.ordner.length > 0 && (
              <label className="feld">
                <span className="feldname">{t("neues_thema.ordner")}</span>
                <select
                  value={ordnerId ?? ""}
                  onChange={(e) => {
                    setOrdnerId(e.target.value === "" ? null : e.target.value);
                  }}
                >
                  <option value="">{t("leiste.ohne_ordner")}</option>
                  {props.ordner.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="feld">
              <span className="feldname">{t("neues_thema.termin")}</span>
              <div className="termin-wahl">
                <input
                  type="date"
                  value={datum}
                  min={heuteIso()}
                  aria-label={t("neues_thema.termin")}
                  onChange={(e) => {
                    setDatum(e.target.value);
                  }}
                />
                <button
                  type="button"
                  className={datum === "" ? "neben an" : "neben"}
                  onClick={() => {
                    setDatum("");
                  }}
                >
                  {t("neues_thema.termin_keine")}
                </button>
                <span className="leise klein">{terminText(datum)}</span>
              </div>
            </div>
            <div className="feld">
              <span className="feldname">
                {t("neues_thema.zweck")} <Info text={t("neues_thema.zweck_hilfe")} />
              </span>
              <div className="wahl" role="radiogroup" aria-label={t("neues_thema.zweck")}>
                {zweckSchema.options.map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="radio"
                    aria-checked={zweck === w}
                    className={zweck === w ? "an" : ""}
                    onClick={() => {
                      setZweck(w);
                    }}
                  >
                    {t(ZWECK[w])}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {schritt === 1 && (
          <>
            <span className="feldname">
              {t("rahmen.titel")} <Info text={t("neues_thema.rahmen_hilfe")} />
            </span>
            <DeinHintergrund wert={props.hintergrund} speichern={props.hintergrundSpeichern} form="dialog" />
            <Rahmenfelder
              rahmen={rahmen}
              aendern={(teil) => {
                setRahmen((r) => ({ ...r, ...teil }));
              }}
            />
          </>
        )}

        {schritt === 2 && (
          <>
            <span className="feldname">
              {t("neues_thema.schritt.material")} <Info text={t("neues_thema.material_hilfe")} />
            </span>
            {demo && (
              <>
                <ProbePdfWahl an={probe} aendern={setProbe} />
                <span className="feldname">{t("probe.oder_eigenes")}</span>
              </>
            )}
            <span className="erklaerung">{t("upload.erklaerung")}</span>
            <DateiWahl auswahl={auswahl} waehlen={setAuswahl} text={t("neues_thema.material_datei")} />
            {/* Die Probe-PDFs kommen von Turned. Das Häkchen braucht es nur für eine eigene Datei. */}
            {(datei || !probe) && <NichtVertraulich an={nichtVertraulich} aendern={setNichtVertraulich} />}
          </>
        )}

        {schritt === LERNZIELE && thema && (
          <LernzielWahl
            material={material}
            hinweis={hinweis}
            laedt={vorschlag.art === "laedt"}
            fehler={vorschlag.art === "fehler" ? vorschlag.text : null}
            ziele={ziele}
            setZiele={setZiele}
            eigenes={eigenes}
            setEigenes={setEigenes}
            allgemeinHolen={() => void vorschlagHolen(thema.id)}
          />
        )}
        {/* Ticket 420: Erst hier gibt es Material, darum sucht Turny die Zahlen zur Umschreibung in diesem Schritt. */}
        {schritt === LERNZIELE && thema && thema.rahmen.exaktWerte.trim() !== "" && (
          <section>
            <h3>{t("rahmen.exaktWerte")}</h3>
            <ExaktVorschlaege thema={thema} umschreibung={thema.rahmen.exaktWerte} vorher={() => Promise.resolve()} geaendert={setThema} />
          </section>
        )}

        {meldung && (
          <Fehlermeldung text={t(meldung)} meldbar={meldung === "fehler.allgemein"} />
        )}
        <div className="dialog-fuss">
          <span className="leise klein">
            {t("neues_thema.schritt_von", { nr: String(schritt + 1), von: String(SCHRITTE.length) })}
          </span>
          {schritt > 0 && schritt < LERNZIELE && (
            <button
              type="button"
              className="neben"
              onClick={() => {
                setMeldung(null);
                setSchritt(schritt - 1);
              }}
            >
              {t("neues_thema.zurueck")}
            </button>
          )}
          {letzter ? (
            <button type="button" className="haupt" disabled={sendet} onClick={() => void anlegen()}>
              {t("neues_thema.anlegen")}
            </button>
          ) : (
            <button type="button" className="haupt" disabled={sendet} onClick={weiter}>
              {t("neues_thema.weiter")}
            </button>
          )}
        </div>
      </div>
    </DialogHintergrund>
  );
}
