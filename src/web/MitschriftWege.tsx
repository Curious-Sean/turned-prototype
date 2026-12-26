import type { MitschriftWeg } from "../shared/schemas";
import { useT } from "./sprache";

/**
 * Ticket 186: die zwei Wege in die Mitschrift als zwei Knöpfe. "Wörtlich" hängt der Code unverändert unten an.
 * "Umformuliert" arbeitet das günstige Modell ein; ist die Mitschrift gesperrt, hängt auch es nur an.
 */
export function MitschriftWege(props: { laeuft: boolean; klasse: string; waehlen: (weg: MitschriftWeg) => void }) {
  const t = useT();
  return (
    <>
      {(["woertlich", "umformuliert"] as const).map((weg) => (
        <button
          key={weg}
          type="button"
          className={props.klasse}
          title={t(`mitschrift.weg.${weg}_hilfe`)}
          disabled={props.laeuft}
          onClick={() => {
            props.waehlen(weg);
          }}
        >
          {t(`mitschrift.weg.${weg}`)}
        </button>
      ))}
    </>
  );
}
