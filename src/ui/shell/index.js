// Everything around the game table: the first screen, How to play, the menu, the
// end screen, saving and problem reports. The table itself is mounted through
// mountTable, the insight panel through mountInsight, the garden through
// mountGarden.

import { loadArt } from '../art.js';
import { ANALYTICS_NAME, KEYS } from './config.js';
import { gameParams, track } from './analytics.js';
import { download, el } from './dom.js';
import { endScreen } from './end.js';
import { openHowTo } from './howto.js';
import { landingPage } from './landing.js';
import { loadBots, loadGarden, loadInsight, loadTable } from './loaders.js';
import { openHistory, openMenu } from './menu.js';
import { readSettings, readSetup, setupFrom, variantsFor } from './model.js';
import { openReport, watchErrors } from './report.js';
import { readResults, toCsv } from './results.js';
import { discardSave, resumeSession, savedGame, startSession } from './session.js';
import { readJson, storageWorks, writeJson } from './store.js';

// One slow or stalled request must never leave the page blank, so the wait has a limit.
const atMost = (ms, work) => Promise.race([work, new Promise((done) => { setTimeout(done, ms); })]);

function addStyles() {
  const added = [];
  const loaded = ['../shared/shared.css', './shell.css'].map((file) => new Promise((done) => {
    const link = el('link', { rel: 'stylesheet', href: new URL(file, import.meta.url).href });
    link.addEventListener('load', done);
    link.addEventListener('error', done);
    added.push(link);
    document.head.append(link);
  }));
  return { added, ready: Promise.all(loaded) };
}

export function mountShell(root) {
  const stopWatching = watchErrors();
  const styles = addStyles();
  const listeners = new AbortController();
  const { signal } = listeners;

  let bots = { BOT_LEVELS: [], chooseAction: undefined };
  let session = null;
  let table = null;
  let tableHost = null;
  let endGarden = null;
  let insight = null;
  let landing = null;
  let screen = 'loading';
  let turnOfScreen = 0;
  let rulesOpen = false;
  let dead = false;
  let setup = readSetup(readJson(KEYS.setup));
  let settings = readSettings(readJson(KEYS.settings));

  const deps = () => ({ chooseAction: bots.chooseAction, pause: settings.pause });
  const still = () => settings.reducedMotion;
  root.classList.add('sh-root', 'ib-root', 'ib-ground');
  root.classList.toggle('ib-still', still());

  const report = () => openReport(() => ({ controller: session?.controller ?? null, screen, settings }), { still: still() });

  function help() {
    const controller = session?.controller ?? null;
    track('rules_opened', controller ? gameParams(controller.seats, controller.rulesCode) : { game_name: ANALYTICS_NAME });
    openHowTo({ controller, players: setup.players, variants: variantsFor(setup), onReport: report, still: still() });
  }

  function saveResults() {
    download(`isola-bella-results-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(readResults()), 'text/csv;charset=utf-8');
  }

  /** Takes a changed setting and keeps it in the browser. */
  function keepSettings(patch) {
    settings = readSettings({ ...settings, ...patch });
    writeJson(KEYS.settings, settings);
  }

  function changeSettings(patch) {
    const { pause } = settings;
    keepSettings(patch);
    root.classList.toggle('ib-still', still());
    // Only what changed: the table's own speed button may have moved the others on.
    table?.setSettings?.(patch);
    // The question on screen may now have more choices, or fewer.
    if (settings.pause !== pause && session?.setPause(settings.pause)) table?.refresh?.();
  }

  function closeInsight() {
    const open = insight;
    insight = null;
    if (!open) return;
    try {
      open.panel.destroy();
    } catch (error) {
      console.error(error);
    }
    open.slot.replaceChildren();
    if (open.layer) open.slot.remove();
    if (open.from?.isConnected) open.from.focus();
  }

  /** Over the table, in its own slot; over the end screen, in a layer made here. */
  async function openInsight(slot, mode) {
    if (insight || !session) return;
    const mine = turnOfScreen;
    const { mountInsight } = await loadInsight();
    if (mine !== turnOfScreen || insight) return;
    const layer = !slot;
    const host = slot ?? el('div', { class: 'sh-insight-layer' });
    if (layer) root.append(host);
    const from = document.activeElement;
    insight = { slot: host, layer, from };
    insight.panel = mountInsight(host, session.controller, { mode, onClose: closeInsight });
    host.querySelector('button')?.focus();
  }

  function closeScreen() {
    turnOfScreen += 1;
    closeInsight();
    for (const dialog of document.querySelectorAll('dialog.sh-dialog')) dialog.close();
    for (const part of [table, endGarden]) {
      try {
        part?.destroy();
      } catch (error) {
        console.error(error);
      }
    }
    table = null;
    tableHost = null;
    endGarden = null;
    landing = null;
  }

  function closeSession() {
    session?.close();
    session = null;
  }

  function showLanding() {
    closeScreen();
    closeSession();
    screen = 'landing';
    landing = landingPage({
      setup,
      levels: bots.BOT_LEVELS,
      saved: savedGame(deps()),
      blocked: !storageWorks(),
      results: readResults().length,
      rulesOpen,
      onStart: begin,
      onResume: () => {
        session = resumeSession(deps());
        if (session) showTable();
        else showLanding();
      },
      onHelp: help,
      onReport: report,
      onSaveResults: saveResults,
      onChange: () => writeJson(KEYS.setup, setup),
      onRulesOpen: (open) => { rulesOpen = open; landing?.onResize(); },
    });
    root.replaceChildren(landing.node);
    scrollTo(0, 0);
    landing.onResize();
  }

  function begin(chosen) {
    setup = readSetup(chosen);
    rulesOpen = false;
    writeJson(KEYS.setup, setup);
    closeScreen();
    closeSession();
    discardSave(deps());
    session = startSession(setup, deps());
    showTable();
  }

  function menu() {
    openMenu({
      settings,
      still: still(),
      onChange: changeSettings,
      onInsight: () => openInsight(table?.insightSlot ?? null, 'live'),
      onHistory: () => openHistory(session.controller.history, { still: still() }),
      onHelp: help,
      onReport: report,
      onLeave: () => {
        session.save();
        showLanding();
      },
    });
  }

  async function showTable() {
    closeScreen();
    screen = 'table';
    const mine = turnOfScreen;
    // The table replaces this line as soon as its code is in.
    tableHost = el('div', { class: 'sh-table' }, el('p', { class: 'sh-opening', role: 'status' }, 'Setting the table…'));
    root.replaceChildren(tableHost);
    scrollTo(0, 0);
    const options = {
      onFinish: showEnd,
      onExit: () => {
        session.save();
        showLanding();
      },
      onHelp: help,
      onMenu: menu,
      onInsight: (slot) => openInsight(slot, 'live'),
      // The table's own Speed button: it has applied it, so it is only kept here.
      onSettings: keepSettings,
      settings,
    };
    const module = await loadTable();
    if (mine !== turnOfScreen) return;
    tableHost.replaceChildren();
    try {
      table = module.mountTable(tableHost, session.controller, options);
    } catch (error) {
      console.error(error);
      const standIn = await import('./stand-in-table.js');
      if (mine !== turnOfScreen) return;
      table = standIn.mountTable(tableHost, session.controller, options);
    }
  }

  async function showEnd() {
    if (screen !== 'table' || !session) return;
    closeScreen();
    screen = 'end';
    const mine = turnOfScreen;
    const { controller } = session;
    const view = endScreen({
      controller,
      // The same seats and rules as the game just finished.
      onAgain: () => begin(setupFrom(controller.seats, controller.state.variants)),
      onSetup: showLanding,
      onInsight: () => openInsight(null, 'summary'),
      onSaveResults: saveResults,
      onReport: report,
    });
    root.replaceChildren(view.node);
    scrollTo(0, 0);
    view.node.querySelector('#sh-winner').focus({ preventScroll: true });

    const fail = () => view.model.replaceChildren(el('p', { class: 'sh-nomodel' }, 'The model of the garden could not be shown.'));
    const module = await loadGarden();
    if (mine !== turnOfScreen) return;
    if (!module) {
      fail();
      return;
    }
    try {
      endGarden = module.mountGarden(view.model, {
        state: controller.state,
        config: controller.config,
        seats: controller.seats,
        highlights: [],
        compact: innerWidth < 700,
        reducedMotion: still(),
      });
    } catch (error) {
      console.error(error);
      fail();
    }
  }

  addEventListener('resize', () => landing?.onResize(), { signal });
  addEventListener('pagehide', () => {
    if (screen === 'table') session?.leave({ closing: true });
    session?.save();
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') session?.save();
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyB') {
      event.preventDefault();
      if (!document.querySelector('.sh-report[open]')) report();
    }
  }, { signal });
  // Escape with the focus outside the insight panel closes it (inside, the panel
  // sees to it). Heard before the table, so that it does nothing else.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && insight && !insight.slot.contains(event.target) && !document.querySelector('dialog[open]')) {
      event.stopPropagation();
      closeInsight();
    }
  }, { signal, capture: true });

  const ready = atMost(4000, Promise.all([styles.ready, loadArt()]))
    .then(() => loadBots())
    .then((loaded) => {
      if (dead) return;
      bots = loaded;
      showLanding();
    });

  return {
    ready,
    destroy() {
      dead = true;
      session?.save();
      closeScreen();
      closeSession();
      listeners.abort();
      stopWatching();
      for (const link of styles.added) link.remove();
      root.classList.remove('sh-root', 'ib-root', 'ib-ground', 'ib-still');
      root.replaceChildren();
    },
  };
}
