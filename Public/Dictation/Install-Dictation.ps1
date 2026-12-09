<#
.SYNOPSIS
    Ставит окружение голосовой диктовки: venv с faster-whisper и OpenVINO, а
    при карте NVIDIA ещё cuBLAS и cuDNN для CUDA. С -GigaAM добавляет второй
    движок распознавания, GigaAM v4.

.DESCRIPTION
    Создаёт venv в %LOCALAPPDATA%\Roll\dictation\venv и ставит туда пакеты из
    Tools\Dictation\requirements.txt, а если в системе есть видеокарта NVIDIA -
    ещё из requirements-cuda.txt, около 1 ГБ. Повторный запуск только доставляет
    пакеты, -Force пересоздаёт venv с нуля.

    Модель whisper отдельно не качается: faster-whisper сам кладёт её в кеш
    Hugging Face профиля при первом запуске Start-Dictation. Туда же при
    первом запуске ложится кодировщик OpenVINO, 0.6 ГБ, а с -GigaAM - модель
    GigaAM v4, 0.5 ГБ.

.PARAMETER Python
    Базовый интерпретатор для нового venv. По умолчанию самый новый из 3.11,
    3.12, 3.10 через py launcher, иначе 3.9. GigaAM требует 3.10 и новее.
    Существующий venv не пересоздаётся, для смены версии нужен -Force.

.PARAMETER GigaAM
    Доставить GigaAM v4 (Tools\Dictation\requirements-gigaam.txt) и PyTorch к
    ней: с CUDA 12.8 при карте NVIDIA, около 2.5 ГБ, иначе версию для
    процессора. Нужен venv на Python 3.10 и новее. Пакеты остаются в venv,
    пока его не пересоздаст -Force, и тогда -GigaAM указывают снова.

.PARAMETER Force
    Удалить существующий venv и собрать заново.

.EXAMPLE
    Install-Dictation

.EXAMPLE
    Stop-Dictation; Install-Dictation -Force -GigaAM; Start-Dictation

    Пересобрать venv на свежем Python вместе с GigaAM.
#>
function Install-Dictation {
    [CmdletBinding()]
    param(
        [string] $Python,
        [switch] $GigaAM,
        [switch] $Force
    )

    $ErrorActionPreference = 'Stop'
    $paths = Get-DictationPath

    if (-not $Python) {
        foreach ($version in '3.11', '3.12', '3.10', '3.9') {
            $Python = (& py "-$version" -c 'import sys; print(sys.executable)' 2>$null)
            if ($Python) { break }
        }
        if (-not $Python) { throw 'Не найден Python 3.9-3.12 через py launcher. Укажите -Python.' }
    }

    if ($Force -and (Test-Path -LiteralPath $paths.Venv)) {
        if (Get-DictationProcess) { throw 'Диктовка запущена, сначала Stop-Dictation.' }
        Remove-Item -LiteralPath $paths.Venv -Recurse -Force
    }

    if (-not (Test-Path -LiteralPath $paths.Python)) {
        New-Item -ItemType Directory -Force $paths.Home | Out-Null
        & $Python -m venv $paths.Venv
        if ($LASTEXITCODE) { throw "venv не создан: $($paths.Venv)" }
    }

    $nvidia = [bool] (Get-CimInstance Win32_VideoController | Where-Object Name -match 'NVIDIA')
    if ($GigaAM) {
        $version = & $paths.Python -c 'import sys; print(sys.version_info >= (3, 10))'
        if ($version -ne 'True') {
            throw 'GigaAM требует venv на Python 3.10 и новее: Stop-Dictation; Install-Dictation -Force -GigaAM'
        }
    }

    & $paths.Python -m pip install --quiet --upgrade pip
    & $paths.Python -m pip install --quiet -r $paths.Requirements
    if ($LASTEXITCODE) { throw 'pip install не прошёл.' }

    # cuBLAS и cuDNN для CUDA - около 1 ГБ, поэтому только при карте NVIDIA.
    if ($nvidia) {
        & $paths.Python -m pip install --quiet -r $paths.RequirementsCuda
        if ($LASTEXITCODE) { throw 'pip install библиотек CUDA не прошёл.' }
    }

    if ($GigaAM) {
        $index = if ($nvidia) { 'https://download.pytorch.org/whl/cu128' } else { 'https://download.pytorch.org/whl/cpu' }
        # Индекс PyTorch отсылает за зависимостями torch на files.pythonhosted.org,
        # а на рабочей машине Defender его режет (событие 1126) и pip ходит
        # через внутреннее зеркало. Поэтому зависимости ставятся из индекса
        # pip по умолчанию, а сам torch с индекса PyTorch - без зависимостей.
        & $paths.Python -m pip install --quiet filelock typing-extensions sympy networkx jinja2 fsspec setuptools
        if ($LASTEXITCODE) { throw 'pip install зависимостей PyTorch не прошёл.' }
        & $paths.Python -m pip install --quiet --no-deps torch==2.11.0 torchaudio==2.11.0 --index-url $index
        if ($LASTEXITCODE) { throw 'pip install PyTorch не прошёл.' }
        & $paths.Python -m pip install --quiet -r $paths.RequirementsGigaAM
        if ($LASTEXITCODE) { throw 'pip install GigaAM не прошёл.' }
    }

    Write-Host "Диктовка установлена: $($paths.Venv)"
}
