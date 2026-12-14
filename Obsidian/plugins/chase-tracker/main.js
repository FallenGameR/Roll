"use strict";

/*
 * Погоня по правилам "DnD Lists n Rules/Rules/Погоня/Погоня Правила.md".
 *
 * Открывается тремя способами:
 * - значок бегущего человечка на левой ленте Обсидиана;
 * - команда "Погоня: открыть панель" (Ctrl+P);
 * - кнопка "Начать погоню" в трекере инициативы: противник - тот, чей ход;
 * - код-блок chase в заметке: кнопка, которая кладёт в панель противника,
 *   колоду и стартовую дистанцию и открывает её:
 *
 * ```chase
 * убегающий: Йарно
 * колода: Подземье
 * дистанция: Средняя
 * раунды: Рывок, Выстрел
 * запрет: Гарь, Топь
 * ```
 *
 * раунды - манёвры противника по порядку раундов, имена карточек из
 * Манёвры/<Догоняющий|Убегающий>. В раунде N панель кладёт N-й вместо карты
 * наугад; дальше списка - снова наугад. Мастер перевыбирает в панели как обычно.
 * запрет - сцены колоды, которые в этой погоне не тянутся: в окне выбора они
 * серые (руками выбрать можно), кубик d12 их пропускает.
 *
 * Дистанцию меняют, перетаскивая токен убегающего по дорожке или щёлкая по
 * клетке. Дорожек две: в раунде догоняют двое, и у каждого своя дистанция,
 * иначе группа, где догоняющих больше, получает лишние броски. Первый из пары
 * идёт по первой дорожке, второй - по второй.
 *
 * Карточки показываются печатными картами (image_banner). Ctrl-наведение даёт
 * обычный предпросмотр заметки, щелчок по большой карте - карту на весь экран,
 * двойной щелчок или Ctrl+щелчок - заметку во вкладке. Сцену тянет наугад
 * кубик d12 рядом с DC или выбирают из колоды местности; со сменой раунда она
 * не меняется. Состояние панели хранится в data.json плагина.
 */

const { Plugin, ItemView, MarkdownRenderChild, MarkdownRenderer, Modal, Notice, parseYaml, setIcon, TFile } = require("obsidian");

const VIEW = "chase-tracker-view";
const TRACKER_VIEW = "initiative-tracker-view";
const ROOT = "DnD Lists n Rules/Rules/Погоня";
const SCENES = `${ROOT}/Сцены`;
const MOVES = `${ROOT}/Манёвры`;
// Двенадцатигранник анфас: внешний пятиугольник, внутренний перевёрнутый и рёбра между ними.
const D12_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
<polygon points="12,1.5 22.3,9 18.4,21 5.6,21 1.7,9"/>
<polygon points="12,17.5 7.2,14 9,8.4 15,8.4 16.8,14"/>
<path d="M12,1.5 L12,5.5 M9,8.4 L12,5.5 L15,8.4 M22.3,9 L16.8,14 M18.4,21 L12,17.5 L5.6,21 M1.7,9 L7.2,14"/>
<text x="12" y="13.6" font-size="5" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">12</text></svg>`;
const PLAYERS = "Adventure/Players/Characters";

/*
 * Наши кнопки в панели Initiative Tracker 13.x живут в общей группе
 * .roll-tracker-actions справа в ряду .buttons .clean, перед "⋯" (More tracker
 * actions). Встроенные Set player initiative, Save, Load, журнал и Player View
 * Мастеру не нужны и прячутся; Add заменяет наш "+" (жмёт спрятанную Add:
 * встроенную кнопку не переделываем, ею владеет svelte). Группу создаёт тот
 * плагин, что пришёл первым; порядок в ней задаёт data-order. Всё двигается,
 * только если стоит не на месте: иначе MutationObserver зациклится.
 */
const TRACKER_HIDDEN = ["Set player initiative", "Add", "Save", "Load", "Open log file", "Open player view"];

function trackerActions(container) {
    const buttons = container.querySelector(".buttons");
    if (!buttons) return null;
    const host = buttons.querySelector(".clean") || buttons;
    let add = null;
    for (const b of buttons.querySelectorAll("button")) {
        const key = b.getAttribute("aria-label") || b.textContent.trim();
        if (!TRACKER_HIDDEN.includes(key)) continue;
        if (key === "Add") add = b;
        if (b.style.display !== "none") b.style.display = "none";
    }
    const menu = host.querySelector(':scope > [aria-label="More tracker actions"]');
    if (menu && menu.style.padding !== "0px 8px") menu.style.padding = "0 8px";
    let group = host.querySelector(":scope > .roll-tracker-actions");
    if (!group) {
        group = createDiv({ cls: "roll-tracker-actions" });
        group.style.cssText = "display:flex;align-items:center;gap:4.8px;flex-wrap:nowrap";
    }
    if (group.parentElement !== host || (menu && group.nextSibling !== menu)) host.insertBefore(group, menu || null);
    if (add) {
        let plus = group.querySelector(".roll-tracker-add");
        if (!plus) plus = trackerButton("roll-tracker-add", "plus", "Добавить в бой", () => {
            const real = container.querySelector(".buttons .clean button.roll-tracker-native-add")
                || [...container.querySelectorAll(".buttons button")].find((b) => b.textContent.trim() === "Add");
            if (real) real.click();
        });
        add.classList.add("roll-tracker-native-add");
        placeTrackerAction(group, plus, 0);
    }
    return group;
}

/* Кнопка-значок в стиле встроенных кнопок трекера: в рамке, высотой с них. */
function trackerButton(cls, icon, label, onclick) {
    const b = createEl("button", { cls, attr: { "aria-label": label, type: "button" } });
    setIcon(b, icon);
    b.addEventListener("click", onclick);
    return b;
}

function placeTrackerAction(group, el, order) {
    el.dataset.order = String(order);
    if (el.style.padding !== "0px 8px") el.style.padding = "0 8px";
    const next = [...group.children].find((c) => c !== el && Number(c.dataset.order) > order) || null;
    if (el.parentElement === group && el.nextElementSibling === next) return;
    group.insertBefore(el, next);
}
// Шестигранник: грань с шестью точками.
const D6_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
<rect x="3" y="3" width="18" height="18" rx="3.5"/>
<g fill="currentColor" stroke="none"><circle cx="8" cy="7.5" r="1.6"/><circle cx="8" cy="12" r="1.6"/><circle cx="8" cy="16.5" r="1.6"/>
<circle cx="16" cy="7.5" r="1.6"/><circle cx="16" cy="12" r="1.6"/><circle cx="16" cy="16.5" r="1.6"/></g></svg>`;
// Ступени уровня из правил погони: DC простых проверок и урон лёгкий/тяжёлый.
const TIERS = [
    { from: 1, to: 4, dc: 12, light: "1d10", heavy: "2d10" },
    { from: 5, to: 10, dc: 15, light: "2d10", heavy: "4d10" },
    { from: 11, to: 16, dc: 15, light: "4d10", heavy: "10d10" },
    { from: 17, to: 20, dc: 15, light: "10d10", heavy: "18d10" },
];

const DIST = [
    { name: "Бой", ft: 5 },
    { name: "Близкая", ft: 30 },
    { name: "Средняя", ft: 60 },
    { name: "Дальняя", ft: 120 },
    { name: "Предельная", ft: 240 },
];
const GONE = DIST.length;
const GONE_TIP = "Ушёл";
const RULES = `${ROOT}/Погоня Правила.md`;

const FUGITIVE_MOVES = ["Бег", "Рывок", "Спрятаться", "Помешать", "Выстрел", "Придумать"];
const PURSUER_MOVES = ["Бег", "Рывок", "Срезать", "Окрик", "Выстрел", "Придумать"];

const CSS = `
.chase { padding: 6px 4px; }
.chase-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
.chase-bar input { width: 9em; }
.chase-bar .chase-sp { flex: 1; }
.chase-status { color: var(--text-muted); }
.chase-lane { display: grid; grid-template-columns: 22px 84px 1fr; gap: 8px; align-items: center; margin: 8px 0; }
/* Первая колонка "Дорожка N" одинаковая в инициативе и на дорожках: узкая полоска с вертикальной подписью. */
.chase-lane-no, .chase-track-label { align-self: stretch; display: flex; align-items: center; justify-content: center; font-size: 0.85em; color: var(--text-muted); border-radius: 6px; background: var(--background-secondary); }
.chase-lane.is-idle { opacity: 0.45; }
.chase-lanes.is-shared { display: grid; grid-template-columns: 22px 84px 1fr; gap: 8px; align-items: center; margin: 8px 0; }
.chase-lanes.is-shared > .chase-lane { display: contents; }
.chase-lanes.is-shared .chase-start { grid-row: span 2; align-self: center; }
.chase-lane-name { font-size: 0.8em; color: var(--text-normal); margin-top: 4px; text-align: center; line-height: 1.1; }
/* Дорожка в том же стиле, что клетки инициативы: отдельные скруглённые плитки, текущая подсвечена акцентом. */
.chase-road { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
.chase-cell { min-height: 92px; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 6px;
  padding: 6px 2px 8px; font-size: 0.8em; cursor: pointer; border-radius: 6px; background: var(--background-secondary); }
.chase-cell:hover { background: var(--background-modifier-hover); }
.chase-cell-label { text-align: center; color: var(--text-muted); line-height: 1.15; }
.chase-cell-label small { display: block; color: var(--text-faint); font-size: 0.85em; }
/* Разрыв между догоняющим и убегающим: чем дальше клетка, тем гуще заливка. */
.chase-cell.is-on { background: color-mix(in srgb, var(--interactive-accent) 22%, var(--background-secondary)); }
.chase-cell.is-on .chase-cell-label { color: var(--text-normal); }
.chase-cell.is-drop { box-shadow: inset 0 0 0 2px var(--interactive-accent); }
/* Противник оформлен как токен NPC: тёмная тонкая кайма, цветное кольцо, внутренняя тонкая кайма; внутри только буква. */
.chase-foe { --ring: #b5473a; background: radial-gradient(circle at 50% 40%, #3a3330, #1f1b19); color: #efe6da; border: none;
  box-shadow: inset 0 0 0 1.5px #1e1e1e, inset 0 0 0 5px var(--ring), inset 0 0 0 6.5px #1e1e1e, 0 0 0 1px #1e1e1e, 0 3px 8px rgba(0,0,0,.5); }
.chase-foe.is-mini { box-shadow: inset 0 0 0 1px #1e1e1e, inset 0 0 0 3px var(--ring), inset 0 0 0 4px #1e1e1e, 0 0 0 1px #1e1e1e; }
.chase-foe svg { width: 55%; height: 55%; }
.chase-tok.chase-foe { font-size: 26px; font-weight: 600; line-height: 1; }
.chase-tok.chase-foe.is-big { font-size: 30px; }
.chase-tok.chase-foe.is-mini { font-size: 15px; }
.chase-start { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; }
.chase-tok { width: 56px; height: 56px; border-radius: 50%; object-fit: cover; display: inline-flex; align-items: center; justify-content: center;
  background: var(--background-modifier-border); color: var(--text-normal); font-weight: 700; font-size: 1.3em; margin-top: 4px;
  filter: drop-shadow(0 2px 3px rgba(0,0,0,.5)); }
.chase-tok.is-fug { cursor: grab; }
.chase-tok.is-link { cursor: pointer; }
.chase-tok.is-big { width: 64px; height: 64px; margin: 0; }
.chase-tok.is-mini { width: 32px; height: 32px; margin: 0; font-size: 0.9em; filter: none; }
.chase-banner { margin: 18px 0 6px 0; color: var(--text-normal); }
.chase-banner-title { font-weight: 600; margin-bottom: 2px; }
.chase-h { font-weight: 600; margin: 10px 0 4px; }
.chase-crop { aspect-ratio: 726 / 1026; overflow: hidden; border-radius: 6px; }
.chase-crop img { width: 113.2231% !important; max-width: none !important; height: auto; margin: -6.6116% 0 0 -6.6116%; display: block; }
.chase-scene { display: grid; grid-template-columns: minmax(120px, 200px) 1fr; gap: 12px; align-items: start; }
.chase-scene .chase-crop { cursor: zoom-in; }
.chase-scene p { margin: 0 0 6px; }
.chase-launch { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 6px 0; }
.chase-launch button { display: inline-flex; align-items: center; gap: 6px; }
.chase-launch button svg { width: 16px; height: 16px; }
.chase-launch-info { color: var(--text-muted); }
.chase-text { margin: 0; padding: 4px 14px !important; }
.chase-text .markdown-preview-view { padding: 0 !important; }
.chase-pickrow { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 8px 0 12px; }
.chase-pickrow .chase-pickbtn { margin: 0; }
.chase-pickrow > .chase-h { margin: 0; flex: 0 1 auto; }
.chase-pickrow > .chase-who .chase-tok.is-mini { width: 46px; height: 46px; font-size: 1.1em; }
/* Кубик отодвинут от правого края настолько же, насколько он ниже верха группы. */
.chase-pickrow > .chase-corner { margin-right: 20px; }
/* Плашка по центру между кнопками слева и кубиком справа; без плашки кубик прижат вправо. */
.chase-pickrow > .chase-corner { flex: 1 1 auto; justify-content: flex-end; }
.chase-pickrow > .chase-corner { gap: 0; }
.chase-pickrow > .chase-corner > .chase-dc { margin: 0 auto; }
.chase-pickrow > .chase-corner > .chase-d12 { margin-left: 12px; }
.chase-pickrow > .chase-who { margin-left: 0; }
/* Текст карты начинается с той же вертикали, что вторая кнопка в строке: 200 + 12 px. */
.chase-note { color: var(--text-muted); margin: 0 0 8px; }
.chase-corner { margin-left: auto; display: flex; flex-direction: row; align-items: center; gap: 8px; }
.chase-dc { display: inline-flex; align-items: stretch; gap: 0; padding: 4px 4px; height: auto; border-radius: 10px;
  border: 1px solid var(--cg, var(--background-modifier-border)); background: transparent; box-shadow: none; cursor: pointer; }
.chase-dc:hover { background: var(--background-modifier-hover); }
.chase-dc-cell { display: flex; flex-direction: column; align-items: center; padding: 0 10px; line-height: 1.2; }
.chase-dc-cell + .chase-dc-cell { border-left: 1px solid var(--background-modifier-border); }
.chase-dc-k { font-size: 0.72em; color: var(--text-muted); white-space: nowrap; }
.chase-dc-v { font-size: 1.05em; color: var(--text-normal); white-space: nowrap; }
.chase-dc-cell.is-main .chase-dc-v { font-weight: 700; }
.chase-dc-cell.is-manual .chase-dc-v, .chase-dc-cell.is-manual .chase-dc-k { color: var(--text-accent); }
.chase-pick-text-one { grid-area: 1 / 1; visibility: hidden; align-self: start; }
.chase-pick-text-one.is-shown { visibility: visible; }
.chase-pick-text { display: grid; margin-top: 14px; max-height: 45vh; overflow: auto; padding: 0; }
.chase-pick-text .chase-text { margin: 0; }
.chase-pick-modal .chase-card.is-banned { opacity: 0.35; filter: grayscale(1); }
.chase-strip { cursor: pointer; }
.chase-strip-hint { color: var(--text-muted); font-size: 0.9em; }
.chase-strip-pair { cursor: pointer; }
.chase-init-modal { width: min(520px, 94vw); }
.chase-init-bulk { width: 100%; margin-bottom: 12px; }
.chase-init-row { display: flex; align-items: center; gap: 10px; margin: 6px 0; }
.chase-init-row .chase-tok.is-mini { width: 36px; height: 36px; }
.chase-init-name { flex: 1 1 auto; }
.chase-init-row input { width: 5em; text-align: center; }
.chase-init-row input.is-error { border-color: var(--text-error); }
.chase-init-hint { margin-top: 12px; font-size: 0.85em; color: var(--text-muted); }
.chase-init-hint.is-error { color: var(--text-error); }
.chase-pick-modal .modal-title { display: flex; align-items: center; gap: 12px; margin-bottom: 6px; }
.chase-pick-modal .modal-title .chase-tok.is-mini { width: 46px; height: 46px; font-size: 1.1em; }
.chase-lvl-modal { width: min(560px, 94vw); }
.chase-lvl-auto { width: 100%; margin-bottom: 12px; height: auto; padding: 8px; }
.chase-lvl-auto.is-current, .chase-lvl-btns button.is-current { background: var(--interactive-accent); color: var(--text-on-accent); }
.chase-lvl-btns button.is-auto { outline: 1px solid var(--interactive-accent); }
.chase-lvl-tier { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 8px; }
.chase-lvl-tier.is-current { background: var(--background-modifier-hover); }
.chase-lvl-info { flex: 0 0 190px; }
.chase-lvl-range { font-weight: 600; }
.chase-lvl-nums { font-size: 0.85em; color: var(--text-muted); }
.chase-lvl-btns { display: flex; flex-wrap: wrap; gap: 4px; }
.chase-lvl-btns button { min-width: 34px; padding: 0 6px; }
.chase-d12 { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0;
  border-radius: 999px; border: 1px solid var(--cg); background: none; box-shadow: none; color: var(--text-normal); cursor: pointer; }
.chase-d12:hover { background: var(--background-modifier-hover); }
.chase-d12 svg { width: 22px; height: 22px; }
.chase-d12.is-rolling svg { animation: chase-d12-spin 0.2s ease-out; }
@keyframes chase-d12-spin { from { transform: rotate(-200deg) scale(0.7); } to { transform: rotate(0) scale(1); } }
.chase-group { position: relative; --cg: var(--interactive-accent); margin: 12px 0; padding: 4px 12px 10px 12px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--cg) 45%, transparent); border-left: 5px solid var(--cg); }
.chase-group.is-soft { border-color: var(--background-modifier-border); border-left-color: color-mix(in srgb, var(--cg) 40%, var(--background-modifier-border)); }
.chase-group > .chase-h:first-child, .chase-group > .chase-deck:first-child { margin-top: 6px; }
.chase-group .chase-card.is-current .chase-crop { --hl: var(--cg); }
.chase-deck-head { margin: 10px 0 4px; }
.chase-who { display: flex; align-items: center; gap: 8px; }
.chase-deck > summary.chase-h { margin: 0 0 4px; }
.chase-deck[open] > summary { margin-bottom: 12px; }
.chase-deck[open] { margin-bottom: 16px; }
.chase-deck-head .chase-cards { column-gap: 14px; }
.chase-cards { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
.chase-card { text-align: center; font-size: 0.8em; cursor: zoom-in; }
.chase-deck .chase-card { cursor: pointer; }
.chase-card.no-img { border: 1px solid var(--background-modifier-border); border-radius: 5px; padding: 18px 2px; }
/* Рамка текущей карты рисуется внутри карты, чтобы не наезжать на соседей. */
.chase-crop { position: relative; }
.chase-card.is-current .chase-crop::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 3px var(--hl, var(--interactive-accent)); pointer-events: none; }
.chase-deck { margin: 8px 0; }
.chase-empty { aspect-ratio: 726 / 1026; border: 1px dashed var(--background-modifier-border); border-radius: 6px; display: flex; align-items: center; justify-content: center; text-align: center; color: var(--text-muted); padding: 8px; }
.chase-deck .chase-cards { grid-template-columns: repeat(6, 1fr); }
.chase-deck summary { cursor: pointer; font-weight: 600; margin-bottom: 4px; }
/* Кнопка выбора карты: мини-карта слева, подпись справа; по щелчку окно с сеткой. */
.chase-pickbtn { display: flex; align-items: center; gap: 12px; height: auto; margin: 8px 0 12px; padding: 6px 16px 6px 6px; border-radius: 8px;
  border: 1px solid var(--cg); background: var(--background-secondary); box-shadow: none; cursor: pointer; text-align: left; }
/* Ширина кнопки выбора = колонка картинки в .chase-scene (200px), чтобы края совпадали. */
.chase-pickbtn { width: 200px; box-sizing: border-box; padding-right: 10px; }
.chase-pickbtn-text { flex: 1 1 auto; min-width: 0; }
.chase-pickbtn-text > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chase-pickbtn > span:last-child { margin-left: auto; }
.chase-pickbtn:hover { background: var(--background-modifier-hover); }
.chase-pickbtn .chase-crop { width: 40px; border-radius: 4px; flex: none; }
.chase-pickbtn-text { display: flex; flex-direction: column; line-height: 1.25; }
.chase-pickbtn-label { font-size: 0.8em; color: var(--text-muted); }
.chase-pickbtn-name { font-weight: 600; font-size: 1.1em; color: var(--text-normal); }
.chase-pickbtn-hint { font-size: 0.8em; color: var(--text-accent); }
.chase-pickbtn svg { width: 18px; height: 18px; margin-left: 6px; color: var(--text-muted); }
.chase-pick-modal { width: min(1200px, 94vw); max-width: none; }
.chase-pick-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
.chase-pick-grid .chase-card { cursor: pointer; font-size: 0.9em; }
.chase-pick-grid .chase-card:hover .chase-crop { outline: 2px solid var(--interactive-accent); outline-offset: 2px; }
.chase-pick-name { margin-top: 4px; }
.chase-full { position: fixed; inset: 0; z-index: 1000; background: rgba(0,0,0,.85); display: flex; align-items: center; justify-content: center; cursor: zoom-out; }
.chase-full .chase-crop { height: 94vh; border-radius: 12px; }
.chase-party { display: grid; grid-template-rows: repeat(3, auto); grid-auto-flow: column; gap: 4px 6px; align-items: stretch; margin: 4px 0 10px; }

.chase-pair-head { text-align: center; font-size: 0.85em; color: var(--text-muted); padding: 3px; border-radius: 6px 6px 0 0; cursor: pointer; }
.chase-pair-head.is-current { color: var(--text-on-accent); background: var(--interactive-accent); font-weight: 600; }
.chase-seat { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; background: var(--background-secondary); }
.chase-seat.is-current { background: color-mix(in srgb, var(--interactive-accent) 22%, var(--background-secondary)); }
.chase-seat-name { flex: 1; }
.chase-seat input { width: 3.5em; }
.chase-strip { display: flex; align-items: center; gap: 8px; padding: 6px 2px; cursor: pointer; flex-wrap: wrap; }
.chase-strip:hover { background: var(--background-modifier-hover); border-radius: 6px; }
.chase-strip-label { font-weight: 600; margin-right: 4px; }
.chase-strip-pair { display: flex; gap: 3px; padding: 2px; border-radius: 999px; }
.chase-strip-pair.is-current { background: var(--interactive-accent); }
.chase-strip-sep { width: 1px; height: 22px; background: var(--background-modifier-border); }
.chase-strip .chase-round { margin-left: auto; }
.chase-sort { font-weight: normal; }
.chase-icon { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border-radius: 8px; background: var(--interactive-normal); box-shadow: var(--input-shadow); color: var(--text-normal); }
.chase-icon:hover { background: var(--interactive-hover); }
.chase-icon svg { width: 20px; height: 20px; }
.chase-gap { width: 24px; }
.chase-seg { display: inline-flex; }
.chase-verb { margin-left: -6px; margin-right: 2px; white-space: pre; }
.chase-bar input[type=text] { padding-left: 6px; }
.chase-bar .chase-seg { margin-left: 6px; }
.chase-seg button { display: inline-flex; align-items: center; gap: 6px; margin: 0; padding: 0; height: auto; background: none !important; box-shadow: none !important; border: none; color: var(--text-normal); font-size: inherit; cursor: pointer; }
.chase-seg button:hover { color: var(--interactive-accent); }
.chase-seg button > span:first-child { display: inline-flex; align-items: center; }
.chase-seg button svg { width: 15px; height: 15px; color: var(--text-muted); display: block; transform: translateY(1px); }
.chase-reset { color: var(--text-muted); }
.chase-reset:hover { color: var(--text-error); }
.chase-step { margin-left: 6px; font-weight: normal; }
.chase-peek { position: fixed; z-index: 1000; width: 150px; padding: 10px; border-radius: 8px; background: var(--background-primary);
  border: 1px solid var(--background-modifier-border); box-shadow: 0 6px 18px rgba(0,0,0,.45); pointer-events: none; }
.chase-peek-name { font-weight: 600; margin-bottom: 6px; }
.chase-peek.is-empty .chase-peek-name { font-weight: normal; text-align: center; color: var(--text-muted); margin: 0; }
.chase-peek .chase-scene { grid-template-columns: 200px 1fr; gap: 14px; align-items: stretch; }
.chase-peek .chase-scene > div:last-child { display: flex; }
.chase-peek .chase-text { flex: 1; display: flex; align-items: center; }
.chase-round { margin-left: auto; margin-right: 10px; padding: 3px 14px; border-radius: 999px; font-size: 1em; font-weight: normal; background: var(--interactive-accent); color: var(--text-on-accent); }
/* В строке инициативы номер раунда - плашка в стиле соседних кнопок шага. */
.chase-strip .chase-round { display: inline-flex; align-items: center; height: 36px; box-sizing: border-box; margin-right: 0; padding: 0 14px; border-radius: 8px; background: var(--interactive-normal); box-shadow: var(--input-shadow); color: var(--text-normal); font-weight: 600; }`;

function asList(v) {
    if (v == null) return [];
    if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
    return String(v).split(",").map((x) => x.trim()).filter(Boolean);
}

function section(text, title) {
    const lines = text.split("\n");
    const start = lines.findIndex((l) => l.trim() === `# ${title}`);
    if (start < 0) return "";
    const out = [];
    for (let i = start + 1; i < lines.length; i++) {
        if (/^# /.test(lines[i])) break;
        out.push(lines[i]);
    }
    return out.join("\n").trim();
}

function distIndex(name, fallback) {
    const i = DIST.findIndex((d) => d.name.toLowerCase() === String(name || "").trim().toLowerCase());
    return i >= 0 ? i : fallback;
}

function freshState(conf) {
    return { round: 1, dists: [conf.start, conf.start], scene: null, drawn: [] };
}

/* Раньше дорожка была одна: state.dist. Теперь у каждого из пары своя. */
function migrate(state, conf) {
    if (!Array.isArray(state.dists)) {
        const d = typeof state.dist === "number" ? state.dist : conf.start;
        state.dists = [d, d];
        delete state.dist;
    }
    if (!state.inits || typeof state.inits !== "object") state.inits = {};
    if (!state.moves || typeof state.moves !== "object") state.moves = {};
    if (typeof state.pair !== "number") state.pair = Math.max(0, (state.round || 1) - 1);
    return state;
}

/* Одна погоня: настройки conf, состояние state, отрисовка в el. */
class Chase {
    constructor(plugin, el, conf, state, persist, owner, sourcePath, editable) {
        this.plugin = plugin;
        this.app = plugin.app;
        this.el = el;
        this.conf = conf;
        this.state = migrate(state, conf);
        this.persist = persist;
        this.owner = owner;
        this.sourcePath = sourcePath || "";
        this.editable = editable;
    }

    files(prefix) {
        return this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix));
    }

    decks() {
        const set = new Set(this.files(`${SCENES}/`).map((f) => f.parent.name));
        return [...set].sort((a, b) => a.localeCompare(b, "ru"));
    }

    /* Картинка карточки: печатная карта (image_banner), без неё - иллюстрация. */
    image(file) {
        const fm = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
        for (const key of ["image_banner", "image_raw"]) {
            if (!fm[key]) continue;
            const name = String(fm[key]).replace(/^\[\[|\]\]$/g, "").split("|")[0];
            const img = this.app.metadataCache.getFirstLinkpathDest(name, file.path);
            if (img) return this.app.vault.getResourcePath(img);
        }
        return null;
    }

    token(name) {
        if (!name) return null;
        const first = name.split(/[ ,]/)[0];
        const pngs = this.app.vault.getFiles().filter((f) => / токен$/.test(f.basename));
        const hit = pngs.find((f) => f.basename === `${name} токен`) || pngs.find((f) => f.basename.startsWith(first + " ") || f.basename === `${first} токен`);
        return hit ? this.app.vault.getResourcePath(hit) : null;
    }

    pursuers() {
        if (this.conf.pursuers.length) return this.conf.pursuers;
        return this.files(`${PLAYERS}/`)
            .filter((f) => f.parent.path === PLAYERS)
            .map((f) => ({ f, order: Number(this.app.metadataCache.getFileCache(f)?.frontmatter?.order) || 99 }))
            .sort((a, b) => a.order - b.order || a.f.basename.localeCompare(b.f.basename, "ru"))
            .map((x) => x.f.basename);
    }

    findScene(name) {
        const all = this.files(`${SCENES}/`);
        return all.find((f) => f.basename === name && f.parent.name === this.conf.deck) || all.find((f) => f.basename === name) || null;
    }

    deckScenes() {
        return this.files(`${SCENES}/${this.conf.deck}/`).sort((a, b) => a.basename.localeCompare(b.basename, "ru"));
    }

    /* Сцена запрещена в этой погоне (запрет: в блоке chase): серая в окне, кубик её пропускает. */
    banned(f) {
        return (this.conf.ban || []).includes(f.basename);
    }

    drawScene() {
        const st = this.state;
        const all = this.deckScenes();
        const allowed = all.filter((f) => !this.banned(f));
        // Если запрещено всё, запрет не действует: иначе тянуть нечего.
        const deck = allowed.length ? allowed : all;
        let pool = deck.filter((f) => !st.drawn.includes(f.path));
        if (!pool.length) {
            st.drawn = [];
            pool = deck;
        }
        if (!pool.length) {
            st.scene = null;
            return;
        }
        const f = pool[Math.floor(Math.random() * pool.length)];
        st.scene = f.path;
        st.drawn.push(f.path);
    }

    /* Мастер выбрал сцену из колоды сам. */
    pickScene(file) {
        const st = this.state;
        st.scene = file.path;
        if (!st.drawn.includes(file.path)) st.drawn.push(file.path);
        this.commit();
    }

    commit() {
        this.persist(this.conf, this.state);
        this.render();
    }

    setDist(track, i) {
        this.state.dists[track] = Math.min(GONE, Math.max(0, i));
        this.commit();
    }

    /* Заметка карточки во вкладке рядом: на месте панели погоню не теряем. */
    card(file) {
        this.app.workspace.openLinkText(file.path, this.sourcePath, "tab");
    }

    /* Печатная карта на весь экран; закрывается щелчком или Esc. */
    fullscreen(file) {
        const over = document.body.createDiv({ cls: "chase-full" });
        this.picture(over, file);
        const close = () => {
            over.remove();
            document.removeEventListener("keydown", onKey, true);
        };
        const onKey = (e) => {
            if (e.key === "Escape") {
                e.stopPropagation();
                close();
            }
        };
        over.onclick = close;
        document.addEventListener("keydown", onKey, true);
    }

    /* Ctrl-наведение показывает заметку карточки обычным предпросмотром Обсидиана. */
    hover(el, file) {
        el.addEventListener("mouseover", (event) => {
            this.app.workspace.trigger("hover-link", {
                event,
                source: "chase-tracker",
                hoverParent: this.owner,
                targetEl: el,
                linktext: file.path,
                sourcePath: this.sourcePath,
            });
        });
    }

    /* Печатная карта без чёрной рамки под обрез: рамка 48 px из 822 по ширине. */
    picture(parent, file, title) {
        const src = this.image(file);
        if (!src) return null;
        const banner = !!this.app.metadataCache.getFileCache(file)?.frontmatter?.image_banner;
        const box = parent.createDiv({ cls: banner ? "chase-crop" : "" });
        box.createEl("img", { attr: { src, title: title || file.basename } });
        return box;
    }

    /* Противник у каждой погони свой, поэтому вместо портрета у него значок роли. */
    /* Рисованные значки погони из _img/chase/icons. */
    icon(name) {
        const f = this.app.vault.getAbstractFileByPath(`_img/chase/icons/${name}.png`);
        return f instanceof TFile ? this.app.vault.getResourcePath(f) : null;
    }

    /* Противник у каждой погони свой, поэтому вместо портрета у него общий значок. */
    foeTok(parent, cls) {
        const tf = this.conf.foeToken ? this.app.vault.getAbstractFileByPath(this.conf.foeToken) : null;
        if (tf instanceof TFile) {
            return parent.createEl("img", { cls: `chase-tok ${cls}`, attr: { src: this.app.vault.getResourcePath(tf), title: this.foeLabel() } });
        }
        const t = parent.createDiv({ cls: `chase-tok chase-foe ${cls}`, attr: { title: this.foeLabel() } });
        // Противник любой: человек, зверь, повозка. Поэтому без картинки, только первая буква имени.
        t.setText((this.foeName() || (this.conf.flee ? "Д" : "У")).slice(0, 1).toUpperCase());
        return t;
    }

    tok(parent, name, cls) {
        const src = this.token(name);
        const t = src
            ? parent.createEl("img", { cls: `chase-tok ${cls}`, attr: { src, title: name } })
            : parent.createDiv({ cls: `chase-tok ${cls}`, text: (name || "?").slice(0, 1), attr: { title: name } });
        return t;
    }

    async md(parent, text) {
        await MarkdownRenderer.render(this.app, text, parent, this.sourcePath, this.owner);
    }

    renderBar(box) {
        const conf = this.conf;
        const bar = box.createDiv({ cls: "chase-bar" });
        // Кнопки как в Initiative Tracker: значки без подписи, подсказка при наведении.
        const icon = (name, label, fn) => {
            const b = bar.createDiv({ cls: "clickable-icon chase-icon", attr: { "aria-label": label } });
            setIcon(b, name);
            b.onclick = fn;
            return b;
        };
        const reset = () => {
            // Сброс возвращает и инициативу: отряд снова сидит по order из карточек.
            this.state = migrate(freshState(conf), conf);
            this.drawScene();
            this.commit();
        };
        if (this.editable) {
            // Сброс в другом конце ряда от кнопок раундов и только двойным щелчком,
            // чтобы случайный щелчок не стёр идущую погоню.
            const r = icon("rotate-ccw", "Сначала: двойной щелчок", () => new Notice("Погоня сбрасывается двойным щелчком"));
            r.addClass("chase-reset");
            r.ondblclick = reset;
            bar.createDiv({ cls: "chase-gap" });

            // Что делает отряд: догоняет противника или убегает от него.
            // Одна кнопка-щелкунок: показывает текущее, щелчок переключает на другое.
            const seg = bar.createDiv({ cls: "chase-seg" });
            const b = seg.createEl("button", {
                text: conf.flee ? "Отряд убегает" : "Отряд догоняет",
                attr: { "aria-label": conf.flee ? "Щелчок: отряд догоняет" : "Щелчок: отряд убегает" },
            });
            b.empty();
            setIcon(b.createSpan(), "arrow-left-right");
            b.createSpan({ text: conf.flee ? "Отряд убегает" : "Отряд догоняет" });
            b.onclick = () => {
                conf.flee = !conf.flee;
                this.state.moves = {};
                this.commit();
            };
            bar.createSpan({ cls: "chase-verb", text: conf.flee ? ", догоняет" : ", убегает" });
            const who = bar.createEl("input", { type: "text", value: this.foeName(), attr: { placeholder: "имя противника" } });
            // Поле по длине имени: "Таргор Кровавый Меч" должно влезать целиком.
            const fit = () => {
                who.style.width = "9em";
                who.style.width = `${Math.max(who.clientWidth, who.scrollWidth + 16)}px`;
            };
            requestAnimationFrame(fit);
            who.oninput = fit;
            who.onchange = () => {
                conf.fugitive = who.value.trim();
                conf.foeToken = null;
                this.commit();
            };
        } else {
            bar.createSpan({ text: `${conf.flee ? "Отряд убегает от" : "Отряд догоняет"}: ${this.foeLabel()}, ${conf.deck}` });
        }
    }

    /* Шаг раунда вперёд или назад; кнопки стоят справа в строке инициативы. */
    step(d) {
        {
            if (d < 0 && this.state.round <= 1) return;
            if (d > 0 && this.outcome()) {
                new Notice("Погоня окончена: поправьте дистанцию или начните сначала");
                return;
            }
            this.state.round += d;
            const n = this.pairs().length;
            this.state.pair = n ? (((this.state.pair + d) % n) + n) % n : 0;
            this.state.moves = {};
            // Новый раунд: колоды манёвров снова раскрываются до первого выбора.
            // Сцена остаётся прежней: новую Мастер тянет кубиком d12 или выбирает сам.
            for (const k of ["open:fug", "open:p0", "open:p1"]) delete this.plugin.ui[k];
            this.commit();
        }
    }

    /* Роли: отряд догоняет (противник убегает) или отряд убегает (противник догоняет). */
    foeRole() {
        return this.conf.flee ? "Догоняющий" : "Убегающий";
    }

    partyRole() {
        return this.conf.flee ? "Убегающий" : "Догоняющий";
    }

    /* Имя противника; ролевые заглушки прежних версий за имя не считаются. */
    foeName() {
        const n = String(this.conf.fugitive || "").trim();
        return n === "Убегающий" || n === "Догоняющий" ? "" : n;
    }

    foeLabel() {
        return this.foeName() || this.foeRole();
    }

    /* Отряд по инициативе: больше - раньше; без инициативы - по order карточки. */
    ordered() {
        const team = this.pursuers();
        const inits = this.state.inits;
        const val = (n) => (typeof inits[n] === "number" ? inits[n] : -Infinity);
        return team.map((n, i) => ({ n, i })).sort((a, b) => val(b.n) - val(a.n) || a.i - b.i).map((x) => x.n);
    }

    /*
     * Пары по инициативе подряд: первые двое - пара 1, следующие двое -
     * пара 2. Внутри пары кто выше по инициативе, тот на дорожке 1.
     */
    pairs() {
        const order = this.ordered();
        const out = [];
        for (let i = 0; i < order.length; i += 2) out.push([order[i], order[i + 1] || null]);
        return out;
    }

    /* Пара этого раунда: первый идёт по первой дорожке, второй - по второй. */
    pair() {
        const all = this.pairs();
        return all.length ? all[this.state.pair % all.length] : [null, null];
    }

/*
     * Отряд одной таблицей: столбцы - пары по инициативе (кто ходит в каком
     * раунде), строки - дорожки. Первый из каждой пары всегда идёт по
     * дорожке 1, второй - по дорожке 2, это и видно по строкам. Инициатива
     * вводится прямо в клетках; пока фокус ходит по полям, ничего не
     * перерисовывается, а когда фокус ушёл из таблицы (Tab с последнего поля,
     * Enter, щелчок мимо или кнопка), отряд пересаживается по парам.
     */
    renderParty(box) {
        const pairs = this.pairs();
        const cur = this.state.pair % Math.max(1, pairs.length);
        const team = this.pursuers();
        const allSet = team.length > 0 && team.every((n) => typeof this.state.inits[n] === "number");
        // Инициатива - узкая строка: токены по порядку хода, пары через разделитель,
        // текущая подсвечена. Щелчок по паре делает её текущей, по строке - окно ввода.
        const strip = box.createDiv({ cls: "chase-strip", attr: { "aria-label": "Щелчок - вписать инициативу" } });
        strip.createSpan({ cls: "chase-strip-label", text: "Инициатива" });
        if (!allSet) strip.createSpan({ cls: "chase-strip-hint", text: "не брошена, щелчок - вписать" });
        else pairs.forEach((p, i) => {
            if (i) strip.createSpan({ cls: "chase-strip-sep" });
            const g = strip.createDiv({ cls: "chase-strip-pair" + (i === cur ? " is-current" : ""), attr: { "aria-label": `Пара ${i + 1}: догоняет в этом раунде` } });
            for (const n of p) if (n) {
                const t = this.tok(g, n, "is-mini");
                t.setAttr("aria-label", `${n}: ${this.state.inits[n]}`);
            }
            g.onclick = (e) => {
                e.stopPropagation();
                if (i === cur) return;
                this.state.pair = i;
                delete this.state.moves.p0;
                delete this.state.moves.p1;
                this.commit();
            };
        });
        strip.createSpan({ cls: "chase-round", text: `Раунд ${this.state.round}` });
        // Шаг раунда - здесь же, рядом с номером раунда.
        for (const [name, label, d] of [["skip-back", "Предыдущий раунд", -1], ["skip-forward", "Следующий раунд", 1]]) {
            const b = strip.createDiv({ cls: "clickable-icon chase-icon", attr: { "aria-label": label } });
            setIcon(b, name);
            b.onclick = (e) => {
                e.stopPropagation();
                this.step(d);
            };
        }
        strip.onclick = () => this.initModal();
    }

    /*
     * Окно ввода инициативы, как у плагина "Инициатива отряда": сверху строка
     * "через пробел, сверху вниз", ниже персонажи с полями. Enter - применить,
     * пустое поле стирает бросок. После ввода отряд пересаживается по парам.
     */
    initModal() {
        const team = this.pursuers();
        const m = new Modal(this.app);
        m.modalEl.addClass("chase-init-modal");
        m.titleEl.setText("Инициатива отряда");
        const bulk = m.contentEl.createEl("input", { type: "text", cls: "chase-init-bulk", attr: { placeholder: "инициативы через пробел, сверху вниз" } });
        const inputs = [];
        team.forEach((n, i) => {
            const row = m.contentEl.createDiv({ cls: "chase-init-row" });
            this.tok(row, n, "is-mini");
            row.createSpan({ cls: "chase-init-name", text: `${i + 1}. ${n}` });
            const v = this.state.inits[n];
            const inp = row.createEl("input", { type: "text", value: typeof v === "number" ? String(v) : "" });
            inp.oninput = () => {
                bulk.value = inputs.map((x) => x.value.trim()).filter(Boolean).join(" ");
            };
            inputs.push(inp);
        });
        bulk.value = inputs.map((x) => x.value.trim()).filter(Boolean).join(" ");
        bulk.oninput = () => {
            bulk.value.trim().split(/[\s,]+/).filter(Boolean).forEach((x, i) => {
                if (i < inputs.length) inputs[i].value = x;
            });
        };
        const hint = m.contentEl.createDiv({ cls: "chase-init-hint", text: "Enter - применить, Esc - закрыть. Числа сверху разбегаются по порядку." });
        const apply = () => {
            const bad = inputs.find((x) => x.value.trim() !== "" && !Number.isInteger(Number(x.value.trim())));
            if (bad) {
                hint.setText("Где-то не число: поправь подсвеченное.");
                hint.addClass("is-error");
                bad.addClass("is-error");
                bad.focus();
                return;
            }
            team.forEach((n, i) => {
                const raw = inputs[i].value.trim();
                if (raw === "") delete this.state.inits[n];
                else this.state.inits[n] = Number(raw);
            });
            this.state.pair = 0;
            delete this.state.moves.p0;
            delete this.state.moves.p1;
            m.close();
            this.commit();
        };
        for (const el of [bulk, ...inputs]) el.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                apply();
            }
        });
        m.open();
        setTimeout(() => {
            bulk.focus();
            bulk.select();
        }, 0);
    }

    /* Чем кончилась погоня: первая дорожка, где догнали или оторвались. */
    outcome() {
        const pair = this.pair();
        for (const track of [0, 1]) {
            const dist = this.state.dists[track];
            if (!pair[track] || (dist > 0 && dist < GONE)) continue;
            const flee = !!this.conf.flee;
            const runner = flee ? pair[track] : this.foeLabel();
            const chaser = flee ? this.foeLabel() : pair[track];
            return { track, caught: dist <= 0, runner, chaser };
        }
        return null;
    }

    renderRoad(box) {
        const pair = this.pair();
        const st = this.state;
        // Одна дорожка решает за всех: догнали или оторвались - погоня окончена.
        const end = this.outcome();
        // Отряд убегает - догоняет один и тот же противник на обеих дорожках:
        // его портрет один, по центру слева от двух дорожек.
        const host = this.conf.flee ? box.createDiv({ cls: "chase-lanes is-shared" }) : box;
        [0, 1].forEach((track) => this.renderTrack(host, track, pair[track], end));
        if (end) {
            const b = box.createDiv({ cls: "chase-banner " + (end.caught ? "is-caught" : "is-gone") });
            b.createDiv({ cls: "chase-banner-title", text: "Погоня окончена" });
            b.createDiv({
                text: end.caught
                    ? `${end.chaser} и ${end.runner} сходятся в бою. Бросайте инициативу.`
                    : `${end.runner} уходит дальше предельной, ${end.chaser} теряет след.`,
            });
        }
    }

    renderTrack(box, track, who, end) {
        const dist = this.state.dists[track];
        // Слева стоит догоняющий, по дорожке от него уходит убегающий.
        const flee = !!this.conf.flee;
        const chaser = flee ? this.foeLabel() : who;
        const runner = flee ? who : this.foeLabel();
        const lane = box.createDiv({ cls: "chase-lane" });
        lane.createDiv({ cls: "chase-lane-no", text: String(track + 1), attr: { "aria-label": `Дорожка ${track + 1}` } });
        if (flee && track > 0) {
            // Общий портрет противника уже стоит на первой дорожке и тянется на обе.
        } else {
        const start = lane.createDiv({ cls: "chase-start" });
        if (chaser) {
            // Щелчок по портрету ведёт к выбору его манёвра.
            const t = flee ? this.foeTok(start, "is-big") : this.tok(start, chaser, "is-big");
            t.addClass("is-link");
            t.onclick = () => this.gotoMove(flee ? "fug" : `p${track}`);
            this.peek(t, flee ? "fug" : `p${track}`);
        }
        start.createDiv({ cls: "chase-lane-name", text: chaser || "" });
        }

        const road = lane.createDiv({ cls: "chase-road" });
        const cells = [...DIST, { name: "Ушёл", ft: null }];
        cells.forEach((d, i) => {
            const cell = road.createDiv({ cls: "chase-cell" });
            if (i > 0 && i < dist) cell.addClass("is-gap");
            if (i === dist) cell.addClass("is-on");
            if (i === 0) cell.addClass("is-fight");
            if (i === GONE) cell.addClass("is-gone");
            const label = cell.createDiv({ cls: "chase-cell-label" });
            label.createSpan({ text: d.name });
            label.createEl("small", { text: d.ft ? `${d.ft} фт.` : "дальше 240 фт." });
            const tip = this.plugin.distTips[d.name] || (i === GONE ? this.plugin.distTips[GONE_TIP] : "");
            if (tip) cell.setAttr("aria-label", tip);
            cell.onclick = () => this.setDist(track, i);
            cell.ondragover = (e) => {
                e.preventDefault();
                cell.addClass("is-drop");
            };
            cell.ondragleave = () => cell.removeClass("is-drop");
            cell.ondrop = (e) => {
                e.preventDefault();
                if (e.dataTransfer.getData("text/plain") === `chase-${track}`) this.setDist(track, i);
                else cell.removeClass("is-drop");
            };
            // Чем дальше ушёл убегающий, тем гуще и ярче след: уровень 1..5 по клетке.
            cell.style.setProperty("--lvl", String(i));
            // calc() внутри color-mix Обсидиан не понимает, поэтому процент считается здесь.
            if (i > 0 && i < dist) cell.style.background = `color-mix(in srgb, var(--interactive-accent) ${6 + i * 5}%, var(--background-secondary))`;
            if (i === dist && i > 0 && i < GONE) cell.style.background = `color-mix(in srgb, var(--interactive-accent) ${14 + i * 6}%, var(--background-secondary))`;
            if (i === dist) {
                const t = flee ? this.tok(cell, runner, "is-fug") : this.foeTok(cell, "is-fug");
                t.draggable = true;
                t.ondragstart = (e) => {
                    this.unpeek();
                    e.dataTransfer.setData("text/plain", `chase-${track}`);
                };
                this.peek(t, flee ? `p${track}` : "fug");
                t.addClass("is-link");
                t.onclick = (e) => {
                    e.stopPropagation();
                    this.unpeek();
                    this.gotoMove(flee ? `p${track}` : "fug");
                };
            }
        });
    }

    /*
     * Колода одним видом: слева печатная карта, справа её описание и механика
     * из заметки. Над ними раскрывающаяся строка "Сцена: Топь" с выбором другой
     * карты из той же колоды.
     * opts: title, label, files, current (путь), pick(file), drawn (пути), head(box).
     */
    async renderPanel(box, opts) {
        // Голова сцены отдаёт строку кнопок: кнопка сцены и DC с кубиком встают в неё.
        let row = opts.head ? opts.head(box) : null;
        // С кнопкой выбора всё стоит одной строкой: кнопка карты, заголовок, справа кубик.
        if (!opts.head && opts.popup) row = box.createDiv({ cls: "chase-pickrow" });
        const file = opts.current ? this.app.vault.getAbstractFileByPath(opts.current) : null;
        if (opts.popup) {
            const btn = this.pickButton(row, opts.label, file instanceof TFile ? file : null, "выбрать карту", () =>
                this.pickModal(opts.pickTitle || `${opts.label}: выбрать карту`, opts.files, opts.current, opts.drawn, opts.pick, opts.banned, opts.who ? opts : null));
            // Кнопка карты идёт первой, раньше кнопок из головы (колоды).
            row.prepend(btn);
        }
        if (!opts.head) {
            const h = (row || box).createDiv({ cls: "chase-h chase-who" });
            if (opts.who) {
                // Щелчок по токену в заголовке возвращает к началу панели, к дорожкам.
                const t = opts.foe ? this.foeTok(h, "is-mini") : this.tok(h, opts.who, "is-mini");
                t.addClass("is-link");
                t.onclick = () => this.gotoTop();
            }
            h.appendText(opts.title);
        }
        if (opts.popup) {
            if (opts.tail) opts.tail(row);
        } else {
        const key = `open:${opts.id}`;
        const details = box.createEl("details", { cls: "chase-deck" });
        // Пока карта не выбрана, колода раскрыта; первый выбор её сворачивает.
        // Раскрыл руками - остаётся раскрытой и при перевыборе. Запоминается только
        // щелчок по строке, а не программное раскрытие.
        details.open = !(file instanceof TFile) || !!this.plugin.ui[key];
        const summary = details.createEl("summary", { cls: "chase-h", text: `${opts.label}: ${file instanceof TFile ? file.basename : "не выбрана"}` });
        summary.addEventListener("click", () => (this.plugin.ui[key] = !details.open));
        const cards = details.createDiv({ cls: "chase-cards" });
        for (const f of opts.files) {
            const c = cards.createDiv({ cls: "chase-card" });
            if (opts.current === f.path) c.addClass("is-current");
            else if (opts.drawn && opts.drawn.includes(f.path)) c.addClass("is-drawn");
            if (!this.picture(c, f)) {
                c.addClass("no-img");
                c.createDiv({ text: f.basename });
            }
            c.onclick = () => opts.pick(f);
            this.hover(c, f);
        }
        }

        // Карты нет, а кнопка выбора есть - пустую заглушку не рисуем, хватит строки с кнопкой.
        if (!(file instanceof TFile) && opts.popup) {
            if (opts.empty && !opts.current) box.createDiv({ cls: "chase-note", text: opts.empty });
            return;
        }
        const grid = box.createDiv({ cls: "chase-scene" });
        const left = grid.createDiv();
        const right = grid.createDiv();
        if (file instanceof TFile) {
            const pic = this.picture(left, file);
            if (pic) {
                // Щелчок - карта на весь экран; двойной щелчок или Ctrl - заметка во вкладке.
                let timer = null;
                pic.onclick = (e) => {
                    if (e.ctrlKey || e.metaKey) return this.card(file);
                    clearTimeout(timer);
                    timer = setTimeout(() => this.fullscreen(file), 250);
                };
                pic.ondblclick = () => {
                    clearTimeout(timer);
                    this.card(file);
                };
                this.hover(pic, file);
            }
            await this.cardText(right, file);
        } else {
            left.createDiv({ cls: "chase-empty", text: opts.empty || "Карта не выбрана" });
        }
    }

    /*
     * Текст карточки берётся из заметки при каждой отрисовке и рисуется одним блоком
     * с теми же классами, что у встроенной заметки, чтобы тема оформила его так же.
     */
    async cardText(right, file) {
        {
            const text = await this.app.vault.cachedRead(file);
            const body = ["Описание", "Механика"]
                .map((h) => [h, section(text, h)])
                .filter(([, s]) => s)
                .map(([h, s], _, all) => (all.length > 1 ? `# ${h}\n${s}` : s))
                .join("\n\n");
            const embed = right.createDiv({ cls: "internal-embed markdown-embed inline-embed is-loaded chase-text" });
            const view = embed.createDiv({ cls: "markdown-embed-content" }).createDiv({ cls: "markdown-preview-view markdown-rendered" });
            await MarkdownRenderer.render(this.app, body, view, file.path, this.owner);
        }
    }

    /*
     * Крупная кнопка выбора карты: мини-карта текущей, подпись и "выбрать карту".
     * Щелчок открывает окно с сеткой карт (pickModal).
     */
    pickButton(box, label, file, hint, onclick) {
        const b = box.createEl("button", { cls: "chase-pickbtn" });
        if (file) this.picture(b, file);
        const t = b.createDiv({ cls: "chase-pickbtn-text" });
        t.createSpan({ cls: "chase-pickbtn-label", text: label });
        t.createSpan({ cls: "chase-pickbtn-name", text: file ? file.basename : "не выбрана" });
        t.createSpan({ cls: "chase-pickbtn-hint", text: hint });
        setIcon(b.createSpan(), "layout-grid");
        b.onclick = onclick;
        return b;
    }

    tokLarge(el, o) {
        return o.foe ? this.foeTok(el, "is-mini") : this.tok(el, o.who, "is-mini");
    }

    /* Окно выбора: сетка 4 в ряд из крупных карт; щелчок по карте выбирает её и закрывает окно. */
    pickModal(title, files, current, drawn, pick, banned, who) {
        const m = new Modal(this.app);
        m.modalEl.addClass("chase-pick-modal");
        // Выбор за персонажа - в заголовке его портрет, как в шапке манёвра.
        if (who) this.tokLarge(m.titleEl, who);
        m.titleEl.appendText(title);
        const grid = m.contentEl.createDiv({ cls: "chase-pick-grid" });
        // До шести в ряд: 12 сцен - два ряда по шесть, 5 колод - один ряд.
        const cols = files.length <= 6 ? Math.max(1, files.length) : Math.ceil(files.length / Math.ceil(files.length / 6));
        grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        for (const f of files) {
            const c = grid.createDiv({ cls: "chase-card" });
            if (f.path === current) c.addClass("is-current");
            else if (banned && banned(f)) c.addClass("is-banned");
            if (!this.picture(c, f)) {
                c.addClass("no-img");
                c.createDiv({ text: f.basename });
            }
            c.onclick = () => {
                m.close();
                pick(f);
            };
            c.onmouseenter = () => show(f);
        }
        // Под сеткой - описание и механика карты под мышью; пока ни на что не навели, текущей.
        // Тексты всех карт лежат друг на друге в одной ячейке: высота по самому длинному,
        // и окно не прыгает при наведении.
        const text = m.contentEl.createDiv({ cls: "chase-pick-text" });
        const boxes = new Map();
        let shown = files.find((f) => f.path === current)?.path || null;
        const show = (f) => {
            if (!f) return;
            shown = f.path;
            for (const [p, b] of boxes) b.toggleClass("is-shown", p === shown);
        };
        (async () => {
            for (const f of files) {
                const b = text.createDiv({ cls: "chase-pick-text-one" });
                boxes.set(f.path, b);
                await this.cardText(b, f);
                b.toggleClass("is-shown", f.path === shown);
            }
            if (![...boxes.values()].some((b) => b.textContent.trim())) text.remove();
        })();
        m.open();
    }

    async renderScene(box) {
        const st = this.state;
        if (!st.scene && !st.drawn.length) {
            this.drawScene();
            this.persist(this.conf, st);
        }
        let empty = null;
        if (!st.scene) empty = `В колоде "${this.conf.deck}" нет сцен.`;
        else if (st.scene.startsWith("?")) empty = `Сцена "${st.scene.slice(1)}" не найдена.`;
        await this.renderPanel(box, {
            id: "scene",
            title: `Сцена: ${this.conf.deck}`,
            files: this.deckScenes(),
            current: empty ? null : st.scene,
            drawn: st.drawn,
            banned: (f) => this.banned(f),
            empty,
            label: "Сцена",
            pickTitle: `Сцена: колода ${this.conf.deck}`,
            popup: this.editable,
            pick: (f) => this.pickScene(f),
            head: (b) => this.renderDeckPick(b),
            tail: (row) => this.renderDc(row),
        });
    }

    /* Цвет рубашки колоды: поле color в заметке Деки/<колода>.md. */
    deckColor(deck) {
        const f = this.app.vault.getAbstractFileByPath(`${ROOT}/Деки/${deck}.md`);
        const c = f instanceof TFile ? this.app.metadataCache.getFileCache(f)?.frontmatter?.color : null;
        return c ? String(c) : null;
    }

    group(box, deck) {
        const g = box.createDiv({ cls: "chase-group" });
        const c = this.deckColor(deck);
        if (c) g.style.setProperty("--cg", c);
        return g;
    }

    /* Рубашки колод местности: заметки в Деки с тем же именем, что папка сцен. */    deckFiles() {
        return this.decks()
            .map((d) => this.app.vault.getAbstractFileByPath(`${ROOT}/Деки/${d}.md`))
            .filter((f) => f instanceof TFile);
    }

    /* Колода местности: кнопка с рубашкой текущей, по щелчку окно с рубашками всех колод. */
    renderDeckPick(box) {
        const st = this.state;
        const title = `Колода: ${this.conf.deck}`;
        if (!this.editable) {
            box.createDiv({ cls: "chase-h", text: title });
            return null;
        }
        const row = box.createDiv({ cls: "chase-pickrow" });
        const deckFile = this.deckFiles().find((f) => f.basename === this.conf.deck) || null;
        this.pickButton(row, "Колода", deckFile, "выбрать колоду", () =>
            this.pickModal("Колода: выбрать местность", this.deckFiles(), deckFile && deckFile.path, null, (f) => {
                if (f.basename === this.conf.deck) return;
                this.conf.deck = f.basename;
                st.drawn = [];
                this.drawScene();
                this.commit();
            }));
        return row;
    }

    moveFiles(side, names) {
        return names
            .map((m) => this.app.vault.getAbstractFileByPath(`${MOVES}/${side}/${m}.md`))
            .filter((f) => f instanceof TFile);
    }

    /* Манёвр стороны: slot - "fug", "p0" или "p1". Выбор живёт до конца раунда. */
    /* Наведение на токен дорожки показывает выбранную карту манёвра этого участника. */
    peek(el, slot) {
        el.addEventListener("mouseenter", () => {
            this.unpeek();
            const path = this.state.moves[slot];
            const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
            const pop = document.body.createDiv({ cls: "chase-peek" });
            this.peekEl = pop;
            this.plugin.peek = { pop, anchor: el };
            if (file instanceof TFile) {
                // Тот же вид, что в блоке манёвра: карта слева, текст карточки справа.
                const grid = pop.createDiv({ cls: "chase-scene" });
                this.picture(grid.createDiv(), file);
                const right = grid.createDiv();
                this.cardText(right, file);
            } else {
                pop.addClass("is-empty");
                pop.createDiv({ cls: "chase-peek-name", text: "манёвр не выбран" });
            }
            const r = el.getBoundingClientRect();
            const w = file instanceof TFile ? 600 : 150;
            pop.style.width = `${w}px`;
            pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
            pop.style.top = `${r.bottom + 8}px`;
            const h = pop.getBoundingClientRect().height;
            if (r.bottom + 8 + h > window.innerHeight) pop.style.top = `${Math.max(8, r.top - h - 8)}px`;
        });
        el.addEventListener("mouseleave", () => this.unpeek());
    }

    unpeek() {
        if (this.peekEl) this.peekEl.remove();
        this.peekEl = null;
        this.plugin.peek = null;
    }

    gotoTop() {
        let s = this.el;
        while (s && s.scrollHeight <= s.clientHeight) s = s.parentElement;
        if (s) s.scrollTo({ top: 0, behavior: "smooth" });
    }

    gotoMove(slot) {
        const g = this.el.querySelector(`.chase-group[data-slot="${slot}"]`);
        if (!g) return;
        // Колода раскрывается, если карта не выбрана, а у противника всегда:
        // его карту тянет плагин, и Мастер приходит её посмотреть и переложить.
        const d = g.querySelector("details.chase-deck");
        if (d && (slot === "fug" || !this.state.moves[slot])) d.open = true;
        g.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    async renderMove(box, slot, title, side, names, who) {
        box.dataset.slot = slot;
        const st = this.state;
        const files = this.moveFiles(side, names);
        await this.renderPanel(box, {
            id: slot,
            title,
            files,
            current: st.moves[slot] || null,
            label: "Манёвр",
            pickTitle: `Манёвр · ${title}`,
            popup: this.editable,
            who,
            foe: slot === "fug",
            pick: (f) => {
                st.moves[slot] = f.path;
                this.commit();
            },
            tail: (row) => {
                if (!files.length) return;
                const corner = row.createDiv({ cls: "chase-corner" });
                const die = corner.createEl("button", { cls: "chase-d12", attr: { "aria-label": "Манёвр наугад" } });
                die.innerHTML = D6_SVG;
                die.onclick = () => {
                    die.addClass("is-rolling");
                    st.moves[slot] = files[Math.floor(Math.random() * files.length)].path;
                    setTimeout(() => this.commit(), 150);
                };
            },
        });
    }

    /*
     * Новая отрисовка собирается рядом со старой, скрытой, и подменяет её
     * целиком, когда готова: иначе высота на миг схлопывается и прокрутка
     * прыгает. Позиция прокрутки сохраняется и восстанавливается.
     */
    /*
     * Подсказки к дистанциям берутся из таблицы "Дистанция" в правилах погони
     * (столбец "Что значит"), чтобы текст жил в одном месте.
     */
    async loadTips() {
        const f = this.app.vault.getAbstractFileByPath(RULES);
        const tips = {};
        if (f instanceof TFile) {
            const text = await this.app.vault.cachedRead(f);
            for (const line of text.split("\n")) {
                const cols = line.split("|").map((s) => s.trim());
                if (cols.length < 5) continue;
                const name = cols[1];
                if (DIST.some((d) => d.name === name)) tips[name] = cols[3];
            }
            if (tips["Предельная"]) tips[GONE_TIP] = "дистанция увеличилась после предельной, ушёл";
        }
        this.plugin.distTips = tips;
    }

    /*
     * Уровень отряда для чисел погони. Задан руками (щелчок по плашке) - он,
     * иначе наибольший level из карточек отряда в Adventure/Players/Characters.
     */
    partyLevel() {
        if (Number.isFinite(this.conf.level) && this.conf.level > 0) return this.conf.level;
        let best = 0;
        for (const n of this.pursuers()) {
            const f = this.app.vault.getAbstractFileByPath(`${PLAYERS}/${n}.md`);
            const l = f instanceof TFile ? Number(this.app.metadataCache.getFileCache(f)?.frontmatter?.level) : NaN;
            if (Number.isFinite(l) && l > best) best = l;
        }
        return best || 1;
    }

    /*
     * Числа по таблицам "Сложность бросков" и "Урон" из правил погони:
     * DC 12 до 4-го уровня, 15 выше; урон лёгкий/тяжёлый по ступеням уровня.
     * DC из блока (сложность:) берётся, только пока уровень не задан руками.
     */
    numbers() {
        const lvl = this.partyLevel();
        const t = TIERS.find((x) => lvl <= x.to) || TIERS[TIERS.length - 1];
        const manual = Number.isFinite(this.conf.level) && this.conf.level > 0;
        const dc = manual || !this.conf.dcSet ? t.dc : this.conf.dc;
        return { lvl, manual, dc, light: t.light, heavy: t.heavy };
    }

    /*
     * В строке кнопок справа: плашка "уровень, сложность, урон" и кубик d12
     * (сцена наугад). Щелчок по плашке - окно выбора уровня (levelModal).
     */
    renderDc(box) {
        const corner = box.createDiv({ cls: "chase-corner" });
        const n = this.numbers();
        const pill = corner.createEl("button", { cls: "chase-dc", attr: { "aria-label": "Щелчок - выбрать уровень отряда" } });
        const cell = (k, v, cls) => {
            const c = pill.createDiv({ cls: "chase-dc-cell" + (cls ? " " + cls : "") });
            c.createDiv({ cls: "chase-dc-k", text: k });
            c.createDiv({ cls: "chase-dc-v", text: v });
        };
        cell(n.manual ? "уровень (руками)" : "уровень", String(n.lvl), n.manual ? "is-manual" : "");
        cell("сложность", `DC ${n.dc}`, "is-main");
        cell("урон лёгкий", n.light);
        cell("урон тяжёлый", n.heavy);
        pill.onclick = () => this.levelModal();
        const die = corner.createEl("button", { cls: "chase-d12", attr: { "aria-label": "Вытянуть сцену наугад" } });
        die.innerHTML = D12_SVG;
        die.onclick = () => {
            die.addClass("is-rolling");
            this.drawScene();
            setTimeout(() => this.commit(), 150);
        };
    }

    /*
     * Окно уровня отряда: "по карточкам" и ступени из правил, у каждой её DC и
     * урон и кнопки уровней. Выбранный руками уровень живёт в conf.level.
     */
    levelModal() {
        const n = this.numbers();
        const saved = this.conf.level;
        delete this.conf.level;
        const auto = this.partyLevel();
        if (saved !== undefined) this.conf.level = saved;
        const m = new Modal(this.app);
        m.modalEl.addClass("chase-lvl-modal");
        m.titleEl.setText("Уровень отряда");
        const set = (x) => {
            if (x) this.conf.level = x;
            else delete this.conf.level;
            m.close();
            this.commit();
        };
        const a = m.contentEl.createEl("button", { cls: "chase-lvl-auto" + (n.manual ? "" : " is-current"), text: `По карточкам отряда: ${auto} уровень` });
        a.onclick = () => set(null);
        for (const t of TIERS) {
            const r = m.contentEl.createDiv({ cls: "chase-lvl-tier" + (n.lvl >= t.from && n.lvl <= t.to ? " is-current" : "") });
            const info = r.createDiv({ cls: "chase-lvl-info" });
            info.createDiv({ cls: "chase-lvl-range", text: `${t.from}-${t.to} уровень` });
            info.createDiv({ cls: "chase-lvl-nums", text: `DC ${t.dc} · урон ${t.light} / ${t.heavy}` });
            const btns = r.createDiv({ cls: "chase-lvl-btns" });
            for (let x = t.from; x <= t.to; x++) {
                const b = btns.createEl("button", { text: String(x) });
                if (n.manual && x === n.lvl) b.addClass("is-current");
                else if (!n.manual && x === auto) b.addClass("is-auto");
                b.onclick = () => set(x);
            }
        }
        m.open();
    }

    async render() {
        this.unpeek();
        const token = (this.renderToken = (this.renderToken || 0) + 1);
        let scroller = this.el;
        while (scroller && scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement;
        const top = scroller ? scroller.scrollTop : 0;

        if (!this.plugin.distTips) await this.loadTips();
        const box = this.el.createDiv({ cls: "chase" });
        box.style.display = "none";
        this.renderBar(box);
        // Инициатива и дорожки - такие же плашки, как колоды; кромка инициативы - цвет колоды отряда.
        const party = this.group(box, this.partyRole());
        party.addClass("is-soft");
        this.renderParty(party);
        this.renderRoad(this.group(box, null));
        // Группы рисуются плашками с цветной кромкой: сцена, убегающий, догоняющие.
        // Кромка группы - основной цвет рубашки её колоды (поле color в заметке колоды).
        const scene = this.group(box, this.conf.deck);
        await this.renderScene(scene);
        const [a, b] = this.pair();
        const foe = this.foeRole();
        const mine = this.partyRole();
        const moves = (role) => (role === "Убегающий" ? FUGITIVE_MOVES : PURSUER_MOVES);
        // За противника карту манёвра тянет плагин, наугад, как сцену: каждый новый
        // раунд, после сброса и при смене ролей. Мастер может переложить её руками.
        // Если в блоке задан манёвр на этот раунд (раунды: Рывок, Выстрел), берётся он.
        if (!this.state.moves.fug) {
            const pool = this.moveFiles(foe, moves(foe));
            const planned = (this.conf.rounds || [])[this.state.round - 1];
            const want = planned && pool.find((f) => f.basename.toLowerCase() === planned.toLowerCase());
            if (planned && !want) new Notice(`Погоня: манёвра "${planned}" нет в колоде "${foe}"`);
            if (want) {
                this.state.moves.fug = want.path;
                this.persist(this.conf, this.state);
            } else if (pool.length) {
                this.state.moves.fug = pool[Math.floor(Math.random() * pool.length)].path;
                this.persist(this.conf, this.state);
            }
        }
        const foeTitle = this.foeName() ? `${foe}: ${this.foeName()}` : foe;
        await this.renderMove(this.group(box, foe), "fug", foeTitle, foe, moves(foe), this.foeLabel());
        if (a) await this.renderMove(this.group(box, mine), "p0", `${mine}: ${a} (дорожка 1)`, mine, moves(mine), a);
        if (b) await this.renderMove(this.group(box, mine), "p1", `${mine}: ${b} (дорожка 2)`, mine, moves(mine), b);

        if (token !== this.renderToken) {
            box.remove();
            return;
        }
        for (const old of [...this.el.children]) if (old !== box) old.remove();
        box.style.display = "";
        if (scroller) scroller.scrollTop = top;
    }
}

function parseConf(source) {
    let raw = {};
    try {
        raw = parseYaml(source) || {};
    } catch (e) {
        raw = {};
    }
    const pick = (...keys) => keys.map((k) => raw[k]).find((v) => v != null);
    return {
        fugitive: String(pick("противник", "убегающий", "догоняющий", "fugitive") || ""),
        flee: /убега/i.test(String(pick("отряд", "party") || "")) || raw["догоняющий"] != null,
        deck: String(pick("колода", "местность", "deck") || "Подземье"),
        start: distIndex(pick("дистанция", "start"), 1),
        pursuers: asList(pick("догоняющие", "pursuers")),
        dc: Number(pick("сложность", "dc")) || 12,
        dcSet: pick("сложность", "dc") != null,
        rounds: asList(pick("раунды", "rounds")),
        ban: asList(pick("запрет", "ban")),
    };
}

/*
 * Блок chase в заметке - кнопка запуска. Погоня всегда идёт в панели: блок кладёт в
 * неё противника, колоду и стартовую дистанцию, сбрасывает погоню и открывает панель.
 */
class ChaseBlock extends MarkdownRenderChild {
    constructor(plugin, el, source, ctx) {
        super(el);
        this.plugin = plugin;
        this.conf = parseConf(source);
        this.raw = source;
    }

    onload() {
        const c = this.conf;
        const row = this.containerEl.createDiv({ cls: "chase-launch" });
        const b = row.createEl("button", { cls: "mod-cta" });
        setIcon(b.createSpan(), "footprints");
        b.createSpan({ text: "Начать погоню" });
        const who = c.fugitive || (c.flee ? "Догоняющий" : "Убегающий");
        row.createSpan({
            cls: "chase-launch-info",
            text: `${c.flee ? "отряд убегает, догоняет" : "отряд догоняет, убегает"} ${who}; колода ${c.deck}; старт ${DIST[c.start].name.toLowerCase()}`,
        });
        b.onclick = () => this.plugin.startFrom(this.conf);
    }
}

class ChaseView extends ItemView {
    constructor(leaf, plugin) {
        super(leaf);
        this.plugin = plugin;
        this.hoverPopover = null;
    }

    getViewType() {
        return VIEW;
    }

    getDisplayText() {
        return "Погоня";
    }

    getIcon() {
        return "footprints";
    }

    async onOpen() {
        const data = this.plugin.data;
        const persist = (c, s) => {
            data.conf = c;
            data.state = s;
            this.plugin.saveData(data);
        };
        this.chase = new Chase(this.plugin, this.contentEl, data.conf, data.state, persist, this, "", true);
        await this.chase.render();
    }

    async onClose() {
        this.contentEl.empty();
    }
}

module.exports = class ChaseTrackerPlugin extends Plugin {
    async onload() {
        const conf = parseConf("");
        this.data = Object.assign({ conf, state: freshState(conf) }, await this.loadData());
        this.data.conf = Object.assign(parseConf(""), this.data.conf);
        // Погоня в панели всегда начинается с близкой дистанции.
        this.data.conf.start = 1;

        this.style = document.head.createEl("style", { attr: { id: "chase-tracker-css" } });
        this.style.textContent = CSS;

        this.registerView(VIEW, (leaf) => new ChaseView(leaf, this));
        this.ui = {};
        this.registerHoverLinkSource("chase-tracker", { display: "Погоня", defaultMod: true });
        this.addRibbonIcon("footprints", "Погоня", () => this.open());
        this.addCommand({ id: "start-from-tracker", name: "Начать погоню с противником из трекера", callback: () => this.startFromTracker() });
        this.observers = [];
        const drop = () => {
            if (this.peek) this.peek.pop.remove();
            this.peek = null;
        };
        this.registerDomEvent(document, "mousemove", (e) => {
            const p = this.peek;
            if (p && (!p.anchor.isConnected || !(e.target instanceof Node) || !p.anchor.contains(e.target))) drop();
        }, true);
        this.registerDomEvent(document, "scroll", drop, true);
        this.registerDomEvent(document, "wheel", drop, true);
        this.registerDomEvent(document, "pointerdown", drop, true);
        this.register(drop);
        this.app.workspace.onLayoutReady(() => this.decorateTracker());
        this.registerEvent(this.app.workspace.on("layout-change", () => this.decorateTracker()));
        this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.decorateTracker()));
        this.addCommand({ id: "open", name: "Открыть панель", callback: () => this.open() });
        this.registerMarkdownCodeBlockProcessor("chase", (source, el, ctx) => {
            ctx.addChild(new ChaseBlock(this, el, source, ctx));
        });
    }

    async open() {
        const leaves = this.app.workspace.getLeavesOfType(VIEW);
        const leaf = leaves[0] || this.app.workspace.getLeaf("tab");
        if (!leaves.length) await leaf.setViewState({ type: VIEW, active: true });
        this.app.workspace.revealLeaf(leaf);
    }

    /*
     * Кнопка "Начать погоню" в ряду значков Initiative Tracker. Противником
     * становится существо, чей сейчас ход; если ход у героя или бой не начат -
     * первый не-герой в бою. Погоня начинается заново: раунд 1, инициатива по
     * order, новая сцена.
     */
    decorateTracker() {
        for (const leaf of this.app.workspace.getLeavesOfType(TRACKER_VIEW)) {
            const view = leaf.view;
            if (!view || !view.contentEl) continue;
            this.injectButton(view.contentEl);
            if (view.chaseTrackerObserved) continue;
            const observer = new MutationObserver(() => this.injectButton(view.contentEl));
            observer.observe(view.contentEl, { childList: true, subtree: true });
            view.chaseTrackerObserved = true;
            this.observers.push(observer);
        }
    }

    /* Кнопка погони - третья в общей группе наших кнопок трекера, после инициативы отряда и монстров. */
    injectButton(container) {
        const group = trackerActions(container);
        if (!group) return;
        let b = container.querySelector(".chase-start-button");
        if (!b) {
            b = trackerButton("chase-start-button", "footprints", "Начать погоню", () => this.startFromTracker());
        }
        placeTrackerAction(group, b, 3);
    }

    trackerCreatures() {
        const tracker = this.app.plugins.plugins["initiative-tracker"]?.tracker;
        if (!tracker) return [];
        let value;
        const off = typeof tracker.subscribe === "function" ? tracker.subscribe((v) => (value = v)) : null;
        if (typeof off === "function") off();
        if (Array.isArray(value)) return value;
        if (value && Array.isArray(value.creatures)) return value.creatures;
        return Array.isArray(tracker.creatures) ? tracker.creatures : [];
    }

    /*
     * Путь к токену существа из боя: "<Имя> токен.png" по заметке (NPC, герой),
     * иначе image из статблока бестиария. Нумерованная копия ("skeleton 2.webp")
     * берётся, если она есть.
     */
    creatureToken(c) {
        const mc = this.app.metadataCache;
        const note = c.path ? this.app.vault.getAbstractFileByPath(c.path) : null;
        const fm = note instanceof TFile ? (mc.getFileCache(note) || {}).frontmatter || {} : {};
        for (const n of [fm.character, note instanceof TFile ? note.basename : null, c.name].filter(Boolean)) {
            const hit = mc.getFirstLinkpathDest(`${n} токен.png`, "");
            if (hit) return hit.path;
        }
        let image = fm.image;
        if (!image) {
            try {
                const fs = window.FantasyStatblocks;
                const cr = fs && c.name && fs.hasCreature(c.name) ? fs.getCreatureFromBestiary(c.name) : null;
                image = cr && cr.image;
            } catch (e) {
                image = null;
            }
        }
        const raw = image ? String(image).replace(/^!?\[\[|\]\]$/g, "").split("|")[0] : null;
        if (!raw) return null;
        const shown = typeof c.getName === "function" ? String(c.getName()) : "";
        const num = shown.match(/ (\d+)$/);
        if (num) {
            const numbered = mc.getFirstLinkpathDest(raw.replace(/(\.[^./]+)$/, ` ${num[1]}$1`), "");
            if (numbered) return numbered.path;
        }
        const img = mc.getFirstLinkpathDest(raw, note instanceof TFile ? note.path : "");
        return img ? img.path : null;
    }

    /* Запуск из блока в заметке: противник по имени, токен - по его заметке, если она есть. */
    async startFrom(blockConf) {
        const conf = this.data.conf;
        Object.assign(conf, { fugitive: blockConf.fugitive, deck: blockConf.deck, start: blockConf.start,
            dc: blockConf.dc, dcSet: blockConf.dcSet, flee: blockConf.flee, rounds: blockConf.rounds || [], ban: blockConf.ban || [] });
        const note = conf.fugitive ? this.app.metadataCache.getFirstLinkpathDest(conf.fugitive, "") : null;
        conf.foeToken = note instanceof TFile ? this.creatureToken({ name: conf.fugitive, path: note.path }) : null;
        this.data.state = migrate(freshState(conf), conf);
        await this.saveData(this.data);
        await this.open();
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) await leaf.view.onOpen();
    }

    async startFromTracker() {
        const creatures = this.trackerCreatures().filter((c) => c && c.enabled !== false);
        const foes = creatures.filter((c) => !c.player);
        const foe = foes.find((c) => c.active) || foes[0];
        const name = foe ? (typeof foe.getName === "function" ? foe.getName() : foe.display || foe.name) : "";
        const conf = this.data.conf;
        conf.fugitive = String(name || "").trim();
        conf.rounds = [];  // манёвры по раундам и запрет сцен задаёт только блок chase
        conf.ban = [];
        conf.foeToken = foe ? this.creatureToken(foe) : null;
        this.data.state = migrate(freshState(conf), conf);
        await this.saveData(this.data);
        await this.open();
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) await leaf.view.onOpen();
        new Notice(name ? `Погоня: противник ${name}` : "Погоня: в бою нет противника, имя впишите сами");
    }

    onunload() {
        for (const o of this.observers || []) o.disconnect();
        document.querySelectorAll(".chase-start-button").forEach((el) => el.remove());
        document.querySelectorAll(".roll-tracker-actions:empty").forEach((el) => el.remove());
        // Встроенные кнопки трекера возвращаются; если второй наш плагин жив, он спрячет их снова.
        document.querySelectorAll(".roll-tracker-actions .roll-tracker-add").forEach((el) => el.remove());
        document.querySelectorAll(".roll-tracker-actions:empty").forEach((el) => el.remove());
        document.querySelectorAll(".buttons button").forEach((el) => {
            const key = el.getAttribute("aria-label") || el.textContent.trim();
            if (TRACKER_HIDDEN.includes(key)) el.style.display = "";
            if (key === "More tracker actions") el.style.padding = "";
        });
        if (this.style) this.style.remove();
    }
};
