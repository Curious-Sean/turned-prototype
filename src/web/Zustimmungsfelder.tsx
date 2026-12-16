import type { LoginZustimmung } from "../shared/schemas";
import { useT } from "./sprache";

/** Ein Kästchen pro Zustimmung, mit dem Text aus dem Wörterbuch. */
export function Zustimmungsfelder(props: {
  arten: readonly LoginZustimmung[];
  gewaehlt: ReadonlySet<LoginZustimmung>;
  aendern: (art: LoginZustimmung, an: boolean) => void;
}) {
  const t = useT();
  return (
    <>
      {props.arten.map((art) => (
        <label key={art} className="zustimmung">
          <input
            type="checkbox"
            checked={props.gewaehlt.has(art)}
            onChange={(e) => {
              props.aendern(art, e.target.checked);
            }}
          />
          <span>{t(`zustimmung.${art}.text`)}</span>
        </label>
      ))}
    </>
  );
}

/** Zustand der Kästchen: welche Arten angehakt sind. */
export function mitAuswahl(
  gewaehlt: ReadonlySet<LoginZustimmung>,
  art: LoginZustimmung,
  an: boolean,
): Set<LoginZustimmung> {
  const neu = new Set(gewaehlt);
  if (an) neu.add(art);
  else neu.delete(art);
  return neu;
}
