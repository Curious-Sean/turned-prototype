import { useEffect, useState } from "react";
import type { MikrofonModell, MikrofonStand, MikrofonWeg } from "../shared/schemas";
import { mikrofonAendern, mikrofonLaden, mikrofonModellHolen, mikrofonModellLoeschen, mikrofonVorgangAbbrechen } from "./api";
import { useSprache, useT } from "./sprache";

/** Fragt nach dem Fortschritt, solange ein Modell lädt. */
const NACHFRAGEN_MS = 1000;

/**
 * Ticket 662: worüber das Mikrofon umschreibt, in der Tafel "Spracherkennung". Das angebundene Modell steht nur zur Wahl,
 * wenn es Ton versteht, dieser Computer nur, wenn Turned lokal läuft.
 */
export function Mikrofonweg(props: { stand: MikrofonStand; geaendert: (neu: MikrofonStand) => void }) {
  const t = useT();
  const { stand, geaendert } = props;
  const [meldung, setMeldung] = useState<string | null>(null);

  async function ausfuehren(aufruf: () => ReturnType<typeof mikrofonLaden>) {
    setMeldung(null);
    const ergebnis = await aufruf();
    if (ergebnis.ok) geaendert(ergebnis.wert);
    else setMeldung(ergebnis.meldung ?? t("fehler.allgemein"));
  }

  const vorgang = stand.rechner?.vorgang;
  const laedt = vorgang != null && vorgang.fehler === null;
  useEffect(() => {
    if (!laedt) return;
    const uhr = window.setTimeout(() => {
      void mikrofonLaden().then((ergebnis) => { if (ergebnis.ok) geaendert(ergebnis.wert); });
    }, NACHFRAGEN_MS);
    return () => { window.clearTimeout(uhr); };
  }, [laedt, stand, geaendert]);

  const wege: { weg: MikrofonWeg; name: string }[] = [
    { weg: "deepgram", name: "Deepgram" },
    ...(stand.modell !== null || stand.weg === "modell" ? [{ weg: "modell" as const, name: stand.modell === null ? t("mikrofonweg.modell") : t("mikrofonweg.modell_name", { modell: stand.modell }) }] : []),
    ...(stand.rechner || stand.weg === "rechner" ? [{ weg: "rechner" as const, name: t("mikrofonweg.rechner") }] : []),
  ];
  // Nur ein Weg: Es gibt nichts zu wählen.
  if (wege.length === 1) return null;
  return (
    <div className="mikrofonweg">
      <div className="modellzugang-modus" role="radiogroup" aria-label={t("mikrofonweg.titel")}>
        <span className="klein leise">{t("mikrofonweg.titel")}</span>
        {wege.map(({ weg, name }) => (
          <label key={weg}>
            <input type="radio" name="mikrofonweg" checked={stand.weg === weg} onChange={() => void ausfuehren(() => mikrofonAendern({ weg }))} />
            {name}
          </label>
        ))}
      </div>
      {stand.weg === "modell" && <span className="klein leise">{t(stand.modell === null ? "mikrofon.kein_audio" : "mikrofonweg.modell_hinweis")}</span>}
      {stand.weg === "rechner" && !stand.rechner && <span className="klein" role="alert">{t("mikrofonweg.nicht_lokal")}</span>}
      {stand.weg === "rechner" && stand.rechner && <DieserRechner rechner={stand.rechner} laedt={laedt} ausfuehren={ausfuehren} />}
      {meldung && <span className="klein" role="alert">{meldung}</span>}
    </div>
  );
}

function DieserRechner(props: { rechner: NonNullable<MikrofonStand["rechner"]>; laedt: boolean; ausfuehren: (aufruf: () => ReturnType<typeof mikrofonLaden>) => Promise<void> }) {
  const t = useT();
  const { sprache } = useSprache();
  const { rechner, laedt, ausfuehren } = props;
  const { vorgang } = rechner;
  const namen = new Intl.DisplayNames(sprache, { type: "language" });
  const sprachen = rechner.sprachen.map((s) => ({ s, name: namen.of(s) ?? s })).sort((a, b) => a.name.localeCompare(b.name, sprache));
  const groesse = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toLocaleString(sprache, { maximumFractionDigits: 1 })} GB` : `${String(Math.round(bytes / 1e6))} MB`);
  const rolle = (m: MikrofonModell) => (["best", "fast", "accurate"] as const).find((r) => m.rollen.includes(r));
  const eintrag = (m: MikrofonModell) => {
    const r = rolle(m);
    return (
      <option key={m.id} value={m.id}>
        {r ? `${t(`mikrofonweg.rolle.${r}`)}: ` : ""}
        {m.name}, {groesse(m.groesse)}
        {m.geladen ? `, ${t("mikrofonweg.geladen")}` : ""}
      </option>
    );
  };
  const empfohlen = (["best", "fast", "accurate"] as const).flatMap((r) => rechner.modelle.filter((m) => rolle(m) === r));
  const uebrige = rechner.modelle.filter((m) => !rolle(m));
  const gewaehlt = rechner.modelle.find((m) => m.id === rechner.modell);
  const inArbeit = laedt && vorgang ? rechner.modelle.find((m) => m.id === vorgang.modell)?.name : undefined;

  return (
    <div className="modellzugang-form">
      <label>
        {t("mikrofonweg.sprache")}
        <select value={rechner.sprache} onChange={(e) => void ausfuehren(() => mikrofonAendern({ sprache: e.target.value }))}>
          {sprachen.map(({ s, name }) => (
            <option key={s} value={s}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        {t("mikrofonweg.wahl")}
        <select value={rechner.modell ?? ""} onChange={(e) => void ausfuehren(() => mikrofonAendern({ modell: e.target.value }))}>
          {empfohlen.map(eintrag)}
          {uebrige.length > 0 && <optgroup label={t("mikrofonweg.alle")}>{uebrige.map(eintrag)}</optgroup>}
        </select>
      </label>
      {gewaehlt && (
        <span className="klein leise">
          {[
            ...(gewaehlt.note === null ? [] : [t("mikrofonweg.note", { note: gewaehlt.note })]),
            ...(gewaehlt.sekunden === null ? [] : [t("mikrofonweg.tempo", { sekunden: String(Math.max(1, Math.round(gewaehlt.sekunden))) })]),
            t("mikrofonweg.lizenz", { lizenz: gewaehlt.lizenz }),
          ].join(" ")}
        </span>
      )}
      {laedt && vorgang && (
        <>
          <progress className="claudecode-fortschritt" aria-label={t("mikrofonweg.laedt", { modell: inArbeit ?? vorgang.modell })} value={vorgang.geladen} max={vorgang.groesse} />
          <div className="einstellungen-zeile">
            <span className="wachsen klein">{t("mikrofonweg.laedt_mb", { modell: inArbeit ?? vorgang.modell, geladen: groesse(vorgang.geladen), groesse: groesse(vorgang.groesse) })}</span>
            <button type="button" className="einstellungen-abbrechen" onClick={() => void ausfuehren(mikrofonVorgangAbbrechen)}>
              {t("einstellungen.abbrechen")}
            </button>
          </div>
        </>
      )}
      {vorgang?.fehler && <span className="klein" role="alert">{vorgang.fehler}</span>}
      {gewaehlt && !gewaehlt.geladen && !laedt && (
        <>
          <span className="klein leise">{t("mikrofonweg.herkunft")}</span>
          <button type="button" className="haupt" onClick={() => void ausfuehren(() => mikrofonModellHolen(gewaehlt.id))}>
            {t("mikrofonweg.holen", { groesse: groesse(gewaehlt.groesse) })}
          </button>
        </>
      )}
      {gewaehlt?.geladen && (
        <div className="einstellungen-zeile">
          <span className="wachsen klein" role="status">{t("mikrofonweg.bereit")}</span>
          <button type="button" className="einstellungen-loeschen" onClick={() => void ausfuehren(() => mikrofonModellLoeschen(gewaehlt.id))}>
            {t("mikrofonweg.loeschen")}
          </button>
        </div>
      )}
    </div>
  );
}
