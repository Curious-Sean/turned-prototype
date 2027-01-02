import type { ReactNode } from "react";
import type { Ergebnis, Nebenfrage, Zitat, ZwischenfrageRueckblick } from "../shared/schemas";
import { Zitate } from "./Anstreichen";
import { Zitattext } from "./Zitatfeld";
import { skizzeBildAdresse } from "./api";
import { Eckgriff } from "./Eckgriff";
import { Icon } from "./Icon";
import { useT } from "./sprache";

// Ticket 222: das Nebenfenster für Nebenfrage und Zwischenfrage. Es steht im rechten Bereich unter den Reitern, in "Deine
// Antwort" und im "Viewer". Siehe 04-oberflaeche.md, "Nebenfenster". Das Gespräch zum Plan und nach einer Abweichung steht
// seit Ticket 554 als Block im Verlauf (Nebenblock.tsx).
// Ticket 321: Die Nebenfrage steht zuerst in einer Karte unter der Nachricht (Nebenkarte.tsx). Hier steht sie, wenn die
// Person die Karte angeheftet hat, und zum Nachlesen.

/** Geschlossen, angedockt unter den Reitern oder über den ganzen rechten Bereich. */
export type Nebengroesse = "zu" | "normal" | "gross";

/** Was im Nebenfenster steht, für die kleine Überschrift vor jedem Abschnitt. */
export type Nebenart = "nebenfrage" | "zwischenfrage";

/**
 * Der Rahmen des Nebenfensters. Geschlossen bleibt der Inhalt im Dokument, damit die Zwischenfrage ihre Uhr behält.
 * `wartet`: Im Fenster wartet eine Frage. Dann steht bei geschlossenem Fenster ein Hinweis mit "Öffnen" da.
 * `rahmen` gehört an den scrollenden Verlauf. `fuss`: das Eingabefeld, das gerade gilt. `oeffnen`: was "Öffnen" im
 * Hinweis tut, Ticket 321: Wartet Turny in der Karte unter der Nachricht, öffnet es die Karte.
 */
export function Nebenfenster(props: {
  groesse: Nebengroesse;
  setzen: (groesse: Nebengroesse) => void;
  wartet: boolean;
  oeffnen: () => void;
  rahmen: (element: HTMLElement | null) => void;
  fuss: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const gross = props.groesse === "gross";
  return (
    <>
      {props.groesse === "zu" && props.wartet && (
        <div className="nebenfenster-wartet" role="status">
          <Icon name="contact_support" groesse={17} />
          <span className="wachsen">{t("neben.wartet")}</span>
          <button
            type="button"
            className="neben klein-knopf"
            onClick={props.oeffnen}
          >
            {t("neben.oeffnen")}
          </button>
        </div>
      )}
      <section className={`nebenfenster nebenfenster-${props.groesse}`} aria-label={t("neben.titel")} hidden={props.groesse === "zu"}>
        <div className="nebenfenster-kopf">
          <Icon name="contact_support" groesse={17} />
          <span className="nebenfenster-titel">{t("neben.titel")}</span>
          <span className="wachsen klein leise">{t("neben.ausserhalb")}</span>
          <button
            type="button"
            className="zug-rund"
            title={t(gross ? "neben.verkleinern" : "neben.vergroessern")}
            aria-label={t(gross ? "neben.verkleinern" : "neben.vergroessern")}
            onClick={() => {
              props.setzen(gross ? "normal" : "gross");
            }}
          >
            <Icon name={gross ? "close_fullscreen" : "open_in_full"} groesse={16} />
          </button>
          <button
            type="button"
            className="zug-rund"
            title={t("neben.schliessen")}
            aria-label={t("neben.schliessen")}
            onClick={() => {
              props.setzen("zu");
            }}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
        <div ref={props.rahmen} className="nebenfenster-verlauf">
          {props.children}
        </div>
        {props.fuss && <div className="nebenfenster-fuss">{props.fuss}</div>}
        {!gross && <Eckgriff />}
      </section>
    </>
  );
}

const MARKE = {
  nebenfrage: "nebenfrage.titel",
  zwischenfrage: "neben.art.zwischenfrage",
} as const;

/** Die kleine Überschrift vor einem Abschnitt im Nebenfenster. */
export function Nebenmarke(props: { art: Nebenart }) {
  const t = useT();
  return <span className="nebenfenster-marke">{t(MARKE[props.art])}</span>;
}

/** Eine Zeile wie im Feld der Nebenfrage im Mockup: von der Person rechts, von Turny links und grün. */
export function Nebenzeile(props: { wer: "du" | "turny"; text: ReactNode; zitate?: Zitat[] | undefined; bilder?: string[]; laeuft?: boolean }) {
  const t = useT();
  return (
    <div className={`nebenfrage-zeile nebenfrage-${props.wer}`} {...(props.laeuft ? {} : { "data-anstreichbar": props.wer })}>
      {typeof props.text === "string" && <Zitate text={props.text} zitate={props.zitate} />}
      {props.bilder?.map((id) => (
        <span key={id} className="skizze-bild">
          <img src={skizzeBildAdresse(id)} alt={t("bild.karte")} />
        </span>
      ))}
      {typeof props.text === "string" ? <Zitattext text={props.text} zitate={props.zitate} /> : props.text}
    </div>
  );
}

/** Tickets 264 und 278: die Bilder einer Zeile, das erste und die weiteren. */
const bilderDer = (erste: string | null | undefined, weitere: string[] | undefined) => [...(erste ? [erste] : []), ...(weitere ?? [])];

/**
 * Eine Nebenfrage mit Turnys Rückfrage, dem Gedanken der Person und Turnys Antwort. `turnytext` zeigt Turnys Text wie im
 * Lerngespräch: Belege als Knöpfe, die ins Dokument führen (Ticket 476), und Diagramme gezeichnet (Ticket 374).
 */
export function Nebenfrageblock(props: { nebenfrage: Nebenfrage; turnytext: (text: string) => ReactNode }) {
  const n = props.nebenfrage;
  return (
    <>
      <Nebenzeile wer="du" text={n.frage} zitate={n.zitate} bilder={bilderDer(n.skizzeId, n.weitereSkizzen)} />
      {n.rueckfrage !== null && <Nebenzeile wer="turny" text={props.turnytext(n.rueckfrage)} />}
      {n.gedanke !== null && <Nebenzeile wer="du" text={n.gedanke} zitate={n.gedankeZitate} bilder={bilderDer(n.gedankeSkizzeId, n.gedankeWeitereSkizzen)} />}
      {n.antwort !== null && <Nebenzeile wer="turny" text={props.turnytext(n.antwort)} />}
    </>
  );
}

const ERGEBNIS_FARBE: Record<Ergebnis, string> = { richtig: "stand-unaided", teilweise: "stand-hinted", falsch: "stand-wrong" };

/** Eine beantwortete Zwischenfrage zum Nachlesen: Frage, Antwort und das Ergebnis der Selbstbewertung. */
export function Zwischenfragerueckblick(props: { zwischenfrage: ZwischenfrageRueckblick }) {
  const t = useT();
  const z = props.zwischenfrage;
  return (
    <>
      <Nebenzeile wer="turny" text={z.frage} />
      <Nebenzeile wer="du" text={z.antwort} />
      {z.ergebnis && (
        <span className="nebenfenster-ergebnis">
          <span className={`stand ${ERGEBNIS_FARBE[z.ergebnis]}`}>{t(`zwischenfrage.ergebnis.${z.ergebnis}`)}</span>
        </span>
      )}
    </>
  );
}
