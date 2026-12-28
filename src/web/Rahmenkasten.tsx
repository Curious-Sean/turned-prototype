import { useState } from "react";
import { zweckSchema, type RahmenImThema, type Thema } from "../shared/schemas";
import { themaAendern } from "./api";
import { DeinHintergrund } from "./DeinHintergrund";
import { ExaktVorschlaege } from "./ExaktVorschlaege";
import { FachzeichenWahl } from "./FachzeichenWahl";
import { Kontextschalter } from "./Kontextschalter";
import { ZWECK } from "./NeuesThema";
import { Info, Rahmenfelder } from "./Rahmenfelder";
import { useT } from "./sprache";

/** Die Felder von `teil`, deren Wert von `rahmen` abweicht. Leerzeichen am Rand zählen nicht, der Server entfernt sie. */
function abweichend(teil: Partial<RahmenImThema>, rahmen: RahmenImThema): Partial<RahmenImThema> {
  return Object.fromEntries(
    Object.entries(teil).filter(([feld, wert]) => rahmen[feld as keyof RahmenImThema] !== wert.trim()),
  );
}

/** `felder` ohne die in `weg`. Gibt dieselbe Menge zurück, wenn sich nichts ändert. */
function ohne<T>(felder: ReadonlySet<T>, weg: T[]): ReadonlySet<T> {
  if (!weg.some((f) => felder.has(f))) return felder;
  return new Set([...felder].filter((f) => !weg.includes(f)));
}

/** So viele Zeichen eines Felds stehen höchstens im Satz. */
const SATZTEIL_MAX = 80;
/** Eine Zeile, ohne Punkt am Ende, lange Texte an einer Wortgrenze gekürzt. */
function satzteil(text: string): string {
  const zeile = text.trim().replace(/\s+/g, " ").replace(/[.,;:]+$/, "");
  if (zeile.length <= SATZTEIL_MAX) return zeile;
  const kurz = zeile.slice(0, SATZTEIL_MAX);
  return `${kurz.slice(0, kurz.lastIndexOf(" ") > 0 ? kurz.lastIndexOf(" ") : SATZTEIL_MAX).replace(/[.,;:]+$/, "")} …`;
}

/** Ticket 570: der Rahmen als ein Satz aus den ausgefüllten Feldern, ohne Modellaufruf. Ohne Angaben steht dort, wozu er dient. */
function useRahmensatz(thema: Thema): string {
  const t = useT();
  const { hintergrund, setting, exaktWerte } = thema.rahmen;
  const exakt = satzteil(exaktWerte);
  const angaben = [satzteil(setting), satzteil(hintergrund), exakt && t("rahmen.satz.exakt", { text: exakt })].filter((x) => x !== "");
  const satz = angaben.length === 0 ? t("rahmen.satz.leer") : `${[t(`rahmen.satz.${thema.zweck}`), ...angaben].join(", ")}.`.replace(/([.!?…])\.$/, "$1");
  return thema.rahmenAn ? satz : `${satz} ${t("rahmen.satz.aus")}`;
}

/**
 * Der Kasten "Rahmen" der Themenseite. Ticket 570, entschieden am 27.12.2026 vom Gründer: Er steht als ein Satz da,
 * "Ändern" klappt die Felder auf.
 *
 * Der gespeicherte Rahmen steht nur in `thema`. `entwurf` hält allein, was die Person geändert und noch nicht gespeichert
 * hat. Jedes Feld speichert, sobald die Person es verlässt. Scheitert das, bleibt der Wert im Entwurf und das Feld ist als
 * nicht gespeichert markiert. Beim nächsten Verlassen versucht der Kasten es erneut.
 */
export function Rahmenkasten(props: {
  thema: Thema;
  geaendert: (thema: Thema) => void;
  hintergrund: string;
  hintergrundSpeichern: (neu: string) => Promise<boolean>;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const { thema } = props;
  const [offen, setOffen] = useState(false);
  const [entwurf, setEntwurf] = useState<Partial<RahmenImThema>>({});
  const [gescheitert, setGescheitert] = useState<ReadonlySet<keyof RahmenImThema>>(new Set());
  const satz = useRahmensatz(thema);

  async function speichern(teil: Partial<RahmenImThema>) {
    const aenderung = abweichend(teil, thema.rahmen);
    const geaendert = Object.keys(aenderung) as (keyof RahmenImThema)[];
    if (geaendert.length === 0) {
      // Wieder der gespeicherte Wert: nichts zu speichern, ein alter Fehler gilt nicht mehr.
      setGescheitert((g) => ohne(g, Object.keys(teil) as (keyof RahmenImThema)[]));
      return;
    }
    const ergebnis = await themaAendern(thema.id, { rahmen: aenderung });
    if (!ergebnis.ok) {
      setGescheitert((g) => new Set([...g, ...geaendert]));
      props.melden(t("fehler.allgemein"), true);
      return;
    }
    props.geaendert(ergebnis.wert);
    setGescheitert((g) => ohne(g, geaendert));
    // Was die Person seit dem Absenden weitergetippt hat, bleibt im Entwurf.
    setEntwurf((e) => abweichend(e, ergebnis.wert.rahmen));
    props.melden(t("rahmen.gespeichert"));
  }

  /** Ticket 236: der Zweck aus "Neues Thema", ein Klick speichert. Er wirkt auf neue Vorschläge und das Wiederholen. */
  async function zweckSetzen(zweck: Thema["zweck"]) {
    const ergebnis = await themaAendern(thema.id, { zweck });
    if (ergebnis.ok) props.geaendert(ergebnis.wert);
    props.melden(t(ergebnis.ok ? "rahmen.gespeichert" : "fehler.allgemein"), !ergebnis.ok);
  }

  return (
    <section className="flaeche rahmenkasten" aria-labelledby="rahmen-titel">
      <div className="flaeche-titel">
        <h2 id="rahmen-titel">{t("rahmen.titel")}</h2>
        {offen && <Info text={t("neues_thema.rahmen_hilfe")} />}
        <span className="wachsen" />
        <button
          type="button"
          className="link"
          aria-label={t(offen ? "rahmen.fertig" : "rahmen.aendern")}
          aria-expanded={offen}
          onClick={() => {
            setOffen(!offen);
          }}
        >
          {t(offen ? "hintergrund.fertig" : "hintergrund.aendern")}
        </button>
      </div>
      {!offen && <p className="rahmen-satz">{satz}</p>}
      {offen && (
        <>
          <span className="klein leise">{t("rahmen.gilt")}</span>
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
                  aria-checked={thema.zweck === w}
                  className={thema.zweck === w ? "an" : ""}
                  onClick={() => {
                    if (thema.zweck !== w) void zweckSetzen(w);
                  }}
                >
                  {t(ZWECK[w])}
                </button>
              ))}
            </div>
          </div>
          <DeinHintergrund wert={props.hintergrund} speichern={props.hintergrundSpeichern} form="zeile" />
          <Rahmenfelder
            rahmen={{ ...thema.rahmen, ...entwurf }}
            ungespeichert={gescheitert}
            aendern={(teil) => {
              setEntwurf((e) => ({ ...e, ...teil }));
            }}
            fertig={(teil) => void speichern(teil)}
          />
          <ExaktVorschlaege
            thema={thema}
            umschreibung={entwurf.exaktWerte ?? thema.rahmen.exaktWerte}
            vorher={() => (entwurf.exaktWerte === undefined ? Promise.resolve() : speichern({ exaktWerte: entwurf.exaktWerte }))}
            geaendert={props.geaendert}
          />
          <FachzeichenWahl thema={thema} geaendert={props.geaendert} />
          {/* Ticket 174: Der Schalter nimmt den Rahmen als Ganzes aus allen Sessions des Themas, ab dem nächsten Turn. */}
          <div className="rahmen-halten klein">
            {t("rahmen.halten")}
            <Kontextschalter
              an={thema.rahmenAn}
              name={t("rahmen.titel")}
              grund={t("kontext.warnung.rahmen")}
              setzen={(an) =>
                void themaAendern(thema.id, { rahmenAn: an }).then((e) => {
                  if (e.ok) props.geaendert(e.wert);
                })
              }
            />
          </div>
        </>
      )}
    </section>
  );
}
