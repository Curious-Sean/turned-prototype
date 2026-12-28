import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEscape } from "./escape";
import { useSprache, useT } from "./sprache";
import { Icon } from "./Icon";
import buehnenstil from "./film-buehne.css?inline";
import type { Sprache } from "../shared/schemas";
import { buehnenmasse, type Film } from "./filmwerkzeug";

/** Bis zu dieser Breite des Films, in CSS-Pixeln, gilt die schmale Bühne. Dieselbe Grenze steht in stil.css. */
const SCHMAL = 480;

/** Was genau an einer Stelle des Bildes liegt, steigt beim Einblenden nicht auf. */
const FEST = new Set(["aufnahme", "rahmen", "zeiger", "klick"]);

/** Baut alle Teile der Bühne einmal auf. Die Rückgabe stellt sie auf einen Zeitpunkt. */
function buehneBauen(wirt: HTMLElement, film: Film, schmal: boolean): { groesse: (massstab: number) => void; zeichnen: (zeit: number) => void } {
  const ruhig = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wurzel = wirt.shadowRoot ?? wirt.attachShadow({ mode: "open" });
  const stil = document.createElement("style");
  stil.textContent = buehnenstil;
  const buehne = document.createElement("div");
  buehne.id = "buehne";
  const masse = buehnenmasse(schmal);
  buehne.style.width = `${masse.breite}px`;
  buehne.style.height = `${masse.hoehe}px`;
  wurzel.replaceChildren(stil, buehne);
  const teile = film.teile.map((teil) => {
    const element = document.createElement("div");
    element.style.width = `${teil.breite}px`;
    element.style.height = `${teil.hoehe}px`;
    element.innerHTML = teil.inhalt;
    buehne.append(element);
    return { teil, element };
  });
  return {
    groesse(massstab) {
      buehne.style.transform = `scale(${massstab})`;
    },
    zeichnen(zeit) {
      for (const { teil, element } of teile) {
        let lage: { x: number; y: number; k?: string; m?: number } = teil;
        for (const [ab, schritt] of teil.schritte) {
          // Ohne Flugbewegung steht ein fliegendes Teil von Anfang an am Ziel.
          if (zeit >= ab || (ruhig && teil.klasse.includes("flug"))) lage = schritt;
        }
        const da = zeit >= teil.von && zeit < teil.bis;
        const klasse = `e ${teil.klasse}${lage.k ? ` ${lage.k}` : ""}${da ? " da" : ""}`;
        if (element.className !== klasse) element.className = klasse;
        const fest = da || ruhig || FEST.has(teil.klasse);
        const ort = `translate(${lage.x}px, ${lage.y + (fest ? 0 : 14)}px) scale(${lage.m ?? 1})`;
        if (element.style.transform !== ort) element.style.transform = ort;
      }
    },
  };
}

function uhrzeit(zeit: number): string {
  const sekunden = Math.floor(zeit);
  return `${Math.floor(sekunden / 60)}:${String(sekunden % 60).padStart(2, "0")}`;
}

/**
 * Tickets 563, 579 und 580: spielt den Erklärfilm oder einen Ablauf ab, in der Sprache der Oberfläche. Der Film ist eine Bühne aus Bildern der App
 * und Zeichnungen, keine Videodatei, und ruft keine fremde Adresse auf.
 * Für Bildschirmleser zählen die Untertitel, die Bühne ist ihnen verborgen.
 */
export function Filmspieler(props: { titel: string; bauen: (sprache: Sprache, schmal: boolean) => Film; ende: () => void }) {
  const t = useT();
  const { sprache } = useSprache();
  const [schmal, setSchmal] = useState(false);
  const { bauen } = props;
  const inhalt = useMemo(() => bauen(sprache, schmal), [bauen, sprache, schmal]);
  const [zeit, setZeit] = useState(0);
  const [laeuft, setLaeuft] = useState(true);
  /** "fenster": Der Browser kennt kein Vollbild für Seitenteile, der Film füllt darum das Browserfenster. */
  const [gross, setGross] = useState<"aus" | "vollbild" | "fenster">("aus");
  const film = useRef<HTMLElement>(null);
  const stand = useRef(0);
  stand.current = zeit;
  const bild = useRef<HTMLDivElement>(null);
  const wirt = useRef<HTMLDivElement>(null);
  const buehne = useRef<ReturnType<typeof buehneBauen>>(null);
  const ende = useRef(props.ende);
  ende.current = props.ende;

  useEffect(() => {
    const flaeche = bild.current;
    const halter = wirt.current;
    if (!flaeche || !halter) return;
    const gebaut = buehneBauen(halter, inhalt, schmal);
    gebaut.zeichnen(stand.current);
    buehne.current = gebaut;
    const beobachter = new ResizeObserver(() => {
      setSchmal(flaeche.clientWidth <= SCHMAL && flaeche.clientHeight >= flaeche.clientWidth * 0.8);
      const masse = buehnenmasse(schmal);
      const massstab = Math.min(flaeche.clientWidth / masse.breite, flaeche.clientHeight / masse.hoehe);
      gebaut.groesse(massstab);
      halter.style.width = `${masse.breite * massstab}px`;
      halter.style.height = `${masse.hoehe * massstab}px`;
    });
    beobachter.observe(flaeche);
    return () => {
      beobachter.disconnect();
    };
  }, [inhalt, schmal]);

  useEffect(() => {
    buehne.current?.zeichnen(zeit);
  }, [zeit]);

  const verlassen = useCallback(async () => {
    setGross("aus");
    if (film.current !== null && document.fullscreenElement === film.current) await document.exitFullscreen();
  }, []);
  useEscape(gross !== "aus", () => void verlassen());

  useEffect(() => {
    const gewechselt = () => {
      if (document.fullscreenElement !== film.current) setGross((g) => (g === "vollbild" ? "aus" : g));
    };
    document.addEventListener("fullscreenchange", gewechselt);
    return () => {
      document.removeEventListener("fullscreenchange", gewechselt);
    };
  }, []);

  const vergroessern = () => {
    const element = film.current;
    if (!element) return;
    // iPhones kennen `requestFullscreen` nicht, die Typen von TypeScript nehmen es überall an.
    if (typeof (element as Partial<HTMLElement>).requestFullscreen !== "function") {
      setGross("fenster");
      return;
    }
    element.requestFullscreen().then(
      () => {
        setGross("vollbild");
      },
      () => {
        setGross("fenster");
      },
    );
  };

  useEffect(() => {
    if (!laeuft) return;
    let vorher: number | null = null;
    let bildNr = requestAnimationFrame(function takt(jetzt) {
      // Ein verborgener Reiter zeichnet nicht. Danach geht es dort weiter, wo der Film stand.
      const vergangen = vorher === null ? 0 : Math.min(jetzt - vorher, 250) / 1000;
      vorher = jetzt;
      setZeit((z) => Math.min(inhalt.ende, z + vergangen));
      bildNr = requestAnimationFrame(takt);
    });
    return () => {
      cancelAnimationFrame(bildNr);
    };
  }, [laeuft, inhalt.ende]);

  const amEnde = zeit >= inhalt.ende;
  useEffect(() => {
    if (!amEnde) return;
    setLaeuft(false);
    // Erst nach dem Vollbild: Solange es offen ist, nimmt der Browser den Fokus für einen Knopf daneben nicht an.
    void verlassen().finally(() => {
      ende.current();
    });
  }, [amEnde, verlassen]);

  const satz = inhalt.saetze.findLast(([ab]) => zeit >= ab)?.[1] ?? "";
  const kapitel = inhalt.kapitel.findLastIndex(([ab]) => zeit >= ab);
  return (
    <section ref={film} className={gross === "aus" ? "film" : "film gross"} aria-label={props.titel}>
      {inhalt.kapitel.length > 0 && (
        <ol className="film-kapitel" aria-hidden="true">
          {inhalt.kapitel.map(([ab, name], i) => (
            <li key={ab} className={i === kapitel ? "jetzt" : i < kapitel ? "vorbei" : ""}>
              {`${i + 1}. ${name}`}
            </li>
          ))}
        </ol>
      )}
      <div ref={bild} className="film-bild" aria-hidden="true">
        <div ref={wirt} className="film-wirt" />
      </div>
      <p className="film-untertitel" lang={sprache} aria-live="polite">
        <span>{satz}</span>
      </p>
      <div className="film-steuer">
        <button
          type="button"
          autoFocus
          title={t(laeuft ? "film.pause" : "film.abspielen")}
          aria-label={t(laeuft ? "film.pause" : "film.abspielen")}
          onClick={() => {
            if (amEnde) setZeit(0);
            setLaeuft(!laeuft);
          }}
        >
          <Icon name={laeuft ? "pause" : "play_arrow"} groesse={24} />
        </button>
        <input
          type="range"
          min={0}
          max={inhalt.ende}
          step={0.1}
          value={zeit}
          aria-label={t("film.zeit")}
          aria-valuetext={uhrzeit(zeit)}
          onChange={(e) => {
            setZeit(Number(e.target.value));
          }}
        />
        <span className="film-uhr">
          {uhrzeit(zeit)} / {uhrzeit(inhalt.ende)}
        </span>
        <button
          type="button"
          title={t(gross === "aus" ? "film.vollbild" : "film.vollbild_aus")}
          aria-label={t(gross === "aus" ? "film.vollbild" : "film.vollbild_aus")}
          onClick={() => {
            if (gross === "aus") vergroessern();
            else void verlassen();
          }}
        >
          <Icon name={gross === "aus" ? "open_in_full" : "close_fullscreen"} groesse={20} />
        </button>
      </div>
    </section>
  );
}
