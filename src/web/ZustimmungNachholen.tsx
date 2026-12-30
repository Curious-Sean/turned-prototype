import { useState, type SyntheticEvent } from "react";
import type { LoginZustimmung } from "../shared/schemas";
import { zustimmungNachholen } from "./api";
import { useSprache, useT } from "./sprache";
import { Sprachwahl } from "./Sprachwahl";
import { mitAuswahl, Zustimmungsfelder } from "./Zustimmungsfelder";

/** Beim ersten Start beiden Texten zustimmen (Ticket 696), nach einer neuen Fassung nur den geänderten. */
export function ZustimmungNachholen(props: { offen: readonly LoginZustimmung[]; ersterStart: boolean; erledigt: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<LoginZustimmung>>(new Set());
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const alleGewaehlt = props.offen.every((art) => gewaehlt.has(art));

  async function absenden(e: SyntheticEvent) {
    e.preventDefault();
    if (!alleGewaehlt) return;
    setFehler(null);
    setLaeuft(true);
    const ergebnis = await zustimmungNachholen({ sprache, arten: [...props.offen] });
    setLaeuft(false);
    // 409 heisst: schon erledigt, etwa in einem anderen Tab. Dann einfach weiter.
    if (ergebnis.ok || ergebnis.code === "bereits_erledigt") {
      props.erledigt();
      return;
    }
    setFehler(t("fehler.allgemein"));
  }

  return (
    <div className="mitte">
      <form className="karte breit" onSubmit={(e) => void absenden(e)}>
        <Sprachwahl />
        <h1>{t(props.ersterStart ? "erster_start.titel" : "zustimmung_neu.titel")}</h1>
        <p className="leise">{t(props.ersterStart ? "erster_start.einleitung" : "zustimmung_neu.einleitung")}</p>
        <Zustimmungsfelder
          arten={props.offen}
          gewaehlt={gewaehlt}
          aendern={(art, an) => {
            setGewaehlt(mitAuswahl(gewaehlt, art, an));
          }}
        />
        {fehler && (
          <p className="fehler" role="alert">
            {fehler}
          </p>
        )}
        <button className="haupt" type="submit" disabled={laeuft || !alleGewaehlt}>
          {t("zustimmung_neu.senden")}
        </button>
      </form>
    </div>
  );
}
