// Логика пульта Roll. extension.mjs перечитывает этот файл при каждом его
// изменении, поэтому правки здесь подхватываются без перезапуска сессии.
// Каждый обработчик получает ({ session, body }).
import { connect } from "node:net";
import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Модуль лежит двумя уровнями выше: Roll\Tools\Panel\logic.mjs.
const ROLL = join(dirname(realpathSync(fileURLToPath(import.meta.url))), "..", "..", "Roll.psd1");
const DICTATION_DIR = join(process.env.LOCALAPPDATA ?? "", "Roll", "dictation");
const DICTATION_LOG = join(DICTATION_DIR, "dictation.log");
const DICTATION_STATE = join(DICTATION_DIR, "state.json");
// Очистка истории не трогает лог: он нужен для отладки. В файл пишется
// момент очистки, и всё, что раньше, пульт больше не показывает.
const CLEARED = join(DICTATION_DIR, "history-cleared.txt");
const WINAMP_PORT = 8731;
const WINAMP_URL = `http://127.0.0.1:${WINAMP_PORT}/`;
const WINAMP_LOG = join(process.env.LOCALAPPDATA ?? "", "Roll", "winamp-start.log");

export class PanelError extends Error {
    constructor(code, message) { super(message); this.code = code; }
}

// Ошибка уходит в stderr одним текстом исключения: иначе pwsh рисует её
// рамкой "Line | ~~~" с ANSI-цветом, и на странице это выглядит кракозябрами.
// PlainText включается только для ошибки: на обычном выводе он срезал бы
// цвета бросков, по которым пульт красит криты и промахи.
function pwsh(command, timeout = 240_000) {
    return new Promise((resolve, reject) => {
        execFile("pwsh.exe", ["-NoProfile", "-NonInteractive", "-Command",
            "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); " +
            `try { ${command} } catch { $PSStyle.OutputRendering = 'PlainText'; ` +
            "[Console]::Error.WriteLine($_.Exception.Message); exit 1 }"],
            { windowsHide: true, timeout, encoding: "utf8" },
            (error, stdout, stderr) => {
                if (error) reject(new Error((stderr || error.message).replace(/\x1b\[[0-9;]*m/g, "").trim()));
                else resolve(stdout.trim());
            });
    });
}

const roll = (command, timeout) => pwsh(`Import-Module '${ROLL}'; ${command}`, timeout);

async function processes() {
    const json = await pwsh(
        "Get-CimInstance Win32_Process -Filter \"Name like 'python%'\" | " +
        "Where-Object { $_.CommandLine -match 'ptt\\.py|tagger\\.py' } | " +
        "Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress", 30_000);
    if (!json) return [];
    const list = JSON.parse(json);
    return Array.isArray(list) ? list : [list];
}

// Голый TCP вместо fetch: undici падал с assert на ответах этого сервера
// и ронял процесс расширения целиком.
function portUp(port) {
    return new Promise((resolve) => {
        const socket = connect({ host: "127.0.0.1", port });
        const done = (ok) => { socket.destroy(); resolve(ok); };
        socket.setTimeout(1500, () => done(false));
        socket.once("connect", () => done(true));
        socket.once("error", () => done(false));
    });
}
const winampUp = () => portUp(WINAMP_PORT);
// ptt.py держит этот порт, чтобы не запуститься дважды, и отвечает на стук.
// Опрос статуса раз в пять секунд идёт стуком, а не processes(): тот
// запускает pwsh с WMI-запросом и заметно грузит процессор.
const DICTATION_PORT = 47811;
const dictationUp = () => portUp(DICTATION_PORT);

async function clearedAt() {
    try { return (await readFile(CLEARED, "utf8")).trim(); } catch { return ""; }
}

// Распознанные фразы из лога диктовки, новые сверху.
export async function phrases(limit = 300) {
    const found = [];
    const since = await clearedAt();
    try {
        const lines = (await readFile(DICTATION_LOG, "utf8")).trimEnd().split(/\r?\n/);
        for (let i = lines.length - 1; i >= 0 && found.length < limit; i--) {
            const m = lines[i].match(/^(\S+) (\d\d:\d\d:\d\d),\d+ ([\d.]+)s audio -> ([\d.]+)s: (.*)$/);
            if (!m || !m[5].trim()) continue;
            if (`${m[1]} ${m[2]}` <= since) break;
            found.push({ date: m[1], time: m[2].slice(0, 5), audio: +m[3], took: +m[4], text: m[5] });
        }
    } catch { /* лога ещё нет */ }
    return found;
}

// Текущая стадия диктовки из state.json, который пишет ptt.py.
export async function dictationState() {
    try { return { ...JSON.parse(await readFile(DICTATION_STATE, "utf8")), now: Date.now() / 1000 }; }
    catch { return { stage: "", now: Date.now() / 1000 }; }
}

// Громкость звуков начала и конца записи, доля от системных Speech On/Off.
// ptt.py перечитывает файл перед каждым звуком; без файла действует его
// --chime-volume, то же значение по умолчанию.
const CHIME_VOLUME = join(DICTATION_DIR, "chime-volume.txt");
const CHIME_DEFAULT = 0.1;
const SPEECH_ON = join(process.env.SystemRoot ?? "C:\\Windows", "Media", "Speech On.wav");

export async function chimeVolume() {
    try {
        const v = parseFloat(await readFile(CHIME_VOLUME, "utf8"));
        return { volume: Number.isFinite(v) ? v : CHIME_DEFAULT };
    } catch { return { volume: CHIME_DEFAULT }; }
}

export async function setChimeVolume(value) {
    const v = Math.round(Math.min(1, Math.max(0, +value || 0)) * 1000) / 1000;
    await mkdir(DICTATION_DIR, { recursive: true });
    await writeFile(CHIME_VOLUME, String(v), "utf8");
    return { volume: v };
}

// Системный Speech On.wav для пробы громкости на странице: она сама
// умножает его на громкость ползунка, так же как ptt.py.
export async function chimeSample() {
    return { wav: (await readFile(SPEECH_ON)).toString("base64") };
}

// Движок распознавания: whisper или gigaam, см. Start-Dictation -Engine.
// Выбор лежит в engine.txt, а GigaAM предлагается, только если
// Install-Dictation -GigaAM поставил её в venv.
const ENGINE = join(DICTATION_DIR, "engine.txt");
const ENGINES = ["whisper", "gigaam"];
const GIGAAM_PACKAGE = join(DICTATION_DIR, "venv", "Lib", "site-packages", "gigaam");

export async function dictationEngine() {
    let engine = "whisper";
    try {
        const saved = (await readFile(ENGINE, "utf8")).trim();
        if (ENGINES.includes(saved)) engine = saved;
    } catch { /* файла нет - Whisper */ }
    let gigaam = false;
    try { gigaam = (await stat(GIGAAM_PACKAGE)).isDirectory(); } catch { /* не поставлена */ }
    return { engine, available: gigaam ? ENGINES : ["whisper"] };
}

// Смена движка: при запущенной диктовке - перезапуск с новым, иначе только
// запись выбора для следующего запуска.
export async function setDictationEngine(value) {
    if (!ENGINES.includes(value)) throw new PanelError("bad_engine", `Нет такого движка: ${value}`);
    if (await dictationUp()) {
        await roll(`Stop-Dictation | Out-Null; Start-Dictation -Engine ${value} | Out-Null`);
    } else {
        await mkdir(DICTATION_DIR, { recursive: true });
        await writeFile(ENGINE, value, "ascii");
    }
    return { ...(await dictationEngine()), ...(await status()) };
}

export async function clearPhrases() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
        `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    await writeFile(CLEARED, stamp, "utf8");
    return { cleared: stamp };
}

export async function status() {
    const [dictation, winamp, last] = await Promise.all([dictationUp(), winampUp(), phrases(1)]);
    return {
        dictation,
        winamp,
        winampUrl: WINAMP_URL,
        // По метке последней фразы страница понимает, что пора обновить журнал.
        lastPhrase: last[0] ? `${last[0].date} ${last[0].time} ${last[0].text}` : "",
    };
}

export async function startDictation() {
    await roll("Start-Dictation | Out-Null");
    return status();
}

export async function stopDictation() {
    await roll("Stop-Dictation | Out-Null", 60_000);
    return status();
}

async function startWinampNow() {
    if (!(await winampUp())) {
        // Start-WinampPlaylist держит сервер на переднем плане, поэтому он
        // живёт в отдельном скрытом pwsh, отвязанном от расширения: так
        // страница переживает перезапуск расширения. Запуск идёт через
        // `cmd /c start`: pwsh из Microsoft Store, порождённый напрямую с
        // detached, выходит с кодом 0, не выполнив команду. Перенаправление
        // `*>>` в такой строке тоже ломало запуск, поэтому лог пишет
        // Start-Transcript; хвост лога показывается при ошибке.
        await writeFile(WINAMP_LOG, "", "utf8");
        const command = `Start-Transcript -Path '${WINAMP_LOG}' | Out-Null; Import-Module '${ROLL}'; ` +
            `Start-WinampPlaylist -Port ${WINAMP_PORT} -NoBrowser`;
        const child = spawn("cmd.exe",
            [`/d /s /c "start "" /min pwsh.exe -NoProfile -WindowStyle Hidden -Command "${command}""`],
            { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true });
        child.on("error", (e) => writeFile(WINAMP_LOG, `spawn: ${e.message}\n`, { flag: "a" }));
        child.unref();
        for (let i = 0; i < 40 && !(await winampUp()); i++) {
            await new Promise((r) => setTimeout(r, 500));
        }
        if (!(await winampUp())) {
            let tail = "";
            try { tail = (await readFile(WINAMP_LOG, "utf8")).trim().split(/\r?\n/).slice(-5).join("\n"); } catch { }
            throw new PanelError("winamp_start_failed",
                "Страница Winamp не поднялась за 20 секунд." + (tail ? `\n${tail}` : ` Лог: ${WINAMP_LOG}`));
        }
    }
    return status();
}

async function stopWinampNow() {
    for (const p of await processes()) {
        if (/tagger\.py/.test(p.CommandLine)) {
            await pwsh(`Stop-Process -Id ${p.ProcessId} -Force -ErrorAction SilentlyContinue`, 30_000);
        }
    }
    // Порт освобождается не сразу после Stop-Process. Без ожидания следующий
    // startWinamp видел живой порт умирающего сервера и ничего не запускал.
    for (let i = 0; i < 20 && (await winampUp()); i++) {
        await new Promise((r) => setTimeout(r, 250));
    }
    return status();
}

// Запуск и остановка страницы идут по очереди: два одновременных запуска
// (кнопка и действие агента) иначе поднимали два сервера на одном порту.
let winampQueue = Promise.resolve();
function queued(job) {
    const run = winampQueue.then(job, job);
    winampQueue = run.catch(() => { });
    return run;
}
export const startWinamp = () => queued(startWinampNow);
export const stopWinamp = () => queued(stopWinampNow);
export function openWinampBrowser() {
    spawn("cmd.exe", ["/c", "start", "", WINAMP_URL], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    return status();
}

// Словарь диктовки этой машины, см. Tools\Dictation\dictionary.py. Если
// файла ещё нет, кладём тот же шаблон, что и ptt.py, и открываем в Блокноте:
// .txt у многих открывается чем угодно, а правка здесь - пара строк.
const DICTIONARY = join(DICTATION_DIR, "dictionary.txt");
const DICTIONARY_TEMPLATE = [
    "# Словарь диктовки этой машины, см. Tools\\Dictation\\dictionary.py.",
    "# Строка: как модель пишет слово => как надо. Варианты слева через запятую,",
    "# слова целиком, регистр не важен. ru: или en: в начале - только во фразах",
    "# на этом языке. Правки действуют со следующей фразы.",
    "#",
    "# ru: so, соу, сау => SAW",
    "",
].join("\r\n");

export async function openDictionary() {
    try { await stat(DICTIONARY); } catch {
        await mkdir(DICTATION_DIR, { recursive: true });
        await writeFile(DICTIONARY, DICTIONARY_TEMPLATE, "utf8");
    }
    spawn("notepad.exe", [DICTIONARY], { detached: true, stdio: "ignore" }).unref();
    return { path: DICTIONARY };
}

// Вкладка встроенного браузера приложения. По `#app` страница снимает с себя
// зум приложения и показывается в масштабе 100%, как в обычном браузере.
export async function openWinampTab({ session }) {
    await session.rpc.canvas.open({
        canvasId: "browser",
        instanceId: "roll-winamp",
        input: { url: `${WINAMP_URL}#app`, title: "Плейлист Winamp", placement: { focus: true } },
    });
    return status();
}

// TEXT | roll. Текст уходит в pwsh строкой в одинарных кавычках, поэтому
// подставить в него команду нельзя: кавычки внутри удваиваются.
export async function rollDice(text) {
    const expression = String(text ?? "").trim();
    if (!expression) throw new PanelError("empty", "Пустое выражение.");
    try {
        return { text: expression, output: await roll(
            `try { '${expression.replace(/'/g, "''")}' | roll 6>&1 } ` +
            "catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }", 30_000) };
    } catch (e) {
        return { text: expression, error: e.message.replace(/\x1b\[[0-9;]*m/g, "").trim() };
    }
}

// HTTP-маршруты страницы пульта.
export const routes = {
    "/api/status": () => status(),
    "/api/dictation/start": () => startDictation(),
    "/api/dictation/stop": () => stopDictation(),
    "/api/dictation/log": () => phrases(),
    "/api/dictation/state": () => dictationState(),
    "/api/dictation/clear": () => clearPhrases(),
    "/api/dictation/dictionary": () => openDictionary(),
    "/api/dictation/chime": () => chimeVolume(),
    "/api/dictation/chime/set": ({ body }) => setChimeVolume(body.volume),
    "/api/dictation/chime/sample": () => chimeSample(),
    "/api/dictation/engine": () => dictationEngine(),
    "/api/dictation/engine/set": ({ body }) => setDictationEngine(body.engine),
    "/api/winamp/start": () => startWinamp(),
    "/api/winamp/stop": () => stopWinamp(),
    "/api/winamp/open": () => openWinampBrowser(),
    "/api/winamp/tab": (ctx) => openWinampTab(ctx),
    "/api/roll": ({ body }) => rollDice(body.text),
};

// Обработчики действий агента. Сам список действий объявлен в
// extension.mjs: он уходит в рантайм при старте и без перезапуска не меняется.
export const actions = {
    status: () => status(),
    dictation_log: () => phrases(),
    clear_dictation_log: () => clearPhrases(),
    start_dictation: () => startDictation(),
    stop_dictation: () => stopDictation(),
    start_winamp: () => startWinamp(),
    stop_winamp: () => stopWinamp(),
    open_winamp_tab: (ctx) => openWinampTab(ctx),
    roll: ({ input }) => rollDice(input?.text),
};
