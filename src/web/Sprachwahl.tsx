import { spracheSchema } from "../shared/schemas";
import { useSprache, useT } from "./sprache";

export function Sprachwahl() {
  const t = useT();
  const { sprache, aendern } = useSprache();
  return (
    <div className="sprachwahl">
      <select
        aria-label={t("sprache.wahl")}
        value={sprache}
        onChange={(e) => {
          const gewaehlt = spracheSchema.safeParse(e.target.value);
          if (gewaehlt.success) aendern(gewaehlt.data);
        }}
      >
        {spracheSchema.options.map((s) => (
          <option key={s} value={s}>
            {t(`sprache.${s}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
