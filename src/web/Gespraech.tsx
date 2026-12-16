import { useEffect, useState, type SyntheticEvent } from "react";
import { arbeitsschrittAnhaengen, type Arbeitsschritt, type Nachricht } from "../shared/schemas";
import { AnsEndeKnopf, useAmEndeBleiben } from "./amEnde";
import { Arbeitsschritte } from "./Arbeitsschritte";
import { turnySchreiben, verlaufLaden } from "./api";
import { useSprache, useT } from "./sprache";
import { Fehlermeldung } from "./Meldefenster";

/** Gespräch mit Turny. Turnys Antwort erscheint Stück für Stück, während das Modell noch schreibt. */
export function Gespraech() {
  const t = useT();
  const { sprache } = useSprache();
  const [verlauf, setVerlauf] = useState<Nachricht[]>([]);
  const [laufend, setLaufend] = useState<string | null>(null);
  /** Ticket 77: Turnys Arbeitsschritte, solange er antwortet. */
  const [schritte, setSchritte] = useState<Arbeitsschritt[]>([]);
  const [eingabe, setEingabe] = useState("");
  // Ticket 70: "kein_schluessel", wenn für das Modell kein API-Schlüssel eingerichtet ist.
  const [fehler, setFehler] = useState<boolean | "kein_schluessel">(false);
  /** Kostenlimit erreicht: Beginn der nächsten Woche, ab dann antwortet Turny wieder. */
  const [pausiertBis, setPausiertBis] = useState<string | null>(null);
  /** Ticket 185: Der Verlauf läuft nur mit, solange die Person ganz unten steht. */
  const amEnde = useAmEndeBleiben();

  useEffect(() => {
    void verlaufLaden().then((ergebnis) => {
      if (ergebnis.ok) setVerlauf(ergebnis.wert);
      else setFehler(true);
    });
  }, []);

  async function absenden(e: SyntheticEvent) {
    e.preventDefault();
    const text = eingabe.trim();
    if (text === "" || laufend !== null) return;
    setEingabe("");
    setFehler(false);
    setPausiertBis(null);
    // Der Server speichert die Nachricht. Hier erscheint sie sofort, mit vorläufiger ID.
    setVerlauf((v) => [...v, { id: crypto.randomUUID(), rolle: "person", text, zeitpunkt: new Date().toISOString() }]);
    setLaufend("");
    setSchritte([]);
    await turnySchreiben(text, (ereignis) => {
      switch (ereignis.art) {
        case "arbeitsschritt":
          setSchritte((bisher) => arbeitsschrittAnhaengen(bisher, ereignis.schritt));
          break;
        case "stueck":
          setLaufend((bisher) => (bisher ?? "") + ereignis.text);
          break;
        case "fertig":
          setVerlauf((v) => [...v, ereignis.nachricht]);
          setLaufend(null);
          break;
        case "fehler":
          setFehler(ereignis.code === "kein_schluessel" ? ereignis.code : true);
          setLaufend(null);
          break;
        case "pausiert":
          setPausiertBis(ereignis.bis);
          setLaufend(null);
          break;
      }
    }).catch(() => {
      setFehler(true);
    });
    setLaufend(null);
  }

  return (
    <section className="gespraech" aria-label={t("turny.titel")}>
      <div ref={amEnde.rahmen} className="verlauf">
        {verlauf.length === 0 && laufend === null && <p className="leise">{t("turny.leer")}</p>}
        {verlauf.map((n) => (
          <div key={n.id} className={`nachricht ${n.rolle}`}>
            <span className="wer">{t(n.rolle === "person" ? "turny.rolle.person" : "turny.rolle.turny")}</span>
            <p>{n.text}</p>
            <Arbeitsschritte schritte={n.arbeitsschritte ?? []} laufend={false} dokumente={[]} />
          </div>
        ))}
        {laufend !== null && (
          <div className="nachricht turny" aria-live="polite">
            <span className="wer">{t("turny.rolle.turny")}</span>
            {(laufend === "" || schritte.length > 0) && <Arbeitsschritte schritte={schritte} laufend dokumente={[]} />}
            {laufend !== "" && <p>{laufend}</p>}
          </div>
        )}
        <AnsEndeKnopf sichtbar={!amEnde.amEnde} ansEnde={amEnde.ansEnde} />
      </div>
      {pausiertBis !== null && (
        <p className="hinweis" role="status">
          {t("turny.pausiert", {
            bis: new Intl.DateTimeFormat(sprache, { dateStyle: "full", timeStyle: "short" }).format(new Date(pausiertBis)),
          })}
        </p>
      )}
      {fehler && (
        <Fehlermeldung
          text={t(fehler === "kein_schluessel" ? "turny.kein_schluessel" : "turny.fehler")}
          meldbar={fehler !== "kein_schluessel"}
        />
      )}
      <form className="eingabe" onSubmit={(e) => void absenden(e)}>
        <textarea
          aria-label={t("turny.eingabe")}
          placeholder={t("turny.eingabe")}
          rows={2}
          value={eingabe}
          onChange={(e) => {
            setEingabe(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) void absenden(e);
          }}
        />
        <button className="haupt" type="submit" disabled={laufend !== null || eingabe.trim() === ""}>
          {t("turny.senden")}
        </button>
      </form>
    </section>
  );
}
