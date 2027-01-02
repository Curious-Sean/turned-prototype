import { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { HANDYFOTOS_JE_CODE, type Handykanal } from "../shared/schemas";
import { handyfotosAbholen, handykanalOeffnen, handykanalSchliessen, wlankanalOeffnen } from "./api";
import { DialogHintergrund } from "./DialogHintergrund";
import { Icon } from "./Icon";
import { Fehlermeldung } from "./Meldefenster";
import { useT } from "./sprache";

/** Ticket 702: Die Session hält den QR-Code und gibt Fotos an das Eingabefeld, das gerade da ist. */
export interface Handyfotoablage {
  offen: boolean;
  oeffnen: () => void;
  /** Angekommene Fotos, die noch über keinem Eingabefeld stehen. */
  fotos: Blob[];
  uebernommen: () => void;
}

/** So oft fragt der Computer nach neuen Fotos, solange der QR-Code offen ist. */
const ABFRAGE_MS = 2000;

/** Eine Adresse, die nur dieser Computer selbst erreicht. */
function nurHier(adresse: string): boolean {
  const { hostname } = new URL(adresse);
  return hostname === "localhost" || hostname === "[::1]" || hostname.startsWith("127.");
}

/** Der QR-Code als SVG, im Browser gerechnet: Kein fremder Dienst sieht das Token. */
function QrCode(props: { inhalt: string; name: string }) {
  const { pfad, seite } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(props.inhalt);
    qr.make();
    const anzahl = qr.getModuleCount();
    let d = "";
    for (let y = 0; y < anzahl; y++) for (let x = 0; x < anzahl; x++) if (qr.isDark(y, x)) d += `M${String(x + 4)} ${String(y + 4)}h1v1h-1z`;
    // Vier leere Felder Rand verlangt der Standard, sonst finden manche Kameras den Code nicht.
    return { pfad: d, seite: anzahl + 8 };
  }, [props.inhalt]);
  return (
    <svg className="handy-qr" viewBox={`0 0 ${String(seite)} ${String(seite)}`} role="img" aria-label={props.name} shapeRendering="crispEdges">
      <rect width={seite} height={seite} fill="#fff" />
      <path d={pfad} fill="#000" />
    </svg>
  );
}

/**
 * Holt die Fotos eines QR-Codes ab, bis er abläuft oder voll ist, dann ruft sie `zuEnde`. Gibt die Funktion zurück, die
 * ihn beendet: Sie holt noch einmal ab, denn seit der letzten Runde kann ein Foto angekommen sein.
 */
function kanalHalten(id: string, angekommen: (fotos: Blob[]) => void, zuEnde: () => void): () => void {
  let beendet = false;
  let wecken: () => void = () => undefined;
  let uhr: number | undefined;
  const seiteZu = () => void handykanalSchliessen(id);
  window.addEventListener("pagehide", seiteZu);

  async function lauf() {
    let erhalten: string[] = [];
    let empfangen = 0;
    for (;;) {
      await new Promise<void>((weiter) => {
        wecken = weiter;
        uhr = window.setTimeout(weiter, beendet ? 0 : ABFRAGE_MS);
      });
      const ergebnis = await handyfotosAbholen(id, erhalten);
      if (ergebnis.ok) {
        const neue = ergebnis.wert.filter((f) => !erhalten.includes(f.id));
        erhalten = ergebnis.wert.map((f) => f.id);
        empfangen += neue.length;
        if (neue.length > 0) angekommen(neue.map((f) => new Blob([Uint8Array.from(atob(f.jpeg), (z) => z.charCodeAt(0))], { type: "image/jpeg" })));
      } else if (ergebnis.status === 404 || ergebnis.status === 401) {
        if (!beendet) zuEnde();
        return;
      }
      // Ohne Netz oder bei einem Fehler des Servers fragt die nächste Runde noch einmal.
      if (beendet) break;
      if (empfangen >= HANDYFOTOS_JE_CODE) {
        zuEnde();
        break;
      }
    }
    await handykanalSchliessen(id);
  }
  void lauf().finally(() => {
    window.removeEventListener("pagehide", seiteZu);
  });
  return () => {
    beendet = true;
    window.clearTimeout(uhr);
    wecken();
  };
}

/**
 * Ticket 505, entschieden am 25.12.2026 vom Gründer: Der QR-Code öffnet am Handy eine Seite zum Hochladen. Jedes Foto
 * erscheint gleich über dem Eingabefeld. Ticket 702, entschieden am 30.12.2026 vom Gründer: Der QR-Code gilt, bis die
 * Session pausiert oder die Person sie verlässt. Darum bleibt die Komponente nach dem Schliessen des Fensters stehen,
 * `offen` ist dann falsch, und holt weiter Fotos. Nach 50 Fotos holt ein Knopf den nächsten QR-Code.
 */
export function FotoVomHandy(props: { sessionId: string; offen: boolean; angekommen: (fotos: Blob[]) => void; schliessen: () => void }) {
  const t = useT();
  const { sessionId } = props;
  const [kanal, setKanal] = useState<Handykanal | null>(null);
  const [stand, setStand] = useState<"offen" | "abgelaufen" | "nicht_bereit" | "fehler">("offen");
  const [anzahl, setAnzahl] = useState(0);
  /** Zählt hoch für jeden neuen QR-Code. */
  const [runde, setRunde] = useState(0);
  const [wlan, setWlan] = useState<Handykanal | null>(null);
  const [wlanStand, setWlanStand] = useState<"aus" | "oeffnet" | "fehlt" | "fehler">("aus");
  /** Zählt hoch für jeden QR-Code im WLAN. 0: nicht gewählt. */
  const [wlanRunde, setWlanRunde] = useState(0);
  const angekommen = useRef(props.angekommen);
  useEffect(() => {
    angekommen.current = props.angekommen;
  });

  const empfangen = (fotos: Blob[]) => {
    setAnzahl((alt) => alt + fotos.length);
    angekommen.current(fotos);
  };

  useEffect(() => {
    let halten: (() => void) | null = null;
    const abbruch = new AbortController();
    async function lauf() {
      let ergebnis = await handykanalOeffnen(sessionId, abbruch.signal);
      // In der App dauert der Aufbau der Verbindung Minuten (Ticket 694). Der Dialog wartet, solange er offen ist.
      while (!ergebnis.ok && ergebnis.code === "tunnel_verbindet") ergebnis = await handykanalOeffnen(sessionId, abbruch.signal);
      if (!ergebnis.ok) {
        setStand(ergebnis.code === "tunnel_nicht_bereit" ? "nicht_bereit" : "fehler");
        return;
      }
      setKanal(ergebnis.wert);
      halten = kanalHalten(ergebnis.wert.id, empfangen, () => {
        setKanal(null);
        setStand("abgelaufen");
      });
    }
    // Ohne Fang: Abbrechen lässt sich nur die erste Anfrage, danach ist der Dialog schon zu.
    lauf().catch((fehler: unknown) => {
      if (!abbruch.signal.aborted) throw fehler;
    });
    return () => {
      // Der Server baut die Verbindung trotzdem fertig auf, das nächste Öffnen findet sie vor.
      if (halten) halten();
      else abbruch.abort();
    };
  }, [sessionId, runde]);

  // Ticket 761: Der Port im WLAN öffnet erst mit dem Klick. Der QR-Code gilt weiter, wenn Cloudflare bereit ist.
  useEffect(() => {
    if (wlanRunde === 0) return;
    let beendet = false;
    let halten: (() => void) | null = null;
    void wlankanalOeffnen(sessionId).then((ergebnis) => {
      if (!ergebnis.ok) {
        if (!beendet) setWlanStand(ergebnis.code === "wlan_fehlt" ? "fehlt" : "fehler");
        return;
      }
      halten = kanalHalten(ergebnis.wert.id, empfangen, () => {
        setWlan(null);
        setWlanStand("aus");
      });
      if (beendet) halten();
      else setWlan(ergebnis.wert);
    });
    return () => {
      beendet = true;
      halten?.();
    };
  }, [sessionId, wlanRunde]);

  if (!props.offen) return null;
  const eigene = window.location.origin;
  const basis = kanal?.adresse && !nurHier(kanal.adresse) ? kanal.adresse : eigene;
  /** Token und Schlüssel stehen hinter dem #: Diesen Teil schickt der Browser nie an einen Server. */
  const inhalt = (k: Handykanal, adresse: string) => `${new URL("/foto", adresse).href}#${k.token}.${k.schluessel}`;
  const ohneTunnel = !kanal && (stand === "offen" || stand === "nicht_bereit");
  return (
    <DialogHintergrund beiEscape={props.schliessen}>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="handyfoto-titel">
        <div className="dialog-kopf">
          <h3 id="handyfoto-titel">{t("handyfoto.titel")}</h3>
          <button type="button" className="symbol" autoFocus onClick={props.schliessen} title={t("handyfoto.schliessen")} aria-label={t("handyfoto.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        {stand === "offen" && !kanal && !wlan && <span className="handy-qr verbindet" role="status">{t("handyfoto.verbindet")}</span>}
        {stand === "offen" && kanal && (
          <>
            <span className="erklaerung">{t("handyfoto.anleitung")}</span>
            <QrCode inhalt={inhalt(kanal, basis)} name={t("handyfoto.qr")} />
            {kanal.ueberCloudflare && <span className="erklaerung" role="note">{t("handyfoto.cloudflare")}</span>}
            {nurHier(basis) && <span className="erklaerung" role="note">{t("handyfoto.nur_hier")}</span>}
          </>
        )}
        {stand === "abgelaufen" && <span className="erklaerung" role="status">{t("handyfoto.abgelaufen")}</span>}
        {stand === "nicht_bereit" && <span className="erklaerung" role="status">{t("handyfoto.nicht_bereit")}</span>}
        {ohneTunnel && wlan?.adresse && (
          <>
            <span className="erklaerung">{t("handyfoto.anleitung")}</span>
            <QrCode inhalt={inhalt(wlan, wlan.adresse)} name={t("handyfoto.qr")} />
            {stand === "offen" && <span className="erklaerung" role="note">{t("handyfoto.wlan_bis")}</span>}
            <span className="erklaerung" role="note">{t("handyfoto.wlan_laedt_nicht")}</span>
          </>
        )}
        {ohneTunnel && !wlan && (
          <div className="handy-wlan">
            <span className="erklaerung">{t(wlanStand === "fehlt" ? "handyfoto.wlan_fehlt" : "handyfoto.wlan_hinweis")}</span>
            <button
              type="button"
              className="neben"
              disabled={wlanStand === "oeffnet"}
              onClick={() => {
                setWlanStand("oeffnet");
                setWlanRunde((alt) => alt + 1);
              }}
            >
              {t("handyfoto.wlan")}
            </button>
            {wlanStand === "fehler" && <Fehlermeldung text={t("fehler.allgemein")} />}
          </div>
        )}
        {stand === "fehler" && <Fehlermeldung text={t("fehler.allgemein")} />}
        {anzahl > 0 && (
          <span role="status">{anzahl === 1 ? t("handyfoto.angekommen_eins") : t("handyfoto.angekommen", { n: String(anzahl) })}</span>
        )}
        <div className="dialog-fuss rechts">
          {stand !== "offen" && (
            <button
              type="button"
              className="haupt"
              onClick={() => {
                setStand("offen");
                setRunde((alt) => alt + 1);
              }}
            >
              {t(stand === "abgelaufen" ? "handyfoto.neuer_code" : "handyfoto.nochmals")}
            </button>
          )}
          {stand === "offen" && (
            <button type="button" className="haupt" onClick={props.schliessen}>
              {t("handyfoto.fertig")}
            </button>
          )}
        </div>
      </div>
    </DialogHintergrund>
  );
}
