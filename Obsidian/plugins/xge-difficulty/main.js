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
const GRADES = [
    { name: "Лёгкий", from: 0, cls: "easy" },
    { name: "Честный", from: 0.83, cls: "medium" },
    { name: "Смертельный", from: 1.25, cls: "deadly" },
    { name: "Сверх смертельного", from: 1.55, cls: "deadly" },
];
// Шкала полоски: с ней жёлтая зона трекера (0.33-0.66) ложится на честный бой,
// а красная начинается со смертельного.
const BAR_MAX = 1.9;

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

function r2(x) {
    return x.toFixed(2).replace(".", ",");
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
        this.observer.observe(document.body, { childList: true, subtree: true });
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
                solos.push(`${m.display || m.name} ${r2(s)}`);
            } else {
                worth += each;
            }
        }

        const foes = monsters.length;
        const factor = countFactor(foes);
        const table = party ? worth / party : 0;
        const raw = solo + table;
        const ratio = solo + table * factor;
        const grade = [...GRADES].reverse().find((g) => ratio >= g.from) || GRADES[0];
        const w = Math.round(worth * 10) / 10;
        const lines = [`${grade.name} бой: доля ${r2(ratio)}.`];
        if (solos.length) lines.push(`Одиночки по своей таблице: ${solos.join(", ")}.`);
        if (worth) lines.push(
            `${solos.length ? "Остальные" : "Монстры"} стоят ${fmt(w)} ${plural(w, "персонажа", "персонажей", "персонажей")}, ` +
            `в отряде ${party}: доля ${r2(table)}, × ${fmtFactor(factor)} за ${foes} ${plural(foes, "врага", "врагов", "врагов")}.`);
        if (solos.length && worth) lines.push(`Без множителя было бы ${r2(raw)}.`);
        lines.push("Лёгкий - около 2/3, честный - 1, смертельный - до 1,5.");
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
            thresholds: [
                ...GRADES.map((g) => ({ displayName: g.name, minValue: g.from })),
                { displayName: "Шкала", minValue: BAR_MAX },
            ],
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
    }
};
