/**
 * Ticket 79: Die Aufnahme des Browsers (meist WebM oder MP4) als WAV mit 16 kHz, Mono, 16 Bit. WAV verstehen alle Anbieter
 * mit Ton als Eingabe, WebM nicht jeder. 16 kHz reichen für Sprache und halten die Datei klein: 32 kB pro Sekunde.
 */
export const ABTASTRATE = 16_000;

export async function alsWav(aufnahme: Blob): Promise<Blob> {
  const kontext = new AudioContext();
  let ton: AudioBuffer;
  try {
    ton = await kontext.decodeAudioData(await aufnahme.arrayBuffer());
  } finally {
    void kontext.close();
  }
  const laenge = Math.max(1, Math.ceil(ton.duration * ABTASTRATE));
  const mono = new OfflineAudioContext(1, laenge, ABTASTRATE);
  const quelle = mono.createBufferSource();
  quelle.buffer = ton;
  quelle.connect(mono.destination);
  quelle.start();
  return wavKodieren((await mono.startRendering()).getChannelData(0));
}

/** PCM mit 16 Bit in einer WAV-Datei. Werte ausserhalb von -1 bis 1 werden gekappt. */
function wavKodieren(werte: Float32Array): Blob {
  const daten = new DataView(new ArrayBuffer(44 + werte.length * 2));
  const text = (stelle: number, s: string) => {
    for (let i = 0; i < s.length; i++) daten.setUint8(stelle + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  daten.setUint32(4, 36 + werte.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  daten.setUint32(16, 16, true);
  daten.setUint16(20, 1, true);
  daten.setUint16(22, 1, true);
  daten.setUint32(24, ABTASTRATE, true);
  daten.setUint32(28, ABTASTRATE * 2, true);
  daten.setUint16(32, 2, true);
  daten.setUint16(34, 16, true);
  text(36, "data");
  daten.setUint32(40, werte.length * 2, true);
  werte.forEach((wert, i) => {
    const w = Math.max(-1, Math.min(1, wert));
    daten.setInt16(44 + i * 2, w < 0 ? w * 0x8000 : w * 0x7fff, true);
  });
  return new Blob([daten.buffer], { type: "audio/wav" });
}
