import type { Dispatch, SetStateAction } from "react";
import type { LernzieleSpeichern, LernzielVorschlag } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";

/**
 * Ein Lernziel im Dialog, bevor es gespeichert ist: ein Vorschlag von Turny oder ein eigenes der Person.
 * `grundlagen` zählt Stellen in der Liste des Dialogs. `an` heisst ausgewählt.
 */
export type ZielEntwurf = LernzielVorschlag & { an: boolean; eigen: boolean };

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
    }));
}

function eigenesZiel(text: string): ZielEntwurf {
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
 * Schritt "Lernziele" in "Neues Thema", wie im Mockup: Mit Material die Vorschläge zum Abwählen, ohne Material ein
 * leerer Anfang mit dem Link "Allgemeinen Vorschlag holen". Darunter ein Feld für eigene Lernziele, Enter oder
 * Verlassen fügt sie an.
 */
export function LernzielWahl(props: {
  material: string | null;
  hinweis: string;
  laedt: boolean;
  fehler: Schluessel | null;
  ziele: ZielEntwurf[];
  setZiele: Dispatch<SetStateAction<ZielEntwurf[]>>;
  eigenes: string;
  setEigenes: (text: string) => void;
  allgemeinHolen: () => void;
}) {
  const t = useT();

  function eigenesAnfuegen() {
    if (props.eigenes.trim() === "") return;
    const neu = eigenesZiel(props.eigenes);
    props.setZiele((alt) => [...alt, neu]);
    props.setEigenes("");
  }

  function umschalten(stelle: number) {
    props.setZiele((alt) => alt.map((z, i) => (i === stelle ? { ...z, an: !z.an } : z)));
  }

  return (
    <>
      <span className="feldname">{t("neues_thema.schritt.lernziele")}</span>
      {props.hinweis !== "" && <p className="hinweis">{props.hinweis}</p>}
      {props.laedt && props.material ? (
        <span className="erklaerung" role="status">
          {t("lernziele.wird_extrahiert", { datei: props.material })}
        </span>
      ) : (
        <span className="erklaerung">
          {props.material ? t("lernziele.aus_datei", { datei: props.material }) : t("lernziele.ohne_material")}
        </span>
      )}
      {props.fehler && (
        <Fehlermeldung text={t(props.fehler)} meldbar={props.fehler !== "lernziele.kostenlimit" && props.fehler !== "lernziele.kein_schluessel"} />
      )}
      {props.ziele.length > 0 && (
        <ul className="lernziele" aria-label={t("lernziele.titel")}>
          {props.ziele.map((z, stelle) => (
            <li key={`${String(stelle)}-${z.wortlaut}`}>
              <label className={z.an ? "" : "aus"}>
                <input
                  type="checkbox"
                  checked={z.an}
                  onChange={() => {
                    umschalten(stelle);
                  }}
                />
                <span>
                  {z.wortlaut}
                  {z.fundstelle && <span className="lernziel-marke">{z.fundstelle}</span>}
                  {z.eigen && <span className="lernziel-marke eigenes">{t("lernziele.eigenes")}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {props.ziele.length === 0 && !props.laedt && (!props.material || props.fehler) && (
        <div className="kein-ziel">
          <span>{t("lernziele.keine")}</span>
          <button type="button" className="link" onClick={props.allgemeinHolen}>
            {t("lernziele.allgemein_holen")}
          </button>
        </div>
      )}
      {props.laedt && !props.material && (
        <span className="erklaerung" role="status">
          …
        </span>
      )}
      <input
        value={props.eigenes}
        placeholder={t("lernziele.eigenes_platzhalter")}
        aria-label={t("lernziele.eigenes_platzhalter")}
        onChange={(e) => {
          props.setEigenes(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") eigenesAnfuegen();
        }}
        onBlur={eigenesAnfuegen}
      />
    </>
  );
}
