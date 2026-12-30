; Texte des Helfers und des Deinstallierens (Ticket 617). Windows bestimmt die Sprache: Deutsch, sonst Englisch.
; Die letzten vier ersetzen Texte von electron-builder, darum ist die Warnung 6030 aus.
!macro turnedText NAME DEUTSCH ENGLISCH
  LangString ${NAME} ${LANG_GERMAN} "${DEUTSCH}"
  LangString ${NAME} ${LANG_ENGLISH} "${ENGLISCH}"
!macroend

!macro turnedTexte
  !insertmacro turnedText turnedFertig "&Fertig" "&Finish"

  !ifndef BUILD_UNINSTALLER
  !insertmacro turnedText turnedOrtTitel "Turned ${VERSION} installieren" "Install Turned ${VERSION}"
  !insertmacro turnedText turnedOrtNeu "Der vorgeschlagene Ordner passt fast immer." "The suggested folder is almost always right."
  !insertmacro turnedText turnedOrtAlt "Diese Version ersetzt die vorhandene. Deine Dokumente und dein Lernstand bleiben." "This version replaces the existing one. Your documents and learning progress stay."
  !insertmacro turnedText turnedOrdner "Ordner für das Programm" "Program folder"
  !insertmacro turnedText turnedDurchsuchen "&Durchsuchen ..." "&Browse ..."
  !insertmacro turnedText turnedDurchsuchenTitel "Wo soll Turned liegen?" "Where should Turned go?"
  !insertmacro turnedText turnedZiel "Turned bekommt darin einen eigenen Ordner:$\r$\n$ziel" "Turned gets its own folder in there:$\r$\n$ziel"
  !insertmacro turnedText turnedSymbol "&Symbol auf dem Desktop" "Desktop &icon"
  !insertmacro turnedText turnedDatenOrt "Deine Dokumente und dein Lernstand liegen immer in deinem Benutzerordner, egal welchen Ordner du hier wählst." "Your documents and learning progress are always in your user folder, whichever folder you choose here."
  !insertmacro turnedText turnedInstallieren "&Installieren" "&Install"

  !insertmacro turnedText turnedLaeuftTitel "Turned wird installiert" "Installing Turned"
  !insertmacro turnedText turnedLaeuftText "Das dauert ein bis zwei Minuten." "This takes a minute or two."
  !insertmacro turnedText turnedAktualisierenTitel "Turned wird aktualisiert" "Updating Turned"
  !insertmacro turnedText turnedAktualisierenText "Das dauert ein bis zwei Minuten. Turned öffnet sich danach von selbst." "This takes a minute or two. Turned opens by itself afterwards."

  !insertmacro turnedText turnedFehlerPfad "Gib einen ganzen Pfad an, zum Beispiel D:\Programme." "Enter a full path, for example D:\Programs."
  !insertmacro turnedText turnedFehlerLang "Dieser Pfad ist zu lang für Windows. Wähl einen Ordner mit kürzerem Pfad." "This path is too long for Windows. Choose a folder with a shorter path."
  !insertmacro turnedText turnedFehlerDaten "In diesem Ordner bewahrt Turned deine Dokumente und deinen Lernstand auf. Wähl für das Programm einen anderen Ordner." "Turned keeps your documents and learning progress in this folder. Choose a different folder for the program."
  !insertmacro turnedText turnedFehlerBelegt "In diesem Ordner liegen schon andere Dateien:$\r$\n$ziel$\r$\n$\r$\nWähl einen anderen Ordner." "This folder already contains other files:$\r$\n$ziel$\r$\n$\r$\nChoose a different folder."
  !insertmacro turnedText turnedFehlerSchreiben "Hier darf Turned nichts speichern:$\r$\n$ziel$\r$\n$\r$\nWähl einen Ordner, der dir gehört, zum Beispiel den vorgeschlagenen." "Turned is not allowed to save files here:$\r$\n$ziel$\r$\n$\r$\nChoose a folder that belongs to you, for example the suggested one."
  !insertmacro turnedText turnedFehlerPlatz "Es ist zu wenig Platz frei. Das Installieren braucht vorübergehend ${TURNED_PLATZ_MB} MB, im gewählten Ordner und auf dem Laufwerk von Windows." "There is not enough free space. Installing temporarily needs ${TURNED_PLATZ_MB} MB, in the chosen folder and on the Windows drive."

  !insertmacro turnedText turnedFertigTitel "Turned ist installiert" "Turned is installed"
  !insertmacro turnedText turnedFertigText "Du findest es im Startmenü." "You can find it in the Start menu."
  !insertmacro turnedText turnedOeffnen "Turned jetzt &öffnen" "&Open Turned now"
  !else
  !insertmacro turnedText turnedWegTitel "Turned deinstallieren" "Uninstall Turned"
  !insertmacro turnedText turnedWegText "Das Programm wird von diesem Computer entfernt." "This removes the program from this computer."
  !insertmacro turnedText turnedDatenFrage "Auch deine Lerndaten löschen?" "Delete your study data as well?"
  !insertmacro turnedText turnedDatenNein "&Nein, Lerndaten behalten" "&No, keep my study data"
  !insertmacro turnedText turnedDatenJa "&Ja, Lerndaten endgültig löschen" "&Yes, delete my study data permanently"
  !insertmacro turnedText turnedDatenWas "Lerndaten sind alle Konten, Dokumente, dein Lernstand und die Sicherungen von Turned auf diesem Computer:$\r$\n$datenOrdner" "Study data means all accounts, documents, your learning progress and Turned's backups on this computer:$\r$\n$datenOrdner"
  !insertmacro turnedText turnedDeinstallieren "&Deinstallieren" "&Uninstall"
  !insertmacro turnedText turnedLaeuftTitel "Turned wird deinstalliert" "Uninstalling Turned"
  !insertmacro turnedText turnedLaeuftText "Das dauert einen Moment." "This takes a moment."
  !insertmacro turnedText turnedWegFertig "Turned ist deinstalliert" "Turned is uninstalled"
  !insertmacro turnedText turnedDatenBleiben "Deine Lerndaten sind noch da. Installierst du Turned wieder, machst du dort weiter, wo du aufgehört hast.$\r$\n$datenOrdner" "Your study data is still there. If you install Turned again, you continue where you left off.$\r$\n$datenOrdner"
  !insertmacro turnedText turnedDatenWeg "Deine Lerndaten sind gelöscht." "Your study data has been deleted."
  !insertmacro turnedText turnedDatenRest "Ein Teil deiner Lerndaten liess sich nicht löschen. Lösch diesen Ordner selbst:$\r$\n$datenOrdner" "Some of your study data could not be deleted. Delete this folder yourself:$\r$\n$datenOrdner"
  !insertmacro turnedText turnedOrdnerRest "In diesem Ordner liegen noch Dateien. Turned hat sie nicht gelöscht:$\r$\n$INSTDIR" "There are still files in this folder. Turned did not delete them:$\r$\n$INSTDIR"
  !endif

  !pragma warning push
  !pragma warning disable 6030
  !insertmacro turnedText appRunning "Turned ist noch offen.$\r$\nKlick auf OK, um es zu schliessen." "Turned is still open.$\r$\nClick OK to close it."
  !insertmacro turnedText appCannotBeClosed "Turned lässt sich nicht schliessen.$\r$\nSchliess es selbst und klick dann auf Wiederholen." "Turned cannot be closed.$\r$\nClose it yourself, then click Retry."
  !insertmacro turnedText uninstallFailed "Die alte Version liess sich nicht entfernen. Schliess Turned und öffne diese Datei noch einmal" "The old version could not be removed. Close Turned and open this file again"
  !insertmacro turnedText decompressionFailed "Die Dateien liessen sich nicht auspacken. Lade die Installationsdatei neu herunter." "The files could not be unpacked. Download the installation file again."
  !pragma warning pop
!macroend
