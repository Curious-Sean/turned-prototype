import { useEffect, useState } from "react";
import type { DokumentMitOrt } from "../shared/schemas";
import { eingeleseneDokumenteLaden } from "./api";
import { dokumentIcon } from "./Dokumente";
import { Icon } from "./Icon";
import { Fehlermeldung } from "./Meldefenster";
import { useT } from "./sprache";

/**
 * Ticket 760, entschieden am 01.01.2027 vom Gründer: der Reiter "Bereits in Turned" in "Dokument hinzufügen". Er zeigt alle
 * eingelesenen Dokumente der Person mit ihrem Ort, neueste zuerst. Was in `drin` steht, ist schon im Material.
 */
export function BereitsInTurned(props: { drin: readonly string[]; wahl: DokumentMitOrt[]; setWahl: (wahl: DokumentMitOrt[]) => void }) {
  const t = useT();
  const [liste, setListe] = useState<DokumentMitOrt[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [suche, setSuche] = useState("");
  useEffect(() => {
    let aktuell = true;
    void eingeleseneDokumenteLaden().then((e) => {
      if (!aktuell) return;
      if (e.ok) setListe(e.wert);
      else setFehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, []);

  if (fehler) return <Fehlermeldung text={t("fehler.allgemein")} />;
  if (!liste) return null;
  if (liste.length === 0) return <p className="leise klein">{t("bereits.leer")}</p>;
  const frage = suche.trim().toLowerCase();
  const treffer = liste.filter((d) => `${d.dateiname} ${d.ort}`.toLowerCase().includes(frage));
  return (
    <>
      <div className="feld">
        <input
          type="search"
          value={suche}
          placeholder={t("bereits.suche")}
          aria-label={t("bereits.suche")}
          onChange={(e) => {
            setSuche(e.target.value);
          }}
        />
      </div>
      {treffer.length === 0 && <p className="leise klein">{t("bereits.kein_treffer")}</p>}
      <ul className="ziel-wahl bereits-wahl">
        {treffer.map((d) => {
          const drin = props.drin.includes(d.id);
          const an = props.wahl.some((w) => w.id === d.id);
          return (
            <li key={d.id}>
              <label>
                <input
                  type="checkbox"
                  checked={drin || an}
                  disabled={drin}
                  onChange={() => {
                    props.setWahl(an ? props.wahl.filter((w) => w.id !== d.id) : [...props.wahl, d]);
                  }}
                />
                <Icon name={dokumentIcon(d)} groesse={16} className="leise-symbol" />
                <span className="bereits-name">
                  {d.dateiname}
                  <span className="leise klein">
                    {d.ort === "" ? t("leiste.nicht_zugeordnet") : d.ort}
                    {drin && ` · ${t("bereits.drin")}`}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </>
  );
}
