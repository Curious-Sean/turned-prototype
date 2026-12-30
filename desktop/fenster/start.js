// Ticket 585: Startfenster der Windows-App. Zeigt den Start und stellt eine Sicherung wieder her.
// `turned` kommt aus preload.cjs.
/* global turned */
const element = (id) => document.getElementById(id);

/** Zeigt genau einen Teil des Fensters. Turny tanzt nur beim Warten. */
function zeigen(teil) {
  for (const id of ["warten", "wiederherstellung"]) element(id).hidden = id !== teil;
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

function wiederherstellungZeigen(texte) {
  document.title = element("w-titel").textContent = texte.wiederherstellen;
  element("w-text").textContent = texte.wiederherstellenText;
  element("w-waehlen").textContent = texte.sicherungWaehlen;
  element("w-passwort-text").textContent = texte.sicherungPasswort;
  element("w-los").textContent = texte.wiederherstellen;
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

turned.beiWiederherstellung(wiederherstellungZeigen);
