// Ticket 585: Startfenster der Windows-App. Zeigt den Start, legt das erste Konto an und setzt ein Passwort zurück.
// `turned` kommt aus preload.cjs.
/* global turned */
/** So lange steht nach dem Kopieren "Kopiert" auf dem Knopf, in Millisekunden. */
const KOPIERT_MS = 2000;
const element = (id) => document.getElementById(id);

turned.beiStand((stand) => {
  element("stand").textContent = stand;
});

turned.beiFormular(({ art, texte }) => {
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
  element("warten").hidden = true;
  element("logo").hidden = false;
  element("formular").hidden = false;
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
    element("formular").hidden = true;
    element("ergebnis").hidden = false;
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
