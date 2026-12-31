import { useLayoutEffect, useRef, useState } from "react";
import {
  FUER_THEMA_ALLE,
  type Kontext,
  type KontextAendern,
  type Materialtreue,
} from "../shared/schemas";
import { kuerzelGrund } from "../shared/hervorheben";
import { kontextAendern } from "./api";
import { Kontextschalter } from "./Kontextschalter";
import { useLeistensuche } from "./Leistensuche";
import { useEinstellungen } from "./Einstellungen";
import { MaterialtreueFeld, type Sessionwerte } from "./Sessionwerte";
import { Zeile, type ViewerEintrag } from "./Viewer";
import { useT } from "./sprache";
import { Icon } from "./Icon";
import { useEscape, useSchliessenDaneben } from "./escape";

/**
 * Ticket 256: wie viele Einträge Turny in der Session liest. Gezählt wird, was an ist: Dokumente, Notizen, geholte
 * Mitschriften und die Mitschrift der Session.
 */
export function zahlImKontext(k: Kontext | null): number {
  if (!k) return 0;
  const an = [...k.dokumente, ...k.notizen, ...k.mitschriften].filter(
    (e) => e.an,
  ).length;
  return an + (k.mitschriftAn ? 1 : 0);
}

/** Die Materialtreue der Session und wie sie sich ändert. `fuerThema`: das Häkchen "Für alle Sessions dieses Themas". */
export interface MaterialtreueStand {
  wert: Materialtreue;
  setzen: (wert: Materialtreue, fuerThema: boolean) => Promise<boolean>;
}

/**
 * Ticket 256, entschieden am 20.12.2026 vom Gründer: Der Knopf im Antwortbereich zeigt mit einer Zahl, wie viele Einträge
 * im Kontext der Session sind. Ein Klick öffnet die Liste mit Mitschrift, Quellen und Notizen wie im Viewer: Ein
 * Klick auf einen Namen öffnet den Eintrag im Viewer, das Kreuz nimmt ihn nach der Warnung aus der Session. Dokumente
 * tragen die Farbe ihrer Fundstellen. Darunter das Plus zum Hinzufügen und Hochladen (Ticket 200), abgetrennt die
 * Materialtreue. Ohne Dokument fehlt sie, dann gilt flexibel.
 */
export function Quellenknopf(props: {
  sessionId: string;
  kontext: Kontext | null;
  geaendert: (k: Kontext) => void;
  /** Öffnet den Eintrag im Viewer. */
  oeffnen: (e: ViewerEintrag) => void;
  /** Ob Turny die Mitschrift der Session liest. */
  mitschriftSetzen: (an: boolean) => void;
  materialtreue: MaterialtreueStand | null;
}) {
  const t = useT();
  const [offen, setOffen] = useState(false);
  const anker = useRef<HTMLSpanElement>(null);
  const zahl = zahlImKontext(props.kontext);
  const name = t("quellen.knopf", { n: String(zahl) });
  return (
    <span ref={anker} className="quellen-anker">
      <button
        type="button"
        className="zug-rund quellen-knopf"
        title={name}
        aria-label={name}
        aria-expanded={offen}
        disabled={!props.kontext}
        onClick={() => {
          setOffen(!offen);
        }}
      >
        {/* Ticket 335: library_books, weil das Dokument-Symbol jetzt "Dokument hinzufügen" im Plus-Menü gehört. */}
        <Icon name="library_books" groesse={19} />
        <span className="lasche-text">{t("quellen.lasche")}</span>
        <span className="quellen-zahl">{zahl}</span>
      </button>
      {offen && props.kontext && (
        <Quellenliste
          {...props}
          kontext={props.kontext}
          oeffnen={(e) => {
            setOffen(false);
            props.oeffnen(e);
          }}
          schliessen={() => {
            setOffen(false);
          }}
        />
      )}
    </span>
  );
}

function Quellenliste(props: {
  sessionId: string;
  kontext: Kontext;
  geaendert: (k: Kontext) => void;
  oeffnen: (e: ViewerEintrag) => void;
  mitschriftSetzen: (an: boolean) => void;
  materialtreue: MaterialtreueStand | null;
  schliessen: () => void;
}) {
  const t = useT();
  const leistensuche = useLeistensuche();
  const getrennt = useEinstellungen().kontextGetrennt;
  const rahmen = useRef<HTMLDivElement>(null);
  const { schliessen } = props;
  const k = props.kontext;

  /**
   * Ticket 735, entschieden am 31.12.2026 vom Gründer: Die Liste klappt unter dem Knopf auf. Müsste sie dort scrollen,
   * steht sie als Leiste am rechten Rand, und die Seite rückt nach links. Einmal Leiste bleibt sie es bis zum Schliessen,
   * damit sie beim Herausnehmen eines Eintrags nicht springt.
   */
  const [leiste, setLeiste] = useState(false);
  useLayoutEffect(() => {
    const unten = rahmen.current?.getBoundingClientRect().bottom ?? 0;
    if (!leiste && unten > window.innerHeight - 16) setLeiste(true);
  });

  // Die Leiste verdeckt nichts und bleibt beim Lesen und Schreiben offen: Kreuz, Knopf oder Escape schliessen sie. Die
  // Liste unter dem Knopf schliesst auch ein Klick daneben.
  useSchliessenDaneben(!leiste, () => rahmen.current?.parentElement, schliessen);
  useEscape(leiste, schliessen);

  const aendern = (aenderung: KontextAendern) => {
    void kontextAendern(props.sessionId, aenderung).then((e) => {
      if (e.ok) props.geaendert(e.wert);
    });
  };
  const zeile = (
    art: "dokument" | "notiz" | "andere_mitschrift",
    e: { id: string; an: boolean },
    name: string,
    extra: { grund?: string; webadresse?: string | null; oeffnen?: () => void },
  ) => (
    <Zeile
      key={e.id}
      name={name}
      an={e.an}
      getrennt={getrennt}
      {...extra}
      schalten={(an) => {
        aendern({ art, id: e.id, zustand: an ? "an" : "aus" });
      }}
      entfernen={() => {
        aendern({ art, id: e.id, zustand: "entfernt" });
      }}
    />
  );

  return (
    <div
      ref={rahmen}
      className={`quellen-liste${leiste ? " als-leiste" : ""}`}
      role="dialog"
      aria-label={t("quellen.titel")}
    >
      {leiste && (
        <div className="quellen-kopf">
          <span>{t("quellen.titel")}</span>
          <button
            type="button"
            className="symbol"
            title={t("leiste.schliessen")}
            aria-label={t("leiste.schliessen")}
            onClick={schliessen}
          >
            <Icon name="close" groesse={18} />
          </button>
        </div>
      )}
      <div className="quellen-eintraege">
        <div className="dokumente-gruppe">{t("viewer.mitschrift")}</div>
        <div className={`dokumente-zeile${k.mitschriftAn ? "" : " aus"}`}>
          <button
            type="button"
            className="dokumente-name"
            onClick={() => {
              props.oeffnen({ art: "mitschrift" });
            }}
          >
            {t("viewer.mitschrift_eintrag")}
          </button>
          <Kontextschalter
            an={k.mitschriftAn}
            name={t("mitschrift.name")}
            setzen={props.mitschriftSetzen}
          />
        </div>
        {k.mitschriften.map((m) => zeile("andere_mitschrift", m, m.titel, {}))}
        {k.dokumente.length > 0 && (
          <div className="dokumente-gruppe">{t("kontext.titel")}</div>
        )}
        {k.dokumente.map((d) =>
          zeile("dokument", d, d.dateiname, {
            grund: kuerzelGrund(d.kurz),
            webadresse: d.webadresse,
            oeffnen: () => {
              props.oeffnen({
                art: "dokument",
                ansicht: {
                  dokument: d,
                  ziel: { seite: 1 },
                  schluessel: `${d.id}-chat-${String(Date.now())}`,
                },
              });
            },
          }),
        )}
        {k.notizen.length > 0 && (
          <div className="dokumente-gruppe">{t("notizen.reiter.liste")}</div>
        )}
        {k.notizen.map((n) =>
          zeile("notiz", n, n.titel || t("kontext.notiz_ohne_titel"), {
            oeffnen: () => {
              props.oeffnen({ art: "notiz", id: n.id });
            },
          }),
        )}
      </div>
      <button
        type="button"
        className="quellen-plus"
        onClick={() => {
          props.schliessen();
          leistensuche("", {
            sessionId: props.sessionId,
            geaendert: props.geaendert,
          });
        }}
      >
        <Icon name="add" groesse={18} />
        {t("kontext.hinzufuegen")}
      </button>
      {props.materialtreue && k.dokumente.length > 0 && (
        <Materialtreuewahl stand={props.materialtreue} />
      )}
    </div>
  );
}

/** Die Materialtreue wie in "Session anpassen", mit Häkchen. Jede Wahl gilt sofort, also ab der nächsten Frage. */
function Materialtreuewahl(props: { stand: MaterialtreueStand }) {
  const t = useT();
  const [werte, setWerte] = useState<Sessionwerte>({
    weglassen: "",
    tiefenfilter: "",
    materialtreue: props.stand.wert,
    fuerThema: FUER_THEMA_ALLE,
  });
  const [fehler, setFehler] = useState(false);
  return (
    <div className="quellen-treue">
      <MaterialtreueFeld
        werte={werte}
        aendern={(neu) => {
          const vorher = werte;
          setWerte(neu);
          setFehler(false);
          if (neu.materialtreue === vorher.materialtreue) return;
          void props.stand
            .setzen(neu.materialtreue, neu.fuerThema.materialtreue)
            .then((ok) => {
              if (!ok) {
                setWerte(vorher);
                setFehler(true);
              }
            });
        }}
      />
      {fehler && <p className="klein warnung">{t("fehler.allgemein")}</p>}
    </div>
  );
}
