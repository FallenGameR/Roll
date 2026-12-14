"use strict";

/*
 * Доводка Initiative Tracker 13.x под стол Мастера. Код трекера не правится:
 * всё делается снаружи, так что обновление трекера эти доработки не сносит.
 *
 * - Состояния по-русски: имена и описания берутся со страницы CONDITIONS
 *   кампании и вписываются в список состояний трекера (по id, который не
 *   меняется). Трекер ищет "без сознания" по имени из настройки unconsciousId,
 *   поэтому она переписывается вместе с именем.
 * - Окно Apply effect тащится за заголовок (Move спрятан), запоминает, куда
 *   его сдвинули, и
 *   открывается там же; "Statblock" у цели открывает статблок в панели
 *   Combatant, а не внутри окна.
 * - Бойцам без цветной метки (Mini Colour Indicator), как только они
 *   появились в трекере: героям и именным NPC - цвет каймы их токена, тварям
 *   из бестиария - свой цвет на каждую группу одноимённых.
 * - В столбце хитов только текущие хиты; максимум и временные - в подсказке.
 * - Наведение на имя бойца показывает его токен, у твари из группы - копию
 *   с её номером ("vine-blight 2.webp").
 * - У кнопки Next turn убран текст: с ним ряд кнопок не влезает в панель.
 */

const { Plugin, TFile } = require("obsidian");

const TRACKER_ID = "initiative-tracker";
const TRACKER_VIEW = "initiative-tracker-view";
const CONDITIONS = "DnD Lists n Rules/Rules/Core DnD/Состояния.md";
const TOKENS = "_img/npc/tokens";
// Цвета групп тварей без своего токена: по одному на семейство, равномерно по
// кругу оттенков, чтобы случайный выбор не тянул к одному цвету.
const GROUP_COLORS = ["#E53935", "#FB8C00", "#FDD835", "#C0CA33", "#43A047", "#00897B", "#00ACC1",
    "#039BE5", "#3949AB", "#7E57C2", "#8E24AA", "#D81B60", "#F06292", "#8D6E63", "#9E9E9E", "#ECEFF1"];
// Насколько цвет группы должен отличаться от занятых, по мере redmean (RGB с
// весами каналов, как видит глаз). Порог мягкий: отсеиваются только цвета,
// которые на столе не различить, разные оттенки одного цвета допустимы.
const MIN_FAR = 90;
// Кайма именных NPC по умолчанию (make-npc-tokens.py): занята всегда.
const NPC_GOLD = "#B8902A";

// id состояния трекера: заголовок раздела на странице CONDITIONS (оттуда
// описание) и короткое имя для трекера - "Ослеплён", как говорят за столом.
const CONDITION_NAMES = {
    Blinded: ["Ослеплённый", "Ослеплён"],
    Charmed: ["Очарованный", "Очарован"],
    Concentrating: ["Концентрация", "Концентрация"],
    Deafened: ["Оглохший", "Оглох"],
    Frightened: ["Испуганный", "Испуган"],
    Grappled: ["Схваченный", "Схвачен"],
    Incapacitated: ["Недееспособный", "Недееспособен"],
    Invisible: ["Невидимый", "Невидим"],
    Paralyzed: ["Парализованный", "Парализован"],
    Petrified: ["Окаменевший", "Окаменел"],
    Poisoned: ["Отравленный", "Отравлен"],
    Prone: ["Ничком", "Ничком"],
    Restrained: ["Связанный", "Связан"],
    Stunned: ["Оглушённый", "Оглушён"],
    Unconscious: ["Без сознания", "Без сознания"],
};
// Состояний, которых на странице нет.
const EXTRA = {
    Reacted: { name: "Реакция потрачена", description: "Существо уже потратило реакцию и до начала своего хода новую не получит." },
};

/** Раздел "# Заголовок" страницы простым текстом: без ссылок и разметки. */
function section(text, title) {
    const lines = text.split("\n");
    const start = lines.findIndex((l) => l.trim() === `# ${title}`);
    if (start < 0) return "";
    const out = [];
    for (let i = start + 1; i < lines.length && !/^# /.test(lines[i]); i++) out.push(lines[i]);
    return out.join("\n")
        .replace(/\[\[[^\]|]*\|([^\]]+)\]\]/g, "$1")
        .replace(/\[\[(?:[^\]#]*#)?([^\]]+)\]\]/g, "$1")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/**
 * Насколько цвет далёк от занятых: расстояние до ближайшего из них по мере
 * redmean - RGB с весами каналов, ближе к тому, как разницу видит глаз.
 */
function farness(hex, used) {
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(String(h).slice(i, i + 2), 16) || 0);
    const a = rgb(hex);
    let min = Infinity;
    for (const u of used) {
        const b = rgb(u);
        const r = (a[0] + b[0]) / 2;
        const [dr, dg, db] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        min = Math.min(min, Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db));
    }
    return min;
}

/** Цвет каймы токена: самый частый насыщенный оттенок в кольце у края картинки. */
function ringColor(img) {
    const size = 96;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const bins = Array.from({ length: 24 }, () => ({ n: 0, r: 0, g: 0, b: 0 }));
    let samples = 0;
    const c = size / 2;
    for (let rr = 0.84; rr <= 0.98; rr += 0.02) {
        for (let a = 0; a < 360; a += 3) {
            const x = Math.round(c + Math.cos((a * Math.PI) / 180) * c * rr);
            const y = Math.round(c + Math.sin((a * Math.PI) / 180) * c * rr);
            if (x < 0 || y < 0 || x >= size || y >= size) continue;
            const i = (y * size + x) * 4;
            const [r, g, b, al] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
            samples++;
            if (al < 200) continue;
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            if (max < 60 || (max - min) / max < 0.35) continue;
            let h;
            if (max === r) h = ((g - b) / (max - min) + 6) % 6;
            else if (max === g) h = (b - r) / (max - min) + 2;
            else h = (r - g) / (max - min) + 4;
            const bin = bins[Math.floor((h / 6) * 24) % 24];
            bin.n++; bin.r += r; bin.g += g; bin.b += b;
        }
    }
    const best = bins.reduce((x, y) => (y.n > x.n ? y : x));
    // Кайма - это заметная доля кольца; россыпь цветных пикселей фона не в счёт.
    if (!samples || best.n < samples * 0.15) return null;
    const hex = (v) => Math.round(v / best.n).toString(16).padStart(2, "0");
    return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`.toUpperCase();
}

module.exports = class TrackerTweaksPlugin extends Plugin {
    async onload() {
        this.settings = Object.assign({ effectPos: null }, await this.loadData());
        this.app.workspace.onLayoutReady(() => {
            this.translateConditions();
            this.decorate();
        });
        this.registerEvent(this.app.vault.on("modify", (f) => {
            if (f.path === CONDITIONS) this.translateConditions();
        }));
        this.registerEvent(this.app.workspace.on("layout-change", () => this.decorate()));

        // Окна трекера (Apply effect и прочие) живут прямо в body.
        this.observer = new MutationObserver((records) => {
            for (const r of records) for (const n of r.addedNodes) {
                if (n instanceof HTMLElement && n.matches(".coz-tracker-panel.effect-panel")) this.placeEffect(n);
            }
            this.decorate();
        });
        this.observer.observe(document.body, { childList: true, subtree: true });
        this.register(() => this.observer.disconnect());

        // Сдвинутое окно Apply effect: место запоминается, когда кнопку мыши отпустили.
        this.registerDomEvent(document, "pointerup", () => window.setTimeout(() => this.rememberEffect(), 50), true);
        // "Statblock" у цели в окне Apply effect трекер раскрывает прямо в окне;
        // Мастеру он нужен в обычной панели Combatant, где открываются все статблоки.
        this.registerDomEvent(document, "click", (e) => {
            const b = e.target instanceof Element ? e.target.closest(".effect-panel button") : null;
            const mark = b && b.querySelector(".statblock-action");
            if (!mark) return;
            const name = b.textContent.replace(mark.textContent, "").trim();
            const c = this.creatures().find((x) => (typeof x.getName === "function" ? x.getName() : x.name) === name);
            const t = this.tracker();
            if (!c || !t || typeof t.openCombatant !== "function") return;
            e.preventDefault();
            e.stopImmediatePropagation();
            t.openCombatant(c, false);
        }, true);
        // Хиты: в строке только текущие, максимум и временные - во всплывашке
        // при наведении, как у токена. Подсказка Обсидиана по aria-label
        // ненадёжна: она читает текст раньше нас, поэтому у ячейки её нет вовсе.
        this.registerDomEvent(document, "mouseover", (e) => {
            const cell = e.target instanceof Element ? e.target.closest(".initiative-tracker-creature .hp-container") : null;
            if (!cell || cell === this.hpAt) return;
            this.hpAt = cell;
            this.showHp(cell);
        }, true);
        this.registerDomEvent(document, "mouseout", (e) => {
            if (!this.hpAt) return;
            const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
            if (to && this.hpAt.contains(to)) return;
            this.hideHp();
        }, true);
        this.register(() => this.hideHp());
        // Наведение на имя бойца - его токен; у твари из группы - копия с её номером.
        this.registerDomEvent(document, "mouseover", (e) => {
            const btn = e.target instanceof Element ? e.target.closest(".initiative-tracker-creature .name-holder") : null;
            if (!btn || btn === this.peekAt) return;
            this.peekAt = btn;
            this.showPeek(btn);
        }, true);
        this.registerDomEvent(document, "mouseout", (e) => {
            if (!this.peekAt) return;
            const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
            if (to && this.peekAt.contains(to)) return;
            this.hidePeek();
        }, true);
        this.register(() => this.hidePeek());
        // Цветные метки по кайме токенов: как только бойцы появились в трекере.
        this.seen = new WeakSet();
        this.app.workspace.onLayoutReady(() => this.watchCreatures());
    }

    onunload() {
        document.querySelectorAll(".roll-next-turn").forEach((b) => {
            b.classList.remove("roll-next-turn");
            b.style.fontSize = "";
            b.style.padding = "";
        });
    }

    tracker() {
        return this.app.plugins.plugins[TRACKER_ID] || null;
    }

    async translateConditions() {
        const t = this.tracker();
        const statuses = t && t.data && t.data.statuses;
        if (!Array.isArray(statuses)) return;
        const file = this.app.vault.getAbstractFileByPath(CONDITIONS);
        const text = file instanceof TFile ? await this.app.vault.cachedRead(file) : "";
        let changed = false;
        for (const s of statuses) {
            const [page, short] = CONDITION_NAMES[s.id] || [];
            const extra = EXTRA[s.id];
            const name = short || (extra && extra.name);
            if (!name) continue;
            const description = (page && section(text, page)) || (extra && extra.description) || s.description;
            if (s.name === t.data.unconsciousId || (s.id === "Unconscious" && t.data.unconsciousId === "Unconscious")) {
                if (t.data.unconsciousId !== name) { t.data.unconsciousId = name; changed = true; }
            }
            if (s.name !== name) { s.name = name; changed = true; }
            if (s.description !== description) { s.description = description; changed = true; }
        }
        // В выпадающем списке состояния по алфавиту.
        const order = statuses.map((x) => x.name).join("|");
        statuses.sort((x, y) => String(x.name).localeCompare(String(y.name), "ru"));
        if (statuses.map((x) => x.name).join("|") !== order) changed = true;
        if (changed && typeof t.saveSettings === "function") await t.saveSettings();
    }

    /* Текст ячейки хитов: "18 / 20", с временными "13 + 5 / 20". */
    hpText(cell) {
        const box = cell.querySelector(":scope > div");
        const [cur, max] = box ? box.querySelectorAll("span") : [];
        if (!cur || !max) return;
        const temp = Number(((cur.getAttribute("aria-label") || "").match(/\d+/) || [0])[0]);
        const total = Number(cur.textContent.trim());
        const top = max.textContent.replace("/", "").trim();
        return temp ? `${total - temp} + ${temp} / ${top}` : `${total} / ${top}`;
    }

    showHp(cell) {
        this.hideHp(true);
        const text = this.hpText(cell);
        if (!text) return;
        const r = cell.getBoundingClientRect();
        const tip = document.body.createDiv({ cls: "roll-hp-peek", text });
        tip.style.left = `${Math.round(r.left + r.width / 2)}px`;
        tip.style.top = `${Math.round(r.top - 6)}px`;
        this.hpTip = tip;
    }

    hideHp(keepAnchor) {
        if (this.hpTip) this.hpTip.remove();
        this.hpTip = null;
        if (!keepAnchor) this.hpAt = null;
    }

    /* Next turn без подписи: значок остаётся, ряд кнопок влезает в одну строку. */
    decorate() {
        for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_VIEW)) {
            const root = leaf.view && leaf.view.containerEl;
            if (!root) continue;
            for (const cell of root.querySelectorAll(".initiative-tracker-creature .hp-container[aria-label]")) cell.removeAttribute("aria-label");
            for (const b of root.querySelectorAll(".buttons button")) {
                if (b.classList.contains("roll-next-turn") || b.textContent.trim() !== "Next turn") continue;
                b.classList.add("roll-next-turn");
                b.style.fontSize = "0";
                b.style.padding = "0 8px";
                b.setAttribute("aria-label", "Следующий ход");
            }
        }
    }

    /*
     * Окно Apply effect на сохранённое место. Трекер хранит положение окна у
     * себя и переставляет его по своим числам при каждом изменении размера,
     * поэтому стиль снаружи он перебивает, и окно дёргается. Окно переносится
     * его же перетаскиванием за Move (.panel-drag): трекер сам запоминает новое
     * место. Первый раз он ставит окно в кадре отрисовки, наш кадр идёт сразу
     * за ним, до того как картинка попала на экран, так что прыжка не видно.
     */
    placeEffect(panel) {
        if (panel.dataset.rollPlaced) return;
        panel.dataset.rollPlaced = "1";
        // Тащить окно - за весь заголовок, а не только за Move: трекер начинает
        // перетаскивание с любого .panel-drag. Кнопка Move больше не нужна.
        const header = panel.querySelector(":scope > header");
        if (header) {
            header.classList.add("panel-drag");
            for (const b of header.querySelectorAll("button")) if (b.textContent.trim() === "Move") b.style.display = "none";
        }
        const run = () => {
            const pos = this.settings.effectPos;
            const grip = panel.querySelector(".panel-drag");
            const left = parseFloat(panel.style.left), top = parseFloat(panel.style.top);
            if (pos && grip && Number.isFinite(left) && Number.isFinite(top)) {
                const opts = (x, y) => ({ bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, pointerId: 1 });
                this.moving = true;
                grip.dispatchEvent(new PointerEvent("pointerdown", opts(left, top)));
                panel.ownerDocument.dispatchEvent(new PointerEvent("pointermove", opts(pos.left, pos.top)));
                panel.ownerDocument.dispatchEvent(new PointerEvent("pointerup", opts(pos.left, pos.top)));
                this.moving = false;
            }
            panel.dataset.rollStart = `${panel.style.left}|${panel.style.top}`;
        };
        // Свёрнутое окно кадров не рисует: тогда таймер, иначе ждали бы до разворота.
        if (document.visibilityState === "hidden") window.setTimeout(run, 50);
        else window.requestAnimationFrame(run);
    }

    async rememberEffect() {
        if (this.moving) return;
        const panel = document.querySelector(".coz-tracker-panel.effect-panel");
        if (!panel || !panel.dataset.rollStart) return;
        const now = `${panel.style.left}|${panel.style.top}`;
        if (now === panel.dataset.rollStart) return;
        const left = parseFloat(panel.style.left), top = parseFloat(panel.style.top);
        if (!Number.isFinite(left) || !Number.isFinite(top)) return;
        panel.dataset.rollStart = now;
        this.settings.effectPos = { left: Math.round(left), top: Math.round(top) };
        await this.saveData(this.settings);
    }

    /*
     * Токен бойца с цветной каймой: "<имя> токен.png" героя или именного NPC,
     * по имени или по картинке статблока.
     * Картинки бестиария не берём: рамка у них у всех одного бурого цвета, и
     * одинаковая метка на всех тварях только путает.
     */
    tokenFile(c) {
        const mc = this.app.metadataCache;
        for (const n of [c.display, c.name].filter(Boolean)) {
            const hit = mc.getFirstLinkpathDest(`${n} токен.png`, "") ||
                this.app.vault.getAbstractFileByPath(`${TOKENS}/${n} токен.png`);
            if (hit instanceof TFile) return hit;
        }
        // Токен героя часто назван полным именем ("Дворик Трахак токен.png") и
        // находится через картинку его статблока; годится только наш "... токен".
        let image = null;
        try {
            const fs = window.FantasyStatblocks;
            const cr = fs && c.name && fs.hasCreature(c.name) ? fs.getCreatureFromBestiary(c.name) : null;
            image = cr && cr.image;
        } catch (e) {
            image = null;
        }
        const raw = image ? String(image).replace(/^!?\[\[|\]\]$/g, "").split("|")[0] : null;
        const f = raw ? mc.getFirstLinkpathDest(raw, "") : null;
        return f instanceof TFile && / токен$/.test(f.basename) ? f : null;
    }

    /** Картинка для предпросмотра: токен с каймой, иначе бестиарий, с номером копии. */
    peekFile(c) {
        const own = this.tokenFile(c);
        if (own) return own;
        const mc = this.app.metadataCache;
        let image = null;
        try {
            const fs = window.FantasyStatblocks;
            const cr = fs && c.name && fs.hasCreature(c.name) ? fs.getCreatureFromBestiary(c.name) : null;
            image = cr && cr.image;
        } catch (e) {
            image = null;
        }
        const raw = image ? String(image).replace(/^!?\[\[|\]\]$/g, "").split("|")[0] : null;
        if (!raw) return null;
        if (c.number > 0) {
            const numbered = mc.getFirstLinkpathDest(raw.replace(/(\.[^./]+)$/, ` ${c.number}$1`), "");
            if (numbered instanceof TFile) return numbered;
        }
        const f = mc.getFirstLinkpathDest(raw, "");
        return f instanceof TFile ? f : null;
    }

    showPeek(btn) {
        this.hidePeek(true);
        const row = btn.closest(".initiative-tracker-creature");
        const name = row && row.querySelector(".name") ? row.querySelector(".name").textContent.trim() : "";
        const c = this.creatures().find((x) => (typeof x.getName === "function" ? x.getName() : x.name) === name);
        const file = c && this.peekFile(c);
        if (!file) return;
        const r = btn.getBoundingClientRect();
        const img = document.body.createEl("img", { cls: "roll-token-peek", attr: { src: this.app.vault.getResourcePath(file) } });
        const size = 140;
        // Слева от панели трекера, если там есть место, иначе над именем.
        const left = r.left - size - 12 >= 0 ? r.left - size - 12 : Math.max(4, r.left);
        const top = r.left - size - 12 >= 0 ? r.top + r.height / 2 - size / 2 : r.top - size - 8;
        img.style.left = `${Math.round(left)}px`;
        img.style.top = `${Math.round(Math.max(4, Math.min(top, window.innerHeight - size - 4)))}px`;
        this.peek = img;
    }

    hidePeek(keepAnchor) {
        if (this.peek) this.peek.remove();
        this.peek = null;
        if (!keepAnchor) this.peekAt = null;
    }

    loadImage(file) {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = this.app.vault.getResourcePath(file);
        });
    }

    /* dry - только посчитать цвета, ничего не ставить: для проверки из консоли. */
    /*
     * Каждый новый боец (загрузили бой, добавили кого-то) красится один раз:
     * снятую Мастером метку плагин обратно не ставит.
     */
    watchCreatures() {
        const t = this.tracker();
        const store = t && t.tracker;
        if (!store || typeof store.subscribe !== "function") return;
        let timer = null;
        const off = store.subscribe(() => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => this.colorFromTokens(), 300);
        });
        if (typeof off === "function") this.register(off);
    }

    creatures() {
        const t = this.tracker();
        const store = t && t.tracker;
        if (!store || typeof store.subscribe !== "function") return [];
        let creatures = [];
        const off = store.subscribe((v) => (creatures = v || []));
        if (typeof off === "function") off();
        return creatures;
    }

    async colorFromTokens(dry = false) {
        const t = this.tracker();
        const store = t && t.tracker;
        if (!store || typeof store.updateCreatures !== "function") return;
        const creatures = this.creatures();
        const changes = [];
        const cache = new Map();
        const todo = [];
        for (const c of creatures) {
            if (!c) continue;
            if (!dry) {
                if (this.seen.has(c)) continue;
                this.seen.add(c);
                if (c.baseColor) continue;
            }
            todo.push(c);
        }
        // Твари без своего токена с каймой красятся группой: у всех "Веточных
        // порч" один цвет, у "Лиановых" другой. Цвет группы, если он уже есть у
        // кого-то из её членов, сохраняется.
        const used = new Set([NPC_GOLD, ...creatures.map((c) => c && c.baseColor).filter(Boolean)]);
        const groups = new Map();
        for (const c of creatures) if (c && !c.player && c.baseColor && !groups.has(c.name)) groups.set(c.name, c.baseColor);
        // Группе - случайный цвет палитры из тех, что не похожи на занятые: каймы
        // героев и NPC (у именных NPC она часто золотая) и цвета других групп.
        // Если таких нет, берётся самый далёкий.
        const groupColor = (name) => {
            if (!groups.has(name)) {
                const far = GROUP_COLORS.filter((x) => farness(x, used) >= MIN_FAR);
                const pick = far.length
                    ? far[Math.floor(Math.random() * far.length)]
                    : GROUP_COLORS.reduce((best, x) => (farness(x, used) > farness(best, used) ? x : best));
                used.add(pick);
                groups.set(name, pick);
            }
            return groups.get(name);
        };
        // Сначала каймы токенов: они заняты наверняка, группы подбираются к ним.
        const colors = new Map();
        for (const c of todo) {
            const file = this.tokenFile(c);
            if (!file) continue;
            if (!cache.has(file.path)) {
                const img = await this.loadImage(file);
                cache.set(file.path, img ? ringColor(img) : null);
            }
            const color = cache.get(file.path);
            if (color) { colors.set(c, color); used.add(color); }
        }
        for (const c of todo) {
            const color = colors.get(c) || (!c.player ? groupColor(c.name) : null);
            if (color) changes.push({ creature: c, change: { baseColor: color } });
        }
        if (dry) return changes.map((x) => `${typeof x.creature.getName === "function" ? x.creature.getName() : x.creature.name}: ${x.change.baseColor}`);
        if (changes.length) store.updateCreatures(...changes);
    }
};
