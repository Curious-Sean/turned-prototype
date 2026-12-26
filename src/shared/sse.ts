/** Ein Ereignis eines SSE-Streams: Name und Daten als Text. */
export interface SseEreignis {
  event: string;
  data: string;
}

/**
 * Liest einen SSE-Stream Ereignis für Ereignis, sobald es ankommt.
 * Browser und Tests nutzen denselben Leser. EventSource geht nicht, weil es nur GET kann.
 */
export async function* sseLesen(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEreignis> {
  const leser = body.getReader();
  const decoder = new TextDecoder();
  let puffer = "";
  try {
    for (;;) {
      const { value, done } = await leser.read();
      if (done) return;
      puffer += decoder.decode(value, { stream: true }).replaceAll("\r\n", "\n");
      let ende = puffer.indexOf("\n\n");
      while (ende !== -1) {
        const block = puffer.slice(0, ende);
        puffer = puffer.slice(ende + 2);
        const ereignis = blockLesen(block);
        if (ereignis) yield ereignis;
        ende = puffer.indexOf("\n\n");
      }
    }
  } finally {
    // Ticket 379: Wer vorzeitig aufhört zu lesen, schliesst die Verbindung. So erfährt der Server vom Abbruch.
    await leser.cancel().catch(() => undefined);
  }
}

function blockLesen(block: string): SseEreignis | null {
  let event = "message";
  const daten: string[] = [];
  for (const zeile of block.split("\n")) {
    if (zeile.startsWith("event:")) event = zeile.slice(6).trim();
    else if (zeile.startsWith("data:")) daten.push(zeile.slice(5).replace(/^ /, ""));
  }
  return daten.length > 0 ? { event, data: daten.join("\n") } : null;
}
