import { useEffect, useState } from "react";
import type { ExterneKalender, ExternerTermin, Fehler } from "../shared/schemas";
import type { Schluessel } from "../shared/woerterbuch/de";
import { externeKalenderAktualisieren, externeKalenderLaden, kalenderTrennen, kalenderVerbinden } from "./api";
import { Icon } from "./Icon";
import { useSprache, useT } from "./sprache";
import { zeitText } from "./Termine";

/** Meldung je Fehlercode beim Verbinden. Andere Codes zeigen die allgemeine Fehlermeldung. */
const FEHLERTEXT: Partial<Record<Fehler["code"], Schluessel>> = {
  kalender_link_ungueltig: "kalender.fehler_kalender_link_ungueltig",
  kalender_link_intern: "kalender.fehler_kalender_link_intern",
  kalender_nicht_erreichbar: "kalender.fehler_kalender_nicht_erreichbar",
  kalender_zu_gross: "kalender.fehler_kalender_zu_gross",
  kein_kalender: "kalender.fehler_kein_kalender",
  zu_viele_kalender: "kalender.fehler_zu_viele_kalender",
};

/**
 * Ticket 393: die externen Kalender der Person und ihre Termine. Zeigt sofort den gespeicherten Stand und liest danach
 * Kalender neu, deren letzter Abruf über eine Stunde zurückliegt (Vorschlag von Fable).
 */
export function useExterneKalender(melden: (text: string, stoerung?: boolean) => void) {
  const t = useT();
  const [stand, setStand] = useState<ExterneKalender>({ kalender: [], termine: [] });
  /** Ticket 594: ob der gespeicherte Stand da ist. Die Planung wartet darauf und sagt, wenn er fehlt. */
  const [geladen, setGeladen] = useState<"laedt" | "ja" | "fehler">("laedt");
  useEffect(() => {
    // Eine Abfrage statt einer Variablen: Das Aufräumen kann den Wert nach jedem `await` geändert haben.
    const lauf = { aktiv: true };
    const aktiv = () => lauf.aktiv;
    void (async () => {
      const gelesen = await externeKalenderLaden();
      if (!aktiv()) return;
      setGeladen(gelesen.ok ? "ja" : "fehler");
      if (!gelesen.ok) return;
      setStand(gelesen.wert);
      if (gelesen.wert.kalender.length === 0) return;
      const neu = await externeKalenderAktualisieren();
      if (!aktiv()) return;
      if (neu.ok) setStand(neu.wert);
      else setStand((s) => ({ ...s, kalender: s.kalender.map((k) => ({ ...k, veraltet: true })) }));
    })();
    return () => {
      lauf.aktiv = false;
    };
  }, []);

  return {
    ...stand,
    geladen,
    /** Verbindet den Link. Gibt zurück, ob es klappte; sonst steht die Meldung schon da. */
    verbinden: async (link: string): Promise<boolean> => {
      if (link.trim() === "") {
        melden(t("kalender.link_fehlt"), true);
        return false;
      }
      const ergebnis = await kalenderVerbinden(link.trim());
      if (!ergebnis.ok) {
        const text = ergebnis.code ? FEHLERTEXT[ergebnis.code] : undefined;
        melden(t(text ?? "fehler.allgemein"), true);
        return false;
      }
      setStand(ergebnis.wert);
      melden(t("kalender.verbunden"));
      return true;
    },
    trennen: async (id: string, name: string) => {
      const ergebnis = await kalenderTrennen(id);
      if (!ergebnis.ok) {
        melden(t("fehler.allgemein"), true);
        return;
      }
      setStand((s) => ({ kalender: s.kalender.filter((k) => k.id !== id), termine: s.termine.filter((x) => x.kalenderId !== id) }));
      melden(t("kalender.getrennt", { name }));
    },
  };
}

/** Feld für den iCal-Link mit "Verbinden" und kurzer Anleitung, wie im Mockup ohne die Knöpfe der Anbieter (Stufe 2). */
export function ExternVerbinden(props: { verbinden: (link: string) => Promise<boolean> }) {
  const t = useT();
  const [link, setLink] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  return (
    <form
      className="kalender-extern"
      onSubmit={(e) => {
        e.preventDefault();
        if (laeuft) return;
        setLaeuft(true);
        void props.verbinden(link).then((ok) => {
          setLaeuft(false);
          if (ok) setLink("");
        });
      }}
    >
      <div className="kalender-extern-zeile">
        <input
          type="text"
          inputMode="url"
          value={link}
          placeholder={t("kalender.ical_link")}
          aria-label={t("kalender.ical_link")}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setLink(e.target.value);
          }}
        />
        <button type="submit" className="haupt" title={t("kalender.verbinden")} aria-label={t("kalender.verbinden")} disabled={laeuft}>
          <Icon name="check" groesse={18} />
        </button>
      </div>
      <div className="kalender-extern-anleitung">
        <span>{t("kalender.anleitung")}</span>
        <ul>
          <li>{t("kalender.anleitung_google")}</li>
          <li>{t("kalender.anleitung_outlook")}</li>
          <li>{t("kalender.anleitung_apple")}</li>
        </ul>
        <span>{t("kalender.anleitung_geheim")}</span>
      </div>
    </form>
  );
}

/** Ein externer Termin in der Liste eines Tages: grau, mit Quelle, ohne Knöpfe. */
export function ExternerEintrag(props: { termin: ExternerTermin }) {
  const { sprache } = useSprache();
  const { termin } = props;
  const zeit = zeitText(termin, sprache);
  return (
    <div className="kalender-extern-termin">
      <Icon name="event" groesse={18} />
      <span className="termin-text">
        <span className="termin-name">{termin.name}</span>
        <span className="termin-unter">{[zeit, termin.quelle].filter(Boolean).join(" · ")}</span>
      </span>
    </div>
  );
}

/** Die verbundenen Kalender als Marken mit "Trennen", wie im Mockup unter dem Raster. */
export function ExterneQuellen(props: { kalender: ExterneKalender["kalender"]; trennen: (id: string, name: string) => void }) {
  const t = useT();
  if (props.kalender.length === 0) return null;
  return (
    <div className="kalender-quellen" aria-label={t("kalender.extern")}>
      <Icon name="link" groesse={16} />
      {props.kalender.map((k) => (
        <span key={k.id} className="kalender-quelle">
          {k.name}
          <button
            type="button"
            title={t("kalender.trennen")}
            aria-label={t("kalender.trennen_name", { name: k.name })}
            onClick={() => {
              props.trennen(k.id, k.name);
            }}
          >
            <Icon name="close" groesse={14} />
          </button>
        </span>
      ))}
    </div>
  );
}
