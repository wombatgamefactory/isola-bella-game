// A record of each turn, built from the events, for the insight panel and for
// tests of the design. It works out no rules.

const blank = (seat, turn) => ({
  turn, seat, rest: false, cards: [], cardsBeforeRest: null, sailings: [], spent: [0, 0, 0, 0], ducatsSpent: 0, influenceSpent: {}, discarded: [], fete: null,
});

/** The state of play before the first turn, in the shape of a finished turn's `players` and `views`. */
export function openingRecord(state, views) {
  return {
    views,
    players: state.players.map((p) => ({ points: p.points, sources: { ...p.sources }, influence: p.influence, favour: p.favour, goods: p.goods.slice(), ducats: p.ducats })),
  };
}

/** Adds events to the record in place. record = { turns: [], current: null | turn, final: [] }. */
export function recordEvents(record, events, playerCount) {
  for (const e of events) {
    if (e.type === 'turnStarted') { record.current = blank(e.seat, e.turn); continue; }
    const now = record.current;
    if (!now) { // the scoring after the last turn
      if (e.type === 'feteStarted') record.finalFete = { fete: e.fete, views: e.views, statues: [], totals: null };
      if (e.type === 'statueScored') record.finalFete.statues.push(e);
      if (e.type === 'feteEnded') record.finalFete.totals = e.totals;
      continue;
    }
    switch (e.type) {
      case 'cardPlayed': now.cards.push({ card: e.card, as: e.as, side: e.side, up: e.up, second: e.second }); break;
      case 'restStarted': now.rest = true; now.cardsBeforeRest = e.cards; break;
      case 'boatSailed': {
        const delivered = Array(playerCount).fill(0);
        for (const one of e.payments) delivered[one.seat] += 1;
        now.sailings.push({ side: e.side, good: e.good, load: e.load, delivered, lost: e.lost });
        break;
      }
      case 'spent':
        if (e.seat !== now.seat) break; // a swap before a discard, by a player whose turn it isn't
        if (e.purpose !== 'swap') e.goods.forEach((n, i) => { now.spent[i] += n; });
        now.ducatsSpent += e.ducats;
        if (e.influence) now.influenceSpent[e.purpose] = (now.influenceSpent[e.purpose] ?? 0) + e.influence;
        break;
      case 'discarded': now.discarded.push({ seat: e.seat, good: e.good }); break;
      case 'feteStarted': now.fete = { fete: e.fete, views: e.views, statues: [], totals: null }; break;
      case 'statueScored': now.fete.statues.push(e); break;
      case 'feteEnded': now.fete.totals = e.totals; break;
      case 'turnEnded':
        record.turns.push({ ...now, views: e.views, boats: e.boats, sundial: e.sundial, players: e.players });
        record.current = null;
        break;
      default:
    }
  }
}

/** Totals over the whole record, by route, card, side and Rest. */
export function summarise(record, cfg, playerCount) {
  const routes = cfg.sides.map((side) => ({ side: side.index, town: side.town, good: side.gives, sailings: 0, delivered: Array(playerCount).fill(0), lost: 0 }));
  const cards = Array.from({ length: playerCount }, () => ({ up: {}, down: {}, sides: [0, 0, 0, 0], second: 0 }));
  const cardsBeforeRest = Array.from({ length: playerCount }, () => []);
  for (const turn of record.current ? [...record.turns, record.current] : record.turns) {
    for (const one of turn.sailings) {
      const route = routes[one.side];
      route.sailings += 1;
      route.lost += one.lost;
      one.delivered.forEach((n, seat) => { route.delivered[seat] += n; });
    }
    for (const one of turn.cards) {
      const mine = cards[turn.seat];
      const name = one.up ? one.as : one.card;
      const face = one.up ? mine.up : mine.down;
      face[name] = (face[name] ?? 0) + 1;
      mine.sides[one.side] += 1;
      if (one.second) mine.second += 1;
    }
    if (turn.cardsBeforeRest) cardsBeforeRest[turn.seat].push(turn.cardsBeforeRest);
  }
  return { routes, cards, cardsBeforeRest };
}
