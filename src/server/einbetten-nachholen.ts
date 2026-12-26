import { embeddingsNachholen, type Bedeutung } from "./bedeutung";
import type { Datenbank } from "./db/client";
import type { Einbettestand } from "../shared/schemas";

// Ticket 279: Auf der Seite "Modelle" bietet der Administrator an, die Dokumente ohne Embeddings nachträglich an Cohere
// zu schicken, wie `npm run embeddings:nachholen`. Erst seine Zustimmung startet es. Es läuft im Hintergrund im
// Serverprozess, die Seite fragt den Fortschritt ab. Die Aufrufe zählen wie beim Befehl beim Kostenlimit der Person, der
// das Dokument gehört.

export interface EinbettenNachholen {
  /** Ohne geltenden Cohere-Schlüssel ist `offen` 0: Es gibt nichts anzubieten. */
  stand: () => Promise<Einbettestand>;
  /** Startet das Einbetten im Hintergrund, falls es nicht schon läuft. */
  starten: () => void;
}

export function einbettenNachholenErstellen({
  db,
  bedeutung,
  verwaltungUrl,
}: {
  db: Datenbank;
  bedeutung: Bedeutung | null;
  verwaltungUrl: string;
}): EinbettenNachholen {
  let laeuft = false;
  let eingebettet = 0;

  async function stand(): Promise<Einbettestand> {
    if (bedeutung === null || !(await bedeutung.eingerichtet())) return { offen: 0, laeuft, eingebettet };
    const { offen } = await embeddingsNachholen({ db, bedeutung, verwaltungUrl }, { nurZaehlen: true });
    return { offen, laeuft, eingebettet };
  }

  function starten(): void {
    if (laeuft || bedeutung === null) return;
    laeuft = true;
    eingebettet = 0;
    void embeddingsNachholen({ db, bedeutung, verwaltungUrl }, { beiJedem: () => eingebettet++ })
      .catch((fehler: unknown) => {
        console.error("Embeddings nachholen abgebrochen:", fehler instanceof Error ? fehler.message : fehler);
      })
      .finally(() => {
        laeuft = false;
      });
  }

  return { stand, starten };
}
