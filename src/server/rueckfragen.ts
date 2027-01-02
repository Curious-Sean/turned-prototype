import { RUECKFRAGEN_HOECHSTENS, type Rueckfrage } from "../shared/schemas";

/** Was von den Rückfragen eines Modells gilt: höchstens `RUECKFRAGEN_HOECHSTENS`, jede mit zwei bis vier Antworten (Tickets 772, 786). */
export function rueckfragenKuerzen(roh: Rueckfrage[]): Rueckfrage[] {
  return roh
    .map((r) => ({ frage: r.frage.trim().slice(0, 500), antworten: r.antworten.map((a) => a.trim().slice(0, 500)).filter((a) => a !== "").slice(0, 4) }))
    .filter((r) => r.frage !== "" && r.antworten.length > 1)
    .slice(0, RUECKFRAGEN_HOECHSTENS);
}
