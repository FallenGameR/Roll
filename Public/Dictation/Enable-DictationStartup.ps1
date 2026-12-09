<#
.SYNOPSIS
    Ставит голосовую диктовку в автозагрузку Windows: после входа в систему
    она поднимается сама, без Copilot и пульта.

.DESCRIPTION
    Собирает маленький запускатель RollDictation.exe в папке диктовки
    (%LOCALAPPDATA%\Roll\dictation) и кладёт ярлык на него в папку
    автозагрузки профиля (shell:startup). Запускатель без окна поднимает
    PowerShell, тот импортирует модуль Roll из этого репозитория и зовёт
    Start-Dictation, поэтому сохранённые выбор микрофона, кодировщика и
    громкость звуков действуют и при автозапуске. Вывод запуска, в том числе
    ошибка, если модель не поднялась, пишется в startup.log рядом с логом
    диктовки.

    Свой exe нужен ради имени: "Параметры - Приложения - Автозагрузка"
    подписывает пункт описанием программы, на которую указывает ярлык, и
    ярлык прямо на conhost или pwsh был бы виден там как Console Window
    Host или PowerShell. Запускатель подписан Roll Dictation, издатель Roll.
    Собирает его csc.exe из .NET Framework, который есть в любой Windows.

    В Параметрах автозапуск можно выключить, не удаляя. Если он был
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
    $csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (-not (Test-Path -LiteralPath $csc)) { throw "Не найден компилятор $csc" }

    # pwsh, если есть: модуль проверен на нём; иначе Windows PowerShell.
    $shell = (Get-Command pwsh.exe -ErrorAction SilentlyContinue).Source
    if (-not $shell) { $shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe' }
    $manifest = Join-Path $script:RollRoot 'Roll.psd1'
    $arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "' +
        "Import-Module '$manifest'; Start-Dictation *> '$($paths.StartupLog)'" + '"'
    $quote = { param($s) '@"' + $s.Replace('"', '""') + '"' }

    # CreateNoWindow не даёт консоли вовсе, поэтому окно не мелькает и
    # Windows Terminal, если он стоит терминалом по умолчанию, не открывается.
    $source = @"
using System.Diagnostics;
using System.Reflection;
[assembly: AssemblyTitle("Roll Dictation")]
[assembly: AssemblyProduct("Roll Dictation")]
[assembly: AssemblyCompany("Roll")]
[assembly: AssemblyDescription("Starts Roll voice dictation in the background")]
class RollDictation {
    static void Main() {
        var start = new ProcessStartInfo($(& $quote $shell), $(& $quote $arguments));
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.WorkingDirectory = $(& $quote $paths.Home);
        Process.Start(start);
    }
}
"@
    New-Item -ItemType Directory -Force $paths.Home | Out-Null
    $cs = Join-Path $paths.Home 'RollDictation.cs'
    [System.IO.File]::WriteAllText($cs, $source, [System.Text.UTF8Encoding]::new($true))
    $compile = @('/nologo', '/target:winexe', '/optimize+', "/out:$($paths.StartupExe)")

    # Иконка из репозитория: Tools\Dictation\RollDictation.ico, нарисована
    # Tools\OneOff\make-dictation-icon.ps1.
    $ico = Join-Path $script:RollRoot 'Tools\Dictation\RollDictation.ico'
    if (Test-Path -LiteralPath $ico) { $compile += "/win32icon:$ico" }
    Remove-Item -LiteralPath $paths.StartupExe -ErrorAction SilentlyContinue
    $output = & $csc @compile $cs
    if ($LASTEXITCODE) { throw "Запускатель не собрался: $output" }
    Remove-Item -LiteralPath $cs -ErrorAction SilentlyContinue

    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($paths.StartupLink)
    $shortcut.TargetPath = $paths.StartupExe
    $shortcut.Arguments = ''
    $shortcut.WorkingDirectory = $paths.Home
    $shortcut.Description = 'Roll: голосовая диктовка, держите Copilot, Menu или правую Win'
    $shortcut.IconLocation = "$($paths.StartupExe),0"
    $shortcut.Save()

    # Выключатель из Параметров живёт отдельно от ярлыка и пережил бы его
    # пересоздание; убираем его, чтобы автозапуск снова был включён.
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
    Remove-ItemProperty -LiteralPath $key -Name (Split-Path -Leaf $paths.StartupLink) -ErrorAction SilentlyContinue

    Write-Host "Диктовка в автозагрузке: $($paths.StartupLink) -> $($paths.StartupExe)"
}
