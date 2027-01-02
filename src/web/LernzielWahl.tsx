import { Wartehinweis } from "./Atemuebung";
import type { Dispatch, SetStateAction } from "react";
import { dokumentGrund } from "../shared/hervorheben";
import { bilderOffen, einlesestand } from "../shared/einlesestand";
import type { Dokument, LernzieleSpeichern, LernzielVorschlag, Prioritaet } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { Icon } from "./Icon";
import { useLaedtHoch } from "./hintergrund";
import { useEvidenzZugang, useHinzufuegenName } from "./ExterneEvidenz";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";

/**
 * Ein Lernziel im Dialog, bevor es gespeichert ist: ein Vorschlag von Turny oder ein eigenes der Person.
 * `grundlagen` zählt Stellen in der Liste des Dialogs. `an` heisst ausgewählt. Ticket 326: `prioritaet` und `aufgabe` setzt
 * die Person in "Neue Session" ohne Thema, sonst fehlen sie und es gilt der Standard. Ticket 561: `dokumentId` nennt
 * das Dokument der Fundstelle, weil sich dessen Stelle ändert, wenn die Person Dokumente entfernt.
 */
export type ZielEntwurf = LernzielVorschlag & { an: boolean; eigen: boolean; prioritaet?: Prioritaet; aufgabe?: boolean };

/**
 * Die ausgewählten Lernziele als Anfrage zum Speichern, dazu ein Text, der noch im Eingabefeld steht. Grundlagen zählen
 * danach unter den ausgewählten, abgewählte fallen als Grundlage weg. Eigene Lernziele bekommen wie im Mockup die
 * Denkstufe "understand" und noch kein "erkennbar an", das präzisiert die erste Session.
 */
export function zumSpeichern(ziele: ZielEntwurf[], eingabe: string): LernzieleSpeichern["lernziele"] {
  const alle = eingabe.trim() === "" ? ziele : [...ziele, eigenesZiel(eingabe)];
  const neueStelle = new Map<number, number>();
  alle.forEach((z, stelle) => {
    if (z.an) neueStelle.set(stelle, neueStelle.size);
  });
  return alle
    .filter((z) => z.an)
    .map((z) => ({
      wortlaut: z.wortlaut,
      denkstufe: z.denkstufe,
      erkennbarAn: z.erkennbarAn,
      grundlagen: z.grundlagen.flatMap((g) => {
        const neu = neueStelle.get(g);
        return neu === undefined ? [] : [neu];
      }),
      ...(z.gruppe ? { gruppe: z.gruppe } : {}),
      ...(z.prioritaet ? { prioritaet: z.prioritaet } : {}),
      ...(z.aufgabe === undefined ? {} : { aufgabe: z.aufgabe }),
      ...(z.dokumentId ? { dokumentId: z.dokumentId, ...(z.fundstelle ? { fundstelle: z.fundstelle } : {}) } : {}),
    }));
}

export function eigenesZiel(text: string): ZielEntwurf {
  return {
    wortlaut: text.trim(),
    denkstufe: "understand",
    erkennbarAn: "",
    fundstelle: null,
    grundlagen: [],
    an: true,
    eigen: true,
  };
}

/**
 * Hängt einen Vorschlag von Turny an die Entwürfe an. Ticket 561: Alle bisherigen bleiben stehen, auch abgewählte, denn
 * Turny kennt sie und schlägt nur vor, was fehlt. Die Grundlagen des Vorschlags zählen danach in der ganzen Liste.
 */
export function mitVorschlag(bisher: ZielEntwurf[], vorschlag: LernzielVorschlag[]): ZielEntwurf[] {
  return [...bisher, ...vorschlag.map((v) => ({ ...v, grundlagen: v.grundlagen.map((g) => g + bisher.length), an: true, eigen: false }))];
}

/** Die Marke zeigt auf ihr Dokument, wie es jetzt in `dokumente` steht. Ist es entfernt, fällt die Marke weg. */
function mitMarke(z: ZielEntwurf, dokumente: Dokument[]): ZielEntwurf {
  if (z.dokumentId === undefined) return z;
  const stelle = dokumente.findIndex((d) => d.id === z.dokumentId);
  const { dokument, ...ohne } = z;
  if (stelle < 0) return { ...ohne, fundstelle: null };
  return dokument === undefined && dokumente.length < 2 ? ohne : { ...ohne, dokument: stelle };
}

/** Die Entwürfe zum An- und Abwählen, mit Fundstelle oder der Marke "eigenes". Ohne Entwürfe nichts. */
export function ZielListe(props: { ziele: ZielEntwurf[]; setZiele: Dispatch<SetStateAction<ZielEntwurf[]>> }) {
  const t = useT();
  if (props.ziele.length === 0) return null;
  return (
    <ul className="lernziele" aria-label={t("lernziele.titel")}>
      {props.ziele.map((z, stelle) => (
        <li key={`${String(stelle)}-${z.wortlaut}`}>
          <label className={z.an ? "" : "aus"}>
            <input
              type="checkbox"
              checked={z.an}
              onChange={() => {
                props.setZiele((alt) => alt.map((x, i) => (i === stelle ? { ...x, an: !x.an } : x)));
              }}
            />
            <span>
              {z.wortlaut}
              {z.fundstelle && (
                <span
                  className={z.dokument === undefined ? "lernziel-marke" : "lernziel-marke mit-dokument"}
                  style={z.dokument === undefined ? undefined : { background: dokumentGrund(z.dokument) }}
                >
                  {z.fundstelle}
                </span>
              )}
              {z.eigen && <span className="lernziel-marke eigenes">{t("lernziele.eigenes")}</span>}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Die Dokumente, aus denen Turny vorschlägt: alle ausser den abgewählten und denen ohne lesbaren Text. */
export function gewaehlteDokumente(dokumente: Dokument[], abgewaehlt: ReadonlySet<string>): Dokument[] {
  return dokumente.filter((d) => einlesestand(d.status) !== "gescheitert" && !abgewaehlt.has(d.id));
}

/**
 * Ticket 704, gewünscht am 30.12.2026 vom Gründer: Die Person wählt, aus welchen Dokumenten Turny Lernziele vorschlägt,
 * vorgewählt sind alle. Darunter die Warnung, wenn ein gewähltes noch eingelesen wird oder das Hochladen noch läuft.
 */
export function DokumentAuswahl(props: {
  themaId: string;
  dokumente: Dokument[];
  abgewaehlt: ReadonlySet<string>;
  setAbgewaehlt: (ids: ReadonlySet<string>) => void;
}) {
  const t = useT();
  const { dokumente, abgewaehlt, setAbgewaehlt } = props;
  const laedtHoch = useLaedtHoch(props.themaId);
  const lesbar = dokumente.filter((d) => einlesestand(d.status) !== "gescheitert");
  const gewaehlt = gewaehlteDokumente(dokumente, abgewaehlt);
  const wartet = gewaehlt.filter((d) => einlesestand(d.status) === "wartet").length;
  const ohneBilder = bilderOffen(gewaehlt);
  const alle = gewaehlt.length === lesbar.length;
  return (
    <>
      {dokumente.length > 1 && (
        <div className="dokument-auswahl">
          <div className="dokument-auswahl-kopf">
            <span className="feldname">{t("lernziele.auswahl", { n: String(gewaehlt.length), von: String(dokumente.length) })}</span>
            <button
              type="button"
              className="link"
              onClick={() => {
                setAbgewaehlt(new Set(alle ? lesbar.map((d) => d.id) : []));
              }}
            >
              {t(alle ? "lernziele.auswahl_keine" : "lernziele.auswahl_alle")}
            </button>
          </div>
          <ul className="lernziele" aria-label={t("dokumente.titel")}>
            {dokumente.map((d) => {
              const stand = einlesestand(d.status);
              return (
                <li key={d.id}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={stand === "gescheitert"}
                      checked={gewaehlt.includes(d)}
                      onChange={() => {
                        const neu = new Set(abgewaehlt);
                        if (!neu.delete(d.id)) neu.add(d.id);
                        setAbgewaehlt(neu);
                      }}
                    />
                    <span>
                      {d.dateiname}
                      {stand === "wartet" && <span className="leise klein"> · {t("dokumente.status.wird_eingelesen")}</span>}
                      {stand === "gescheitert" && <span className="warnung klein"> · {t("neue_session.material_gescheitert")}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {laedtHoch && (
        <p className="hinweis warnung" role="status">
          {t("lernziele.warnung_laedt_hoch")}
        </p>
      )}
      {wartet > 0 && (
        <p className="hinweis warnung" role="status">
          {t("lernziele.warnung_liest_ein", { n: String(wartet), von: String(gewaehlt.length) })}
          {wartet < gewaehlt.length && ` ${t("lernziele.warnung_abwaehlen")}`}
        </p>
      )}
      {ohneBilder > 0 && <p className="leise klein">{t("dokumente.bilder_offen", { n: String(ohneBilder) })}</p>}
    </>
  );
}

/** Feld für ein eigenes Lernziel, gestrichelt mit Plus wie im Mockup. Enter fügt an, mit `beimVerlassen` auch das Verlassen. */
export function EigenesZielFeld(props: { wert: string; setWert: (text: string) => void; anfuegen: () => void; beimVerlassen?: boolean }) {
  const t = useT();
  return (
    <span className="eigenes-ziel">
      <Icon name="add" groesse={18} />
      <input
        value={props.wert}
        maxLength={300}
        placeholder={t("lernziele.eigenes_platzhalter")}
        aria-label={t("lernziele.eigenes_platzhalter")}
        onChange={(e) => {
          props.setWert(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") props.anfuegen();
        }}
        {...(props.beimVerlassen ? { onBlur: props.anfuegen } : {})}
      />
    </span>
  );
}

/**
 * Schritt "Lernziele" in "Neues Thema": Mit Material ein Knopf, der Turny suchen lässt, danach die Vorschläge zum
 * Abwählen (Ticket 645, entschieden am 29.12.2026 vom Gründer: nur auf Klick, wie in "Neue Session"). Ohne Material zwei Wege, Ticket 561,
 * entschieden am 27.12.2026 vom Gründer: ein Dokument hochladen, aus dem Turny extrahiert, oder ein Vorschlag ohne
 * Dokument. Darunter ein Feld für eigene Lernziele, Enter oder Verlassen fügt sie an.
 */
export function LernzielWahl(props: {
  themaId: string;
  /** Ticket 704: Dokumente, aus denen Turny nichts vorschlagen soll. */
  abgewaehlt: ReadonlySet<string>;
  setAbgewaehlt: (ids: ReadonlySet<string>) => void;
  /** Die Dokumente des Themas. Leer: ohne Material. */
  dokumente: Dokument[];
  hinweis: string;
  laedt: boolean;
  /** Turny antwortete, fand aber nichts, was in der Liste fehlt. */
  nichtsNeues: boolean;
  fehler: Schluessel | null;
  ziele: ZielEntwurf[];
  setZiele: Dispatch<SetStateAction<ZielEntwurf[]>>;
  eigenes: string;
  setEigenes: (text: string) => void;
  hochladen: () => void;
  /** Holt den Vorschlag, mit Material aus dem Material, sonst aus Name, Zweck und Rahmen. */
  vorschlagHolen: () => void;
  vorschlagAbbrechen: () => void;
}) {
  const t = useT();
  const zugang = useEvidenzZugang();
  const hinzufuegenName = useHinzufuegenName("lernziele.dokument_hochladen");
  const lesbar = gewaehlteDokumente(props.dokumente, props.abgewaehlt);
  const namen = (lesbar.length > 0 ? lesbar : props.dokumente).map((d) => d.dateiname).join(", ");
  const mitMaterial = props.dokumente.length > 0;
  const wartet = lesbar.some((d) => einlesestand(d.status) === "wartet");
  /** Ob in der Liste schon etwas aus dem Material steht. */
  const ausDatei = mitMaterial && props.ziele.some((z) => z.dokumentId !== undefined);

  function eigenesAnfuegen() {
    if (props.eigenes.trim() === "") return;
    const neu = eigenesZiel(props.eigenes);
    props.setZiele((alt) => [...alt, neu]);
    props.setEigenes("");
  }

  return (
    <>
      <span className="feldname" data-tour="lernziele">{t("neues_thema.schritt.lernziele")}</span>
      {props.hinweis !== "" && <p className="hinweis">{props.hinweis}</p>}
      {ausDatei && !props.laedt && !props.fehler && <span className="erklaerung">{t("lernziele.aus_datei", { datei: namen })}</span>}
      {!ausDatei && !props.laedt && !props.fehler && <span className="erklaerung">{t("lernziele.ohne_material")}</span>}
      {props.fehler && (
        <Fehlermeldung
          text={t(props.fehler, { datei: namen })}
          meldbar={props.fehler !== "lernziele.kostenlimit" && props.fehler !== "lernziele.kein_schluessel"}
          // Ticket 493: Daran erkennt die Demo, dass Turny nicht antworten kann.
          {...(props.fehler === "lernziele.kostenlimit" || props.fehler === "lernziele.kein_schluessel" ? { klasse: "turny-gesperrt" } : {})}
        />
      )}
      <ZielListe ziele={props.ziele.map((z) => mitMarke(z, props.dokumente))} setZiele={props.setZiele} />
      {props.nichtsNeues && (
        <span className="leise klein" role="status">
          {t("lernziele.weitere_keine")}
        </span>
      )}
      {!props.laedt && !mitMaterial && (
        <div className="ohne-dokument">
          <div className="ohne-dokument-wege">
            <button type="button" className="neben" onClick={props.hochladen}>
              <Icon name={zugang ? "add" : "upload"} groesse={16} />
              {t(hinzufuegenName)}
            </button>
            {/* Einmal reicht: Ohne neues Material fände Turny kaum Weiteres. */}
            {props.ziele.every((z) => z.eigen) && (
              <button type="button" className="link" onClick={props.vorschlagHolen}>
                {t("lernziele.ohne_dokument")}
              </button>
            )}
          </div>
          {props.ziele.every((z) => z.eigen) && <span className="leise klein">{t("lernziele.ohne_dokument_hilfe")}</span>}
        </div>
      )}
      {!props.laedt && mitMaterial && (
        <DokumentAuswahl themaId={props.themaId} dokumente={props.dokumente} abgewaehlt={props.abgewaehlt} setAbgewaehlt={props.setAbgewaehlt} />
      )}
      {!props.laedt && mitMaterial && (
        <div>
          <button type="button" className="neben klein-knopf" disabled={lesbar.length === 0 && props.abgewaehlt.size > 0} onClick={props.vorschlagHolen}>
            {t(props.fehler ? "lernziele.nochmals" : ausDatei ? "lernziele.weitere_vorschlagen" : "neue_session.vorschlagen")}
          </button>
        </div>
      )}
      {props.laedt && (
        /* Ticket 650: Was Turny vorschlägt, steht danach unter "+" bei den Lernzielen des Themas. */
          <Wartehinweis
            abbrechen={props.vorschlagAbbrechen}
            satz={t(mitMaterial ? (wartet ? "lernziele.wird_eingelesen" : "lernziele.wird_extrahiert") : "lernziele.ohne_dokument_laedt", { datei: namen })}
          />
      )}
      <EigenesZielFeld wert={props.eigenes} setWert={props.setEigenes} anfuegen={eigenesAnfuegen} beimVerlassen />
    </>
  );
}
