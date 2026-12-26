import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { EIGENE_VORLAGEN_MAX, VORLAGENNAME_MAX, vorlagenwerteSchema, type Filterwerte, type GespeicherteVorlage, type Vorlagenwerte } from "../shared/schemas";
import { istLernphase, LERNPHASEN, nameVergeben, vorlagenMitStandard, weichtAb } from "../shared/wiederhol-filter";
import { vorlageLoeschen, vorlageSpeichern, type Ergebnis } from "./api";
import { useEscape } from "./escape";
import { EintraegeGruppe, FokusGruppe, FolgeGruppe, TiefeGruppe, useVorlagenname, useWertnamen, VORLAGEN_ANKER, VorlagenKontext, ZeitGruppe } from "./Filterwahl";
import { Icon } from "./Icon";
import { useT } from "./sprache";

// Ticket 484, entschieden am 25.12.2026 vom Gründer (04-oberflaeche.md, "Einstellungen", "Vorlagen"): eigene Vorlagen für
// die Übersicht anlegen und die vier von Turned ändern. Entwurf `work/prototyp-wiederholen-filter-6.html`.

/** Führt `weiter` aus. Hat das Formular offene Änderungen, fragt es vorher, und nur "Verwerfen" führt es aus. */
export type Verlassen = (weiter: () => void) => void;

interface Entwurf {
  name: string;
  werte: Vorlagenwerte;
}
const gleich = (a: Entwurf, b: Entwurf) => a.name.trim() === b.name.trim() && !weichtAb(a.werte, b.werte);

/** Die Zeile "Vorlagen". `verlassen`: Solange die Zeile steht, liegt hier die Rückfrage für das Fenster. */
export function Vorlagenzeile(props: { offen: boolean; verlassen: RefObject<Verlassen | null>; melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const nameVon = useVorlagenname();
  const wertnamen = useWertnamen();
  const { gespeichert, setGespeichert } = useContext(VorlagenKontext);
  const [auf, setAuf] = useState(props.offen);
  /** Die Vorlage im Formular, `id` null: eine neue. */
  const [offen, setOffen] = useState<{ id: string | null } | null>(null);
  const formular = useRef<Verlassen | null>(null);
  const rahmen = useRef<HTMLDivElement>(null);
  /** Nach dem Schliessen des Formulars steht der Fokus auf dem Stift dieser Vorlage, ohne sie auf "Neue Vorlage". */
  const zuletzt = useRef<string | null>(null);

  const { verlassen } = props;
  useEffect(() => {
    verlassen.current = (weiter) => { (formular.current ?? ((w: () => void) => { w(); }))(weiter); };
    return () => {
      verlassen.current = null;
    };
  }, [verlassen]);

  const istOffen = offen !== null;
  const warOffen = useRef(false);
  useEffect(() => {
    if (warOffen.current && !istOffen) {
      const stift = [...(rahmen.current?.querySelectorAll<HTMLElement>("[data-stift]") ?? [])].find((s) => s.dataset.stift === zuletzt.current);
      (stift ?? rahmen.current?.querySelector<HTMLElement>("[data-neu]"))?.focus();
    }
    warOffen.current = istOffen;
  }, [istOffen]);

  const alle = vorlagenMitStandard(gespeichert);
  const voll = alle.length - LERNPHASEN.length >= EIGENE_VORLAGEN_MAX;
  const oeffnen = (id: string | null) => {
    zuletzt.current = id;
    setOffen({ id });
  };

  const form = (id: string | null, start: Entwurf) => (
    <Formular
      id={id}
      start={start}
      verlassen={formular}
      schliessen={() => { setOffen(null); }}
      gespeichert={gespeichert}
      gesichert={(neu) => {
        // Eine neue Vorlage bekommt ihre Kennung vom Server.
        zuletzt.current = id ?? neu.find((v) => !gespeichert.some((g) => g.id === v.id))?.id ?? null;
        setGespeichert(neu);
        setOffen(null);
      }}
      melden={props.melden}
    />
  );

  return (
    <div className="einstellungen-karte vorlagen" id={VORLAGEN_ANKER} ref={rahmen}>
      <button
        type="button"
        className="vorlagen-kopf"
        aria-expanded={auf}
        onClick={() => {
          (formular.current ?? ((w: () => void) => { w(); }))(() => {
            setOffen(null);
            setAuf(!auf);
          });
        }}
      >
        <span>{t("vorlagen")}</span>
        <span className="vorlagen-namen">{!auf && alle.map(nameVon).join(", ")}</span>
        <Icon name={auf ? "expand_less" : "expand_more"} groesse={20} />
      </button>
      {auf && (
        <ul aria-label={t("vorlagen")}>
          {alle.map((v) => {
            const name = nameVon(v);
            if (offen?.id === v.id) return <li key={v.id}>{form(v.id, { name, werte: vorlagenwerteSchema.parse(v.werte) })}</li>;
            const standard = LERNPHASEN.find((l) => l.id === v.id)?.werte;
            const worte = wertnamen(v.werte);
            return (
              <li key={v.id} className="vorlagen-zeile">
                <span className="wachsen">
                  <strong>{name}</strong>
                  <small>
                    {(["fokus", "tiefe", "zeit", "eintraege", "folge"] as const).map((k, i) => (
                      <span key={k}>
                        {i > 0 && ", "}
                        {standard && v.werte[k] !== standard[k] ? <b>{worte[k]}</b> : worte[k]}
                      </span>
                    ))}
                  </small>
                </span>
                <button
                  type="button"
                  className="vorlagen-symbol"
                  data-stift={v.id}
                  disabled={istOffen}
                  title={t("vorlagen.stift", { name })}
                  aria-label={t("vorlagen.stift", { name })}
                  onClick={() => { oeffnen(v.id); }}
                >
                  <Icon name="edit" groesse={18} />
                </button>
              </li>
            );
          })}
          <li>
            {offen?.id === null ? (
              form(null, { name: "", werte: LERNPHASEN[0].werte })
            ) : (
              <button
                type="button"
                className="link vorlagen-neu"
                data-neu
                disabled={istOffen || voll}
                title={voll ? t("vorlagen.zu_viele", { anzahl: String(EIGENE_VORLAGEN_MAX) }) : undefined}
                onClick={() => { oeffnen(null); }}
              >
                <Icon name="add" groesse={18} />
                {t("vorlagen.neu")}
              </button>
            )}
          </li>
        </ul>
      )}
    </div>
  );
}

function Formular(props: {
  id: string | null;
  start: Entwurf;
  gespeichert: GespeicherteVorlage[];
  verlassen: RefObject<Verlassen | null>;
  schliessen: () => void;
  /** Gespeichert oder gelöscht. `neu`: alle Vorlagen der Person danach. */
  gesichert: (neu: GespeicherteVorlage[]) => void;
  melden: (text: string, stoerung?: boolean) => void;
}) {
  const t = useT();
  const nameVon = useVorlagenname();
  const { id } = props;
  // Der Stand beim Öffnen: Daran misst sich, ob etwas geändert ist.
  const [start] = useState(props.start);
  const [entwurf, setEntwurf] = useState(start);
  const [frage, setFrage] = useState<{ art: "verwerfen"; weiter: () => void } | { art: "loeschen" } | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const namensfeld = useRef<HTMLInputElement>(null);
  const abbrechen = useRef<HTMLButtonElement>(null);
  const behalten = useRef<HTMLButtonElement>(null);

  const phase = LERNPHASEN.find((l) => l.id === id);
  const standard: Entwurf | null = phase ? { name: nameVon({ id: phase.id, name: null }), werte: phase.werte } : null;
  const geaendert = !gleich(entwurf, start);
  const name = entwurf.name.trim();
  // Der Name von Turned wird nicht gespeichert, so folgt er weiter der Sprache.
  const neuerName = standard?.name === name ? null : name;
  const vergeben = name !== "" && nameVergeben(props.gespeichert, id, neuerName);
  const speicherbar = geaendert && name !== "" && !vergeben && !laeuft;

  const verlassen: Verlassen = (weiter) => {
    if (laeuft) return;
    if (geaendert) setFrage({ art: "verwerfen", weiter });
    else {
      props.schliessen();
      weiter();
    }
  };
  const { verlassen: ablage } = props;
  useEffect(() => {
    ablage.current = verlassen;
  });
  useEffect(
    () => () => {
      ablage.current = null;
    },
    [ablage],
  );
  const zurueck = () => {
    setFrage(null);
    // Erst nach dem Zeichnen steht "Abbrechen" wieder da.
    requestAnimationFrame(() => abbrechen.current?.focus());
  };
  useEscape(true, () => {
    if (frage) zurueck();
    else verlassen(() => undefined);
  });
  useEffect(() => {
    namensfeld.current?.focus();
  }, []);
  // "Behalten" bekommt den Fokus, so scrollt die Frage auch ins Bild, wenn die Person im Menü links geklickt hat.
  useEffect(() => {
    if (frage) behalten.current?.focus();
  }, [frage]);

  const aendern = (teil: Partial<Filterwerte>) => {
    // Detailtiefe und Zeit sind in einer Vorlage immer gewählt: Ein Klick auf den gewählten Wert ändert nichts.
    const werte = vorlagenwerteSchema.safeParse({ ...entwurf.werte, ...teil });
    if (werte.success) setEntwurf({ ...entwurf, werte: werte.data });
  };
  const stand = { werte: entwurf.werte, aendern };

  async function sichern(anfrage: Promise<Ergebnis<GespeicherteVorlage[]>>) {
    setLaeuft(true);
    const ergebnis = await anfrage;
    setLaeuft(false);
    if (ergebnis.ok) {
      props.gesichert(ergebnis.wert);
      return;
    }
    setFrage(null);
    // Beides kommt nur vor, wenn die Person inzwischen auf einem anderen Gerät eine Vorlage angelegt hat.
    if (ergebnis.code === "name_vergeben") props.melden(t("vorlagen.name_vergeben"));
    else if (ergebnis.code === "zu_viele_vorlagen") props.melden(t("vorlagen.zu_viele", { anzahl: String(EIGENE_VORLAGEN_MAX) }));
    else props.melden(t("fehler.allgemein"), true);
  }

  return (
    <form
      className="vorlagen-formular"
      aria-label={id === null ? t("vorlagen.neu") : t("vorlagen.stift", { name: start.name })}
      onSubmit={(e) => {
        e.preventDefault();
        if (speicherbar && !frage) void sichern(vorlageSpeichern(id, { name: neuerName, werte: entwurf.werte }));
      }}
    >
      <label className="wieder-gruppe">
        <span className="wieder-gruppe-name">{t("vorlagen.name")}</span>
        <input
          ref={namensfeld}
          value={entwurf.name}
          maxLength={VORLAGENNAME_MAX}
          aria-invalid={vergeben}
          title={vergeben ? t("vorlagen.name_vergeben") : undefined}
          onChange={(e) => { setEntwurf({ ...entwurf, name: e.target.value }); }}
        />
      </label>
      <FokusGruppe stand={stand} mitAllen />
      <TiefeGruppe stand={stand} />
      <ZeitGruppe stand={stand} />
      <EintraegeGruppe stand={stand} />
      <FolgeGruppe stand={stand} />
      {frage ? (
        <div className="vorlagen-knoepfe" role="group" aria-label={t(`vorlagen.${frage.art}_frage`)}>
          <span className="wachsen" role="alert">{t(`vorlagen.${frage.art}_frage`)}</span>
          <button type="button" className="einstellungen-abbrechen" ref={behalten} onClick={zurueck}>
            {t("vorlagen.behalten")}
          </button>
          <button
            type="button"
            className="haupt"
            disabled={laeuft}
            onClick={() => {
              if (frage.art === "verwerfen") {
                props.schliessen();
                frage.weiter();
              } else if (id !== null) void sichern(vorlageLoeschen(id));
            }}
          >
            {t(frage.art === "verwerfen" ? "vorlagen.verwerfen" : "loeschen")}
          </button>
        </div>
      ) : (
        <div className="vorlagen-knoepfe">
          {standard && !gleich(entwurf, standard) && (
            <button
              type="button"
              className="vorlagen-symbol"
              title={t("vorlagen.standard")}
              aria-label={t("vorlagen.standard")}
              onClick={() => {
                setEntwurf(standard);
                // Das Zeichen verschwindet mit dem Klick, der Fokus bliebe sonst nirgends.
                abbrechen.current?.focus();
              }}
            >
              <Icon name="replay" groesse={18} />
            </button>
          )}
          {id !== null && !istLernphase(id) && (
            <button type="button" className="einstellungen-loeschen" onClick={() => { setFrage({ art: "loeschen" }); }}>
              {t("loeschen")}
            </button>
          )}
          <span className="wachsen" />
          <button type="button" className="einstellungen-abbrechen" ref={abbrechen} onClick={() => { verlassen(() => undefined); }}>
            {t("einstellungen.abbrechen")}
          </button>
          <button type="submit" className="haupt" disabled={!speicherbar}>
            {t("vorlagen.speichern")}
          </button>
        </div>
      )}
    </form>
  );
}
