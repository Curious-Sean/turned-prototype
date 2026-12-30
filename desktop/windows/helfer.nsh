; Ticket 617: Der Helfer der Windows-Installation. Drei Seiten: Ort, Installieren, Fertig. Installiert wird immer für das
; eigene Windows-Konto, ohne Administratorrechte. Die Seiten zum Deinstallieren stehen in deinstallieren.nsh, die Texte in
; texte.nsh. `bauen.ts` lädt alle drei und gibt dazu:
;   TURNED_PLATZ_MB   so viel freien Platz braucht das Installieren vorübergehend
;   TURNED_PFAD_MAX   so lang darf der Pfad des Programmordners sein
;   turnedEintraege   ein Makro für jeden Eintrag, den Turned in den Programmordner legt
; electron-builder ruft die Makros mit den Namen `custom...` auf, siehe app-builder-lib/templates/nsis.
!macro customHeader
  AutoCloseWindow true
  !insertmacro turnedTexte
!macroend

; Die Seite "für wen" entfällt. electron-builder fragte sonst nach Administratorrechten.
!macro customInstallMode
  Abort
!macroend

!ifndef BUILD_UNINSTALLER
Var bisher       ; Programmordner der vorhandenen Installation, sonst leer
Var standard     ; Programmordner, den Turned ohne Wahl nimmt
Var eingabe      ; was im Feld steht
Var ziel         ; wohin Turned damit kommt
Var fehler       ; warum das nicht geht, sonst leer
Var symbol       ; 1: Symbol auf dem Desktop
Var ordnerFeld
Var zielFeld
Var symbolFeld
Var oeffnenFeld
Var aktualisieren ; 1: Turned aktualisiert sich selbst, sonst installiert die Person

!macro customInit
  StrCpy $hasPerMachineInstallation "0"
  !insertmacro setInstallModePerUser
  StrCpy $standard "$LOCALAPPDATA\Programs\${APP_FILENAME}"
  StrCpy $bisher ""
  StrCpy $symbol 1
  ${if} $perUserInstallationFolder != ""
  ${andIf} ${FileExists} "$perUserInstallationFolder\${APP_EXECUTABLE_FILENAME}"
    StrCpy $bisher $perUserInstallationFolder
    ; Wer das Symbol gelöscht hat, bekommt es mit einer neuen Version nicht ungefragt wieder.
    ${ifNot} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
      StrCpy $symbol 0
    ${endIf}
  ${endIf}
  ; Ohne Fenster (/S) gibt es keine Seite, die einen falschen Ordner aufhält.
  ${if} ${Silent}
    StrCpy $eingabe $INSTDIR
    Call zielPruefen
    ${if} $fehler != ""
      ; Ticket 633: Turned hat sich zum Aktualisieren beendet. Es geht mit der alten Version wieder auf.
      ${if} ${isForceRun}
      ${andIf} $bisher != ""
        Exec '"$bisher\${APP_EXECUTABLE_FILENAME}"'
      ${endIf}
      SetErrorLevel 3
      Quit
    ${endIf}
    StrCpy $INSTDIR $ziel
    ; Ticket 701: Turned ruft den Helfer seit 0.5.0 mit /S auf. Er zeigt trotzdem sein Fenster: Die Person sieht den
    ; Fortschritt, und die Vorlage fragt bei einem Hindernis nach, statt still aufzuhören.
    ${if} ${isUpdated}
    ${andIf} ${isForceRun}
      StrCpy $aktualisieren 1
      SetSilent normal
    ${endIf}
  ${endIf}
!macroend

!macro customPageAfterChangeDir
  Page custom ortSeite ortVerlassen
  ; Gilt für die Seite danach, das Installieren.
  !define MUI_PAGE_HEADER_TEXT "$(turnedLaeuftTitel)"
  !define MUI_PAGE_HEADER_SUBTEXT "$(turnedLaeuftText)"
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW laeuftSeite

  Function laeuftSeite
    ${if} $aktualisieren = 1
      !insertmacro MUI_HEADER_TEXT "$(turnedAktualisierenTitel)" "$(turnedAktualisierenText)"
    ${endIf}
  FunctionEnd

  ; $0: Pfad. $1 danach 1, wenn dieser Ordner Turned gehört. Turned.exe allein genügt nicht: Neben einer kopierten Datei
  ; könnten eigene Ordner namens "resources" oder "locales" liegen, die das Deinstallieren dann löschte.
  Function gehoertTurned
    StrCpy $1 0
    ${if} $0 == $standard
    ${orIf} $0 == $perUserInstallationFolder
      StrCpy $1 1
    ${elseIf} ${FileExists} "$0\${APP_EXECUTABLE_FILENAME}"
    ${andIf} ${FileExists} "$0\resources\turned\*.*"
      StrCpy $1 1
    ${endIf}
  FunctionEnd

  ; $0: Pfad. $1 danach 1, wenn es ihn gibt und etwas darin liegt.
  Function belegt
    StrCpy $1 0
    ${Attribute} "$0" $2
    ${if} $2 = -1
      Return
    ${endIf}
    StrCpy $1 1
    ${DirState} "$0" $2
    ${if} $2 = 0
      StrCpy $1 0
    ${endIf}
  FunctionEnd

  ; Macht aus $eingabe das $ziel. Turned bekommt immer einen eigenen Ordner: Wer "D:\Uni" wählt, bekommt "D:\Uni\Turned".
  Function zielFinden
    StrCpy $fehler ""
    StrCpy $ziel ""
    StrCpy $0 $eingabe 2
    StrCpy $1 $eingabe 1 1
    StrCpy $2 $eingabe 1 2
    ${if} $0 != "\\"
      ${if} "$1$2" != ":\"
      ${andIf} "$1$2" != ":"
        StrCpy $fehler "$(turnedFehlerPfad)"
        Return
      ${endIf}
      ${if} $2 == ""
        StrCpy $eingabe "$eingabe\"
      ${endIf}
    ${endIf}
    ; Löst ".." auf, damit die Vergleiche unten den wirklichen Ort sehen.
    System::Call 'kernel32::GetFullPathNameW(w "$eingabe", i ${NSIS_MAX_STRLEN}, w .r0, p 0)i.r1'
    ${if} $1 = 0
      StrCpy $fehler "$(turnedFehlerPfad)"
      Return
    ${endIf}
    ${do}
      StrCpy $1 $0 1 -1
      ${if} $1 != "\"
        ${break}
      ${endIf}
      StrCpy $0 $0 -1
    ${loop}
    Call gehoertTurned
    ${if} $1 = 0
      Call belegt
      ${GetFileName} $0 $2
      ${if} $2 != "Turned"
      ${orIf} $1 = 1
        StrCpy $0 "$0\Turned"
      ${endIf}
    ${endIf}
    StrCpy $ziel $0
  FunctionEnd

  ; Prüft $eingabe ganz. Danach steht der Grund in $fehler, oder $ziel ist brauchbar. Lässt auf der Platte nichts zurück.
  Function zielPruefen
    Call zielFinden
    ${if} $fehler != ""
      Return
    ${endIf}
    StrLen $0 $ziel
    ${if} $0 > ${TURNED_PFAD_MAX}
      StrCpy $fehler "$(turnedFehlerLang)"
      Return
    ${endIf}

    ; Nie in den Datenordner: Dort gelten eigene Regeln beim Löschen. turned.env liegt nur dort.
    StrCpy $0 $ziel
    ${do}
      ; Namen wie "ANNAMU~1" ausschreiben. Gibt es den Ordner nicht, bleibt der Pfad, wie er ist.
      System::Call 'kernel32::GetLongPathNameW(w "$0", w .r1, i ${NSIS_MAX_STRLEN})i.r2'
      ${if} $2 = 0
        StrCpy $1 $0
      ${endIf}
      ${if} $1 == "$LOCALAPPDATA\Turned"
      ${orIf} $0 == "$LOCALAPPDATA\Turned"
      ${orIf} ${FileExists} "$0\turned.env"
        StrCpy $fehler "$(turnedFehlerDaten)"
        Return
      ${endIf}
      ${GetParent} "$0" $1
      ${if} $1 == ""
      ${orIf} $1 == $0
        ${break}
      ${endIf}
      StrCpy $0 $1
    ${loop}

    StrCpy $0 $ziel
    Call gehoertTurned
    ${if} $1 = 0
      Call belegt
      ${if} $1 = 1
        StrCpy $fehler "$(turnedFehlerBelegt)"
        Return
      ${endIf}
    ${endIf}

    ; Schreibprobe. $3 ist der nächste Ordner, den es schon gibt, alles darunter legt die Probe an und nimmt es wieder weg.
    StrCpy $3 $ziel
    ${do}
      ${Attribute} "$3\" $1
      ${if} $1 != -1
        ${break}
      ${endIf}
      ${GetParent} "$3" $2
      ${if} $2 == ""
      ${orIf} $2 == $3
        ${break}
      ${endIf}
      StrCpy $3 $2
    ${loop}
    ClearErrors
    CreateDirectory $ziel
    ${if} ${Errors}
      StrCpy $fehler "$(turnedFehlerSchreiben)"
    ${else}
      ; Legt eine Datei mit einem freien Namen an, überschreibt also nichts.
      GetTempFileName $1 $ziel
      ${if} ${Errors}
      ${orIf} $1 == ""
        StrCpy $fehler "$(turnedFehlerSchreiben)"
      ${else}
        Delete $1
        ; Beide Orte: Das Installieren packt zuerst im Ordner für temporäre Dateien aus und entfernt vorher die alte Version.
        StrCpy $0 $ziel
        Call freieMegabytes
        ${if} $1 < ${TURNED_PLATZ_MB}
          StrCpy $fehler "$(turnedFehlerPlatz)"
        ${endIf}
        StrCpy $0 $TEMP
        Call freieMegabytes
        ${if} $1 < ${TURNED_PLATZ_MB}
          StrCpy $fehler "$(turnedFehlerPlatz)"
        ${endIf}
      ${endIf}
    ${endIf}
    StrCpy $0 $ziel
    ${doUntil} $0 == $3
      RMDir $0
      ${GetParent} "$0" $1
      ${if} $1 == ""
      ${orIf} $1 == $0
        ${break}
      ${endIf}
      StrCpy $0 $1
    ${loop}
    ClearErrors
  FunctionEnd

  ; $0: Ordner. $1 danach freie Megabytes, bei unbekanntem Platz sehr viele, dann entscheidet Windows.
  Function freieMegabytes
    System::Call 'kernel32::GetDiskFreeSpaceExW(w "$0", *l .r1, p 0, p 0)i.r2'
    ${if} $2 = 0
      StrCpy $1 2000000000
    ${else}
      System::Int64Op $1 / 1048576
      Pop $1
    ${endIf}
  FunctionEnd

  Function ortSeite
    ${if} $aktualisieren = 1
      Abort
    ${endIf}
    ${if} $bisher == ""
      !insertmacro MUI_HEADER_TEXT "$(turnedOrtTitel)" "$(turnedOrtNeu)"
    ${else}
      !insertmacro MUI_HEADER_TEXT "$(turnedOrtTitel)" "$(turnedOrtAlt)"
    ${endIf}
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateLabel} 0 2u 300u 10u "$(turnedOrdner)"
    Pop $0
    ${NSD_CreateDirRequest} 0 14u 224u 13u "$INSTDIR"
    Pop $ordnerFeld
    ${NSD_OnChange} $ordnerFeld ortGeaendert
    ${NSD_CreateBrowseButton} 230u 13u 70u 15u "$(turnedDurchsuchen)"
    Pop $0
    ${NSD_OnClick} $0 ortDurchsuchen
    ${NSD_CreateLabel} 0 31u 300u 20u ""
    Pop $zielFeld
    ${NSD_AddStyle} $zielFeld ${SS_NOPREFIX}
    ${NSD_CreateCheckbox} 0 56u 300u 12u "$(turnedSymbol)"
    Pop $symbolFeld
    ${NSD_SetState} $symbolFeld $symbol
    ${NSD_CreateLabel} 0 84u 300u 30u "$(turnedDatenOrt)"
    Pop $0
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(turnedInstallieren)"
    ; Es gibt keine Seite davor.
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 ${SW_HIDE}
    Push $ordnerFeld
    Call ortGeaendert
    nsDialogs::Show
  FunctionEnd

  ; Zeigt den Ordner von Turned, wenn er vom Feld abweicht.
  Function ortGeaendert
    Pop $0
    ${NSD_GetText} $ordnerFeld $eingabe
    StrCpy $4 $eingabe
    Call zielFinden
    ${if} $ziel == ""
    ${orIf} $ziel == $4
      ${NSD_SetText} $zielFeld ""
    ${else}
      ${NSD_SetText} $zielFeld "$(turnedZiel)"
    ${endIf}
  FunctionEnd

  Function ortDurchsuchen
    Pop $0
    ${NSD_GetText} $ordnerFeld $1
    nsDialogs::SelectFolderDialog "$(turnedDurchsuchenTitel)" "$1"
    Pop $0
    ${if} $0 != error
      ${NSD_SetText} $ordnerFeld $0
    ${endIf}
  FunctionEnd

  Function ortVerlassen
    ${NSD_GetText} $ordnerFeld $eingabe
    Call zielPruefen
    ${if} $fehler != ""
      MessageBox MB_OK|MB_ICONEXCLAMATION "$fehler"
      ${NSD_SetFocus} $ordnerFeld
      Abort
    ${endIf}
    StrCpy $INSTDIR $ziel
    ${NSD_GetState} $symbolFeld $symbol
  FunctionEnd
!macroend

; Läuft, nachdem die Dateien liegen. Das Symbol auf dem Desktop legt Turned selbst an (`createDesktopShortcut: false`).
!macro customInstall
  ${if} $aktualisieren = 1
    SetAutoClose true
  ${endIf}
  ${if} $symbol = 1
    ${ifNot} ${FileExists} "$newDesktopLink"
    ${orIf} $bisher != $INSTDIR
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${endIf}
  ${elseIf} $bisher != ""
    WinShell::UninstShortcut "$newDesktopLink"
    Delete "$newDesktopLink"
  ${endIf}
  ${if} $bisher != ""
  ${andIf} $bisher != $INSTDIR
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    ; Die Erinnerung startet Turned noch am alten Ort. Turned legt eine fehlende beim nächsten Start neu an.
    !insertmacro turnedErinnerungEntfernen
  ${endIf}
  ClearErrors
!macroend

!macro customFinishPage
  ; Ticket 701: Beim Aktualisieren öffnet sich Turned auf jedem Weg wieder, nach einem Abbruch die alte Version.
  Function .onGUIEnd
    ${if} $aktualisieren = 1
    ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      SetOutPath $INSTDIR
      Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --updated'
    ${endIf}
  FunctionEnd

  Page custom fertigSeite fertigVerlassen

  Function fertigSeite
    ${if} $aktualisieren = 1
      Abort
    ${endIf}
    !insertmacro MUI_HEADER_TEXT "$(turnedFertigTitel)" "$(turnedFertigText)"
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateCheckbox} 0 4u 300u 12u "$(turnedOeffnen)"
    Pop $oeffnenFeld
    ${NSD_Check} $oeffnenFeld
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(turnedFertig)"
    EnableWindow $0 1
    GetDlgItem $0 $HWNDPARENT 2
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 ${SW_HIDE}
    nsDialogs::Show
  FunctionEnd

  Function fertigVerlassen
    ${NSD_GetState} $oeffnenFeld $0
    ${if} $0 = 1
      HideWindow
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
    ${endIf}
  FunctionEnd
!macroend
!endif
