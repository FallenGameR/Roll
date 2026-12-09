<#
.SYNOPSIS
    Internal helper: пути голосовой диктовки.

.DESCRIPTION
    Скрипт лежит в репозитории, а venv и лог - в %LOCALAPPDATA%\Roll\dictation.
    Roll живёт в OneDrive, и тысячи файлов venv там синхронизировать
    незачем: OneDrive подменяет их облачными заглушками, а Python на
    таких файлах ломается.
#>
function Get-DictationPath {
    $dir = Join-Path $env:LOCALAPPDATA 'Roll\dictation'
    [pscustomobject] @{
        Home         = $dir
        Venv         = Join-Path $dir 'venv'
        Python       = Join-Path $dir 'venv\Scripts\python.exe'
        PythonW      = Join-Path $dir 'venv\Scripts\pythonw.exe'
        Log          = Join-Path $dir 'dictation.log'
        Encoder      = Join-Path $dir 'encoder.txt'
        Engine       = Join-Path $dir 'engine.txt'
        ChimeVolume  = Join-Path $dir 'chime-volume.txt'
        Microphone   = Join-Path $dir 'microphone.txt'
        StartupLog   = Join-Path $dir 'startup.log'
        StartupExe   = Join-Path $dir 'RollDictation.exe'
        StartupLink  = Join-Path ([Environment]::GetFolderPath('Startup')) 'Roll Dictation.lnk'
        Script       = Join-Path $script:RollRoot 'Tools\Dictation\ptt.py'
        Requirements = Join-Path $script:RollRoot 'Tools\Dictation\requirements.txt'
        RequirementsCuda = Join-Path $script:RollRoot 'Tools\Dictation\requirements-cuda.txt'
        RequirementsGigaAM = Join-Path $script:RollRoot 'Tools\Dictation\requirements-gigaam.txt'
        Port         = 47811
    }
}

<#
.SYNOPSIS
    Internal helper: процессы диктовки, то есть python и pythonw, у которых
    в командной строке есть ptt.py.
#>
function Get-DictationProcess {
    Get-CimInstance Win32_Process -Filter "Name like 'python%'" |
        Where-Object { $_.CommandLine -match 'ptt\.py' }
}

<#
.SYNOPSIS
    Internal helper: стоит ли диктовка в автозагрузке Windows.

.DESCRIPTION
    on - ярлык есть и включён, off - ярлык есть, но выключен переключателем в
    "Параметры - Приложения - Автозагрузка", none - ярлыка нет. Переключатель
    Windows хранит не в ярлыке, а в StartupApproved\StartupFolder: первый
    байт значения нечётный (03) - выключено, чётный (02) или значения нет -
    включено.
#>
function Get-DictationStartupState {
    $paths = Get-DictationPath
    if (-not (Test-Path -LiteralPath $paths.StartupLink)) { return 'none' }
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder'
    $flag = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).(Split-Path -Leaf $paths.StartupLink)
    if ($flag -and $flag[0] % 2) { 'off' } else { 'on' }
}
