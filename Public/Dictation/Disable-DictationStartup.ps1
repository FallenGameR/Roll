<#
.SYNOPSIS
    Убирает голосовую диктовку из автозагрузки Windows.

.DESCRIPTION
    Удаляет ярлык Roll Dictation и запускатель RollDictation.exe, которые
    кладёт Enable-DictationStartup, и
    отметку о нём в "Параметры - Приложения - Автозагрузка". Запущенную
    диктовку не останавливает: для этого Stop-Dictation. Чтобы только
    временно выключить автозапуск, хватит переключателя в Параметрах.

.EXAMPLE
    Disable-DictationStartup
#>
function Disable-DictationStartup {
    [CmdletBinding()]
    param()

    $paths = Get-DictationPath
    Remove-Item -LiteralPath $paths.StartupLink -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $paths.StartupExe -ErrorAction SilentlyContinue
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
    Remove-ItemProperty -LiteralPath $key -Name (Split-Path -Leaf $paths.StartupLink) -ErrorAction SilentlyContinue
    Write-Host 'Диктовка убрана из автозагрузки.'
}
