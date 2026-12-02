<#
.SYNOPSIS
    Internal helper: запускает RCU-CLI с последним сохранённым пресетом
    подключения и возвращает его вывод строками.

.DESCRIPTION
    RCU-CLI сам ничего не знает про адрес и пароль планшета: ключ
    --autoconnect берёт последний пресет, сохранённый в GUI-версии
    (RCU.exe, см. Open-Remarkable). Ключ --cli прячет окно и лог.

    Без связи CLI ждёт секунд восемь, пишет "connection unsuccessful" и
    выходит с кодом 1. Поэтому сначала проверяется порт по адресу
    активного пресета: спящий планшет отсекается за две секунды.

    Печатает RCU в трубу в cp1252 и падает на кириллице, а переменные
    PYTHONIOENCODING и PYTHONUTF8 собранный exe игнорирует. Поэтому
    списки идут не через него, а по SSH (Invoke-RemarkableSsh).

    Путь к RCU-CLI.exe можно переопределить переменной окружения
    RCU_CLI, по умолчанию C:\tools\RCU\RCU-CLI.exe.

    Распаковывается RCU в _tmp рядом с exe, а не в %TEMP%: App Control на
    рабочей машине блокирует python310.dll из %TEMP% (события 3033 и 3077
    в журнале CodeIntegrity).
#>
function Invoke-RemarkableCli {
    param(
        [Parameter(Mandatory)]
        [string[]]$Arguments
    )

    $exe = Get-RemarkableCliPath
    if (-not (Test-Path -LiteralPath $exe)) {
        throw "Не найден RCU-CLI: $exe. Укажи путь в `$env:RCU_CLI."
    }
    $preset = Get-ActiveRemarkablePreset
    if ($preset -and -not (Test-RemarkablePort $preset.host)) {
        throw "Remarkable не отвечает по $($preset.host). Разбуди планшет и проверь, " +
              'что он в той же сети Wi-Fi.'
    }

    # RCU собран PyInstaller и распаковывает свой Python во временную папку.
    # На рабочей машине App Control не даёт грузить DLL из %TEMP%, а рядом
    # с RCU, в C:\tools, - даёт. Поэтому распаковка идёт в _tmp рядом с exe.
    $unpack = Join-Path (Split-Path $exe) '_tmp'
    New-Item -ItemType Directory -Force $unpack | Out-Null
    $oldTmp, $oldTemp = $env:TMP, $env:TEMP
    $env:TMP = $env:TEMP = $unpack
    try {
        $output = @(& $exe --autoconnect --cli @Arguments 2>&1 | ForEach-Object { "$_" })
        $exitCode = $LASTEXITCODE
    } finally {
        $env:TMP, $env:TEMP = $oldTmp, $oldTemp
    }

    if ($output -match 'connection unsuccessful') {
        throw 'Remarkable не отвечает. Разбуди планшет и проверь, что он в той ' +
              'же сети Wi-Fi или подключён кабелем; адрес и пароль - в пресете ' +
              'RCU (Open-Remarkable).'
    }
    # Код выхода не показатель: RCU 5.1 возвращает 1 и после удачной
    # загрузки. Падение видно по трейсбеку.
    if ($output -match '^Traceback') {
        throw "RCU-CLI упал (код $exitCode):`n$($output -join "`n")"
    }
    $output
}

function Get-RemarkableCliPath {
    if ($env:RCU_CLI) { $env:RCU_CLI } else { 'C:\tools\RCU\RCU-CLI.exe' }
}
