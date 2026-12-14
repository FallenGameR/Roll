// Логика canvas «Сравнение картинок». Сессия подаёт круг: группы вариантов,
// по группе на кадр. Мастер отмечает понравившиеся картинки и пишет
// комментарии, на группу - общий комментарий, и
// отправляет всё разом. Кадры, которые ещё рисуются, стоят заглушками и
// встают на место, когда файл появится. Состояние своё у каждого instanceId и
// лежит в roll-look-<instanceId>.json в папке сессии: клики переживают
// перезагрузку страницы и расширения.
//
// Вкладки: в одной панели может висеть несколько кругов, по вкладке на
// задачу. Ключ вкладки - поле tab у действий; без него круг лежит во
// вкладке по умолчанию, как раньше. Файл вкладки - roll-look-<instanceId>~<tab>.json.
// Мастер оценивает вкладки по одной («Готово») или все разом («Отправить
// всё»): тогда в сессию уходит одно сообщение с разделом на вкладку.
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const fail = (code, message) => Object.assign(new Error(message), { code });

function safeId(id) {
    return String(id || "default").replace(/[^A-Za-z0-9._-]/g, "_");
}

// id - это instanceId или "instanceId~tab".
const tabId = (instance, tab) => safeId(instance) + (tab ? "~" + safeId(tab) : "");

function storePath(session, id) {
    return session?.workspacePath ? join(session.workspacePath, `roll-look-${id}.json`) : null;
}

const memory = (globalThis.__rollLook ??= {});

async function load(session, id) {
    const path = storePath(session, id);
    let state;
    if (!path) state = memory[id] ?? null;
    else { try { state = JSON.parse(await readFile(path, "utf8")); } catch { state = null; } }
    return upgrade(state);
}

// Круги, открытые до прогресса съёмки, хранили картинки строками, оценки
// по номерам «группа.картинка», а комментарии групп по номеру группы.
function upgrade(state) {
    if (!state?.groups) return state;
    const old = state.groups.some((g) => g.images.some((s) => typeof s === "string"));
    if (!old) return state;
    state.groups = state.groups.map((g) => ({ ...g, images: g.images.map((s) => (typeof s === "string" ? { path: s, label: "" } : s)) }));
    const marks = {};
    for (const [k, m] of Object.entries(state.marks ?? {})) {
        const hit = /^(\d+)\.(\d+)$/.exec(k);
        const p = hit && state.groups[+hit[1]]?.images[+hit[2]]?.path;
        marks[p ? p.toLowerCase() : k] = m;
    }
    state.marks = marks;
    const comments = {};
    for (const [k, c] of Object.entries(state.groupComments ?? {})) comments[state.groups[+k]?.name ?? k] = c;
    state.groupComments = comments;
    return state;
}

async function save(session, id, state) {
    const path = storePath(session, id);
    if (!path) { memory[id] = state; return; }
    await writeFile(path, JSON.stringify(state, null, 1), "utf8");
}

// Вкладки панели: ключи tab (пустая строка - вкладка по умолчанию), по
// времени создания.
async function tabsOf(session, instance) {
    const base = safeId(instance);
    let keys;
    if (session?.workspacePath) {
        let names = [];
        try { names = readdirSync(session.workspacePath); } catch { }
        keys = names.map((n) => {
            if (n === `roll-look-${base}.json`) return "";
            const m = n.startsWith(`roll-look-${base}~`) && n.endsWith(".json") ? n.slice(`roll-look-${base}~`.length, -5) : null;
            return m;
        }).filter((k) => k !== null);
    } else {
        keys = Object.keys(memory).filter((k) => k === base || k.startsWith(base + "~")).map((k) => (k === base ? "" : k.slice(base.length + 1)));
    }
    const out = [];
    for (const k of keys) {
        const st = await load(session, tabId(instance, k));
        if (st) out.push({ key: k, state: st });
    }
    return out.sort((a, b) => String(a.state.created ?? a.state.at).localeCompare(String(b.state.created ?? b.state.at)));
}

// Клики приходят быстрее, чем пишется файл: правки идут по одной.
let queue = Promise.resolve();
function serial(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
}

const RATING = { like: "нравится" };

// Слот картинки: { path, label }. path может указывать на файл, которого
// ещё нет (кадр рисуется), или быть null (слот без имени, его заполнит add).
// Оценки и комментарии держатся по пути файла, комментарии групп - по имени
// группы: так они переживают и повторный propose, и дорисовку.
// Референс (reference: true или подпись, начинающаяся с «Референс») -
// образец для сравнения, а не вариант: приходит свёрнутым, в счёт оценок
// не идёт, в отчёте помечен как референс.
function slot(x) {
    if (x && typeof x === "object") {
        const label = x.label ? String(x.label) : "";
        return { path: x.path ? String(x.path) : null, label, hint: x.hint ? String(x.hint) : "", reference: !!x.reference || /^референс/i.test(label) };
    }
    return { path: String(x), label: "" };
}
const markKey = (path) => (path ?? "").toLowerCase();

function stat(path) {
    try { return path ? statSync(path) : null; } catch { return null; }
}

// Есть ли у картинки прозрачность: фон под ней переключается только тогда.
// PNG - по типу цвета в IHDR или чанку tRNS, WebP - по флагу в VP8X или
// VP8L. Ответ кешируется по пути и времени файла.
const alphaCache = new Map();
function hasAlpha(path, st) {
    const key = `${path}|${st.mtimeMs}`;
    if (alphaCache.has(key)) return alphaCache.get(key);
    let alpha = false;
    try {
        const fd = openSync(path, "r");
        const buf = Buffer.alloc(Math.min(st.size, 65536));
        readSync(fd, buf, 0, buf.length, 0);
        closeSync(fd);
        if (buf.toString("latin1", 1, 4) === "PNG") {
            alpha = buf[25] === 4 || buf[25] === 6;
            for (let at = 8; !alpha && at + 8 <= buf.length;) {
                const len = buf.readUInt32BE(at), type = buf.toString("latin1", at + 4, at + 8);
                if (type === "tRNS") alpha = true;
                if (type === "IDAT" || type === "IEND") break;
                at += 12 + len;
            }
        } else if (buf.toString("latin1", 8, 12) === "WEBP") {
            const kind = buf.toString("latin1", 12, 16);
            if (kind === "VP8X") alpha = (buf[20] & 0x10) !== 0;
            else if (kind === "VP8L") alpha = ((buf.readUInt32LE(21) >>> 28) & 1) === 1;
        }
    } catch { }
    alphaCache.set(key, alpha);
    return alpha;
}

function view(state) {
    if (!state) return { state: "пусто" };
    let ready = 0, total = 0;
    const groups = state.groups.map((g, gi) => ({
        name: g.name, note: g.note, comment: state.groupComments[g.name] ?? "",
        images: g.images.map((s, ii) => {
            const st = stat(s.path);
            const ok = !!st && st.size > 0;
            // Референс не рисуется, в счёт съёмки он не идёт.
            if (!s.reference) { total++; if (ok) ready++; }
            const m = { ...(s.path ? state.marks[markKey(s.path)] ?? {} : {}) };
            // Недолгое время «скрыта» была оценкой; теперь это отдельный признак.
            if (m.rating === "hide") { m.rating = undefined; m.hidden = true; }
            return {
                gi, ii, path: s.path, label: s.label, hint: s.hint ?? "",
                name: s.path ? basename(s.path) : (s.label || `кадр ${ii + 1}`),
                ready: ok, v: ok ? Math.round(st.mtimeMs) : 0, alpha: ok && hasAlpha(s.path, st),
                ...m, reference: !!s.reference, hidden: m.hidden ?? !!s.reference,
            };
        }),
    }));
    const p = state.progress ?? null;
    return {
        rid: state.rid, title: state.title, tab: state.tab ?? "", tabTitle: state.tabTitle || state.title,
        state: state.status, sentAt: state.sentAt, out: state.out,
        groups, ready, total, now: Date.now(),
        progress: p && {
            done: p.done ?? ready, total: p.total ?? total, note: p.note ?? "",
            // До какого момента ждать, по часам сервера; страница сама тикает.
            until: p.eta_seconds != null ? p.at + p.eta_seconds * 1000 : null,
        },
    };
}

const cell = (s) => String(s ?? "").replace(/[\t\r\n]+/g, " ").trim();

// Отчёт по одному кругу: строки TSV и строки сообщения. touched - есть ли
// хоть одна отметка или комментарий.
function report(state) {
    const rows = ["group\tfile\trating\thidden\tcomment\tpath"];
    const msg = [];
    let rated = 0, hidden = 0, total = 0, touched = false;
    for (const g of view(state).groups) {
        msg.push(`## ${g.name}` + (cell(g.comment) ? `: ${cell(g.comment)}` : ""));
        if (cell(g.comment)) touched = true;
        rows.push([g.name, "", "группа", "", g.comment, ""].map(cell).join("\t"));
        for (const im of g.images) {
            if (!im.ready) continue;  // недорисованные кадры оценить было нельзя
            if (im.reference) {
                if (im.rating || cell(im.comment)) touched = true;
                rows.push([g.name, im.name, "референс", "", im.comment, im.path].map(cell).join("\t"));
                msg.push(`- ${im.name} → референс` + (im.rating === "like" ? ", нравится" : "") + (cell(im.comment) ? `: ${cell(im.comment)}` : ""));
                continue;
            }
            total++;
            const rating = RATING[im.rating] ?? "—";
            if (im.rating === "like") rated++;
            if (im.hidden) hidden++;
            if (im.rating || im.hidden || cell(im.comment)) touched = true;
            rows.push([g.name, im.name, rating, im.hidden ? "да" : "", im.comment, im.path].map(cell).join("\t"));
            msg.push(`- ${im.name} → ${rating}` + (im.hidden ? " (скрыта)" : "") + (cell(im.comment) ? `: ${cell(im.comment)}` : ""));
        }
    }
    return { rows, msg, rated, hidden, total, touched };
}

function outDir(session) {
    return session?.workspacePath
        ? (existsSync(join(session.workspacePath, "files")) ? join(session.workspacePath, "files") : session.workspacePath)
        : null;
}

// Записывает TSV круга и помечает его отправленным.
async function finish(session, id, state, r) {
    const dir = outDir(session);
    if (dir) {
        await mkdir(dir, { recursive: true });
        state.out = join(dir, `roll-look-${id}-${new Date().toISOString().replace(/[:.]/g, "-")}.tsv`);
        await writeFile(state.out, r.rows.join("\n") + "\n", "utf8");
    }
    state.status = "отправлен";
    state.sentAt = new Date().toISOString();
    await save(session, id, state);
}

const counts = (r, state) => `нравится ${r.rated} из ${r.total}` + (r.hidden ? `, скрыто ${r.hidden}` : "") +
    (state.out ? `, файл ${state.out}` : "");

async function submit(session, id, body) {
    return serial(async () => {
        const state = await load(session, id);
        if (!state || state.rid !== body.rid || state.status === "отправлен") return view(state);
        const r = report(state);
        await finish(session, id, state, r);
        const head = `[Сравнение картинок] Мастер отправил «${state.title}»` +
            (state.tab ? ` (вкладка ${state.tab})` : "") + `: ${counts(r, state)}.`;
        try { session?.send({ prompt: [head, ...r.msg].join("\n"), mode: "immediate" }).catch(() => {}); } catch { }
        return view(state);
    });
}

// «Отправить всё»: одно сообщение по всем ждущим вкладкам, где Мастер
// что-то отметил или написал. Нетронутые вкладки остаются ждать.
async function submitAll(session, instance) {
    return serial(async () => {
        const parts = [];
        let sent = 0;
        for (const { key, state } of await tabsOf(session, instance)) {
            if (state.status !== "ждёт") continue;
            const r = report(state);
            if (!r.touched) continue;
            const id = tabId(instance, key);
            await finish(session, id, state, r);
            sent++;
            parts.push(`# ${state.tabTitle || state.title}` + (key ? ` (вкладка ${key})` : "") + `: ${counts(r, state)}.`,
                ...r.msg.map((l) => (l.startsWith("## ") ? "#" + l : l)));
        }
        if (sent) {
            const head = `[Сравнение картинок] Мастер отправил пачку: ${sent} ${sent === 1 ? "вкладка" : sent < 5 ? "вкладки" : "вкладок"}.`;
            try { session?.send({ prompt: [head, ...parts].join("\n"), mode: "immediate" }).catch(() => {}); } catch { }
        }
        return { ok: true, sent };
    });
}

function summary(state) {
    const v = view(state);
    return { tab: v.tab, rid: v.rid, title: v.title, state: v.state, ready: v.ready, total: v.total };
}

// Ключ круга для действия: instanceId и, если задан, input.tab.
const idOf = (instanceId, input) => tabId(instanceId, input?.tab ? String(input.tab) : "");

export const actions = {
    // Повторный propose в тот же неотправленный круг сохраняет оценки (по
    // пути файла) и комментарии групп (по имени группы).
    async propose({ session, input, instanceId }) {
        const groups = input.groups.map((g) => {
            const images = (g.images ?? []).map(slot);
            for (let k = 0; k < (g.pending ?? 0); k++) images.push({ path: null, label: g.labels?.[k] ?? "" });
            return { name: String(g.name), note: g.note ?? "", images };
        });
        const id = idOf(instanceId, input);
        return serial(async () => {
            const old = await load(session, id);
            const keep = old && old.status === "ждёт";
            const state = {
                rid: keep ? old.rid : Date.now().toString(36), title: input.title, groups,
                tab: input.tab ? String(input.tab) : "", tabTitle: input.tab_title ? String(input.tab_title) : "",
                created: old?.created ?? new Date().toISOString(),
                marks: keep ? old.marks : {}, groupComments: keep ? old.groupComments : {},
                progress: keep ? old.progress : null,
                status: "ждёт", at: new Date().toISOString(),
            };
            await save(session, id, state);
            return summary(state);
        });
    },
    // Дописать готовые (или будущие) файлы в группу: сначала занимаются
    // слоты без пути, остальное добавляется в конец; нет группы - создаётся.
    async add({ session, input, instanceId }) {
        const id = idOf(instanceId, input);
        return serial(async () => {
            const state = await load(session, id);
            if (!state) throw fail("no_round", "круга нет, сначала propose");
            let g = state.groups.find((x) => x.name === input.group);
            if (!g) { g = { name: String(input.group), note: "", images: [] }; state.groups.push(g); }
            for (const s of (input.images ?? []).map(slot)) {
                if (g.images.some((x) => x.path && markKey(x.path) === markKey(s.path))) continue;
                const free = g.images.find((x) => !x.path);
                if (free) { free.path = s.path; if (s.label) free.label = s.label; if (s.hint) free.hint = s.hint; }
                else g.images.push(s);
            }
            await save(session, id, state);
            return summary(state);
        });
    },
    // { done?, total?, eta_seconds?, note? }; done и total по умолчанию -
    // сколько файлов круга уже есть на диске. Пустой вызов убирает срок и
    // подпись, счётчик остаётся, пока есть недорисованные кадры.
    async progress({ session, input, instanceId }) {
        const id = idOf(instanceId, input);
        const { tab, ...rest } = input ?? {};
        return serial(async () => {
            const state = await load(session, id);
            if (!state) throw fail("no_round", "круга нет, сначала propose");
            const empty = !Object.keys(rest).length;
            state.progress = empty ? null : { ...rest, at: Date.now() };
            await save(session, id, state);
            return summary(state);
        });
    },
    async status({ session, input, instanceId }) {
        // Без tab и без круга во вкладке по умолчанию - список вкладок.
        if (!input?.tab) {
            const tabs = await serial(() => tabsOf(session, instanceId));
            if (tabs.length && !tabs.some((t) => t.key === ""))
                return { tabs: tabs.map(({ state }) => summary(state)) };
        }
        // Через очередь: иначе status, вызванный сразу за propose или add,
        // читает файл раньше, чем они его запишут.
        const state = await serial(() => load(session, idOf(instanceId, input)));
        if (!state) return { state: "пусто" };
        const v = view(state);
        return {
            tab: v.tab, rid: v.rid, title: v.title, state: v.state, sentAt: v.sentAt, out: v.out, ready: v.ready, total: v.total,
            groups: v.groups.map((g) => ({
                name: g.name, comment: g.comment,
                images: g.images.map((im) => ({ file: im.name, path: im.path, ready: im.ready,
                                                rating: RATING[im.rating] ?? "—", hidden: im.hidden, reference: im.reference, comment: im.comment ?? "" })),
            })),
        };
    },
    // Убрать вкладку из панели.
    async close({ session, input, instanceId }) {
        const id = idOf(instanceId, input);
        return serial(async () => {
            const path = storePath(session, id);
            if (path) await rm(path, { force: true }); else delete memory[id];
            return { ok: true, tab: input?.tab ?? "" };
        });
    },
};

// Круг страницы: ?i=<instanceId>&t=<tab>.
const qid = (query) => tabId(query.i, query.t || "");

export const routes = {
    // Вкладки панели для ярлыков: состояние, готовность, сколько отмечено.
    "/tabs": async ({ session, query }) => {
        const tabs = await tabsOf(session, query.i);
        return tabs.map(({ key, state }) => {
            const v = view(state), r = report(state);
            return { key, title: v.tabTitle, state: v.state, ready: v.ready, total: v.total,
                     progress: v.progress, rated: r.rated, touched: r.touched };
        });
    },
    "/submit-all": async ({ session, query }) => submitAll(session, query.i),
    // Отправленную вкладку убирает молча. Ждущую - тоже убирает, но сообщает
    // сессии, что Мастер закрыл её без оценки: ждать ответа больше незачем.
    "/close": async ({ session, query }) => serial(async () => {
        const id = qid(query), state = await load(session, id);
        if (!state) return { ok: true };
        const path = storePath(session, id);
        if (path) await rm(path, { force: true }); else delete memory[id];
        if (state.status !== "отправлен") {
            const msg = `[Сравнение картинок] Мастер закрыл «${state.tabTitle || state.title}»` +
                (state.tab ? ` (вкладка ${state.tab})` : "") + " без оценки.";
            try { session?.send({ prompt: msg, mode: "immediate" }).catch(() => {}); } catch { }
        }
        return { ok: true };
    }),
    "/state": async ({ session, query }) => view(await load(session, qid(query))),
    // Отдаётся только картинка из текущего круга, по номеру группы и
    // картинки: произвольный путь с диска через страницу не достать.
    "/img": async ({ session, query }) => {
        const state = await load(session, qid(query));
        const path = state?.groups?.[+query.g]?.images?.[+query.n]?.path;
        if (!path || !existsSync(path)) throw fail("no_image", "нет такой картинки");
        return { image: path };
    },
    // { rid, g, n?, rating?: "like"|null, hidden?: bool, comment? }; без n - комментарий группы.
    "/mark": async ({ session, query, body }) => serial(async () => {
        const state = await load(session, qid(query));
        if (!state || state.rid !== body.rid || state.status !== "ждёт") return { ok: false };
        const g = state.groups[body.g];
        if (!g) return { ok: false };
        if (body.n === undefined || body.n === null) {
            state.groupComments[g.name] = String(body.comment ?? "");
        } else {
            const path = g.images[body.n]?.path;
            if (!path) return { ok: false };
            const key = markKey(path);
            const m = { ...(state.marks[key] ?? {}) };
            if (m.rating === "hide") { m.rating = undefined; m.hidden = true; }
            if (body.rating !== undefined) m.rating = RATING[body.rating] ? body.rating : undefined;
            // Хранится явно, и false тоже: развёрнутый референс должен остаться развёрнутым.
            if (body.hidden !== undefined) m.hidden = !!body.hidden;
            if (body.comment !== undefined) m.comment = String(body.comment);
            state.marks[key] = m;
        }
        await save(session, qid(query), state);
        return { ok: true };
    }),
    "/submit": async ({ session, query, body }) => submit(session, qid(query), body),
};
