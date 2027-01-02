import { useEffect, useState } from "react";
import { useStand } from "./aenderungen";
import type { PapierkorbEintrag } from "../shared/schemas";
import { papierkorbFiltern } from "../shared/inhalte-suche";
import { Icon } from "./Icon";
import { papierkorbLaden, papierkorbLeeren, wiederherstellen } from "./api";
import { useSprache, useT } from "./sprache";
import { useTermine } from "./Termine";

/**
 * Ticket 99: der Papierkorb, geöffnet aus der Seitenleiste. Das Mockup hat keinen, darum aufgebaut wie die Seiten unter
 * Inhalte: Liste, zuletzt Gelöschtes zuerst, mit "Wiederherstellen" je Eintrag. "Papierkorb leeren" fragt nach, wie
 * "Löschen" an einer Notiz. Nach 30 Tagen löscht der Server einen Eintrag von selbst endgültig. Ein Bild, das die Person aus
 * dem Text einer Notiz gelöscht hat, steht mit dem Titel seiner Notiz da (Ticket 192).
 */
export function Papierkorb(props: { melden: (text: string, stoerung?: boolean) => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const { neuLaden: termineNeuLaden } = useTermine();
  const [eintraege, setEintraege] = useState<PapierkorbEintrag[] | null>(null);
  const [rueckfrage, setRueckfrage] = useState(false);
  const [anfrage, setAnfrage] = useState("");

  async function laden() {
    const ergebnis = await papierkorbLaden();
    if (ergebnis.ok) setEintraege(ergebnis.wert);
    else props.melden(t("papierkorb.fehler"), true);
  }

  // Hier landet jede Art, darum zählt jede Meldung.
  const stand = useStand();
  useEffect(() => {
    void laden();
    // Beim Öffnen und nach jeder Meldung laden. t und melden ändern sich mit jedem Rendern.
  }, [stand]);

  async function zurueckholen(e: PapierkorbEintrag) {
    const ergebnis = await wiederherstellen(e.art, e.id);
    if (!ergebnis.ok) {
      props.melden(t("papierkorb.fehler"), true);
      return;
    }
    // Ticket 794: Hatte die Session inzwischen eine neue Mitschrift, liegt diese jetzt hier.
    if (e.art === "mitschrift") {
      const danach = await papierkorbLaden();
      if (danach.ok) {
        const vorher = new Set(eintraege?.map((x) => x.id));
        const getauscht = danach.wert.some((x) => x.art === "mitschrift" && !vorher.has(x.id));
        setEintraege(danach.wert);
        props.melden(t(getauscht ? "papierkorb.mitschrift_getauscht" : "papierkorb.wiederhergestellt"));
        return;
      }
    }
    props.melden(t("papierkorb.wiederhergestellt"));
    // Ticket 583: Mit einer Planung kommen ihre Lerntermine zurück.
    if (e.art === "planung") void termineNeuLaden();
    setEintraege((alt) => alt?.filter((x) => x.id !== e.id) ?? null);
  }

  async function leeren() {
    const ergebnis = await papierkorbLeeren();
    setRueckfrage(false);
    if (!ergebnis.ok) {
      props.melden(t("papierkorb.fehler"), true);
      return;
    }
    props.melden(t("papierkorb.geleert"));
    setEintraege([]);
  }

  const sichtbar = eintraege ? papierkorbFiltern(eintraege, anfrage) : [];
  const tag = new Intl.DateTimeFormat(sprache, { dateStyle: "medium" });
  return (
    <main className="start inhalte-seite papierkorb">
      <div className="inhalte-kopf">
        <div className="inhalte-titel">
          <h1>{t("papierkorb")}</h1>
          <span className="leise">{t("papierkorb.hinweis")}</span>
        </div>
        {eintraege !== null && eintraege.length > 0 && (
          <button
            type="button"
            className="neben"
            aria-expanded={rueckfrage}
            onClick={() => {
              setRueckfrage(!rueckfrage);
            }}
          >
            {t("papierkorb.leeren")}
          </button>
        )}
      </div>
      {rueckfrage && (
        <div className="rueckfrage" role="alertdialog" aria-label={t("papierkorb.leeren")}>
          <span className="klein">{t("papierkorb.leeren_frage")}</span>
          <div className="rueckfrage-knoepfe">
            <button
              type="button"
              className="neben klein-knopf"
              onClick={() => {
                setRueckfrage(false);
              }}
            >
              {t("loeschen.abbrechen")}
            </button>
            <button type="button" className="loeschen" onClick={() => void leeren()}>
              {t("papierkorb.leeren_ja")}
            </button>
          </div>
        </div>
      )}
      {eintraege !== null && eintraege.length > 0 && (
        <div className="inhalte-suchzeile">
          <label className="inhalte-suche">
            <Icon name="search" groesse={18} className="leise-symbol" />
            <input
              type="search"
              value={anfrage}
              placeholder={t("papierkorb.suche")}
              aria-label={t("papierkorb.suche")}
              onChange={(e) => {
                setAnfrage(e.target.value);
              }}
            />
          </label>
        </div>
      )}
      {eintraege === null ? (
        <p className="leise">{t("papierkorb.laedt")}</p>
      ) : eintraege.length === 0 ? (
        <p className="leise">{t("papierkorb.leer")}</p>
      ) : sichtbar.length === 0 ? (
        <p className="leise">{t("papierkorb.keine_treffer")}</p>
      ) : (
        <ul className="inhalte-liste papierkorb-liste">
          {sichtbar.map((e) => (
            <li key={`${e.art}-${e.id}`}>
              {/* Ticket 192: Bei einem Bild aus einer Notiz steht dort deren Titel. Die Vorschau zeigt, welches Bild es ist. */}
              {e.art === "bild" && <img className="papierkorb-bild" src={`/api/notiz-bilder/${e.id}`} alt="" />}
              <div className="papierkorb-eintrag">
                <span className="inhalte-liste-titel">{e.art === "planung" ? t("planung.papierkorb_titel", { thema: e.titel }) : e.titel || t("papierkorb.ohne_titel")}</span>
                <span className="inhalte-liste-ort">
                  {t(`papierkorb.art.${e.art}`)} · {t("papierkorb.geloescht_am", { datum: tag.format(new Date(e.geloeschtAm)) })}
                </span>
              </div>
              <button type="button" className="neben klein-knopf" onClick={() => void zurueckholen(e)}>
                {t("papierkorb.wiederherstellen")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
