import { useEffect, useRef, useState } from "react";
import { fotoVerschluesseln } from "../shared/fotoschluessel";
import { fotoVerkleinern } from "./bildVerkleinern";
import { Icon } from "./Icon";
import type { Schluessel } from "../shared/woerterbuch";
import { Sprachwahl } from "./Sprachwahl";
import { useT } from "./sprache";

interface Foto {
  nr: number;
  vorschau: string | null;
  stand: "laedt" | "gesendet" | "fehler";
}

/** `#<Token>.<Schlüssel>` aus dem QR-Code, beide in Base64url mit 32 Byte. null: Etwas davon fehlt. */
function zugangLesen(): { token: string; schluessel: Uint8Array } | null {
  const treffer = /^#([\w-]{43})\.([\w-]{43})$/.exec(window.location.hash);
  if (!treffer?.[1] || !treffer[2]) return null;
  const roh = atob(treffer[2].replaceAll("-", "+").replaceAll("_", "/"));
  return { token: treffer[1], schluessel: Uint8Array.from(roh, (z) => z.charCodeAt(0)) };
}

/**
 * Schickt das Foto ohne Cookie und liefert den Status, ohne Netz 0. Das Token steht im Kopf statt in der Adresse, damit
 * kein Protokoll es mitschreibt. Nicht über `api.ts`: Das zöge die Schemas der ganzen App auf das Handy.
 */
function hochladen(token: string, paket: Uint8Array<ArrayBuffer>): Promise<number> {
  return fetch("/api/handyfoto", { method: "POST", credentials: "omit", headers: { authorization: `Bearer ${token}` }, body: paket }).then(
    (antwort) => antwort.status,
    () => 0,
  );
}

/**
 * Ticket 505: die Seite, die der QR-Code am Handy öffnet, ohne Anmeldung. Token und Schlüssel stehen hinter dem # der Adresse. Die
 * Vorschau kommt aus dem Handy selbst, vom Server liest die Seite nichts. Über http im WLAN gibt der Browser die Kamera
 * nicht frei, darum öffnet `capture` die Kamera-App des Handys.
 */
export function Handyseite() {
  const t = useT();
  const [zugang] = useState(zugangLesen);
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [fehler, setFehler] = useState<Schluessel | null>(zugang ? null : "handyseite.abgelaufen");
  const [zu, setZu] = useState(!zugang);
  /** Die Person hat die Kamera ohne Foto geschlossen. Ob die Kamera schwarz blieb, sagt der Browser der Seite nicht. */
  const [ohneFoto, setOhneFoto] = useState(false);
  const kameraFeld = useRef<HTMLInputElement>(null);
  // React meldet `cancel` an einem Dateifeld nicht, darum von Hand.
  useEffect(() => {
    const feld = kameraFeld.current;
    const geschlossen = () => {
      setOhneFoto(true);
    };
    feld?.addEventListener("cancel", geschlossen);
    return () => feld?.removeEventListener("cancel", geschlossen);
  }, []);
  const laeuft = fotos.some((f) => f.stand === "laedt");

  async function senden(dateien: File[]) {
    if (!zugang) return;
    setFehler(null);
    setOhneFoto(false);
    const start = fotos.length;
    setFotos((alt) => [...alt, ...dateien.map((_, i): Foto => ({ nr: start + i, vorschau: null, stand: "laedt" }))]);
    const aendern = (nr: number, neu: Partial<Foto>) => {
      setFotos((alt) => alt.map((f) => (f.nr === nr ? { ...f, ...neu } : f)));
    };
    // Eines nach dem andern: Ein grosses Foto braucht beim Verkleinern viel Speicher.
    let ende = false;
    for (const [i, datei] of dateien.entries()) {
      const nr = start + i;
      if (ende) {
        aendern(nr, { stand: "fehler" });
        continue;
      }
      const klein = await fotoVerkleinern(datei).catch(() => null);
      if (!klein) {
        aendern(nr, { stand: "fehler" });
        setFehler("handyseite.unlesbar");
        continue;
      }
      aendern(nr, { vorschau: klein.dataURL });
      const status = await hochladen(zugang.token, fotoVerschluesseln(zugang.schluessel, new Uint8Array(await klein.jpeg.arrayBuffer())));
      aendern(nr, { stand: status === 204 ? "gesendet" : "fehler" });
      if (status === 204) continue;
      if (status === 404 || status === 429) {
        ende = true;
        setZu(true);
        setFehler(status === 404 ? "handyseite.abgelaufen" : "handyseite.zu_viele");
      } else setFehler("handyseite.fehler");
    }
  }

  const wahl = (text: Schluessel, icon: "mobile_camera" | "image", kamera: boolean) => (
    <label className={`handy-wahl${kamera ? " kamera" : ""}`} aria-disabled={laeuft || undefined}>
      <Icon name={icon} groesse={22} />
      {t(text)}
      <input
        type="file"
        accept="image/*"
        disabled={laeuft}
        {...(kamera ? { ref: kameraFeld, capture: "environment" as const } : { multiple: true })}
        onChange={(e) => {
          const dateien = [...(e.target.files ?? [])];
          // Leeren, damit dieselbe Datei nach einem Fehler noch einmal geht.
          e.target.value = "";
          if (dateien.length > 0) void senden(dateien);
        }}
      />
    </label>
  );

  return (
    <div className="mitte">
      <main className="karte">
        <Sprachwahl />
        <h1>{t("handyseite.titel")}</h1>
        {!zu && (
          <>
            <p className="leise">{t("handyseite.einleitung")}</p>
            {wahl("handyseite.aufnehmen", "mobile_camera", true)}
            {wahl("handyseite.waehlen", "image", false)}
            {ohneFoto && (
              <p className="leise klein" role="status">
                {t("handyseite.kamera_schwarz")}
              </p>
            )}
          </>
        )}
        {fehler && (
          <p className="fehler" role="alert">
            {t(fehler)}
          </p>
        )}
        {fotos.length > 0 && (
          <ul className="handy-fotos">
            {fotos.map((f) => (
              <li key={f.nr}>
                {f.vorschau !== null && <img src={f.vorschau} alt={t("handyseite.foto")} />}
                <span role="status">{t(`handyseite.stand_${f.stand}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
