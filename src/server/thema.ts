import type { thema } from "./db/schema";
import { fachzeichenIm } from "./fachzeichen";
import { proTextfeld, type Thema } from "../shared/schemas";

/** Eine Zeile der Tabelle thema, wie die API sie zeigt. */
export function themaAusZeile(t: typeof thema.$inferSelect): Thema {
  return {
    id: t.id,
    name: t.name,
    ordnerId: t.ordnerId,
    zweck: t.zweck,
    rahmen: { ...proTextfeld((feld) => t[feld]), materialtreue: t.materialtreue },
    rahmenAn: t.rahmenAn,
    kurzbeschreibung: t.kurzbeschreibung,
    lernzeitFaktor: t.lernzeitFaktor,
    exaktVorschlaege: t.exaktVorschlaege,
    fachzeichen: fachzeichenIm(t),
    eLearning: t.eLearning,
  };
}
