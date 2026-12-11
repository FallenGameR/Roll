---
name: remarkable-mods
description: 'Моды на планшете Remarkable Paper Pro: как они устроены (XOVI, qmd, Vellum), как выключить все или часть, как вернуть сохранённый набор, где лежат копии модов; старый reMarkable 2 и как сделать для планшетов книгу. Use when installing, removing, disabling or restoring reMarkable mods, hunting a mod that misbehaves, reading mod source, working with the old reMarkable 2, or building and uploading a book (PDF/EPUB) to a reMarkable.'
---

## Как устроено
На планшете два слоя:

- **Vellum** (`/home/root/.vellum/bin/vellum`) - пакетный менеджер, обёртка
  над apk. Ставит и обновляет моды, список заказанного - в
  `/home/root/.vellum/etc/apk/world`. В Windows у него есть окно,
  `C:\tools\RCU\reManager.exe`.
- **XOVI** подгружает моды в интерфейс (`xochitl`). Интерфейсный мод - один
  файл `.qmd` в `/home/root/xovi/exthome/qt-resource-rebuilder`: текстовая
  заплатка к QML интерфейса. Имена в ней - хеши, расшифровка в `hashtab`
  рядом. Расширения самого XOVI - `.so` в `/home/root/xovi/extensions.d`.

XOVI не вшит в систему. Скрипт `/home/root/xovi/start` монтирует tmpfs в
`/etc/systemd/system/xochitl.service.d` с `LD_PRELOAD` и перезапускает
интерфейс. После перезагрузки планшета интерфейс чистый; моды включает
тройное нажатие кнопки питания (служба `xovi-tripletap`) или тот же
`start` по SSH. Любой перезапуск интерфейса закрывает открытый документ.

Ходить по SSH: по кабелю `10.11.99.1`, по Wi-Fi - адрес пресета, пароль
один, из пресета RCU (`Tools\Remarkable\askpass.cmd`). Спящий планшет
не отвечает ни так, ни так.

Часы планшета и его журнал идут по UTC. Мастеру время называть в местном
поясе компьютера, а не в том, что напечатал `date` на планшете.

## Выключить и включить
**Лимит перезапусков интерфейса: 4 за 10 минут** (`StartLimitBurst=4`,
`StartLimitIntervalSec=10min` у `xochitl.service`, проверено на 3.30). Пятый
перезапуск systemd отклоняет (`start-limit-hit`), и аварийная служба
reMarkable перезагружает планшет. 10 декабря так сорвалась проба мода: правка
настройки, запуск XOVI и пересборка hashtab уже выбрали лимит. Перед каждым
`systemctl restart xochitl`, `start` и откатом страховки - `systemctl
reset-failed xochitl`.

Мастер управляет модами сам, с canvas `roll-mods` («Моды Remarkable»,
описан в `Tools\Editor\README.md`). Сессия на планшете ничего не включает,
не выключает и не ставит без его прямой просьбы: канвас и есть способ это
сделать. Пробу мода со страховкой тоже запускают оттуда, чтобы отсчёт был
виден Мастеру.

Канвас держит выключенные моды в `/home/root/xovi/disabled-mods` с полным
путём файла; старые папки `disabled`, `disabled-3.27` и `staging-3.29` -
ручные раскладки 26 ноября.

Руками, если канвас недоступен:
- **Все моды:** `umount -q /etc/systemd/system/xochitl.service.d;
  systemctl daemon-reload; systemctl restart xochitl`.
- **Вернуть все:** `/home/root/xovi/start`.
- **Отдельный мод на время:** перенести его `.qmd` в `/home/root/xovi/disabled`
  и выполнить `start`. Мод тапа по краю и прокрутки экрана - пара
  `_ingatellent.qmd` + папка `ingatellent`, переносить вместе.
- **Насовсем:** `vellum del <мод>`; вернуть - `vellum add <мод>`.

Проверка, что моды загружены: в `/proc/$(pidof xochitl)/environ` есть
`LD_PRELOAD=/home/root/xovi/xovi.so`.

## Набор 26 ноября 2026, до поиска гоустинга
Прошивка 3.27.3. Всё ниже было установлено и включено:

| Мод | Версия | Файл |
|---|---|---|
| disable-infinite-scroll | 1.1.0-r6 | disableInfiniteScroll.qmd |
| faster-page-labels | 1.0.0-r0 | fasterPageLabels.qmd |
| faster-scroll-bar | 1.0.0-r0 | fasterScrollBar.qmd |
| filter-annotated-pages | 1.1.0-r0 | filterAnnotatedPages.qmd |
| fix-battery-indicator | 1.0.1-r2 | fixBatteryIndicator.qmd |
| ghostbuster | 1.0.0-r3 | ghostbuster.qmd |
| nav-history | 1.1.0-r0 | navHistory.qmd |
| scroll-screen-up-or-down | 1.0.1-r2 | ingatellent/scrollScreenUpOrDown.qmd |
| sort-templates-recent | 1.0.0-r0 | sortTemplatesRecent.qmd |
| tap-to-change-view-or-page | 1.0.1-r2 | ingatellent/tapToChangeViewOrPage.qmd |
| three-finger-swipe-to-reset-view | 1.0.1-r2 | threeFingerSwipeToResetView.qmd |
| touch-lock | 1.0.2-r3 | touchLock.qmd |
| librarian | 0.4.0-r0 | extensions.d/librarian.so |
| mount-utils | 1.2.0-r0 | команды mount-rw, mount-restore |
| tripletap | 1.1.0-r0 | служба xovi-tripletap |

Служебное: vellum 0.3.1-r0, vellum-bash-completion 3.0.3-r3, xovi 0.3.3-r2,
xovi-extensions 19.0.0-r3 (qt-command-executor, qt-resource-rebuilder,
xovi-message-broker 19.0.0-r1), remarkable-os 3.27.3.0-r0, rmpp 1.0.0-r0.

Вернуть этот набор: `vellum add` по списку модов, затем `/home/root/xovi/start`.
Точные старые версии Vellum уже может не отдавать, тогда встанут свежие;
сами файлы `.qmd` этих версий лежат в `Remarkable\mods` модуля.

## Картинки сна
Экран сна прошивка рисует из `/usr/share/remarkable/carousel/sleep_Illustration_01..03.png`
(системный раздел). Мастер подменил их своими через карусель RCU; обновление
прошивки возвращает родные. Свои картинки лежат в трёх местах: исходники
`OneDrive\Images\Wallpapers\2026\GitS ReMarkable`, копии RCU
`%APPDATA%\davisr\rcu\carousel\*.png.<прошивка>` и готовый набор с нужными
именами на планшете в `/home/root/carousel-gits` (01 - `03_cropped`,
02 - `cyber_book`, 03 - `normal_book`). Родные лежат в
`/home/root/.local/share/davisr/rcu/carousel.system_3.27.3.0`, на 3.29.1 они те
же. Вернуть свои после обновления:

```sh
mount-rw; cp /home/root/carousel-gits/*.png /usr/share/remarkable/carousel/; sync; mount-restore
```

Перезапуск интерфейса не нужен. На `/` после этого свободно около 32 МБ.

Полноэкранный режим, без рамки и надписи «paper tablet is sleeping»: строка
`SleepScreenPath=<путь к png>` в секции `[General]` файла
`/home/root/.config/remarkable/xochitl.conf` (remarkable.guide, «Change System
Splash Screens»). Карусель тогда не показывается, картинка одна, лежит в
`/home/root` и обновление прошивки её не трогает. Конфиг правят при
остановленном `xochitl`, иначе он перепишет файл. Наша картинка:
`/home/root/sleepscreen/sleep.png`, копия конфига до правки - рядом.

Сейчас стоит полноэкранный режим с ротацией (мод `sleep-rotate`): картинок
`gbaSleepCount` = 3, по одной на кадр карусели прошивки, поэтому без
повторов. Сейчас на пробе стоят три перекраски `normal_book` из ChatGPT
(`normal_book_chatgpt_a/b/c.png`), на копиях для планшета сверху нарисованы
номера 1-3. Прежние картинки лежат на планшете в
`/home/root/sleepscreen/keep`: `cyber_book.png` и `normal_book_anchors.png`
(наша перекраска по опорным цветам). Число файлов `sleep-N.png` должно
совпадать с `gbaSleepCount`, иначе на недостающем номере сон пустой.
Все исходники в той же папке OneDrive.
Окно сна создаётся заново на каждый сон, и счётчик в нём не живёт; номер
картинки берётся из кадра встроенной карусели. Счётчик через QtCore `Settings` 26 ноября
сломал окно сна («Failed to open window sleepscreen/window/sleep-window-opaque»
в журнале): планшет засыпал с пустым экраном.

## Перед обновлением прошивки
26 ноября Мастер включил автообновление, чтобы посмотреть, что нового, и
планшет сразу начал качать 3.29.1 (до этого было 3.27.3). Новая
прошивка ставится в запасной раздел и включается после перезагрузки,
поэтому до перезагрузки моды ещё можно убрать. Все `.qmd` (кроме
`hashtab`) и `librarian.so` перенесены в `/home/root/xovi/disabled-3.27`
(`qmd` и `ext`). В `extensions.d` остались только служебные
qt-resource-rebuilder, qt-command-executor и xovi-message-broker.

После обновления: `vellum check-os`, `vellum upgrade`, `vellum reenable`
(он же пересобирает `hashtab` под новую прошивку). Потом моды возвращать
по одному, начиная с тех, у кого Vellum показывает версию под новую
прошивку.

## Тикет в поддержку о гоустинге
26 ноября 2026, около 10:18, отправлен тикет через support.remarkable.com:
Contact → Send us an email → Technical issues and help. Сайт ответил
«Ticket Created!», номера на странице нет: он придёт письмом на
alex.kostikov@gmail.com.

- Модель Paper Pro, прошивка 3.29.1.1826, серийный номер RM05C004248035T
  (взят из `journalctl`, строка `serial :`).
- Суть: сильный зелёный и чёрный гоустинг на раннем Paper Pro, хуже на
  сложных PDF, след виден уже на экране PIN; стало хуже после обновлений,
  не прошло на 3.29.1. Спросили про ремонт или замену по гарантии или
  покрытию Connect. Про моды и режим разработчика не писали; если спросят,
  отвечать честно: включён, но гоустинг есть и на прошивке без модов.
- Приложено фото `remarkable-ghosting.jpg`: после ввода PIN поверх
  библиотеки остались «Enter passcode» и вся клавиатура. Оригинал из письма
  Мастера себе с темой «Ghosting».

Ответ поддержки: пока нет. Когда придёт, дописать сюда дату и суть.

## Второй планшет: reMarkable 2
Старый rM2 (семейный), прошивка 3.30.0.115. Режима разработчика у rM2
нет: SSH открыт всегда, `root`, пароль в Settings → Help → Copyrights and
licenses. Пресет `rM2 USB`, 10.11.99.1. Вход по ключу
`~/.ssh/remarkable_ed25519` поставлен 27 ноября (см. инструкции
репозитория, раздел Remarkable): `ssh -o BatchMode=yes root@10.11.99.1`.
Ключ свой у каждого компьютера: на рабочем (ALEXKO-2026) он заведён и
положен на планшет 2 декабря, пресет там тоже `rM2 USB`. На новом
компьютере первый вход - по паролю, который Мастер вводит сам:
`Set-RemarkableConnection -Name 'rM2 USB' -HostName 10.11.99.1
-NewPassword`, потом публичный ключ дописывается в `authorized_keys`.
Рабочий компьютер видит планшет через KVM-переключатель, по тому же
10.11.99.1.

**По Wi-Fi - 192.168.50.200, пресет `rM2 Wi-Fi`.** До 9 декабря был виден
только по кабелю: SSH по Wi-Fi на 3.30 выключен по умолчанию, включили
`rm-ssh-over-wlan on` (утилита есть и на rM2, флаг переживает перезагрузку).
Спящий не отвечает, нужно разбудить. По кабелю у Paper Pro и rM2 один адрес,
и ssh ругается «host key changed»: старую запись снимает
`ssh-keygen -R 10.11.99.1`.

**RCU с этой прошивкой не грузит.** `Send-Remarkable` (RCU-CLI) на 3.30
пишет «unknown compatibility with 3.30.0.115», выходит, а документ не
появляется; проверка в конце честно говорит «не появились». Веб-интерфейс
по USB (порт 80) выключен в настройках. Поэтому на rM2 всё кладём сами по
SSH прямо в `~/.local/share/remarkable/xochitl`:

- **EPUB или PDF** - три файла с новым UUID: `<uuid>.epub` (или `.pdf`) как
  есть; `<uuid>.content` с `{"fileType": "epub"}` (или `"pdf"`, полный
  вид - в «Книга для планшета» ниже);
  `<uuid>.metadata` с `"type": "DocumentType"`, `"parent": "<uuid папки>"`,
  `"visibleName"`, `"new": true`, `createdTime`/`lastModified` в мс строкой.
  Остальное (`.local`, `.pagedata`, разметку EPUB) xochitl достраивает сам;
  ругань в журнале про отсутствующий `.pagedata` безвредна.
- **Папка** - `New-RemarkableCollection -Name X -Parent Alex` работает (она
  по SSH), либо руками пара `<uuid>.metadata` (`"type": "CollectionType"`) и
  `<uuid>.content` с `{"tags": []}`.
- **Перенос** - замена `parent` в `.metadata` документа.
- После любой правки `systemctl restart xochitl`, иначе интерфейс не видит.
- **rM2 синхронизируется с облаком reMarkable (служба `rm-sync`).** Стёртые
  через `rm` файлы облако тут же возвращает: 29 ноября так получилось по две
  копии каждой книги. Удалять только правкой `.metadata`: `"parent":
  "trash"` и свежий `lastModified` (мс строкой), потом рестарт - удаление
  уедет в облако, корзину Мастер чистит сам. Замена документа - новый
  документ плюс старый в корзину, а не перезапись файлов.
- Сверка - `Get-RemarkableDocument -Collection 'Alex/...'` (по SSH).

Папки в корне по людям (Alex, Ivan, Liza, Matthew, Nina); всё Мастера
кладётся в **Alex** (`a496e4bd-b8fb-4aa6-a028-16817ddafb36`). Что там лежит:
«Сенека», «Логика Гегеля», «Марк Аврелий» (29 ноября, 12 книг), «Цицерон»
(30 ноября, деревом: Философия, Об ораторском искусстве, Речи, Письма),
«Девиация Аллана»,
Oscilograph, DM Guide и DM Workbook, две книги Сальватори, «WSTS 2026»
(2 декабря, 50 материалов конференции деревом по темам, EPUB и PDF). 27 ноября
документы из архива Paper Pro скопированы в `xochitl` с теми же UUID, у
верхних поменян `parent`.

Чем копировать на rM2 (выяснено 27 ноября, на ошибках):
- **`/tmp` - оперативная память, 500 МБ.** Архив больше этого через
  `/tmp` не пройдёт: scp упрётся в 100%, не скажет об ошибке и будет
  висеть. Пишем сразу на место потоком:
  `type up.tar | ssh root@10.11.99.1 "cd .../xochitl && tar -xf -"`
  (через `cmd /c`, чтобы PowerShell не трогал двоичный поток).
- Оборванный scp на планшете держит удалённый файл открытым, и память не
  освобождается, пока его не убить: `ps | grep "[s]cp -t"`, `kill <pid>`.
  `pkill` в busybox нет.
- Прежде чем заливать документ из архива, смотреть, нет ли его на rM2
  под другим именем и UUID: Гегель там уже лежал как «Конспект. ...» и
  «Логика. ...».
- Новая папка и перенос - см. выше. Несколько документов разом - собрать
  их файлы в tar и пролить одним потоком.

### Книга для планшета, по шагам
Так 29 ноября собран «Марк Аврелий», и Мастер его принял. Образец вёрстки -
«Сенека»: её Мастер одобрил на планшете, новые книги делаются как она.

1. **Скрипт-сборщик.** Своя книга - свой скрипт в `Tools\Remarkable`:
   скачать текст, разобрать на главы, сверстать. Готовые образцы:
   - `Tools\Remarkable\marcus-aurelius.py` - «Размышления» Марка
     Аврелия, пер. А. К. Гаврилова, 12 книг с ancientrome.ru
     (`antlitr/mark-aur/libNN.htm`). Без ключей собирает EPUB, с `--pdf` -
     PDF; папка `--out`, по умолчанию `%TEMP%\marcus\out`;
   - `Tools\Remarkable\cicero.py` - Цицерон с ancientrome.ru целиком
     (страницы `t.htm?a=<id>`): трактаты, речи по хронологии, около 930 писем
     пачками по годам; на выходе дерево папок для `upload_tree`. На rM2 -
     `Alex/Цицерон`;
   - `Tools\OneOff\seneca-letters.py` - письма Сенеки к Луцилию, им собрана
     «Сенека» в 2026-м (EPUB).
   Шрифт и вёрстка PDF лежат в `Tools\Remarkable\booklib.py` (`render_pdf`):
   новый сборщик готовит HTML тела книги и зовёт его, а свой пишет только
   разбор источника. `render_pdf` кладёт в PDF оглавление по заголовкам h1,
   h2, h4 и урезает шрифт до использованных букв (без этого PDF весит
   мегабайт). `upload_tree` заливает на планшет дерево папок с PDF и EPUB
   разом: `folder=` заводит сверху коллекцию с этим именем, PDF со
   слайдами (первая страница шире высоты) получают `"orientation":
   "landscape"`, `dry_run=` кладёт tar в файл вместо заливки, чтобы сверить.
   Страницы `t.htm` у ancientrome.ru устроены одинаково (текст в
   `div.otext`, примечания в `div.prim`, стихи таблицами), образец их
   разбора - `cicero.py`.
   **ancientrome.ru банит за частые запросы:** 30 ноября после четырёх
   потоков страницы `t.htm` стали приходить пустыми (200 и 0 байт) больше
   чем на полчаса, главная при этом открывалась. Качать в один поток с
   паузой в несколько секунд, страницы кэшировать, пустой ответ считать
   отказом, а не текстом. Бан длился больше шести часов. Обход - веб-архив:
   `https://web.archive.org/web/2026id_/<адрес страницы>` отдаёт исходный
   HTML ближайшего снимка. Свежий снимок бывает пустым (архив сам ловил бан),
   тогда список снимков даёт CDX (`web.archive.org/cdx/search/cdx?url=...
   &output=json&filter=statuscode:200`), и берётся самый большой. Снимки
   2015-2018 годов размечены по-старому (атрибуты без кавычек, `&shy;`,
   примечания абзацами `<p><sup><a name="nN">`), а иногда хранятся в gzip;
   `cicero.py` понимает оба вида.
2. **Файл на книгу или письмо**, большое собрание - подпапками по разделам
   и многотомным трактатам, чтобы по планшету было удобно ходить. Имя
   «NN - заголовок»: номер арабскими
   цифрами с нулём, чтобы на планшете шло по порядку (римские сортируются
   неправильно), заголовок короткий, словами самого перевода. Стихи и
   таблицы в источнике проверять глазами: на ancientrome.ru стихи бывают
   свёрстаны таблицей и без починки рассыпаются (у Марка VII.38, 40, 41,
   50).
3. **Вёрстка - как у Сенеки:** абзац с красной строкой без отбивки, по
   ширине; заголовок жирный по центру, под ним подзаголовок курсивом;
   стихи слева с отступом. Примечания переводчика - прямо в тексте на месте
   сноски, курсивом в квадратных скобках (курсив внутри примечания прямой):
   Мастеру так удобнее, чем листать к концу. Шрифт Noto Serif, кегль 12,1 пт, шаг строки
   16,5 пт, страница 445×594 пт (3:4, как экран), поля 31,7 пт и ещё 8 пт
   справа. Эти числа сняты с PDF «Сенеки», а не придуманы.
4. **Формат - готовый PDF, а не EPUB.** Шрифт EPUB выбирает прошивка, а не
   книга: при первом открытии xochitl сам перегоняет EPUB в `<uuid>.pdf`.
   Paper Pro 3.29 рисует Times New Roman как Noto Serif, rM2 3.30 - как EB
   Garamond, мельче и другой формы; вшитый в EPUB `@font-face` rM2
   игнорирует. «Сенека» на rM2 выглядит как надо только потому, что её PDF
   свёрстан ещё на Paper Pro. Свой PDF (`fitz.Story`, шрифт подключён через
   `@font-face` из `%LOCALAPPDATA%\Roll\fonts\NotoSerif`, лицензия OFL)
   выглядит одинаково на обоих планшетах. Шрифтов нет - скачать Noto Serif
   Regular, Italic, Bold, BoldItalic с Google Fonts в эту папку.
5. **Проверка до заливки - глазами.** Отрисовать страницу своей книги рядом
   со страницей «Сенеки» (`get_pixmap`, одна картинка на две страницы) и
   сравнить кегль и плотность. PDF «Сенеки» берётся с rM2: найти UUID по
   `visibleName` в `.metadata`, забрать `<uuid>.pdf` через `scp -O`.
   Шрифт и кегль любого PDF показывает fitz `get_text('dict')`.
6. **Заливка** - по SSH, как выше: на книгу три файла, все книги в один tar,
   одним потоком, потом `systemctl restart xochitl`. Для PDF:
   - `.content`: `{"fileType": "pdf", "coverPageNumber": 0, "orientation":
     "portrait", "pageCount": N, "extraMetadata": {}, "margins": 0,
     "textScale": 1}`;
   - `.metadata`: `"type": "DocumentType"`, `"parent"` - UUID папки,
     `"visibleName"` - имя без `.pdf`, `"new": true`, `"synced": false`,
     `"metadatamodified": true`, `createdTime` и `lastModified` в мс строкой.
7. **Прежнюю версию - в корзину**, не стирать: `"parent": "trash"` и
   свежий `lastModified` в её `.metadata`, иначе облако вернёт дубли.
8. **Сверка:** по `.metadata` в папке ровно по одному документу на книгу.
   Последнее слово за Мастером: попросить открыть первую книгу и сказать,
   тот ли шрифт. Готовые файлы класть и в `Downloads\<название>`.

Что не помогает, проверено 29 ноября, повторять не надо: вшивать шрифт в
EPUB; править в `.content` EPUB настройки чтения (`margins`, `lineHeight`,
`textScale`, `fontName`) - они двигают поля и интервал, но шрифт остаётся
EB Garamond.

Экраны для вёрстки документов, оба 4:3:

| | пикселей | ppi | рабочая область |
|---|---|---|---|
| Paper Pro, 11,8" цвет | 2160×1620 | 229 | ~240×180 мм |
| reMarkable 2, 10,3" ч/б | 1872×1404 | 226 | ~210×158 мм |

Документ под Paper Pro на rM2 ужимается примерно в 0,88 раза по
стороне, и цвет становится серым: цветные пометки и выделения надо
различать не только цветом.

## Новый Paper Pro на 3.30 (10 декабря 2026)
Замена по гарантии пришла с прошивкой 3.30.0.117. Как ставили:

- **Режим разработчика:** Settings - General - Software - Advanced -
  Developer mode. На экране «press the power button twice» одной пары
  нажатий не хватило: планшет перезагружался обычным, с PIN. Сработало «два
  раза, пауза, ещё два раза». Пароль SSH - Help - About - Copyrights and
  licenses, пресеты `RM Paper Pro` (кабель) и `RM Paper Pro Wi-Fi`
  (192.168.50.188), SSH по Wi-Fi включён `rm-ssh-over-wlan on`.
- **Vellum:** bootstrap из README github.com/vellum-dev/vellum-cli, со
  сверкой sha256 оттуда же. `xovi-extensions` теперь пустая обёртка:
  `qt-resource-rebuilder`, `qt-command-executor`, `xovi-message-broker`
  ставятся отдельно. После `vellum add xovi ...` (он перемонтирует `/` и
  `/etc`) SSH и по кабелю, и по Wi-Fi рвал соединение на входе; лечилось
  перезагрузкой планшета.
- **hashtab:** `~/xovi/rebuild_hashtable` ждёт Enter (`printf '\n' |`) и PIN
  на самом планшете; файл появляется после PIN. Строка «Hashtab saved» есть
  и в шапке скрипта - успех проверять по файлу. Для канваса после этого
  `$IMG_VERSION` из `/etc/os-release` пишется в `hashtab.os`.
- **Моды Vellum на 3.30 не дают ничего, кроме XOVI** («No version compatible
  with OS 3.30.0.117»), ставим только свои. `ghostbuster-everywhere` и
  `sleep-rotate` сошлись по hashtab как есть. `touch-lock` и `tap-page-turn`
  переписаны: панель переехала из `Toolbar.qml` (корень `FocusScope`) в
  `ToolbarItem.qml` (корень `Toolbar`), место считается от `root.length`,
  у кнопки нет свойства `toolbar`, а `type` только для чтения. Пункты меню
  для тесной панели пока не перенесены. Исходники - `.qmd.in` рядом.
- `ghostbuster-automated` и GhostBuster Reloaded на новый экран не ставили:
  гоустинга у него нет, нужен только ручной рефреш пятью пальцами.
- **Документы:** облако вернуло на новый все 699 документов старого. С rM2
  (папка Alex) перенесено то, чего в облаке не было, сравнением по UUID с
  бэкапом старого Paper Pro: новые документы и папки - как есть, с теми же
  UUID, верхние папки в корень; изменённые (новые страницы рукописи) - поверх,
  только если версия на новом совпадает с бэкапом байт в байт. Метаданные:
  свежий `lastModified`, `modified`/`metadatamodified` true, `synced` false.
  Заливка одним tar при остановленном xochitl. Перед этим полная копия
  `xochitl` нового - `Downloads\remarkable-backup-2026-12-09-rmpp`.

### Как пробовать свой мод, не роняя интерфейс
Ошибка QML в моде (неизвестный тип, присвоение свойству только для
чтения) не видна при загрузке мода: `qmldiff` наложил его, «Loading file»
есть, ошибок нет. Интерфейс падает позже, когда строит экран с изменённым
файлом, обычно главный экран после PIN, - и падает целиком, по кругу. 10
декабря так `type:` у кнопки уронил интерфейс трижды подряд. Поэтому:

1. На ноутбуке: `python Tools\Remarkable\check-qmd.py <мод.qmd.in> <qrc
   прошивки>` - свойства, которые мод задаёт типам прошивки, а сама прошивка
   нигде не задаёт. Замечания на стандартные типы Qt
   (`MultiPointTouchArea`) проверять по `libQt6Quick.so` планшета. Потом
   `encode-qmd.py` (нет имени в hashtab - не соберёт) и `decode-qmd.py`.
2. На планшете сторож `Tools\Remarkable\trial-guard.sh` (лежит в
   `~/xovi/trial-guard.sh`): `systemctl reset-failed xochitl; setsid
   ~/xovi/trial-guard.sh 900 &`, потом `setsid ~/xovi/start &`. Если интерфейс
   перезапустился (упал), сторож через 2 с снимает моды и поднимает чистую
   прошивку; без `rm /tmp/mod-trial` за 15 минут - тоже. Итог в
   `/tmp/mod-trial.result`: crash, timeout или accepted.
3. Мастер вводит PIN, пока журнал открыт: `journalctl -u xochitl` - ищем
   `unavailable`, `Invalid property`, `ReferenceError`. Только потом проверка
   руками и `rm /tmp/mod-trial`.

Канвас roll-mods пока хеши своих модов не сверяет и пишет «совместим»
всегда; перед установкой с канваса - шаг 1.

## Выход из режима разработчика
Сброс к заводским настройкам режим разработчика не снимает. Выходят из него
только восстановлением прошивки (support.remarkable.com, «Software
recovery»), 27 ноября 2026 так готовили планшет к замене:

1. Планшет на кабеле, на ноутбуке открыто приложение reMarkable (winget
   `reMarkable.reMarkableCompanionApp`, в нём `rm_recover.exe`).
2. Держать кнопку питания 30 секунд, не отвечая на окно «Do you want to
   turn off»; отпустить; нажать и держать 3 секунды. Экран застывает на
   последней картинке, подтверждения нет. Вошёл ли он, видно в Windows:
   USB-устройство `VID_1FC9&PID_0134`.
3. В приложении: боковое меню, Settings → Help → Recovery → Start recovery →
   Factory reset. Во время прошивки устройство становится `VID_2EDD&PID_0131`,
   полоса прогресса первые минуты стоит; всё заняло около трёх минут.

Полная копия `/home/root` перед сбросом лежит в
`Downloads\remarkable-backup-2026-11-26` (tar, README внутри).

## Копии модов
Расшифровка: `Remarkable\mods\decoded` — те же моды с именами вместо
хешей и шапкой «что делает» по-русски. Папка в `.gitignore`: в ней
открытым текстом куски кода прошивки, которые авторы модов прятали
хешами. Собирает её `Tools\Remarkable\decode-qmd.py <папка с hashtab>
<папка модов>`; заодно печатает хеши, которых нет в прошивке, — первая
проверка совместимости после обновления (но не последняя, см. выше).
Повторный прогон затирает шапки, их держать в копии.

`Remarkable\mods` в корне Roll - файлы `.qmd` в том виде, как они стояли
на планшете 26 ноября: посмотреть, сравнить с обновлением, вернуть руками
(`scp -O` в папку qt-resource-rebuilder и `start`). Это чужой код под
GPL/MIT, авторы и лицензии - в шапке каждого файла. Свои моды кладутся
рядом в отдельную папку со своим `LICENSE`, а не правкой чужих: правку
чужого `.qmd` затрёт следующий `vellum upgrade`. Канвас показывает такую
папку в группе «Сторонние» и ставит её `.qmd` копией.

## Исходники интерфейса и события
Интерфейс написан на QML, исходники вшиты в `/usr/bin/xochitl` ресурсами
Qt (сжаты zstd). Вытащить всё - QML, иконки, картинки:

```powershell
scp -O root@<адрес>:/usr/bin/xochitl <папка>\xochitl
python Tools\Remarkable\extract-qrc.py <папка>\xochitl <папка>\qrc-<прошивка>
```

Нужен `pip install zstandard`. На 3.29.1 выходит 1036 файлов, из них 606
QML и 278 иконок в `ark\icons`. Это код reMarkable: класть в папку сессии,
не в репозиторий. Устройство формата - в шапке скрипта.

Событие для мода - любой сигнал или функция в этих QML: `on<Свойство>Changed`
у видимости, загрузки, текущей страницы, `onOpened`, `onClosed`,
`onStrokeCompleted`. Мод вклеивается в файл через qmldiff (`AFFECT <путь>`,
`TRAVERSE`, `INSERT`/`REBUILD`/`REPLACE`), обычно так: таймер на 250-400 мс
и `Connections` или `REBUILD` обработчика, который перезапускает таймер;
по таймеру - `EPFramebuffer.clearGhosting()` (нужен `IMPORT com.remarkable`).
Таймер нужен, чтобы перерисовать после того, как экран дорисовался.
Имена в моде пишутся хешами из `hashtab`. Свой мод пишут открытым
текстом в `<имя>.qmd.in` рядом с готовым: имена прошивки в тех же скобках
(`[[Имя]]`, `~&имя&~`), свои новые имена (id таймеров, свойства) без скобок.
Готовый `.qmd` собирает `python Tools\Remarkable\encode-qmd.py <hashtab>
<имя>.qmd.in <имя>.qmd`; имени, которого нет в таблице, он не пропустит.
Правят только `.qmd.in`. `console.log("...")` в обработчике пишет в журнал
`journalctl -u xochitl`: так видно, какое событие сработало. Комментарий `;`
допустим только вне фигурных скобок `INSERT { }` / `REPLACE ... WITH { }`:
внутри это уже код QML, и qmldiff падает с «expected item assignment value
token». Проверять журнал после каждой установки: ошибка разбора не роняет
интерфейс, мод просто молча не встаёт.

Прошивка сама сообщает своему объекту `GhostBuster` о части событий
(`ghostBuster.viewChange(GhostBuster.<событие>)`): `SettingsOpened`
(`qml\device\view\settings\Settings.qml`, `onOpened`), `SettingsClosed`
(`xofm\modules\settings\qml\SettingsWindow.qml`), `DocumentViewDialogOpened`
и `...Closed` (`DocumentView.qml`), `ShareByEmail...`, `SplashScreenClosed`,
`Setup...`. Способы перерисовки: `ghostBuster.forceClearNow(причина)`,
`userRequestedClear`, `retailRefresh`, `EPFramebuffer.clearGhosting()`,
`EPFramebuffer.scheduleGhostRemoval()`.

Где что искать под жалобы Мастера (26 ноября):

| Симптом | Файл | Зацепка |
|---|---|---|
| след после входа в настройки | `qml\device\view\settings\Settings.qml` | `function onOpened` |
| первая отрисовка библиотеки после PIN | `qml\device\view\main\MainView.qml` | `root.passcodeHandler.userLocked` стал `false`: сразу после PIN. Библиотека дорисовывается секунд через 8, её ловит `Navigator.qml` по первому `activeFocus` после пробуждения (`BatteryManager.onDisplayStateChanged`). `UnlockWindow.qml` `onVisibleChanged` не срабатывает |
| закрытие документа, возврат в папку | `qml\device\view\main\MainView.qml` | `root.documentViewActive` стал `false`. `Navigator.visible` = `!userLocked && !documentLoaded`, поэтому переходы по папкам внутри библиотеки это свойство не трогают |
| Filters и сортировка (Relevance) в поиске | `qml\device\view\syncserviceexplorer\ExplorerSearch.qml` | `searchFilterDropdown.isOpen` и `sortDropdown.isOpen`, корень `FocusScope#search`. Сортировка в папках библиотеки - другой `SortDropdown` в `ExplorerHeader.qml`, его не трогали |
| выход из поиска в библиотеку | `qml\device\view\navigator\Navigator.qml` | `Connections` на синглтон `ViewManager`, `onActiveViewChanged`: был `ViewManager.View.Search`, стал другой вид. Переходы между папками вид не меняют |
| след значка ожидания | `qml\device\ui\controls\Loading.qml` | `function hide`, если `visualRoot.visible`: точки успели нарисоваться. Ловить `isBusy`/`isLoading` в `DocumentView` нельзя - они меняются при каждом открытии, даже без значка |
| след значка ожидания при открытии PDF | `qml\device\view\documentview\DocumentView.qml` | `Loading { id: loadingIndicator }`, видим при `isBusy`; ловить `onVisibleChanged` в `false` |
| значки батареи, зарядки, синхронизации вверху справа не перерисовались в библиотеке | `qml\device\view\navigator\ContentHeader.qml` (`statusIndicators`), `Navigator.qml` | `Navigator` `onVisibleChanged` в `true` |
| следы после ластика | `qml\device\view\documentview\DeviceSceneView.qml` | `onStrokeCompleted`, после `eraseWithLine` |
| смена папки, раздела | `Navigator.qml` | `explorer.onCurrentFolderIdChanged`, `_sidebar.onActiveViewChanged` |
| закрытие диалога в документе | `DocumentView.qml` | `handleDialogGhosting(false)` |

## Свои моды
Пишем свои, когда чужой мод неудобен или Vellum отстаёт с новой
прошивкой на месяцы. Лежат в `Remarkable\mods\own\<имя>\<имя>.qmd` рядом
со своим `LICENSE`; имя через дефис, как у пакетов Vellum. Канвас
показывает их первой группой «Свои».

### Жест пятью пальцами
`ghostbuster` из Vellum вешает фильтр в зону жестов документа
(`SceneViewGestures`) и работает только в открытом документе.
`ghostbuster-global` из Reloaded вешает его в общее окно жестов и работает
в библиотеке и настройках, а в документе нет: касания там перехватывает
зона документа, до общего окна они не доходят. Перерисовывают они
по-разному: `ghostbuster` через `ghostBuster.forceClearNow`,
`ghostbuster-global` через `EPFramebuffer.clearGhosting()`; второй, на
глаз Мастера, чище.

### ghostbuster-everywhere
`Remarkable\mods\own\ghostbuster-everywhere\ghostbuster-everywhere.qmd` -
наш мод: оба фильтра в одном файле (зона документа и общее окно), оба
перерисовывают через `clearGhosting()`. Ставится вместо пары
`ghostbuster` + `ghostbuster-global`, вместе с ними не ставить.

### tap-page-turn
`Remarkable\mods\own\tap-page-turn\tap-page-turn.qmd` - тап по левой или
правой четверти экрана ниже верхней трети листает назад или вперёд;
длинную страницу сначала прокручивает, тап по тексту не перехватывает.
Когда панель скрыта (`!toolbar.expanded`), работает всегда. Когда
показана, работает, только если включена кнопка-книга
(`toolbar.rollTapTurn`): со стрелкой ↔ - листает, без стрелки - нет.
Кнопка, пункты меню на тесной панели и поправка счёта инструментов
взяты из touch-lock, иконки в `assets`. Состояние кнопки живёт в памяти
панели, на диск не пишется.
Склейка двух модов ingatellent (`scrollScreenUpOrDown.qmd` и
`tapToChangeViewOrPage.qmd`, папка 3.29 их репозитория) в один файл:
лежит в корне qt-resource-rebuilder, загрузчик `_ingatellent.qmd` ему не
нужен. Вместе с пакетами `tap-to-change-view-or-page` и
`scroll-screen-up-or-down` не ставить, иначе тап сработает дважды.

Склеен свой, потому что Vellum отдаёт моды под новую прошивку с
опозданием в месяцы. После обновления прошивки: взять файлы из папки
новой прошивки в github.com/ingatellent/xovi-qmd-extensions (или из
`vellum` на другом планшете), склеить в том же порядке, проверить хеши по
свежему `hashtab` и поставить с канваса.

### touch-lock
`Remarkable\mods\own\touch-lock\touch-lock.qmd` - копия `touchLock.qmd`
из Vellum (версия под 3.29) со своими иконками: тонкий открытый замок с
откинутой вбок дужкой и жирный закрытый. Свойства и кнопка переименованы
с префиксом `roll` (`rollTouchLocked`), поэтому с пакетом `touch-lock`
они не конфликтуют. Но если стоят оба, на панели появятся две кнопки.

Иконки лежат в `assets` рядом с `.qmd`. Канвас копирует папку `assets`
любого своего мода в `/home/root/xovi/exthome/own-assets/<папка мода>`, а
мод ссылается на файлы голым путём `/home/root/...`. Иконку панели грузит
`ark Icon` через `ArkImageDataProvider`: `qrc:` он понимает, а `file:///`
нет, в журнале тогда `Could not find "file:///..."` и кнопки не видно
вовсе. Перекрашивает он сам. Канвас сравнивает и `.qmd`, и файлы `assets`:
правка одной иконки тоже даёт «обновить».

Иконки рисуются в языке прошивки (`qrc-3.29.1\ark\icons`, 276 штук): только
заливка, ни одного `stroke`, холст 48×48, линия 3, углы прямые, концы
обрублены, и один скруглённый внутренний угол как «тень» (у замка слева
сверху, у страницы снизу). Тонкие обводки на планшете выходят заметно
тоньше родных. Удобнее всего собирать из родных деталей: замок touch-lock -
`padlock` (закрытый с залитым корпусом, открытый с дужкой, повёрнутой на
35° вокруг левой ножки), книга tap-page-turn - контур `open_book` без
корешка со стрелками из `go_to_page`.

## GhostBuster Reloaded
Не из Vellum: github.com/pfjarschel/remarkable-paperpro-ghostbuster-reloaded,
копия в `Remarkable\mods\ghostbuster-reloaded`. Делает полное обновление
экрана сам: на перелистывание и переход по папкам (`page`), на настройки
(`settings`), после ластика (`eraser`), жест пятью пальцами (`global`; у нас
уже есть свой `ghostbuster.qmd` из Vellum с тем же жестом, второй не ставить).

Собран под прошивку 3.28.0.169. Совместимость с нашей проверяется так: все
числа `[[...]]` и `~&...&~` из `.qmd` должны найтись в `hashtab` планшета
(формат: 8 байт хеша big-endian, 4 байта длины, имя). На 3.27.3 сошлись
`page`, `eraser`, `global`; в `settings` нет одного хеша, его не ставить.

Совпадение хешей не гарантирует работу: на 3.27.3 `page` вешал интерфейс
сразу после ввода PIN, и экран PIN возвращался по кругу. Снят через
полчаса. Пробовать снова только на прошивке, под которую собран модуль.

26 ноября поставлен только `ghostbuster-page.qmd`: `scp -O` в папку
qt-resource-rebuilder и `start`. Перед этим папка целиком скопирована в
`/home/root/xovi/backup-2026-11-26`. Откат: удалить
`ghostbuster-page.qmd` и `start`. Ssh-сессия с `start` может не закрыться
сама; проверять по `pidof xochitl` и `LD_PRELOAD` в его environ.

У `xochitl.service` стоит `StartLimitBurst=4` за `StartLimitIntervalSec=600`:
пятый перезапуск интерфейса за 10 минут systemd отклоняет
(`start-limit-hit`), и планшет уходит в перезагрузку, похожую на сон.
26 ноября так и вышло после пяти применений подряд. Это защита от петли
падений, отключать её нельзя. Канвас перед своим перезапуском обнуляет
счётчик (`systemctl reset-failed xochitl`), только если за 10 минут
интерфейс ни разу не упал сам (`Main process exited` в журнале); иначе
не трогает, и защита срабатывает как задумано.

Почему, скорее всего, вешал: мод зовёт `ghostBuster.forceClearNow(...)`,
метод встроенного объекта GhostBuster прошивки, и вставляет код после
строки `pageLabelTimer.restart();` в `DocumentView.qml`. Если в 3.27 нет
метода или строки, ломается сборка экрана библиотеки, а он грузится сразу
после PIN. Хеши такое не ловят.

### Пробовать новый мод только с автооткатом
Окирпичить так нельзя: моды лежат в `/home/root`, системный раздел не
меняется. Худшее — интерфейс падает по кругу. Перед пробой на планшете
заводится таймер, который сам снимает мод, если его не отменили:

```sh
Q=/home/root/xovi/exthome/qt-resource-rebuilder; M=ghostbuster-page.qmd
touch /tmp/mod-trial
END=$(( $(date +%s) + 180 ))
setsid sh -c "while [ \$(date +%s) -lt $END ]; do sleep 5; done; [ -f /tmp/mod-trial ] && mv $Q/$M /home/root/xovi/disabled/ && /home/root/xovi/start" </dev/null >/dev/null 2>&1 &
```

Срок считается по часам, а не одним `sleep 180`: планшет между касаниями
уходит в автосон, `sleep` во сне стоит, и трёхминутный таймер 26 ноября
опоздал больше чем на минуту. После сна цикл замечает, что срок вышел, и
откатывает сразу.

Затем мод кладётся и делается `start`. Мастер за три минуты проверяет вход
по PIN и пару страниц; если всё хорошо, `rm /tmp/mod-trial`, и таймер
ничего не делает. Не ответил, отвалился Wi-Fi, интерфейс в петле — через
три минуты мод уходит сам. Запасные пути: перезагрузка долгим нажатием
питания (после неё XOVI не стартует до тройного нажатия) и SSH по кабелю
на 10.11.99.1, который работает при любом состоянии интерфейса.
