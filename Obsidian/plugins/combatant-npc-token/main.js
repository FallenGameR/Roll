"use strict";

/*
  Токен именного NPC в статблоке панели Combatant.

  Именной NPC в бою часто взят из бестиария: на странице Йегга стоит
  monster: Гоблин, а в бою {creature: Гоблин, name: Йегг}. Панель трекера
  рисует статблок существа из бестиария, и картинка там гоблинья.

  Initiative Tracker рисует бойца вызовом
  window.FantasyStatblocks.render(creature, el, display), где display - имя
  бойца в трекере. Плагин оборачивает этот вызов: если у бойца есть токен
  TOKENS/<имя> токен.png, статблок рисуется с ним вместо картинки бестиария.
  Номерные копии вида "Гоблин 2" своего токена не имеют и остаются как были.
  Статблоки на страницах (код-блоки) этим вызовом не рисуются и не
  меняются.

  Файлы трекера и статблоков не правятся. Обёртка снимается при выгрузке.
*/

const { Plugin, TFile } = require("obsidian");

const TOKENS = "_img/npc/tokens";
const RETRY_DELAY = 500;
const RETRY_LIMIT = 20;

module.exports = class CombatantNpcToken extends Plugin {
  onload() {
    this.api = null;
    this.original = null;
    this.app.workspace.onLayoutReady(() => this.waitForStatblocks());
  }

  onunload() {
    if (this.api && this.original) this.api.render = this.original;
  }

  waitForStatblocks() {
    if (this.patch()) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts++;
      const done = this.patch();
      if (!done && attempts < RETRY_LIMIT) return;
      window.clearInterval(timer);
      if (!done) console.warn("Combatant NPC token: Fantasy Statblocks API не найден, подмена не встала");
    }, RETRY_DELAY);
    this.registerInterval(timer);
  }

  patch() {
    const api = window.FantasyStatblocks;
    if (!api || typeof api.render !== "function") return false;
    const original = api.render;
    const plugin = this;
    this.api = api;
    this.original = original;
    api.render = function (creature, el, display, ...rest) {
      const token = plugin.tokenFor(display || (creature && creature.name));
      if (token && creature) creature = Object.assign({}, creature, { image: token });
      return original.call(this, creature, el, display, ...rest);
    };
    return true;
  }

  tokenFor(name) {
    if (!name) return null;
    const path = `${TOKENS}/${name} токен.png`;
    return this.app.vault.getAbstractFileByPath(path) instanceof TFile ? path : null;
  }
};
