import { useState } from "react";
import {
  sitzt,
  UEBERSICHT_KAESTEN,
  type Stand,
  type Themenkarte,
  type UebersichtKasten,
} from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch";
import { abstandAb, heuteIso, kommendeTermine, tageBis } from "../shared/termine";
import { Icon } from "./Icon";
import { useT } from "./sprache";
import { useEinstellungen } from "./Einstellungen";
import { useTermine } from "./Termine";
import { angepassteMinuten, minutenBisAllesSitzt, minutenText } from "./themenstand";

// Ticket 241: die Karten der Übersicht wie im Mockup, `vorlage.html` "Übersicht".

/** Reihenfolge und Farben des Balkens wie `topicCard` und `TL.STAND` im Mockup. "Ohne Hilfe sofort" fehlt dort. */
const BALKEN: [Stand, string][] = [
  // Ticket 271: fehlt im Mockup, eine Stufe dunkler als "ohne Hilfe später".
  ["retained", "var(--gruen)"],
  ["unaided", "var(--gruen-hell)"],
  ["selbst", "var(--gruen-rand)"],
  ["unaided_now", "var(--blaugruen)"],
  ["hinted", "var(--warnung-hell)"],
  ["told", "var(--schiefer)"],
  ["wrong", "var(--fehler)"],
  ["open", "var(--kante)"],
];

/**
 * Ticket 241: der Kasten "Themen" mit einer Karte je Thema wie im Mockup: Name, nächste Prüfung in Tagen, Balken der
 * Stände, "x von y Lernzielen sicher" und die geschätzten Minuten, bis alles sitzt. Ein Klick öffnet das Thema.
 */
export function Themenkarten(props: { karten: Themenkarte[] | null; oeffnen: (id: string) => void; neuesThema: () => void }) {
  const t = useT();
  const { zeitfaktor } = useEinstellungen();
  const { termine } = useTermine();
  const { karten } = props;
  const heute = heuteIso();
  return (
    <section className="kasten themenkarten" aria-label={t("start.themen")}>
      <div className="kasten-kopf">
        <h2>{t("start.themen")}</h2>
        <button type="button" className="kasten-plus" title={t("kopf.neu.thema")} aria-label={t("kopf.neu.thema")} onClick={props.neuesThema}>
          <Icon name="add" groesse={20} />
        </button>
      </div>
      {karten?.length === 0 && (
        <span className="leise klein">
          {t("start.themen_leer")}{" "}
          <button type="button" className="link" onClick={props.neuesThema}>
            {t("kopf.neu.thema")}
          </button>
        </span>
      )}
      {karten && karten.length > 0 && (
        <div className="themenkarten-raster">
          {karten.map((k) => {
            const ziele = BALKEN.flatMap(([stand]) => Array.from({ length: k.staende[stand] ?? 0 }, () => ({ stand })));
            const sicher = ziele.filter((z) => sitzt(z.stand)).length;
            // Ticket 341: mit der Anpassung der Person auf der Themenseite.
            const minuten = angepassteMinuten(minutenBisAllesSitzt(ziele), k.lernzeitFaktor, zeitfaktor);
            const pruefung = kommendeTermine(termine, k.id, heute).find((x) => x.art === "pruefung");
            return (
              <button
                key={k.id}
                type="button"
                className="themenkarte"
                onClick={() => {
                  props.oeffnen(k.id);
                }}
              >
                <span className="themenkarte-kopf">
                  <span className="themenkarte-punkt" />
                  <span className="themenkarte-name">{k.name}</span>
                  {pruefung && (
                    <span className="themenkarte-pruefung" title={pruefung.name}>
                      <Icon name="school" groesse={16} />
                      {t("inhalte.karten.in_tagen", { tage: String(tageBis(abstandAb(pruefung, heute), heute)) })}
                    </span>
                  )}
                </span>
                <span className="themenkarte-balken" aria-hidden="true">
                  {BALKEN.map(([stand, farbe]) =>
                    k.staende[stand] ? <span key={stand} style={{ flex: k.staende[stand], background: farbe }} /> : null,
                  )}
                  {ziele.length === 0 && <span className="leer" />}
                </span>
                <span className="themenkarte-fuss">
                  <span className="wachsen">
                    {ziele.length > 0 ? t("start.lernziele_sicher", { sicher: String(sicher), alle: String(ziele.length) }) : t("lernziele.keine")}
                  </span>
                  {ziele.length > 0 && (
                    <span
                      className="karten-zeit"
                      title={minuten > 0 ? t("thema.bis_alles_sitzt", { zeit: minutenText(minuten) }) : t("thema.alles_sitzt")}
                    >
                      <Icon name="hourglass_bottom" groesse={16} />
                      {minutenText(minuten)}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Ticket 290: der Name jedes Kastens, wie er über dem Kasten steht. */
const KASTENNAME: Record<UebersichtKasten, Schluessel> = {
  start: "start.weitermachen",
  themen: "start.themen",
  termine: "termine.titel",
  todos: "leiste.inhalte.todos",
};

/**
 * Ticket 290, entschieden am 20.12.2026 vom Gründer: Die Person blendet Kästen der Übersicht aus und wieder ein. Ein
 * leiser Knopf unter "Themen" oder dem Startkasten (Ticket 465) öffnet eine Liste mit einem Häkchen je Kasten, jede Änderung gilt sofort und für das Konto.
 * Sind alle ausgeblendet, sagt ein Satz darüber, wie sie zurückkommen.
 */
export function KaestenWahl(props: { ausgeblendet: UebersichtKasten[]; aendern: (ausgeblendet: UebersichtKasten[]) => void }) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const alleWeg = props.ausgeblendet.length === UEBERSICHT_KAESTEN.length;
  return (
    <div className={alleWeg ? "kaesten-wahl alle-weg" : "kaesten-wahl"}>
      {alleWeg && <span className="leise klein">{t("start.kaesten_leer")}</span>}
      {/* Ticket 312, entschieden am 21.12.2026 vom Gründer: ein graues Symbol statt des Textes, nach seiner Vorlage
          `work/Screenshot 2026-12-21 144905.png`: Kästchen, eines angehakt, eine Hand tippt. */}
      <button
        type="button"
        className="kaesten-knopf"
        aria-expanded={offen}
        title={t("start.kaesten")}
        aria-label={t("start.kaesten")}
        onClick={() => {
          setOffen(!offen);
        }}
      >
        <KaestenSymbol />
      </button>
      {offen && (
        <fieldset className="kaesten-liste">
          <legend>{t("start.kaesten")}</legend>
          {UEBERSICHT_KAESTEN.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={!props.ausgeblendet.includes(k)}
                onChange={(e) => {
                  props.aendern(e.target.checked ? props.ausgeblendet.filter((x) => x !== k) : [...props.ausgeblendet, k]);
                }}
              />
              {t(KASTENNAME[k])}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

/** Ticket 312: drei Kästchen, eines angehakt, an der vierten Stelle die Hand aus Material Symbols "touch_app". */
function KaestenSymbol() {
  return (
    <svg className="kaesten-symbol" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
        <rect x="2.5" y="2.5" width="7.5" height="7.5" rx="1" />
        <rect x="13" y="2.5" width="7.5" height="7.5" rx="1" />
        <rect x="2.5" y="13" width="7.5" height="7.5" rx="1" />
        <path d="M14.8 6.4 L16.3 7.8 L18.8 4.9" strokeLinecap="round" />
      </g>
      <path transform="translate(10.6 11.2) scale(0.0135) translate(0 960)" fill="currentColor" d="M445-80q-29 0-56-12t-45-35L127-403l21-23q14-15 34.5-18.5T221-438l99 53v-365q0-12.75 8.68-21.38 8.67-8.62 21.5-8.62 12.82 0 21.32 8.62 8.5 8.63 8.5 21.38v465l-144-77 156 198q10 12 23.76 18 13.76 6 29.24 6h205q38 0 64-26t26-64v-170q0-25.5-17.25-42.75T680-460H460v-60h219.65q50.14 0 85.25 35 35.1 35 35.1 85v170q0 63-43.5 106.5T650-80H445ZM203-665q-11.07-18.75-17.04-40.49-5.96-21.74-5.96-44.76 0-70.75 49.5-120.25T350-920q71 0 120.5 49.74t49.5 120.3q0 22.96-5.96 44.62Q508.07-683.68 497-665l-52-30q7-12 11-26t4-29.48Q460-796 427.88-828q-32.12-32-78-32T272-827.92q-32 32.09-32 77.92 0 15 4 29t11 26l-52 30Zm285 335Z" />
    </svg>
  );
}
