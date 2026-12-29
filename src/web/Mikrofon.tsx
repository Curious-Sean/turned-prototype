import { useEffect, useRef, useState } from "react";
import { umschreiben } from "./api";
import { MeldenKnopf } from "./Meldefenster";
import { useT } from "./sprache";
import { alsWav } from "./wav";
import { Icon } from "./Icon";

/** Nach so vielen Sekunden endet eine Aufnahme von selbst, passend zur Grösse, die der Server annimmt. */
const LAENGSTE_AUFNAHME_SEKUNDEN = 5 * 60;

type Stand = { art: "bereit" } | { art: "nimmt_auf"; sekunden: number } | { art: "schreibt_um" };

/**
 * Ticket 79: Mikrofon-Knopf im Eingabefeld. Erster Klick fragt den Browser nach dem Mikrofon und nimmt auf, zweiter Klick
 * beendet die Aufnahme. Der gewählte Weg schreibt sie um (Ticket 662), der Text geht an `beiText`. Die Aufnahme bleibt nur im Speicher,
 * bis der Text da ist. Scheitert etwas, erscheint eine Meldung, und `beiText` wird nicht gerufen.
 */
export function Mikrofon({
  beiText,
  gesperrt = false,
  beschaeftigt,
}: {
  beiText: (text: string) => void;
  gesperrt?: boolean;
  /** Ticket 356: meldet, ob das Mikrofon gerade aufnimmt oder umschreibt. */
  beschaeftigt?: (ja: boolean) => void;
}) {
  const t = useT();
  const [stand, setStand] = useState<Stand>({ art: "bereit" });
  const laeuft = stand.art !== "bereit";
  useEffect(() => {
    beschaeftigt?.(laeuft);
  }, [beschaeftigt, laeuft]);
  const [meldung, setMeldung] = useState<string | null>(null);
  // Bei einem Fehler, den die Person nicht selbst beheben kann, steht neben der Meldung der Knopf "Melden".
  const [melden, setMelden] = useState(false);
  const rekorder = useRef<MediaRecorder | null>(null);
  const uhr = useRef<number | null>(null);

  // Verlässt die Person die Ansicht während der Aufnahme, geht das Mikrofon aus und nichts wird geschickt.
  useEffect(
    () => () => {
      if (uhr.current !== null) window.clearInterval(uhr.current);
      const r = rekorder.current;
      if (r && r.state !== "inactive") {
        r.ondataavailable = null;
        r.onstop = null;
        r.stop();
        r.stream.getTracks().forEach((spur) => {
          spur.stop();
        });
      }
    },
    [],
  );

  useEffect(() => {
    if (stand.art === "nimmt_auf" && stand.sekunden >= LAENGSTE_AUFNAHME_SEKUNDEN) beenden();
  });

  async function starten() {
    setMeldung(null);
    setMelden(false);
    let strom: MediaStream;
    try {
      strom = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMeldung(t("mikrofon.verweigert"));
      return;
    }
    const teile: Blob[] = [];
    const r = new MediaRecorder(strom);
    rekorder.current = r;
    r.ondataavailable = (e) => {
      teile.push(e.data);
    };
    r.onstop = () => {
      strom.getTracks().forEach((spur) => {
        spur.stop();
      });
      void fertig(new Blob(teile, { type: r.mimeType }));
    };
    r.start();
    setStand({ art: "nimmt_auf", sekunden: 0 });
    uhr.current = window.setInterval(() => {
      setStand((s) => (s.art === "nimmt_auf" ? { art: "nimmt_auf", sekunden: s.sekunden + 1 } : s));
    }, 1000);
  }

  function beenden() {
    if (uhr.current !== null) window.clearInterval(uhr.current);
    uhr.current = null;
    if (rekorder.current?.state === "recording") rekorder.current.stop();
    rekorder.current = null;
    setStand({ art: "schreibt_um" });
  }

  async function fertig(aufnahme: Blob) {
    try {
      const ergebnis = await umschreiben(await alsWav(aufnahme));
      if (!ergebnis.ok) {
        // Tickets 203 und 662: Scheitert der gewählte Weg, sieht die Person den Grund.
        setMelden(ergebnis.code !== "kostenlimit_erreicht" && ergebnis.code !== "kein_schluessel" && ergebnis.code !== "kein_audio");
        setMeldung(
          ergebnis.code === "umschrift_fehler" && ergebnis.meldung
            ? t("mikrofon.fehler_grund", { grund: ergebnis.meldung })
            : t(
                ergebnis.code === "kostenlimit_erreicht"
                  ? "mikrofon.kostenlimit"
                  : ergebnis.code === "kein_schluessel"
                    ? "mikrofon.kein_schluessel"
                    : ergebnis.code === "kein_audio"
                      ? "mikrofon.kein_audio"
                      : "mikrofon.fehler",
              ),
        );
      } else if (ergebnis.wert.text === "") {
        setMeldung(t("mikrofon.nichts"));
      } else {
        beiText(ergebnis.wert.text);
      }
    } catch {
      setMelden(true);
      setMeldung(t("mikrofon.fehler"));
    } finally {
      setStand({ art: "bereit" });
    }
  }

  const nimmtAuf = stand.art === "nimmt_auf";
  return (
    <>
      <button
        type="button"
        className={nimmtAuf ? "zug-rund mikrofon an" : "zug-rund mikrofon"}
        title={t(nimmtAuf ? "mikrofon.beenden" : "mikrofon.hilfe")}
        aria-label={t(nimmtAuf ? "mikrofon.beenden" : "mikrofon.knopf")}
        aria-pressed={nimmtAuf}
        disabled={gesperrt || stand.art === "schreibt_um"}
        onClick={() => {
          if (nimmtAuf) beenden();
          else void starten();
        }}
      >
        <Icon name={nimmtAuf ? "stop" : "mic"} groesse={19} />
      </button>
      {nimmtAuf && (
        <span className="mikrofon-anzeige klein" role="status">
          <span className="mikrofon-punkt" aria-hidden="true" />
          {t("mikrofon.nimmt_auf", { zeit: dauer(stand.sekunden) })}
        </span>
      )}
      {stand.art === "schreibt_um" && (
        <span className="klein leise" role="status">
          {t("mikrofon.schreibt_um")}
        </span>
      )}
      {meldung !== null && (
        <span className="klein mikrofon-meldung" role="alert">
          {meldung}
          {melden && (
            <>
              {" "}
              <MeldenKnopf fehlertext={meldung} />
            </>
          )}
        </span>
      )}
    </>
  );
}

function dauer(sekunden: number): string {
  return `${String(Math.floor(sekunden / 60))}:${String(sekunden % 60).padStart(2, "0")}`;
}

/** Der umgeschriebene Text kommt hinter das, was schon im Eingabefeld steht, mit einem Leerzeichen dazwischen. */
export function anhaengen(bisher: string, text: string): string {
  return bisher.trim() === "" ? text : `${bisher.trimEnd()} ${text}`;
}
