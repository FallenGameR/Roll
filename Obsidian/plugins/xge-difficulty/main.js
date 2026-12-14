"use strict";

/*
 * Сложность боя в Initiative Tracker по странице кампании
 * "DnD Lists n Rules/Rules/Extensions DnD/Сложность боя.md" (Xanathar's Guide).
 * Доля отряда по таблице "несколько монстров" умножается на коэффициент по
 * числу врагов в бою (1 - 1/3, 2 - 2/3, 3-6 - 1, 7-10 - 1,3, 11-14 - 1,7,
 * 15+ - 2): сверка с XP Книги мастера, правило в скилле campaign-design.
 * Легендарные существа и те, чей CR в этой таблице стоит прочерком, идут по
 * таблице одиночек сразу долей отряда, без множителя. Скрытые бойцы - резерв
 * - не считаются вовсе.
 *
 * Код трекера не правится: плагин подменяет в памяти его стор difficulty
 * (plugin.tracker.difficulty) и пишет слово сложности в шапку боя вместо XP.
 * Обновление трекера эту доработку не сносит; если трекер поменяет устройство,
 * плагин молча ничего не делает.
 */

const { Plugin } = require("obsidian");

const TRACKER_ID = "initiative-tracker";
const TRACKER_VIEW = "initiative-tracker-view";

/** Сколько персонажей стоит один монстр: "a/b" из таблиц страницы, по уровню. */
const MULTI = (() => {
    const blocks = [
        {
            crs: ["1/8", "1/4", "1/2", "1", "2", "3", "4", "5", "6"],
            rows: {
                1: "1/2 1/1 3/1 5/1 - - - - -",
                2: "1/3 1/2 1/1 3/1 6/1 - - - -",
                3: "1/5 1/2 1/1 2/1 4/1 6/1 - - -",
                4: "1/8 1/4 1/2 1/1 2/1 4/1 6/1 - -",
                5: "1/12 1/8 1/4 1/2 1/1 2/1 3/1 5/1 6/1",
            },
        },
        {
            crs: ["1/8", "1/4", "1/2", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
            rows: {
                6: "1/12 1/9 1/5 1/2 1/1 2/1 2/1 4/1 5/1 6/1 - - -",
                7: "1/12 1/12 1/6 1/3 1/1 1/1 2/1 3/1 4/1 5/1 - - -",
                8: "1/12 1/12 1/7 1/4 1/2 1/1 2/1 3/1 3/1 4/1 6/1 - -",
                9: "1/12 1/12 1/8 1/4 1/2 1/1 1/1 2/1 3/1 4/1 5/1 6/1 -",
                10: "1/12 1/12 1/10 1/5 1/2 1/1 1/1 2/1 2/1 3/1 4/1 5/1 6/1",
            },
        },
        {
            crs: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"],
            rows: {
                11: "1/6 1/3 1/2 1/1 2/1 2/1 2/1 3/1 4/1 5/1 6/1 - - - -",
                12: "1/8 1/3 1/2 1/1 1/1 2/1 2/1 3/1 3/1 4/1 5/1 6/1 - - -",
                13: "1/9 1/4 1/2 1/2 1/1 1/1 2/1 2/1 3/1 3/1 4/1 5/1 6/1 - -",
                14: "1/10 1/4 1/3 1/2 1/1 1/1 2/1 2/1 3/1 3/1 4/1 4/1 5/1 6/1 -",
                15: "1/12 1/5 1/3 1/2 1/1 1/1 1/1 2/1 2/1 3/1 3/1 4/1 5/1 5/1 6/1",
            },
        },
        {
            crs: ["2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20"],
            rows: {
                16: "1/5 1/3 1/2 1/1 1/1 1/1 2/1 2/1 2/1 3/1 4/1 4/1 5/1 5/1 6/1 - - - -",
                17: "1/7 1/4 1/3 1/2 1/1 1/1 1/1 2/1 2/1 2/1 3/1 3/1 4/1 4/1 5/1 6/1 - - -",
                18: "1/7 1/5 1/3 1/2 1/1 1/1 1/1 2/1 2/1 2/1 3/1 3/1 4/1 4/1 5/1 6/1 6/1 - -",
                19: "1/8 1/5 1/3 1/2 1/2 1/1 1/1 1/1 2/1 2/1 2/1 3/1 3/1 4/1 4/1 5/1 6/1 6/1 -",
                20: "1/9 1/6 1/4 1/2 1/2 1/1 1/1 1/1 1/1 2/1 2/1 2/1 3/1 3/1 4/1 4/1 5/1 5/1 6/1",
            },
        },
    ];
    const table = {};
    for (const block of blocks) {
        for (const [level, row] of Object.entries(block.rows)) {
            const cells = row.split(" ");
            table[level] = block.crs.map((cr, i) => ({ cr: parseCr(cr), cell: cells[i] }));
        }
    }
    return table;
})();

/** Одиночный монстр: CR для отряда из 4, 5 и 6 персонажей. */
const SOLO = {
    1: [1, 2, 2], 2: [2, 3, 4], 3: [3, 4, 5], 4: [4, 5, 6], 5: [7, 8, 9],
    6: [8, 9, 10], 7: [9, 10, 11], 8: [10, 11, 12], 9: [11, 12, 13], 10: [12, 13, 14],
    11: [13, 14, 15], 12: [15, 16, 17], 13: [16, 17, 18], 14: [17, 18, 19], 15: [18, 19, 20],
    16: [19, 20, 21], 17: [20, 21, 22], 18: [20, 21, 22], 19: [21, 22, 23], 20: [22, 23, 24],
};

/** Границы по доле отряда: полегче считают как две трети, смертельный как полтора. */
// Три полосы шкалы. Сверх смертельного (от 1,55) - тоже смертельный, только
// с запасом: отдельной полосой он читался как текущая оценка.
const GRADES = [
    { name: "Лёгкий", from: 0, cls: "easy", color: "color-mix(in srgb, var(--color-green) 40%, var(--background-modifier-border))" },
    { name: "Честный", from: 0.83, cls: "medium", color: "color-mix(in srgb, var(--color-orange) 40%, var(--background-modifier-border))" },
    { name: "Смертельный", from: 1.25, cls: "deadly", color: "color-mix(in srgb, var(--color-red) 40%, var(--background-modifier-border))" },
];
const OVER = 1.55;

function parseCr(value) {
    if (typeof value === "number") return value;
    const text = String(value === undefined || value === null ? "" : value).trim();
    if (!text) return null;
    const parts = text.split("/");
    const n = parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : Number(text);
    return isNaN(n) ? null : n;
}

/**
 * Сколько персонажей отряда стоит один монстр этого CR по таблице
 * "несколько монстров". null - в таблице прочерк или CR выше неё: такой
 * монстр считается одиночкой (soloShare).
 */
function covers(level, cr) {
    const row = MULTI[level];
    if (!row) return 0;
    const exact = row.find((c) => Math.abs(c.cr - cr) < 1e-6);
    if (exact && exact.cell !== "-") {
        const [pcs, monsters] = exact.cell.split("/").map(Number);
        return pcs / monsters;
    }
    if (cr < row[0].cr) return 1 / 12;
    if (exact || cr > row[row.length - 1].cr) return null;
    // Нестандартный CR между столбцами - по ближайшему меньшему.
    const below = row.filter((c) => c.cr < cr);
    const cell = below[below.length - 1].cell;
    if (cell === "-") return null;
    const [pcs, monsters] = cell.split("/").map(Number);
    return pcs / monsters;
}

/**
 * Доля отряда для монстра-одиночки по первой таблице Занатара. F - CR из
 * строки уровня для размера отряда (меньше 4 - как на 4, больше 6 - как на
 * 6): это 1,0. Каждый CR выше прибавляет 0,25 (F+1 - смертельный, F+2 - сверх
 * смертельного), каждый ниже отнимает 1/9 (F-3 - две трети, лёгкий).
 */
function soloShare(level, party, cr) {
    const row = SOLO[level];
    if (!row) return 0;
    const fair = row[party <= 4 ? 0 : party === 5 ? 1 : 2];
    return cr >= fair ? 1 + 0.25 * (cr - fair) : Math.max(0, 1 - (fair - cr) / 9);
}

/** Легендарное существо: легендарные действия, действия логова или легендарное сопротивление. */
function isLegendary(creature) {
    if (!creature) return false;
    const has = (k) => Array.isArray(creature[k]) ? creature[k].length > 0 : !!creature[k];
    if (has("legendary_actions") || has("lair_actions")) return true;
    return (creature.traits || []).some((t) => /легендарн\S*\s+сопротивлени/i.test(String(t && t.name)));
}

/** Множитель за число врагов в бою: сверка с XP Книги мастера (скилл campaign-design). */
function countFactor(n) {
    if (n <= 1) return 1 / 3;
    if (n === 2) return 2 / 3;
    if (n <= 6) return 1;
    if (n <= 10) return 1.3;
    if (n <= 14) return 1.7;
    return 2;
}

/** Число героев с одним знаком после запятой: 7,5. */
function num(x) {
    const n = Math.round(x * 10) / 10;
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

/** "7 персонажей", "4,1 персонажа": дробное число берёт родительный падеж единственного. */
function heroes(x) {
    const n = Math.round(x * 10) / 10;
    return `${num(n)} ${Number.isInteger(n) ? plural(n, "персонаж", "персонажа", "персонажей") : "персонажа"}`;
}


function fmtFactor(f) {
    if (Math.abs(f - 1 / 3) < 1e-6) return "1/3";
    if (Math.abs(f - 2 / 3) < 1e-6) return "2/3";
    return fmt(f);
}

function readStore(store) {
    if (!store || typeof store.subscribe !== "function") return undefined;
    let value;
    const result = store.subscribe((v) => {
        value = v;
    });
    if (typeof result === "function") result();
    else if (result && typeof result.unsubscribe === "function") result.unsubscribe();
    return value;
}

function plural(n, one, few, many) {
    const k = Math.abs(Math.round(n)) % 100;
    const d = k % 10;
    if (k > 10 && k < 20) return many;
    if (d === 1) return one;
    if (d >= 2 && d <= 4) return few;
    return many;
}

function fmt(n) {
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

module.exports = class XgeDifficultyPlugin extends Plugin {
    onload() {
        this.current = null;
        this.app.workspace.onLayoutReady(() => this.install());
        this.registerEvent(this.app.workspace.on("layout-change", () => this.paintHeaders()));
    }

    onunload() {
        if (this.store && this.original) this.store.difficulty = this.original;
        if (this.observer) this.observer.disconnect();
        this.rebuildTrackerViews();
    }

    install() {
        const tracker = this.app.plugins.plugins[TRACKER_ID];
        const store = tracker && tracker.tracker;
        if (!store || typeof store.difficulty !== "function" || store.difficulty.xgeWrapped) return;
        this.trackerPlugin = tracker;
        this.store = store;
        this.original = store.difficulty;
        const wrapped = (plugin) => this.wrapStore(this.original.call(store, plugin));
        wrapped.xgeWrapped = true;
        store.difficulty = wrapped;

        this.observer = new MutationObserver(() => this.paintHeaders());
        // characterData: трекер обновляет число сложности правкой текстового узла.
        this.observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        // Шапка и полоска берут стор один раз при создании: пересобираем панели.
        this.rebuildTrackerViews();
    }

    rebuildTrackerViews() {
        for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_VIEW)) {
            if (typeof leaf.rebuildView === "function") leaf.rebuildView();
        }
    }

    /** Стор того же вида, что у трекера, но со своим расчётом поверх его обновлений. */
    wrapStore(inner) {
        return {
            subscribe: (run) => inner.subscribe(() => {
                const result = this.compute();
                this.current = result;
                run(result);
                window.setTimeout(() => this.paintHeaders(), 0);
            }),
        };
    }

    compute() {
        const creatures = readStore(this.store) || [];
        const levels = [];
        const monsters = [];
        for (const c of creatures) {
            // Скрытые (hidden) - резерв, которого в бою ещё нет: не считаются вовсе.
            if (!c || c.enabled === false || c.friendly || c.hidden) continue;
            if (c.player) {
                if (c.level) levels.push(Number(c.level));
                continue;
            }
            monsters.push(c);
        }
        const party = levels.length;
        const level = party ? Math.max(1, Math.min(20, Math.round(levels.reduce((s, l) => s + l, 0) / party))) : 0;
        const bestiary = (name) => typeof this.trackerPlugin.getCreatureFromBestiary === "function"
            ? this.trackerPlugin.getCreatureFromBestiary(name) : null;

        // Легендарные и те, чей CR в таблице "несколько монстров" стоит прочерком,
        // идут по таблице одиночек сразу долей отряда; остальные - по таблице
        // нескольких монстров, и к ним применяется множитель за число врагов.
        let worth = 0;
        let solo = 0;
        const solos = [];
        for (const m of monsters) {
            let cr = parseCr(m.cr);
            if (cr === null) cr = parseCr(bestiary(m.name)?.cr);
            if (cr === null) cr = 0;
            if (!level) continue;
            const stat = m.creature || bestiary(m.name);
            const each = isLegendary(stat) ? null : covers(level, cr);
            if (each === null) {
                const s = soloShare(level, party, cr);
                solo += s;
                solos.push({ name: m.display || m.name, share: s });
            } else {
                worth += each;
            }
        }

        const foes = monsters.length;
        const factor = countFactor(foes);
        const table = party ? worth / party : 0;
        const ratio = solo + table * factor;
        const grade = [...GRADES].reverse().find((g) => ratio >= g.from) || GRADES[0];
        const w = Math.round(worth * 10) / 10;
        // Расчёт словами Занатара: монстры - эквивалент стольких-то персонажей, и это
        // сравнивается с числом персонажей в отряде.
        this.party = party;
        const H = (x) => heroes(x * party);
        const lines = [`${grade.name} бой${ratio >= OVER ? " с запасом" : ""}: враги - эквивалент ${H(ratio)}, в отряде ${party}.`];
        if (worth && (factor !== 1 || solos.length)) lines.push(
            `По таблице Занатара ${solos.length ? "остальные монстры" : "монстры"} - эквивалент ${heroes(w)}.`);
        if (worth && factor < 1) lines.push(
            `Врагов ${foes === 1 ? "один" : "двое"}: ${foes === 1 ? "у одного монстра" : "у двоих"} мало действий за раунд, ` +
            `отряд разбирается с ${foes === 1 ? "ним" : "ними"} быстрее, поэтому их стоимость умножается на ${fmtFactor(factor)}: ${H(table * factor)}.`);
        if (worth && factor > 1) lines.push(
            `Врагов ${foes}: толпа бьёт чаще, чем отряд успевает её проредить, поэтому их стоимость умножается на ${fmtFactor(factor)}: ${H(table * factor)}.`);
        for (const x of solos) lines.push(`${x.name} слишком силён для общей таблицы и считается отдельно, как одиночка: эквивалент ${H(x.share)}.`);
        lines.push(`Для отряда из ${party}: лёгкий - до ${num(GRADES[1].from * party)}, честный - до ${num(GRADES[2].from * party)}, дальше смертельный.`);
        const summary = party && monsters.length ? lines.join("\n") : "Нет отряда или монстров.";
        return {
            difficulty: {
                displayName: grade.name,
                summary,
                cssClass: grade.cls,
                value: party && monsters.length ? Math.max(ratio, 0.001) : 0,
                title: "Сложность",
                intermediateValues: [],
            },
            // Шкала 13.x делит полосы поровну, служебная граница 1.9 ей не нужна:
            // она рисовалась бы лишней полосой "Шкала".
            thresholds: GRADES.map((g) => ({ displayName: g.name, minValue: g.from })),
            labels: ["Лёгкий", "Смертельный"],
        };
    }

    /** Слово сложности вместо XP в шапке боя. */
    paintHeaders() {
        if (!this.current) return;
        const text = this.current.difficulty.displayName;
        for (const el of document.querySelectorAll(".initiative-tracker-xp.encounter-xp")) {
            if (el.textContent !== text) el.textContent = text;
            el.setAttribute("aria-label", this.current.difficulty.summary);
        }
        this.paintBands();
    }

    /*
     * Шкала сложности Initiative Tracker 13.x (.difficulty-bands-container). Для
     * системы dnd5e трекер сам зовёт первую полосу "Trivial" и пишет у числа
     * "XP"; у нас это скольким персонажам равны монстры. Здесь только перевод готового DOM, и каждый
     * текст пишется, лишь если он другой: иначе наблюдатель зациклится.
     */
    paintBands() {
        // Текст меняется в самом текстовом узле: замена textContent выбросила бы
        // узел, который трекер дальше обновляет сам, и на экране застыло бы старое.
        const set = (el, value) => {
            if (!el || el.textContent === value) return;
            const node = [...el.childNodes].find((n) => n.nodeType === 3);
            if (node) node.data = value;
            else el.textContent = value;
        };
        const aria = (el, value) => { if (el.getAttribute("aria-label") !== value) el.setAttribute("aria-label", value); };
        const name = (n) => (n === "Trivial" ? GRADES[0].name : n);
        const range = (label) => {
            let m = /^(.+?): ([\d.,]+) to (?:below|at most) ([\d.,]+) XP\.$/.exec(label);
            if (m) return `${name(m[1])}: эквивалент от ${num(Number(m[2]) * this.party)} до ${num(Number(m[3]) * this.party)} персонажей`;
            m = /^(.+?): (?:at least|above) ([\d.,]+) XP\. No upper limit\.$/.exec(label);
            if (m) return `${name(m[1])}: эквивалент от ${num(Number(m[2]) * this.party)} персонажей`;
            return null;
        };
        for (const box of document.querySelectorAll(".difficulty-bands-container")) {
            const caption = box.querySelector(".difficulty-caption");
            const value = caption && caption.querySelector(":scope > span");
            if (value && /XP$/.test(value.textContent.trim())) {
                set(value, `эквивалент ${heroes(this.current.difficulty.value * this.party)}`);
                aria(value, `Скольким персонажам равны монстры по Занатару; в отряде ${this.party}`);
            }
            const details = box.querySelector(".difficulty-details-toggle");
            if (details && details.textContent.trim() === "Details") {
                set(details, "Расчёт");
                aria(details, "Как посчитана сложность");
            }
            for (const el of box.querySelectorAll(".difficulty-band, .legend-item")) {
                const label = el.getAttribute("aria-label");
                const fixed = label && range(label);
                if (fixed) aria(el, fixed);
                const said = el.getAttribute("aria-description");
                const told = said && range(said);
                if (told && said !== told) el.setAttribute("aria-description", told);
            }
            // В .legend-name лежит точка <i> и текст: меняется только текстовый узел.
            // "Лёгкий. The bar shows the total budget...": трекер так пишет, когда
            // название полосы (у него первая всегда Trivial) не совпало с нашей
            // оценкой. У нас это одно и то же - "Лёгкий", пояснение лишнее.
            for (const el of document.querySelectorAll(".difficulty-override")) {
                if (el.style.display !== "none") el.style.display = "none";
            }
            for (const el of box.querySelectorAll(".legend-name")) {
                for (const node of el.childNodes) {
                    if (node.nodeType !== 3 || !node.textContent.trim()) continue;
                    const fixed = node.textContent.replace("Trivial", GRADES[0].name);
                    if (fixed !== node.textContent) node.textContent = fixed;
                }
            }
            // Свой приглушённый цвет каждой полосе и точке легенды: у трекера все,
            // кроме первой, одного яркого цвета. Метка data-xge - чтобы не красить дважды.
            const paint = (el, i) => {
                const c = GRADES[i] && GRADES[i].color;
                if (!c || !el || el.dataset.xge === String(i)) return;
                el.style.backgroundColor = c;
                el.dataset.xge = String(i);
            };
            box.querySelectorAll(".difficulty-band").forEach((el, i) => paint(el, i));
            box.querySelectorAll(".legend-item").forEach((el, i) => paint(el.querySelector(".legend-name > i"), i));
        }
    }
};
