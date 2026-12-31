// The game table, the main screen.
//
//   const table = mountTable(element, controller, { onFinish, onExit, onHelp, onInsight, onMenu, onSettings, settings });
//   table.gardenSlot, table.insightSlot, table.refresh(), table.setSettings(), table.destroy()
//
// onSettings(patch) is called when the table itself changes a setting (the speed button).
// The table alone calls choose, undo and playBotAsync. It works out no rules: what
// may be chosen, why not, and what would happen all come from the controller and
// the engine's look-ahead.
//
// One rule for every choice: the first press shows the price and the result, the
// second does it.

import { allViews } from '../../engine/index.js';
import { artUrl, loadArt } from '../art.js';
import { board } from './board.js';
import { fly, morph } from './dom.js';
import * as F from './frame.js';
import { buildModel, sameElements, unreached } from './model.js';
import { changesSomething, peek } from './peek.js';
import * as P from './panels.js';
import { chooserFor, promptFor } from './says.js';
import { annotate, beatsOf, esc, list, rewind, touches } from './story.js';
import * as W from './view.js';

export const SPEEDS = ['step', 'normal', 'fast', 'skip'];
const STYLES = ['../shared/shared.css', './table.css'];

function loadStyles(doc) {
  for (const file of STYLES) {
    const href = new URL(file, import.meta.url).href;
    if (doc.querySelector(`link[data-tb="${file}"]`)) continue;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.tb = file;
    doc.head.append(link);
  }
}

export function mountTable(root, ctl, options = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const config = ctl.config;
  const names = ctl.seats.map((one) => one.name);
  const humans = ctl.seats.filter((one) => one.type === 'human').map((one) => one.seat);
  const settings = {
    speed: 'normal', reducedMotion: false, firstPress: false, tempo: 1,
    ...(options.settings ?? {}),
  };
  const stats = { fallbacks: 0, fallbackIds: [], refused: 0, beats: 0 };
  const ui = F.freshUi();
  const since = new Map(humans.map((seat) => [seat, []]));
  const sinceShown = new Map();
  let queue = []; // steps not yet finished; the first is the one on show
  let turnList = []; // the steps of the turn now being played, for the list
  let turnOf = null;
  let fete = null;
  let driving = false;
  let dead = false;
  let finished = false;
  let waiter = null;
  let lastHuman = ctl.waitingFor === 'human' ? ctl.seat : humans[0] ?? null;
  let turnViews = null; // the views at the start of the turn now shown
  let chosenIn = null; // the turn of the last choice made here, which Undo may not go back beyond
  let garden = null;
  let gardenState = options.garden === false ? 'off' : 'none';
  let art = false;
  let model = F.emptyModel(ctl);
  let V = null;
  let bubbleTimer = null;

  loadStyles(doc);
  root.innerHTML = `<div class="tb-root ib-root ib-ground" tabindex="-1">
<div class="tb-app">
<div class="tb-a-prompt"></div><div class="tb-a-foot"></div>
<div class="tb-a-mid"><div class="tb-sides"></div><div class="tb-garden" hidden></div><div class="tb-over"></div></div>
<div class="tb-a-left"></div><div class="tb-a-right"></div><div class="tb-a-top"></div>
<div class="tb-a-pst"></div><div class="tb-a-stab" role="tablist" aria-label="Sides"></div><nav class="tb-a-nav" aria-label="Parts of the table"></nav>
</div>
<div class="tb-layer"></div>
<div class="tb-bubble ib-bubble" role="alert" hidden></div>
<div class="tb-insight"></div></div>`;
  const el = root.firstElementChild;
  const at = (name) => el.querySelector(`.tb-${name}`);
  const regions = Object.fromEntries(['a-prompt', 'a-foot', 'sides', 'over', 'a-left', 'a-right', 'a-top', 'a-pst', 'a-stab', 'a-nav', 'layer'].map((n) => [n, at(n)]));
  const gardenSlot = at('garden');
  const insightSlot = at('insight');
  const bubbleEl = at('bubble');

  const still = () => settings.reducedMotion || Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const size = () => (win.innerWidth < 700 ? 'phone' : win.innerWidth < 1200 || win.innerHeight < 860 ? 'mid' : 'wide');
  const busy = () => driving || queue.length > 0 || Boolean(fete);
  const insightOpen = () => insightSlot.childElementCount > 0;

  /* ================================================================ the view */

  function viewerSeat() {
    if (ctl.waitingFor === 'human' && ctl.seat !== null) lastHuman = ctl.seat;
    return lastHuman ?? ctl.turnSeat;
  }

  function startViews() {
    if (turnViews) return turnViews;
    const insight = ctl.insight();
    turnViews = insight.turns.at(-1)?.views ?? insight.opening.views;
    return turnViews;
  }

  /** The state to draw: what is true, less the steps that have not been shown. */
  function displayState() {
    // the fête's own step is queue[0] while it is shown
    if (fete) return rewind(ctl.state, [...(fete.done ? [] : fete.beat.events), ...fete.hold, ...queue.slice(1).flatMap((b) => b.events)], config);
    if (!queue.length) return ctl.state;
    return rewind(ctl.state, queue.slice(1).flatMap((b) => b.events), config);
  }

  /* ================================================================ the view */

  const sideOfKey = (key) => F.sideOfKey(config, key);
  const payChoices = (option) => F.payChoices(ctl, option);
  const sequenceOf = (option) => F.sequenceOf(ctl, ui, option);

  function buildView() {
    const state = displayState();
    model = !busy() && !insightOpen() && ctl.waitingFor === 'human' ? buildModel(ctl, { card: ui.card }) : F.emptyModel(ctl);
    const viewer = viewerSeat();
    const v = F.frameView({
      ctl, state, model, ui, viewer, humans, size: size(), settings, beat: queue[0] && !fete ? queue[0] : null, fete,
      unshown: queue.slice(1).flatMap((b) => b.events), turnViews: startViews(), since: sinceShown.get(viewer) ?? [], turnOf, canUndo: canUndo(),
    });
    if (fete?.stage === 'side') { ui.cur = fete.side; v.cur = fete.side; }
    // Every redraw of the prompt needs these, a hover's too, or its buttons move.
    v.walkShown = walkNow();
    v.facing = ui.facing;
    v.hiddenTools = model.human ? ctl.step.extras.filter((e) => e.type === 'tool' && !toolOnScreen(e.tool, v.walkShown)).map((e) => e.tool) : [];
    return v;
  }

  const canUndo = () => ctl.canUndo && chosenIn === ctl.state.turn.number;

  /* ================================================================ drawing */

  function render() {
    if (dead || !art) return;
    const step = ctl.step;
    if (ui.step !== `${step.name}|${step.seat}`) {
      ui.step = `${step.name}|${step.seat}`;
      ui.give = [0, 0, 0, 0, 0];
    }
    V = buildView();
    const c = chooserFor(V);
    const effWalk = V.walkShown;
    const feteOn = Boolean(fete);
    el.dataset.size = V.size;
    el.dataset.step = fete ? 'fete' : step.name;
    el.dataset.waiting = busy() ? 'show' : ctl.waitingFor;
    el.dataset.seat = String(ctl.seat ?? '');
    el.dataset.busy = busy() ? '1' : '';
    el.dataset.fete = feteOn ? fete.stage : '';
    el.dataset.armed = ui.armed?.key ?? '';
    el.classList.toggle('tb-walk', effWalk);
    el.classList.toggle('tb-feteon', feteOn);
    el.classList.toggle('tb-shows-result', Boolean(ui.armed) || busy());
    el.classList.toggle('ib-still', still());

    morph(regions['a-top'], P.topBar(V));
    morph(regions['a-left'], `${P.players(V)}${P.logPanel(V)}`);
    morph(regions['a-right'], fete ? feteSide(V) : P.rightColumn(V));
    morph(regions.sides, board(V));
    morph(regions['a-foot'], P.foot(V));
    morph(regions['a-pst'], P.playerStrip(V));
    morph(regions['a-stab'], P.sideTabs(V));
    morph(regions['a-nav'], P.phoneNav(V));

    let over = W.chooserHtml(V, c);
    if (queue.length && !fete && turnList.length) {
      const rows = turnList.flatMap((b) => b.lines);
      const current = rows.length - (queue[0].lines.length || 0);
      const own = queue[0].seat === V.viewer && V.sole;
      const boatsOrRest = turnList.some((b) => b.kind === 'boat' || b.kind === 'rest');
      if (rows.length > 1 && (!own || boatsOrRest)) {
        const shownRows = rows.slice(-7);
        // out of the way of the lake, when that is where the step happens
        const low = queue[0].places.some((key) => /^(boat|ls|walk|adm|act):/.test(key));
        over += W.stepList(V, turnTitle(V), shownRows, shownRows.length - (rows.length - current), low);
      }
    }
    morph(regions.over, over);
    if (V.sheet !== 'result') morph(regions.layer, P.sheet(V));

    // the sides or the model, before the prompt asks what can be seen
    at('sides').hidden = effWalk;
    gardenSlot.hidden = !effWalk;
    V.hiddenTools = model.human ? step.extras.filter((e) => e.type === 'tool' && !toolOnScreen(e.tool, effWalk)).map((e) => e.tool) : [];
    const p = promptFor(V);
    ui.result = V.resultAll ?? []; // the whole of a result too long for the prompt
    if (V.sheet === 'result') morph(regions.layer, resultSheet());

    // anything no element on the screen leads to gets a plain button
    let fallbacks = [];
    if (model.human) {
      const present = new Set([...el.querySelectorAll('.tb-app [data-k], .tb-app [data-covers]')].filter((node) => !node.closest('.tb-a-prompt'))
        .map((node) => node.getAttribute('data-k') ?? node.getAttribute('data-covers')));
      for (const b of p.buttons) present.add(b.key ?? b.covers); // the prompt is drawn below
      let wanted = [...step.choices, ...step.extras];
      if (step.name === 'turn') {
        // with a card chosen, Rest is one press of Back away
        wanted = wanted.filter((choice) => (choice.type === 'play' ? ui.card != null && model.hand[ui.card]?.card === choice.card : choice.type !== 'rest' || ui.card == null));
      }
      fallbacks = unreached(model, wanted, present);
      for (const choice of fallbacks) p.buttons.push({ do: `opt:${choice.id}`, label: choice.label, cls: 'tb-fallback ib-sm' });
      for (const choice of fallbacks) {
        if (!stats.fallbackIds.includes(`${step.name}:${choice.id}`)) { stats.fallbackIds.push(`${step.name}:${choice.id}`); stats.fallbacks += 1; }
        if (!model.options.has(choice.id)) model.options.set(choice.id, { key: choice.id, seq: [choice], choice, elements: [] });
      }
    }
    morph(regions['a-prompt'], W.promptHtml(V, p));
    // words that don't fit the prompt's height are set a size smaller
    const box = regions['a-prompt'].firstElementChild;
    box?.classList.toggle('tb-tight', Boolean(p.wrap));
    if (box && size() !== 'phone' && box.querySelector('.tb-tx').scrollHeight > box.clientHeight - 2) box.classList.add('tb-tight');
    // a result that does not fit offers the whole list
    const clipped = [...regions['a-prompt'].querySelectorAll('.tb-line')].some((line) => line.scrollWidth > line.clientWidth + 1 || line.scrollHeight > line.clientHeight + 2);
    if (clipped && ui.result.length && !regions['a-prompt'].querySelector('.tb-more')) {
      p.more = true;
      morph(regions['a-prompt'], W.promptHtml(V, p));
    }
    renderGarden(effWalk);
  }

  /** Whether a garden tool's own button can be seen: in your column, or the pay panel. */
  function toolOnScreen(id, walk) {
    return [...regions['a-foot'].querySelectorAll(`[data-k="tool:${id}"]`), ...(walk ? [] : regions.sides.querySelectorAll(`[data-k="tool:${id}"]`))]
      .some((node) => node.getClientRects().length);
  }

  function resultSheet() {
    return `<div class="ib-panel tb-sheet tb-sheet-result" role="dialog" aria-label="What would happen" data-key="sheet-result"><div class="tb-sheet-head"><h2 class="ib-head">What would happen</h2><button type="button" class="ib-btn ib-sm" data-do="close">Close</button></div><div class="tb-sheet-body"><ol class="tb-steps">${ui.result.map((t, i) => `<li><span class="tb-no">${i + 1}</span><span>${esc(t)}</span></li>`).join('')}</ol></div></div>`;
  }

  function turnTitle(v) {
    const seat = queue[0].seat ?? turnOf;
    if (turnList.some((b) => b.kind === 'rest')) return v.name.you(seat) ? 'Your Rest so far' : `${names[seat]}’s Rest`;
    return v.name.you(seat) ? 'Your turn' : `${names[seat] ?? 'The'}’s turn`;
  }

  function feteSide(v) {
    if (fete.stage === 'plants') return W.plantTable(v, fete.plants);
    if (fete.stage === 'ambassadors') return W.ambassadorTable(v, fete.ambassadors);
    return W.feteTable(v, fete);
  }

  /* ---------- the walk-round view ---------- */

  const needsColumns = () => [...model.marks.keys()].some((k) => /^(ls|adm|boat):/.test(k));
  const walkNow = () => gardenState === 'ok' && (fete ? fete.stage === 'side' || fete.stage === 'favour' || fete.stage === 'result' : ui.walk && !needsColumns());

  const WALK_IDS = ['WALK-ORA', 'WALK-AVI', 'WALK-SCU', 'WALK-HAR'];
  let sentFacing = null; // the side last asked of the model, or reported by it

  function gardenOptions() {
    const highlights = [];
    for (const key of model.marks.keys()) {
      const [kind, id] = key.split(':');
      if (kind === 'walk') highlights.push({ space: WALK_IDS[Number(id)], kind: 'legal' });
      if (kind !== 'sp' && kind !== 'fs') continue;
      const ghost = V.ghosts.get(key);
      highlights.push({
        space: id, kind: V.chosen.has(key) ? 'chosen' : 'legal',
        ...(ghost ? { ghost: { piece: ghost.kind, owner: ghost.seat, ...(ghost.tile ? { tile: ghost.tile } : {}) } } : {}),
      });
    }
    for (const key of V.now) if (/^(sp|fs):/.test(key)) highlights.push({ space: key.slice(3), kind: 'recent' });
    for (const [space, score] of V.scores) highlights.push({ space, kind: 'recent', label: `+${score.points}`, ...(score.uses === 'favour' ? { labelIcon: 'favour' } : {}) });
    return {
      state: V.state, config, seats: ctl.seats, highlights, compact: V.size === 'phone', reducedMotion: still(),
      onSpace: (id) => {
        if (busy()) { advance(); return; }
        const walk = WALK_IDS.indexOf(id);
        pressKey(walk >= 0 ? `walk:${walk}` : `${id.startsWith('FS') ? 'fs' : 'sp'}:${id}`, null);
      },
      onFacing: (side) => {
        sentFacing = side;
        if (fete || ui.facing === side) return;
        ui.facing = side;
        if (size() === 'phone') ui.cur = side;
        render();
      },
    };
  }

  function renderGarden(on) {
    gardenSlot.hidden = !on;
    at('sides').hidden = on;
    if (!on || gardenState !== 'ok') return;
    try {
      const opts = gardenOptions();
      // A side is sent only when the table wants a new one: an old value sent
      // during a turn would turn the model back. The fête turns it with face().
      if (!garden) {
        sentFacing = fete ? Math.max(0, fete.side) : ui.facing;
        garden = loadedGarden(gardenSlot, { ...opts, facing: sentFacing });
      } else {
        if (!fete && ui.facing !== sentFacing) opts.facing = sentFacing = ui.facing;
        garden.update(opts);
      }
    } catch (error) {
      console.warn('The walk-round view failed:', error);
      gardenState = 'failed';
      garden = null;
      gardenSlot.replaceChildren();
      gardenSlot.hidden = true;
      at('sides').hidden = false;
      ui.walk = false;
    }
  }

  /** Turns the model to a side and waits until it is there (but never for long). */
  async function turnGarden(side) {
    if (!garden || gardenSlot.hidden || sentFacing === side) return;
    sentFacing = side;
    let timer = null;
    el.dataset.turning = '1';
    await Promise.race([garden.face(side), new Promise((done) => { timer = win.setTimeout(done, 1500); })]);
    win.clearTimeout(timer);
    delete el.dataset.turning;
  }

  let loadedGarden = null;
  async function loadGarden() {
    if (gardenState !== 'none') return;
    gardenState = 'loading';
    try {
      const module = await (options.loadGarden ?? (() => import('../garden/index.js')))();
      loadedGarden = module.mountGarden;
      gardenState = 'ok';
    } catch {
      gardenState = 'failed';
      ui.walk = false;
    }
    render();
  }

  function setWalk(on) {
    if (!on) { ui.walk = false; render(); return; }
    if (gardenState === 'off' || gardenState === 'failed') {
      say(el.querySelector('[data-do="view:walk"]'), 'The walk-round view isn’t available here. The four sides show the whole garden.');
      return;
    }
    ui.walk = true;
    ui.facing = facingFirst();
    loadGarden();
    render();
  }

  function facingFirst() {
    const armed = ui.armed ? model.options.get(ui.armed.key) : null;
    if (armed?.side != null) return armed.side;
    for (const key of model.marks.keys()) if (/^(sp|fs):/.test(key)) return sideOfKey(key);
    return ctl.state.players[V.viewer].guest;
  }

  /* ================================================================ presses */

  function say(element, text) {
    if (!text) return;
    bubbleEl.textContent = text;
    bubbleEl.hidden = false;
    const base = el.getBoundingClientRect();
    const box = element?.getClientRects().length ? element.getBoundingClientRect() : { left: base.left + base.width / 2 - 140, top: base.top + 90, bottom: base.top + 90, width: 0 };
    const width = Math.min(280, base.width - 16);
    bubbleEl.style.width = `${width}px`;
    const left = Math.max(8, Math.min(base.width - width - 8, box.left - base.left + box.width / 2 - width / 2));
    bubbleEl.style.left = `${left}px`;
    const height = bubbleEl.offsetHeight;
    let top = box.bottom - base.top + 8;
    if (top + height > base.height - 8) top = box.top - base.top - height - 8;
    bubbleEl.style.top = `${Math.max(8, top)}px`;
    win.clearTimeout(bubbleTimer);
    bubbleTimer = win.setTimeout(hush, 6000);
  }
  function hush() { bubbleEl.hidden = true; bubbleEl.textContent = ''; }

  function reset() {
    Object.assign(ui, { card: null, armed: null, pay: 0, tile: null, chooser: null, hover: null, give: [0, 0, 0, 0, 0], result: [] });
    if (ui.sheet === 'result' || ui.sheet === 'since') ui.sheet = null;
  }

  /** True when a press may be done at once: there is nothing to see first. */
  function isDirect(option) {
    if (option.choice.type === 'good') return true;
    if (option.choice.type === 'rest') return false;
    if (payChoices(option).length) return false;
    const p = peek(ctl, option.seq);
    return !changesSomething(p.events);
  }

  function press(option, clicked = null) {
    const armed = ui.armed;
    const space = clicked && [...option.seq, option.build].some((c) => c?.space === clicked || c?.alsoSpaces?.includes(clicked)) ? clicked : null;
    ui.hover = null;
    if (armed?.key === option.key && (!space || !armed.space || armed.space === space)) { execute(option); return; }
    ui.armed = { key: option.key, space };
    ui.pay = 0;
    ui.chooser = ui.chooser?.kind === 'admirers' ? ui.chooser : null;
    if (option.side != null) ui.cur = option.side;
    else if (option.choice.side != null) ui.cur = option.choice.side;
    if ((settings.firstPress && !payChoices(option).length) || isDirect(option)) { execute(option); return; }
    if (size() === 'phone') ui.chooser = null;
    render();
  }

  function execute(option) {
    const seq = sequenceOf(option);
    const events = [];
    const seat = ctl.seat;
    hush();
    for (const choice of seq) {
      if (ctl.waitingFor !== 'human' || ctl.seat !== seat) break;
      if (ctl.whyNot(choice)) continue;
      const before = ctl.state;
      const result = ctl.choose(choice);
      if (!result.ok) { stats.refused += 1; say(null, result.reason.text); break; }
      events.push(...annotate(result.events, before));
      chosenIn = before.turn.number;
    }
    reset();
    enqueue(events);
    drive();
  }

  function pressKey(key, element) {
    hush();
    if (!model.human || busy()) return;
    const options = sameElements(model, key).filter((o) => !(ui.tile && /^fs:/.test(key) && o.choice.tile && o.choice.tile !== ui.tile));
    const space = /^(sp|fs|ls):/.test(key) ? key.slice(key.indexOf(':') + 1) : null;
    if (key.startsWith('tile:') && options.length) {
      const [, , tile] = key.split(':');
      if (options.length === 1) { ui.tile = tile; press(options[0]); return; }
      ui.tile = ui.tile === tile ? null : tile;
      ui.armed = null;
      render();
      if (ui.tile) say(el.querySelector(`[data-k="${key}"]`), `${config.tiles[tile].name}: ${config.tiles[tile].text} Now choose a space.`);
      return;
    }
    if (options.length === 1) { press(options[0], space); return; }
    if (options.length > 1) {
      // the same option armed again on the same space does it
      const armed = ui.armed && options.find((o) => o.key === ui.armed.key);
      if (armed && ui.armed.space === space) { execute(armed); return; }
      ui.chooser = { kind: 'pick', key };
      ui.armed = null;
      render();
      return;
    }
    say(element, explain(key, element));
    if (key.startsWith('tok:') || key.startsWith('shop:')) return;
  }

  /** Why a thing can't be chosen now, or what it is. */
  function explain(key, element) {
    const label = element?.getAttribute?.('aria-label') ?? '';
    const reason = model.blocked.get(key);
    if (reason) {
      const side = /^act:/.test(key) && V.needSwap.has(Number(key.slice(4)));
      return side ? `Swap 3 goods for a ducat first. ${reason}` : reason;
    }
    const [kind, id] = key.split(':');
    if (kind === 'adm') return `${config.admirers[id].name}. ${config.admirers[id].text}${ctl.step.name === 'turn' && ui.card == null ? ' Choose the Peacock card to invite an admirer.' : ''}`;
    if (kind === 'tile') { const tile = id && key.split(':')[2]; return `${config.tiles[tile].name}: ${config.tiles[tile].text}`; }
    if (ctl.step.name === 'turn' && ui.card == null && ['sp', 'fs', 'ls'].includes(kind)) return `${label} Choose a card first.`;
    if (label) return label;
    return 'Nothing to do here now.';
  }

  function cardPress(index, element) {
    hush();
    if (!model.human || ctl.step.name !== 'turn' || busy()) {
      say(element, busy() ? 'Wait for this to finish, or press Skip.' : 'You can’t play a card now.');
      return;
    }
    const one = model.hand[index];
    if (!one.inHand) {
      const where = one.side != null ? config.sides[one.side].name : 'board';
      say(element, `This card is at the ${where}. Rest to take it back.`);
      return;
    }
    const same = ui.card === index;
    ui.card = same ? null : index;
    ui.armed = null;
    ui.tile = null;
    ui.chooser = null;
    ui.hover = null;
    if (!same) {
      // on a phone, open the first side with a place for the card
      const next = buildModel(ctl, { card: index });
      const open = next.sides.findIndex((s) => s.options.length);
      const down = next.sides.findIndex((s) => s.down);
      if (open >= 0 || down >= 0) ui.cur = open >= 0 ? open : down;
      if (ui.walk) ui.facing = ui.cur;
      if (size() === 'mid' && one.card === 'feature') ui.tab = 'features';
    }
    render();
  }

  function action(name, element) {
    const [verb, ...rest] = name.split(':');
    const arg = rest.join(':');
    switch (verb) {
      case 'card': cardPress(Number(arg), element); break;
      case 'back':
        if (ui.chooser && !ui.armed) ui.chooser = null;
        else if (ui.armed) { ui.armed = null; ui.pay = 0; } else { ui.card = null; ui.tile = null; ui.chooser = null; }
        render();
        break;
      case 'confirm': {
        const option = ui.armed && model.options.get(ui.armed.key);
        if (option) execute(option);
        break;
      }
      case 'opt': {
        const choice = model.options.has(arg) ? null : [...ctl.step.choices, ...ctl.step.extras].find((c) => c.id === arg);
        const option = model.options.get(arg) ?? (choice ? { key: choice.id, seq: [choice], choice, elements: [] } : null);
        if (option) { model.options.set(option.key, option); press(option); }
        break;
      }
      case 'payrow': {
        const i = Number(arg);
        if (ui.pay === i && ui.armed) execute(model.options.get(ui.armed.key));
        else { ui.pay = i; render(); }
        break;
      }
      case 'undo':
        if (canUndo() && ctl.undoTurn()) { reset(); turnViews = null; render(); }
        break;
      case 'all':
        for (let i = 0; i < 12 && ctl.step.name === 'rewards' && ctl.waitingFor === 'human'; i += 1) {
          const before = ctl.state;
          const result = ctl.choose(ctl.step.choices[0].id);
          if (!result.ok) break;
          reset();
          enqueue(annotate(result.events, before));
        }
        drive();
        break;
      case 'give': {
        const at = Number(arg);
        const fits = ctl.step.choices.some((c) => c.type === 'give' && [...c.goods, c.ducats].every((n, i) => n >= ui.give[i] + (i === at ? 1 : 0)));
        if (!fits) {
          const armed = ui.armed && model.options.get(ui.armed.key);
          if (armed) execute(armed);
          else say(element, 'You have no more of that to give.');
          return;
        }
        ui.give[at] += 1;
        const match = ctl.step.choices.find((c) => c.type === 'give' && [...c.goods, c.ducats].every((n, i) => n === ui.give[i]));
        ui.armed = match ? { key: match.id, space: null } : null;
        if (match && (settings.firstPress)) { execute(model.options.get(match.id)); return; }
        render();
        break;
      }
      case 'giveclear': ui.give = [0, 0, 0, 0, 0]; ui.armed = null; render(); break;
      case 'why': say(element, explain(arg, element)); break;
      case 'spaces': ui.cur = Number(arg.split(':')[0]); render(); el.querySelector(`.tb-side[data-side="${arg}"] .tb-lit[data-k^="sp:"], .tb-side[data-side="${arg}"] .tb-lit[data-k^="fs:"], .tb-side[data-side="${arg}"] .tb-lit[data-k^="ls:"]`)?.focus(); break;
      case 'admirers': ui.chooser = { kind: 'admirers', side: Number(arg) }; ui.armed = null; render(); break;
      case 'view': ui.sheet = null; setWalk(arg === 'walk'); break;
      case 'side': ui.cur = Number(arg); ui.sheet = null; if (ui.walk) ui.facing = ui.cur; render(); break;
      case 'tab': ui.tab = arg; render(); break;
      case 'open': ui.sheet = ui.sheet === arg ? null : arg; render(); break;
      case 'player': ui.sheet = `player:${arg}`; render(); break;
      case 'close': ui.sheet = null; render(); break;
      case 'menu': options.onMenu?.(); if (!options.onMenu) say(element, 'The menu isn’t available here.'); break;
      case 'help': options.onHelp?.(); if (!options.onHelp) say(element, 'How to play isn’t available here.'); break;
      case 'insight': if (options.onInsight) options.onInsight(insightSlot); else say(element, 'The insight panel isn’t available here.'); break;
      case 'speed': {
        const speed = SPEEDS[(SPEEDS.indexOf(settings.speed) + 1) % SPEEDS.length];
        setSettings({ speed });
        options.onSettings?.({ speed }); // so that the shell's menu shows it and keeps it
        break;
      }
      case 'next': advance(); break;
      case 'skip': skipAll(); break;
      case 'fete-next': feteStep('next'); break;
      case 'fete-skip': feteStep('skip'); break;
      case 'fete-again': feteStep('again'); break;
      default: break;
    }
  }

  function onClick(event) {
    if (insightSlot.contains(event.target) || gardenSlot.contains(event.target)) return; // they read their own presses
    const target = event.target.closest('[data-do], [data-k]');
    // A press during a step finishes it.
    if (busy() && !fete && !(target?.dataset.do && /^(speed|skip|next|menu|help|insight|view|side|tab|open|close|player)/.test(target.dataset.do))) {
      if (queue.length) advance();
      return;
    }
    if (ui.sheet === 'since') { ui.sheet = null; if (!target) { render(); return; } }
    if (!target || !el.contains(target)) {
      hush();
      return;
    }
    if (target.dataset.do) { hush(); action(target.dataset.do, target); return; }
    // a choice made inside an opened panel closes it, so that the price and result show
    if (regions.layer.contains(target) && model.marks.has(target.dataset.k)) ui.sheet = null;
    pressKey(target.dataset.k, target);
  }

  function onHover(event) {
    if (event.pointerType !== 'mouse' || busy() || !model?.human) return;
    const target = event.target.closest?.('[data-k]');
    let key = null;
    if (target && !ui.armed) {
      const options = sameElements(model, target.dataset.k).filter((o) => !ui.tile || !o.choice.tile || o.choice.tile === ui.tile);
      if (options.length === 1 && !target.dataset.k.startsWith('card:')) key = options[0].key;
    }
    if (key !== ui.hover) {
      ui.hover = key;
      V = buildView();
      morph(regions['a-prompt'], W.promptHtml(V, promptFor(V)));
    }
  }

  /* ---------- keys ---------- */

  const clickKey = (selector) => {
    const node = el.querySelector(selector);
    if (node?.getClientRects().length) { node.focus(); node.click(); return true; }
    return false;
  };

  function onKey(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || insightOpen()) return;
    const target = event.target;
    if (target !== doc.body && !el.contains(target)) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      hush();
      if (ui.sheet) ui.sheet = null;
      else if (fete) return;
      else if (ui.chooser && !ui.armed) ui.chooser = null;
      else if (ui.armed) { ui.armed = null; ui.give = [0, 0, 0, 0, 0]; } else { ui.card = null; ui.tile = null; }
      render();
      event.preventDefault();
      return;
    }
    if (key === 'h') { action('help', el.querySelector('[data-do="help"]')); return; }
    if (key === 'i') { action('insight', el.querySelector('[data-do="insight"]')); return; }
    if (key === 'v') { setWalk(!ui.walk); return; }
    if (busy()) {
      if ((key === 'enter' || key === ' ') && (target === doc.body || target === el)) { event.preventDefault(); if (fete) feteStep('next'); else advance(); }
      return;
    }
    if (/^[1-6]$/.test(key)) { clickKey(`[data-do="card:${Number(key) - 1}"]`); return; }
    if (key === 'r') { if (!clickKey('[data-k="b:rest"]')) clickKey('.tb-a-prompt [data-do="confirm"]'); return; }
    if (key === 'e') { clickKey('[data-k="b:end"]'); return; }
    if (key === 's') { clickKey('[data-k="swap"]'); return; }
    if (key === 'u') { action('undo'); return; }
    if (key === 'enter' && (target === doc.body || target === el) && ui.armed) { event.preventDefault(); action('confirm'); return; }
    if (key.startsWith('arrow')) {
      const lit = [...el.querySelectorAll('.tb-sides .tb-lit, .tb-market .tb-lit, .tb-chooser .tb-item')].filter((n) => n.matches('button') && n.getClientRects().length);
      if (!lit.length) return;
      event.preventDefault();
      const i = lit.indexOf(doc.activeElement);
      const step = key === 'arrowright' || key === 'arrowdown' ? 1 : -1;
      lit[i < 0 ? 0 : (i + step + lit.length) % lit.length].focus();
    }
  }

  /* ================================================================ playing out events */

  function enqueue(events) {
    if (!events?.length) return;
    const viewer = viewerSeat();
    const context = { names, viewer, sole: humans.length === 1 };
    const beats = beatsOf(events, ctl.state, config, context);
    // remember, for each person, what happened to them while others played
    for (const [i, beat] of beats.entries()) {
      for (const seat of humans) {
        if (beat.seat === seat && beat.kind !== 'boat') continue;
        const shiftsMine = beat.alarm && seat === viewer && beat.kind === 'piece';
        if (!touches(beat, seat, shiftsMine)) continue;
        const mine = beatsOf(events, ctl.state, config, { names, viewer: seat, sole: humans.length === 1 })[i];
        since.get(seat).push(...mine.lines.filter((l) => l.seat === seat || beat.kind !== 'boat').map((l) => ({ ...l })));
      }
      beat.starts = beat.events.find((e) => e.type === 'turnStarted') ?? null;
    }
    const starts = events.findIndex((e) => e.type === 'turnStarted');
    if (starts >= 0) {
      const beat = beats.find((b) => b.events.includes(events[starts]));
      if (beat) beat.views = allViews(rewind(ctl.state, events.slice(starts), config));
    }
    queue.push(...beats);
  }

  /** Ends the wait for the step on show. */
  function advance() { waiter?.(); }

  function wait(ms) {
    return new Promise((resolve) => {
      let timer = null;
      const done = () => { win.clearTimeout(timer); waiter = null; resolve(); };
      waiter = done;
      if (ms !== null) timer = win.setTimeout(done, ms);
    });
  }

  let skipping = false;
  function skipAll() { skipping = true; advance(); }

  function duration(beat) {
    if (skipping || settings.speed === 'skip') return 0;
    if (!beat.lines.length && !beat.floats.length) return 0;
    if (settings.speed === 'step') return null;
    const own = humans.length === 1 && beat.seat === humans[0];
    let ms = settings.speed === 'fast' ? 150 + 300 : beat.ms + (own ? 450 : 900);
    if (beat.alarm) ms = Math.max(ms, 1200);
    return ms * settings.tempo;
  }

  async function whileInsight() {
    while (insightOpen() && !dead) await wait(200);
  }

  function animate(beat) {
    if (still() || !settings.tempo || settings.speed === 'skip' || skipping) return;
    beat.flights.forEach((flight, i) => {
      const from = el.querySelector(`.tb-store [data-k="${flight.from}"]`) ?? el.querySelector('.tb-store .tb-sl');
      const to = el.querySelector(`.tb-sides [data-k="${flight.to}"]`) ?? el.querySelector(`[data-k="${flight.to}"]`) ?? el.querySelector('.tb-store .tb-swap');
      fly(el, from, to, artUrl(flight.art), { delay: i * 80 * settings.tempo, duration: 350 * settings.tempo });
    });
  }

  async function showBeat(beat) {
    if (beat.seat != null && beat.seat !== turnOf) {
      turnOf = beat.seat;
      turnList = [];
    }
    if (beat.events.some((e) => e.type === 'turnStarted')) {
      turnList = [];
      if (beat.views) turnViews = beat.views;
    }
    if (beat.lines.length) turnList.push(beat);
    stats.beats += 1;
    const ms = duration(beat);
    if (ms === 0) return;
    if (size() === 'phone' && beat.places.length) {
      const side = beat.places.map(sideOfKey).find((s) => s != null);
      if (side != null) ui.cur = side;
    }
    if (ui.walk) {
      const side = beat.places.filter((k) => /^(sp|fs):/.test(k)).map(sideOfKey)[0];
      if (side != null) ui.facing = side;
    }
    render();
    animate(beat);
    await wait(ms);
  }

  async function runFete(beat) {
    const events = beat.events;
    const started = events.find((e) => e.type === 'feteStarted');
    const statues = events.filter((e) => e.type === 'statueScored');
    const favour = ctl.state.players.map((_, s) => events.filter((e) => e.type === 'points' && e.source === 'favour' && e.seat === s).reduce((a, e) => a + e.amount, 0));
    const totals = ctl.state.players.map((_, s) => events.filter((e) => e.type === 'points' && e.seat === s).reduce((a, e) => a + e.amount, 0));
    // the model is fetched before the fête begins, so that no half-made fête is drawn
    if (gardenState === 'none' && settings.speed !== 'skip' && !skipping) await loadGarden();
    const plants = [];
    const ambassadors = [];
    if (started.fete === 3) {
      // The final scoring is shown after the walk, so it is held back until then.
      while (queue.length > 1 && queue[1].kind !== 'fete') {
        const next = queue.splice(1, 1)[0];
        (next.kind === 'ambassadorScored' || next.kind === 'gameEnded' ? ambassadors : plants).push(...next.events);
      }
    }
    fete = {
      beat, index: started.fete, views: started.views, statues, favour, totals, hasFavour: config.variants.fete === 'once',
      side: -1, stage: 'side', favourShown: false, done: false, passed: [], plants, ambassadors, hold: [...plants, ...ambassadors],
    };
    ui.sheet = null;
    reset();
    const people = humans.length > 0;
    const autoMs = () => (settings.speed === 'fast' ? 1200 : !people ? 1500 : null);
    const nextSide = () => {
      fete.passed = [];
      for (let side = fete.side + 1; side < 4; side += 1) {
        if (statues.some((s) => s.side === side)) { fete.side = side; return true; }
        fete.passed.push(side);
      }
      return false;
    };
    const result = () => { fete.side = 3; fete.favourShown = fete.hasFavour; fete.stage = 'result'; fete.done = true; };
    const finishWalk = () => {
      if (!fete.hasFavour) { result(); return; }
      fete.side = 3;
      fete.stage = 'favour';
      fete.favourShown = true;
    };
    if (settings.speed === 'skip' || skipping) result();
    else if (!nextSide()) finishWalk();
    while (!dead) {
      if (fete.stage === 'result' && (settings.speed === 'skip' || skipping)) break;
      fete.command = null;
      render();
      if (fete.stage === 'side') await turnGarden(fete.side);
      // a press made while the model was turning counts
      if (!fete.command && !skipping) await wait(autoMs() === null ? null : autoMs() * settings.tempo);
      await whileInsight();
      const command = fete.command ?? 'next';
      if (skipping) break;
      if (command === 'again') { fete.side = -1; fete.stage = 'side'; fete.favourShown = false; fete.done = false; if (!nextSide()) finishWalk(); continue; }
      if (command === 'skip') { result(); continue; }
      if (fete.stage === 'side') { if (!nextSide()) finishWalk(); continue; }
      if (fete.stage === 'favour') { result(); continue; }
      break;
    }
    if (fete.index === 3 && !dead && !skipping && settings.speed !== 'skip') {
      // rare plants, then Ambassadors, each on its own
      for (const stage of ['plants', 'ambassadors']) {
        fete.stage = stage;
        fete.hold = stage === 'plants' ? fete.ambassadors : [];
        fete.command = null;
        render();
        await wait(autoMs() === null ? null : autoMs() * settings.tempo);
        if (skipping || dead) break;
      }
    }
    for (const seat of humans) {
      since.get(seat).push({ seat: null, text: `${['Camellia', 'Rhododendron', 'Rose', 'Lemon'][fete.index]} Fête: ${list(names.map((n, s) => `${humans.length === 1 && s === seat ? 'You' : n} +${totals[s]}`))}`, gain: '' });
    }
    turnList = [];
    fete = null;
    queue.shift(); // the fête's own step, so that what is drawn now is the table after it
    if (art && !dead) render();
  }

  function feteStep(command) {
    if (!fete) return;
    fete.command = command;
    advance();
  }

  async function drive() {
    if (driving || dead) return;
    driving = true;
    // Say so at once: a run of instant steps draws nothing until it is over.
    el.dataset.busy = '1';
    el.dataset.waiting = 'show';
    try {
      let bots = 0;
      while (!dead) {
        if (queue.length) {
          await whileInsight();
          const beat = queue[0];
          if (beat.kind === 'fete') await runFete(beat);
          else {
            await showBeat(beat);
            queue.shift();
          }
          continue;
        }
        if (ctl.waitingFor !== 'bot') break;
        await whileInsight();
        if (dead) break;
        bots += 1;
        // give the browser a moment between computer choices, so it stays responsive
        if (bots % 4 === 0 || settings.speed !== 'skip') await new Promise((done) => win.setTimeout(done, 0));
        if (dead) break;
        if (!queue.length && art) render();
        const before = ctl.state;
        const result = await ctl.playBotAsync();
        if (dead) break;
        if (!result.ok) { if (result.reason?.code === 'stale') continue; break; }
        enqueue(annotate(result.events, before));
      }
    } finally {
      driving = false;
    }
    if (dead) return;
    skipping = false;
    onIdle();
  }

  /** Nothing left to show: hand over to the person, or end the game. */
  function onIdle() {
    turnList = [];
    if (ctl.waitingFor === 'human') {
      const seat = ctl.seat;
      turnViews ??= null;
      const lines = since.get(seat) ?? [];
      if (ctl.step.name === 'turn' && lines.length && ctl.turnSeat === seat) {
        ui.sheet = 'since';
        sinceShown.set(seat, lines.splice(0));
      }
      const model0 = buildModel(ctl, {});
      // open the tab and the side that the question is about
      const keys = [...model0.marks.keys()];
      const tab = keys.find((k) => /^(nur|tile|shop|tok):/.test(k));
      if (tab && !keys.some((k) => /^(sp|fs|ls|boat):/.test(k))) ui.tab = { nur: 'nursery', tile: 'features', shop: 'tools', tok: 'favour' }[tab.split(':')[0]];
      const side = keys.filter((k) => /^(sp|fs|ls|walk):/.test(k)).map(sideOfKey)[0];
      if (side != null) { ui.cur = side; ui.facing = side; }
      else if (ctl.step.name === 'turn') ui.cur = ctl.state.players[seat].guest;
    }
    render();
    if (ctl.phase === 'over' && !finished) {
      finished = true;
      options.onFinish?.();
    }
  }

  /* ================================================================ setting up */

  function setSettings(next) {
    Object.assign(settings, next);
    if (settings.speed === 'skip') advance();
    render();
  }

  let lastSize = size();
  const onResize = () => {
    if (size() !== lastSize) { lastSize = size(); ui.sheet = null; if (ui.chooser && lastSize === 'phone') ui.chooser = null; }
    render();
  };
  const watcher = new win.MutationObserver(() => { advance(); render(); });
  watcher.observe(insightSlot, { childList: true });

  el.addEventListener('click', onClick);
  el.addEventListener('pointerover', onHover);
  doc.addEventListener('keydown', onKey);
  win.addEventListener('resize', onResize);

  const ready = loadArt().then(() => {
    if (dead) return;
    art = true;
    if (ctl.waitingFor === 'human') onIdle();
    else if (ctl.phase === 'over') onIdle();
    else { render(); drive(); }
    // What fits is measured again once the fonts are in.
    doc.fonts?.ready.then(() => { if (!dead) render(); });
  });

  return {
    gardenSlot,
    insightSlot,
    ready,
    stats,
    refresh() { el.querySelectorAll('[class^="tb-a-"], .tb-sides').forEach((n) => { delete n.tbHtml; }); render(); if (ctl.waitingFor === 'bot') drive(); },
    setSettings,
    destroy() {
      dead = true;
      advance();
      watcher.disconnect();
      win.clearTimeout(bubbleTimer);
      doc.removeEventListener('keydown', onKey);
      win.removeEventListener('resize', onResize);
      garden?.destroy();
      garden = null;
      root.replaceChildren();
    },
  };
}
