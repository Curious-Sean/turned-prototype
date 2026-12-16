import { useEffect, useState } from "react";
import type { SicherheitZahl } from "../shared/schemas";
import { sicherheitLaden } from "./api";
import { Info } from "./Rahmenfelder";
import { useT } from "./sprache";
import { sicherheitSaeulen } from "./themenstand";
import { Fehlermeldung } from "./Meldefenster";

/**
 * Grafik "Sicherheit gegen Ergebnis" der Themenseite (Ticket 35, 03-lernablauf.md), im Mockup "Sicherheit vs.
 * Ergebnis": sieben Säulen, eine pro Stufe der Sicherheit. Grün ist der Anteil richtig, der gestrichelte Strich die
 * perfekte Einschätzung, die Lücke dazwischen gestreift in Rot (überschätzt) oder Blau (unterschätzt). Eine Säule mit
 * weniger als 5 Antworten ist blass.
 */
export function Sicherheitsgrafik(props: { themaId: string }) {
  const t = useT();
  const [zahlen, setZahlen] = useState<SicherheitZahl[] | null>(null);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let aktuell = true;
    void sicherheitLaden(props.themaId).then((ergebnis) => {
      if (!aktuell) return;
      if (ergebnis.ok) setZahlen(ergebnis.wert);
      else setFehler(true);
    });
    return () => {
      aktuell = false;
    };
  }, [props.themaId]);

  return (
    <section className="flaeche" aria-labelledby="sicherheit-titel">
      <div className="flaeche-titel">
        <h2 id="sicherheit-titel">{t("sicherheit.titel")}</h2>
        <Info text={t("sicherheit.hilfe")} />
      </div>
      {fehler && <Fehlermeldung text={t("fehler.allgemein")} />}
      {zahlen?.length === 0 && <p className="klein leise">{t("sicherheit.zu_wenig")}</p>}
      {zahlen && zahlen.length > 0 && (
        <>
          <div className="sicherheit-saeulen">
            {sicherheitSaeulen(zahlen).map((s) => {
              const titel =
                s.richtig === null
                  ? t("sicherheit.saeule_leer", { sicherheit: String(s.sicherheit) })
                  : t("sicherheit.saeule", {
                      sicherheit: String(s.sicherheit),
                      richtig: String(s.richtig),
                      anzahl: String(s.anzahl),
                      urteil: t(`sicherheit.${s.urteil ?? "passt"}`),
                    });
              const r = s.richtig ?? 0;
              const abstand = r - s.sicherheit;
              return (
                <div key={s.sicherheit} className={`sicherheit-saeule${s.blass ? " blass" : ""}`} title={titel}>
                  <div className="sicherheit-bahn">
                    {s.richtig !== null && (
                      <>
                        <div className="sicherheit-richtig" style={{ height: `${String(Math.min(r, s.sicherheit))}%` }} />
                        <div
                          className={`sicherheit-luecke ${s.urteil ?? "passt"}`}
                          style={{ bottom: `${String(Math.min(r, s.sicherheit))}%`, height: `${String(Math.abs(abstand))}%` }}
                        />
                        <span
                          className={`sicherheit-zahl ${s.urteil ?? "passt"}`}
                          style={{ bottom: `calc(${String(Math.max(r, s.sicherheit))}% + 3px)` }}
                        >
                          {abstand > 0 ? "+" : abstand < 0 ? "−" : "±"}
                          {Math.abs(abstand)}
                        </span>
                      </>
                    )}
                    <div className="sicherheit-ideal" style={{ bottom: `${String(s.sicherheit)}%` }} />
                  </div>
                  <span className="sicherheit-stufe">{`${String(s.sicherheit)} %`}</span>
                </div>
              );
            })}
          </div>
          <div className="sicherheit-legende">
            <span>
              <span className="muster ueberschaetzt" />
              {t("sicherheit.ueberschaetzt")}
            </span>
            <span>
              <span className="muster unterschaetzt" />
              {t("sicherheit.unterschaetzt")}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
