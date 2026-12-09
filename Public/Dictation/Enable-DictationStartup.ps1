<#
.SYNOPSIS
    Ставит голосовую диктовку в автозагрузку Windows: после входа в систему
    она поднимается сама, без Copilot и пульта.

.DESCRIPTION
    Кладёт ярлык "Roll Dictation" в папку автозагрузки профиля
    (shell:startup). Ярлык запускает скрытый PowerShell, тот импортирует
    модуль Roll из этого репозитория и зовёт Start-Dictation, поэтому
    сохранённые выбор микрофона, кодировщика и громкость звуков действуют и
    при автозапуске. Окна не видно: pwsh идёт через conhost --headless.
    Вывод запуска, в том числе ошибка, если модель не поднялась, пишется в
    startup.log рядом с логом диктовки.

    Ярлык виден в "Параметры - Приложения - Автозагрузка" как Roll
    Dictation, и там же его можно выключить, не удаляя. Если он был
    выключен там, эта команда включает его снова. Сама диктовка сейчас не
    запускается и не перезапускается: для этого Start-Dictation.

    Остановить, очистить историю и перезапустить диктовку по-прежнему можно
    из пульта в Copilot или командами Stop-Dictation и Start-Dictation.
    Убрать из автозагрузки совсем - Disable-DictationStartup.

.EXAMPLE
    Enable-DictationStartup
#>
function Enable-DictationStartup {
    [CmdletBinding()]
    param()

    $ErrorActionPreference = 'Stop'
    $paths = Get-DictationPath
    if (-not (Test-Path -LiteralPath $paths.PythonW)) {
        throw 'Окружение не установлено, сначала Install-Dictation.'
    }

    # pwsh, если есть: модуль проверен на нём; иначе Windows PowerShell.
    $shell = (Get-Command pwsh.exe -ErrorAction SilentlyContinue).Source
    if (-not $shell) { $shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe' }
    $manifest = Join-Path $script:RollRoot 'Roll.psd1'
    $command = "Import-Module '$manifest'; Start-Dictation *> '$($paths.StartupLog)'"

    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($paths.StartupLink)
    $shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
    $shortcut.Arguments = "--headless `"$shell`" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command `"$command`""
    $shortcut.WorkingDirectory = $paths.Home
    $shortcut.Description = 'Roll: голосовая диктовка, держите Copilot, Menu или правую Win'
    $sapi = Join-Path $env:SystemRoot 'Speech\Common\sapisvr.exe'
    if (Test-Path -LiteralPath $sapi) { $shortcut.IconLocation = "$sapi,0" }
    $shortcut.Save()

    # Выключатель из Параметров живёт отдельно от ярлыка и пережил бы его
    # пересоздание; убираем его, чтобы ярлык снова был включён.
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
    Remove-ItemProperty -LiteralPath $key -Name (Split-Path -Leaf $paths.StartupLink) -ErrorAction SilentlyContinue

    Write-Host "Диктовка в автозагрузке: $($paths.StartupLink)"
}
