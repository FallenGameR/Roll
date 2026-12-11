# Roll

PowerShell-модуль ведущего настольных ролевых игр: музыка к сессиям и плейлисты Winamp, голосовая диктовка, броски кубиков, загрузка книг на reMarkable и пульт для GitHub Copilot, на котором всё это собрано кнопками.

![Пульт Roll в боковой панели Copilot](Tools/Panel/panel.png)

## Что внутри

- **Пульт** (`Install-RollPanel`) - canvas для приложения GitHub Copilot: запускает и останавливает диктовку и страницу плейлиста, показывает журнал распознанных фраз и бросает кубики. Подробности в [Tools/Panel/README.md](Tools/Panel/README.md).
- **Диктовка** (`Start-Dictation`, `Stop-Dictation`) - держишь кнопку Copilot на клавиатуре (или Menu, где Copilot нет, или правую Win, где нет и Menu), говоришь, отпускаешь, и текст печатается в позицию курсора. Распознаёт локальная faster-whisper (large-v3-turbo), русский вперемешку с английским: язык каждой фразы определяется на лету, английская фраза пишется по-английски, а английские слова в русской фразе - латиницей. Слова, которые модель пишет неправильно, правит словарь машины `%LOCALAPPDATA%\Roll\dictation\dictionary.txt` (например `ru: so, соу => SAW`): у каждой машины он свой, дома и на работе разный. На карте NVIDIA модель целиком считается на CUDA, на Intel кодировщик идёт в OpenVINO на встроенной видеокарте, поэтому фраза в 10-20 секунд распознаётся меньше чем за секунду. Без видеокарты всё работает на процессоре, `Start-Dictation -Encoder off`. Вторым движком можно поставить GigaAM v4 от Сбера (`Install-Dictation -GigaAM`, переключатель Whisper / GigaAM в пульте или `Start-Dictation -Engine gigaam`): она вдвое быстрее и на русском не хуже, но английские слова в русской фразе пишет кириллицей, поэтому основной остаётся Whisper. `Enable-DictationStartup` ставит диктовку в автозагрузку Windows: она тихо поднимается после входа в систему, без Copilot, а выключить её можно в "Параметры - Приложения - Автозагрузка" (Roll Dictation) или `Disable-DictationStartup`.
- **Кубики** (`Invoke-DiceRoll`, псевдоним `roll`) - выражения вида `2d6+3`, `2xd20 vs 15`, `6x d20 + 6 adv` с подсветкой критов и промахов.
- **Музыка** (`Update-MusicLibrary`, `Get-Track`, `Set-Track`, `Save-YouTubePlaylist`, `Split-YouTubeVideoByChapter`) - библиотека треков с тегами сцен в `Tracks.csv`, загрузка с YouTube и нарезка по главам.
- **Плейлисты** (`Export-Playlist`, `Import-WinampPlaylist`, `Sync-WinampPlaylist`, `Start-WinampPlaylist`) - плейлисты сцен живут в файлах кампании. Модуль выгружает их в `.m3u8` и в Winamp, переносит правки из медиатеки Winamp обратно и поднимает локальную страницу, которая показывает и переключает текущий плейлист. На ней же правятся теги играющего трека.

  ![Страница плейлиста Winamp: теги трека и текущий плейлист](Tools/Winamp/playlist.png)
- **reMarkable** (`Send-Remarkable`, `Get-RemarkableDocument`, `New-RemarkableCollection`) - загрузка PDF, EPUB и Markdown на планшет по Wi-Fi и просмотр его папок.
- **Картинки** (`Get-PngPrompt`, `Get-ExeIcon`) - промпт и workflow ComfyUI из сгенерированного PNG, иконка из exe.

Полный список команд - `Get-Command -Module Roll`, справка к каждой - `Get-Help <команда> -Full`.

## Установка

```powershell
git clone https://github.com/FallenGameR/Roll
Import-Module .\Roll\Roll.psd1
```

Что понадобится по темам:

- PowerShell 7 для всего модуля;
- для диктовки - Python 3.11 (`py -3.11`; годятся 3.10-3.12, без них - 3.9, но тогда без GigaAM) и `Install-Dictation`: он соберёт venv в `%LOCALAPPDATA%\Roll\dictation`, а при карте NVIDIA доставит cuBLAS и cuDNN для CUDA, около 1 ГБ. `Install-Dictation -GigaAM` добавит второй движок, GigaAM v4, с PyTorch, ещё около 2.5 ГБ. Модели скачаются из Hugging Face при первом запуске, около 2 ГБ. После `git pull`, который меняет `Tools\Dictation\requirements*.txt`, `Install-Dictation` запускают снова и перезапускают диктовку: venv сам не обновляется. Так на машине с NVIDIA T1000, где venv собрали до поддержки CUDA, диктовка шла на процессоре; в логе это видно по строке `CUDA: NVIDIA card found, but no nvidia-cublas-cu12...`;
- для музыки - ffmpeg и yt-dlp (`winget install Gyan.FFmpeg yt-dlp.yt-dlp`);
- для плейлистов - Winamp и Python с пакетом `mutagen`;
- для reMarkable - [RCU](http://www.davisr.me/projects/rcu/) с настроенным пресетом подключения;
- для пульта - приложение GitHub Copilot и один раз `Install-RollPanel`.

Музыка и кампания ищутся в `C:\vaults`, пути к самому модулю находятся относительно его файлов.

## Устройство

- `Public\<Тема>` - команды, одна функция на файл.
- `Private\<Тема>` - помощники, которые зовут только команды модуля.
- `Tools\<Тема>` - самостоятельные скрипты на Python, PowerShell и JS: диктовка, пульт, страница Winamp, обработка звука и карт.
- `Tools\OneOff` - разовые скрипты миграций, оставленные как запись того, что и как меняли.
