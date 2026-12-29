// Ticket 585: Startfenster der Windows-App. Zeigt den Start, legt das erste Konto an und setzt ein Passwort zurück.
// `turned` kommt aus preload.cjs.
/* global turned */
/** So lange steht nach dem Kopieren "Kopiert" auf dem Knopf, in Millisekunden. */
const KOPIERT_MS = 2000;
const element = (id) => document.getElementById(id);

/** Zeigt genau einen Teil des Fensters. Turny tanzt nur beim Warten. */
function zeigen(teil) {
  for (const id of ["warten", "formular", "ergebnis", "wiederherstellung"]) element(id).hidden = id !== teil;
  element("logo").hidden = teil === "warten" || teil === "wiederherstellung";
  element("abbrechen").hidden = true;
}

turned.beiStand((stand) => {
  element("stand").textContent = stand;
});

// Ticket 660: Turned sichert oder stellt wieder her. Ohne `abbrechen` lässt sich der Schritt nicht mehr abbrechen.
turned.beiVorgang(({ text, abbrechen }) => {
  zeigen("warten");
  element("stand").textContent = text;
  element("abbrechen").hidden = abbrechen === undefined;
  element("abbrechen").textContent = abbrechen ?? "";
  element("abbrechen").disabled = false;
});
element("abbrechen").onclick = () => {
  element("abbrechen").disabled = true;
  void turned.abbrechen();
};

function wiederherstellungZeigen(texte, zurueck) {
  document.title = element("w-titel").textContent = texte.wiederherstellen;
  element("w-text").textContent = texte.wiederherstellenText;
  element("w-waehlen").textContent = texte.sicherungWaehlen;
  element("w-passwort-text").textContent = texte.sicherungPasswort;
  element("w-los").textContent = texte.wiederherstellen;
  element("w-zurueck").textContent = texte.zurueck;
  element("w-zurueck").hidden = zurueck === null;
  element("w-zurueck").onclick = zurueck;
  element("stand").textContent = "";
  zeigen("wiederherstellung");
  element("w-waehlen").focus();

  const gewaehlt = (ja) => {
    element("w-feld").hidden = element("w-los").hidden = !ja;
    element("w-passwort").value = "";
  };
  element("w-waehlen").onclick = async () => {
    const antwort = await turned.sicherungWaehlen();
    if (!antwort) return;
    element("w-angaben").textContent = antwort.angaben ?? "";
    element("w-ablehnung").textContent = antwort.ablehnung ?? "";
    gewaehlt(antwort.ablehnung === undefined);
    if (antwort.ablehnung === undefined) element("w-passwort").focus();
  };
  element("wiederherstellung").onsubmit = async (ereignis) => {
    ereignis.preventDefault();
    if (element("w-passwort").value === "") return;
    element("w-ablehnung").textContent = "";
    const antwort = await turned.wiederherstellen(element("w-passwort").value);
    // Ohne Ablehnung geht es mit den Daten aus der Sicherung weiter, das Fenster zeigt den Start.
    if (!antwort?.ablehnung) return;
    element("stand").textContent = "";
    element("w-ablehnung").textContent = antwort.ablehnung;
    zeigen("wiederherstellung");
    element("w-passwort").select();
  };
}

turned.beiFormular(({ art, texte }) => {
  if (art === "wiederherstellung") {
    wiederherstellungZeigen(texte, null);
    return;
  }
  const konto = art === "konto";
  document.title = konto ? texte.titelKonto : texte.titelPasswort;
  element("titel").textContent = konto ? texte.titelKonto : texte.titelPasswort;
  element("text").textContent = konto ? texte.textKonto : texte.textPasswort;
  element("name-text").textContent = element("name-titel").textContent = texte.name;
  element("regel").textContent = texte.namensregel;
  element("regel").hidden = !konto;
  element("absenden").textContent = konto ? texte.anlegen : texte.zuruecksetzen;
  element("passwort-titel").textContent = texte.startpasswort;
  element("hinweis").textContent = texte.textStartpasswort;
  element("kopieren").textContent = texte.kopieren;
  element("weiter").textContent = texte.weiter;
  element("stand").textContent = "";
  element("aus-sicherung").textContent = texte.wiederherstellen;
  element("aus-sicherung").hidden = !konto;
  element("aus-sicherung").onclick = () => {
    wiederherstellungZeigen(texte, () => {
      document.title = texte.titelKonto;
      zeigen("formular");
    });
  };
  zeigen("formular");
  element("name").focus();

  element("formular").onsubmit = async (ereignis) => {
    ereignis.preventDefault();
    element("absenden").disabled = true;
    element("ablehnung").textContent = "";
    const antwort = await turned.absenden(element("name").value);
    element("absenden").disabled = false;
    if (antwort.ablehnung) {
      element("ablehnung").textContent = antwort.ablehnung;
      return;
    }
    element("benutzername").textContent = antwort.benutzername;
    element("startpasswort").textContent = antwort.startpasswort;
    zeigen("ergebnis");
    element("kopieren").focus();
  };
  let uhr;
  element("kopieren").onclick = async () => {
    const geklappt = await turned.kopieren(element("startpasswort").textContent);
    element("kopierfehler").textContent = geklappt ? "" : texte.kopierenMisslungen;
    element("kopieren").textContent = geklappt ? texte.kopiert : texte.kopieren;
    clearTimeout(uhr);
    uhr = setTimeout(() => { element("kopieren").textContent = texte.kopieren; }, KOPIERT_MS);
  };
  element("weiter").onclick = () => turned.weiter();
});
