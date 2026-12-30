import { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { HANDYFOTOS_JE_CODE, type Handykanal } from "../shared/schemas";
import { handyfotosAbholen, handykanalOeffnen, handykanalSchliessen } from "./api";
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
  const angekommen = useRef(props.angekommen);
  useEffect(() => {
    angekommen.current = props.angekommen;
  });

  useEffect(() => {
    let beendet = false;
    let offen: string | null = null;
    let uhr: number | undefined;
    let erhalten: string[] = [];
    let empfangen = 0;
    const abbruch = new AbortController();

    /** Holt die wartenden Fotos. Falsch: Der QR-Code gilt nicht mehr. */
    async function abholen(id: string): Promise<boolean> {
      const ergebnis = await handyfotosAbholen(id, erhalten);
      // Ohne Netz oder bei einem Fehler des Servers fragt die nächste Runde noch einmal.
      if (!ergebnis.ok) return ergebnis.status !== 404 && ergebnis.status !== 401;
      const neue = ergebnis.wert.filter((f) => !erhalten.includes(f.id));
      erhalten = ergebnis.wert.map((f) => f.id);
      if (neue.length > 0) {
        empfangen += neue.length;
        setAnzahl((alt) => alt + neue.length);
        angekommen.current(neue.map((f) => new Blob([Uint8Array.from(atob(f.jpeg), (z) => z.charCodeAt(0))], { type: "image/jpeg" })));
      }
      return true;
    }

    async function lauf() {
      let ergebnis = await handykanalOeffnen(sessionId, abbruch.signal);
      // In der App dauert der Aufbau der Verbindung Minuten (Ticket 694). Der Dialog wartet, solange er offen ist.
      while (!ergebnis.ok && ergebnis.code === "tunnel_verbindet") ergebnis = await handykanalOeffnen(sessionId, abbruch.signal);
      if (!ergebnis.ok) {
        if (!beendet) setStand(ergebnis.code === "tunnel_nicht_bereit" ? "nicht_bereit" : "fehler");
        return;
      }
      const { id } = ergebnis.wert;
      offen = id;
      if (!beendet) setKanal(ergebnis.wert);
      for (;;) {
        await new Promise<void>((weiter) => {
          wecken = weiter;
          uhr = window.setTimeout(weiter, beendet ? 0 : ABFRAGE_MS);
        });
        // Auch nach dem Schliessen noch einmal: Ein Foto kann seit der letzten Runde angekommen sein.
        if (!(await abholen(id))) {
          offen = null;
          setKanal(null);
          if (!beendet) setStand("abgelaufen");
          return;
        }
        if (beendet) break;
        if (empfangen >= HANDYFOTOS_JE_CODE) {
          setKanal(null);
          setStand("abgelaufen");
          break;
        }
      }
      await handykanalSchliessen(id);
      offen = null;
    }
    let wecken: () => void = () => undefined;
    // Ohne Fang: Abbrechen lässt sich nur die erste Anfrage, danach ist der Dialog schon zu.
    lauf().catch((fehler: unknown) => {
      if (!abbruch.signal.aborted) throw fehler;
    });

    const seiteZu = () => {
      if (offen !== null) void handykanalSchliessen(offen);
    };
    window.addEventListener("pagehide", seiteZu);
    return () => {
      beendet = true;
      // Der Server baut die Verbindung trotzdem fertig auf, das nächste Öffnen findet sie vor.
      if (offen === null) abbruch.abort();
      window.clearTimeout(uhr);
      wecken();
      window.removeEventListener("pagehide", seiteZu);
    };
  }, [sessionId, runde]);

  if (!props.offen) return null;
  const eigene = window.location.origin;
  const basis = kanal?.adresse && !nurHier(kanal.adresse) ? kanal.adresse : eigene;
  return (
    <DialogHintergrund beiEscape={props.schliessen}>
      <div className="dialog schmal" role="dialog" aria-modal="true" aria-labelledby="handyfoto-titel">
        <div className="dialog-kopf">
          <h3 id="handyfoto-titel">{t("handyfoto.titel")}</h3>
          <button type="button" className="symbol" autoFocus onClick={props.schliessen} title={t("handyfoto.schliessen")} aria-label={t("handyfoto.schliessen")}>
            <Icon name="close" groesse={18} />
          </button>
        </div>
        {stand === "offen" && !kanal && <span className="handy-qr verbindet" role="status">{t("handyfoto.verbindet")}</span>}
        {stand === "offen" && kanal && (
          <>
            <span className="erklaerung">{t("handyfoto.anleitung")}</span>
            {/* Token und Schlüssel stehen hinter dem #: Diesen Teil schickt der Browser nie an einen Server. */}
            <QrCode inhalt={`${new URL("/foto", basis).href}#${kanal.token}.${kanal.schluessel}`} name={t("handyfoto.qr")} />
            {kanal.ueberCloudflare && <span className="erklaerung" role="note">{t("handyfoto.cloudflare")}</span>}
            {nurHier(basis) && <span className="erklaerung" role="note">{t("handyfoto.nur_hier")}</span>}
          </>
        )}
        {stand === "abgelaufen" && <span className="erklaerung" role="status">{t("handyfoto.abgelaufen")}</span>}
        {stand === "nicht_bereit" && <span className="erklaerung" role="status">{t("handyfoto.nicht_bereit")}</span>}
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
