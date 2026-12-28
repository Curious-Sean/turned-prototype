; Deinstallieren unter Windows, auch als Schritt einer neuen Version: Der Helfer ruft das alte Programm zum Deinstallieren
; still und mit --updated auf.
;
; Gelöscht wird nur, was Turned angelegt hat (Ticket 617): im Programmordner die Einträge aus `turnedEintraege`, dazu die
; Verknüpfungen, die Erinnerung und, nur nach "Ja", der Datenordner. Eigene Dateien im Programmordner bleiben liegen.

!include LogicLib.nsh
!include nsDialogs.nsh
!include FileFunc.nsh

; ${Attribute} "<Pfad>" $Ergebnis: -1, wenn es den Pfad nicht gibt. 0x10 heisst Ordner, 0x400 Verknüpfung auf einen anderen Ort.
!macro _attribute PFAD ERGEBNIS
  System::Call 'kernel32::GetFileAttributesW(w "${PFAD}")i.s'
  Pop ${ERGEBNIS}
!macroend
!define Attribute '!insertmacro _attribute'

; Ticket 611: Name der Aufgabe wie in fenster/aufgabe-windows.ts.
!macro turnedErinnerungEntfernen
  ReadEnvStr $0 USERNAME
  nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /TN "Turned ($0)" /F'
  Pop $0
!macroend

!ifdef BUILD_UNINSTALLER
Var datenOrdner
Var datenLoeschen   ; 1 nur, wenn die Person "Ja" gewählt hat
Var datenRest       ; 1, wenn danach noch Daten daliegen
Var alteVersion     ; Zwischenablage beim Aktualisieren
Var gesperrt        ; Eintrag, den ein anderes Programm festhält
Var jaFeld

!macro customUnInit
  StrCpy $hasPerMachineInstallation "0"
  !insertmacro setInstallModePerUser
  ; Wie DATEN in fenster/haupt.ts.
  StrCpy $datenOrdner "$LOCALAPPDATA\Turned"
  StrCpy $datenLoeschen 0
  StrCpy $datenRest 0
!macroend

!macro customUnWelcomePage
  UninstPage custom un.datenSeite un.datenVerlassen
  ; Gilt für die Seite danach, das Löschen.
  !define MUI_PAGE_HEADER_TEXT "$(turnedLaeuftTitel)"
  !define MUI_PAGE_HEADER_SUBTEXT "$(turnedLaeuftText)"

  Function un.datenSeite
    !insertmacro MUI_HEADER_TEXT "$(turnedWegTitel)" "$(turnedWegText)"
    nsDialogs::Create 1018
    Pop $0
    StrCpy $jaFeld ""
    ${if} ${FileExists} "$datenOrdner\*.*"
      ${NSD_CreateLabel} 0 2u 300u 10u "$(turnedDatenFrage)"
      Pop $0
      ${NSD_CreateRadioButton} 0 18u 300u 12u "$(turnedDatenNein)"
      Pop $1
      ${NSD_AddStyle} $1 ${WS_GROUP}
      ${NSD_CreateRadioButton} 0 34u 300u 12u "$(turnedDatenJa)"
      Pop $jaFeld
      ; Beim Zurückblättern gibt es nichts zu merken: "Nein" ist immer vorgewählt.
      ${NSD_Check} $1
      ${NSD_CreateLabel} 0 56u 300u 40u "$(turnedDatenWas)"
      Pop $0
      ${NSD_AddStyle} $0 ${SS_NOPREFIX}
    ${endIf}
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(turnedDeinstallieren)"
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 ${SW_HIDE}
    ${if} $jaFeld != ""
      ${NSD_SetFocus} $1
    ${endIf}
    nsDialogs::Show
  FunctionEnd

  Function un.datenVerlassen
    StrCpy $datenLoeschen 0
    ${if} $jaFeld != ""
      ${NSD_GetState} $jaFeld $0
      ${if} $0 = ${BST_CHECKED}
        StrCpy $datenLoeschen 1
      ${endIf}
    ${endIf}
  FunctionEnd
!macroend

; Eine neue Version über der alten lässt Erinnerung, Verknüpfungen und Daten stehen.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro turnedErinnerungEntfernen
    ; Der Eintrag, mit dem ein Klick auf eine Mitteilung Turned startet (CLSID wie in fenster/haupt.ts).
    DeleteRegKey HKCU "Software\Classes\CLSID\{6B0C1B0E-4C0B-4B7E-9D1F-2F6E61D0A611}"
  ${endIf}
  ${ifNot} ${isKeepShortcuts}
    WinShell::UninstShortcut "$oldDesktopLink"
    Delete "$oldDesktopLink"
  ${endIf}
!macroend

!macro turnedWeglegen NAME
  ${if} $gesperrt == ""
  ${andIf} ${FileExists} "$INSTDIR\${NAME}"
    ClearErrors
    Rename "$INSTDIR\${NAME}" "$alteVersion\${NAME}"
    ${if} ${Errors}
      StrCpy $gesperrt "${NAME}"
    ${endIf}
  ${endIf}
!macroend
!macro turnedZuruecklegen NAME
  ${if} ${FileExists} "$alteVersion\${NAME}"
    Rename "$alteVersion\${NAME}" "$INSTDIR\${NAME}"
  ${endIf}
!macroend
!macro turnedLoeschen NAME
  Push "$INSTDIR\${NAME}"
  Call un.loeschen
!macroend

; Ersetzt das Löschen von electron-builder: Es nähme den ganzen Programmordner mit, samt eigenen Dateien der Person.
!macro customRemoveFiles
  SetOutPath $TEMP
  ; Rund 10000 Dateien: Jede einzeln anzuzeigen, bremst das Löschen.
  SetDetailsPrint none
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${orIf} ${FileExists} "$INSTDIR\${UNINSTALL_FILENAME}"
    ${if} ${isUpdated}
      ; Zuerst alles beiseitelegen: Hält ein Programm eine Datei fest, kommt die alte Version unversehrt zurück.
      StrCpy $alteVersion "$INSTDIR\turned-alt"
      StrCpy $gesperrt ""
      Push $alteVersion
      Call un.loeschen
      CreateDirectory $alteVersion
      !insertmacro turnedEintraege turnedWeglegen
      ${if} $gesperrt != ""
        !insertmacro turnedEintraege turnedZuruecklegen
        RMDir $alteVersion
        Abort "$INSTDIR\$gesperrt"
      ${endIf}
      Push $alteVersion
      Call un.loeschen
    ${else}
      !insertmacro turnedEintraege turnedLoeschen
      ; Rest eines unterbrochenen Aktualisierens.
      !insertmacro turnedLoeschen "turned-alt"
    ${endIf}
    ; Ohne /r: Der Ordner verschwindet nur, wenn er leer ist.
    RMDir $INSTDIR
  ${endIf}

  ${if} $datenLoeschen = 1
  ${andIfNot} ${isUpdated}
  ${andIfNot} ${Silent}
    Call un.datenEntfernen
  ${endIf}
  SetDetailsPrint both
  ClearErrors
!macroend

!macro customUninstallPage
  UninstPage custom un.fertigSeite

  Function un.fertigSeite
    !insertmacro MUI_HEADER_TEXT "$(turnedWegFertig)" ""
    nsDialogs::Create 1018
    Pop $0
    ${if} $datenRest = 1
      StrCpy $1 "$(turnedDatenRest)"
    ${elseIf} $datenLoeschen = 1
      StrCpy $1 "$(turnedDatenWeg)"
    ${elseIf} ${FileExists} "$datenOrdner\*.*"
      StrCpy $1 "$(turnedDatenBleiben)"
    ${else}
      StrCpy $1 ""
    ${endIf}
    ${NSD_CreateLabel} 0 2u 300u 40u "$1"
    Pop $0
    ${NSD_AddStyle} $0 ${SS_NOPREFIX}
    ${if} ${FileExists} "$INSTDIR\*.*"
      ${NSD_CreateLabel} 0 50u 300u 40u "$(turnedOrdnerRest)"
      Pop $0
      ; Sonst verschluckt Windows ein "&" im Pfad.
      ${NSD_AddStyle} $0 ${SS_NOPREFIX}
    ${endIf}
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(turnedFertig)"
    EnableWindow $0 1
    GetDlgItem $0 $HWNDPARENT 2
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 ${SW_HIDE}
    nsDialogs::Show
  FunctionEnd

  ; Die Schlussseite von electron-builder folgt gleich danach und entfällt.
  Function un.ueberspringen
    Abort
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_PRE un.ueberspringen
!macroend

; Löscht den Pfad vom Stapel, einen Ordner mit Inhalt. Eine Verknüpfung auf einen anderen Ort (Junction, Symlink) löscht es
; selbst, nie ihr Ziel. `RMDir /r` von NSIS prüft das nicht.
Function un.loeschen
  Exch $R0
  Push $R1
  Push $R2
  ${Attribute} "$R0" $R1
  ${if} $R1 != -1
    IntOp $R2 $R1 & 0x10
    ${if} $R2 = 0
      Delete "$R0"
    ${else}
      IntOp $R2 $R1 & 0x400
      ${if} $R2 = 0
        FindFirst $R1 $R2 "$R0\*.*"
        ${doWhile} $R2 != ""
          ${if} $R2 != "."
          ${andIf} $R2 != ".."
            Push "$R0\$R2"
            Call un.loeschen
          ${endIf}
          FindNext $R1 $R2
        ${loop}
        FindClose $R1
      ${endIf}
      RMDir "$R0"
    ${endIf}
  ${endIf}
  Pop $R2
  Pop $R1
  Pop $R0
FunctionEnd

; Die Datenbank kann noch einen Moment laufen, darum mehrere Versuche.
Function un.datenEntfernen
  ${Attribute} "$datenOrdner" $0
  IntOp $1 $0 & 0x400
  ${if} $0 != -1
  ${andIf} $1 != 0
    ; Die Person hat die Daten selbst an einen anderen Ort gelegt.
    StrCpy $datenRest 1
    Return
  ${endIf}
  ${for} $2 1 5
    Push $datenOrdner
    Call un.loeschen
    ${Attribute} "$datenOrdner" $0
    ${if} $0 = -1
      Return
    ${endIf}
    Sleep 1000
  ${next}
  StrCpy $datenRest 1
FunctionEnd
!endif
