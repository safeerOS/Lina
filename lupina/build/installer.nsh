; NALOGA-115: odstranitev Line izbrise vhodno pravilo pozarnega zidu, ki ga je dodal gumb »Dovoli dostop v domacem omrezju«
; (src/lib/lina/pozarni-zid.server.ts, IME_PRAVILA). electron-builder to datoteko vkljuci sam (buildResources lupina/build).
; Pri posodobitvi (${isUpdated}) pravilo ostane; okno UAC se pokaze samo, ce pravilo obstaja (branje ne potrebuje skrbnika).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::ExecToStack `"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "if (Get-NetFirewallRule -Name 'Lina-domace-omrezje' -ErrorAction SilentlyContinue) { exit 3 } else { exit 0 }"`
    Pop $0
    Pop $1
    ${if} $0 == 3
      ExecShellWait "runas" "$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" `-NoProfile -NonInteractive -Command "Remove-NetFirewallRule -Name 'Lina-domace-omrezje'"` SW_HIDE
    ${endIf}
  ${endIf}
!macroend
