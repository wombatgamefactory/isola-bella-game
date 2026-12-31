// Fixed vocabulary, and the numbers that are in the rules but in no spreadsheet.
// Every other number comes from data.js. Rule numbers are those of the rules, v1.

export const GOODS = ['soil', 'marble', 'grain', 'timber'];
export const TERRACES = ['Lower', 'Middle', 'Upper'];

/** Clockwise from the gate (3.1). A side is always written as its number here, 0 to 3. */
export const SIDES = [
  { code: 'ORA', key: 'orangery', name: 'Orangery' },
  { code: 'AVI', key: 'aviary', name: 'Aviary' },
  { code: 'SCU', key: 'yard', name: "Sculptors' Yard" },
  { code: 'HAR', key: 'harbour', name: 'Harbour' },
];

/** The four fêtes in order (1.3). */
export const FETES = [
  { key: 'camellia', name: 'Camellia Fête' },
  { key: 'rhododendron', name: 'Rhododendron Fête' },
  { key: 'rose', name: 'Rose Fête' },
  { key: 'lemon', name: 'Lemon Fête' },
];

export const RULES = {
  maxCards: 4, //            5.3: with 4 cards played you must Rest
  gatherGoods: 3, //         7.2
  homeInfluence: 2, //       6.1 step 2
  audienceInfluence: 3, //   6.9
  giftGoods: 3, //           6.9: goods for a gift ...
  giftFavour: 1, //          ... and the favour it brings
  swapGoods: 3, //           8.3: goods handed over for ...
  swapDucats: 1, //          ... this many ducats
  skipInfluence: 3, //       6.6: Influence for each terrace skipped
  stopFee: 1, //             12.6: Influence for a stop at a feature that is not yours
  gateFavour: 1, //          12.9
  noToolPoints: 5, //        10.3: no garden tool left to take
  freePiecePoints: 5, //     10.11: a free plinth or statue that cannot be used
  maxPlantSet: 8, //         14.5
};

/** Where points come from. The amounts in player.sources add up to player.points. */
export const POINT_SOURCES = {
  plinths: 'Plinths laid',
  stages: 'Landing stages',
  camellia: 'Camellia Fête',
  rhododendron: 'Rhododendron Fête',
  rose: 'Rose Fête',
  lemon: 'Lemon Fête',
  favour: 'Favour scored at fêtes',
  features: 'Garden features',
  admirers: 'Admirers',
  workshop: 'Workshop board',
  pennants: 'Pennant lines',
  tools: 'Garden tools',
  tokens: 'Favour tokens',
  spare: 'Instead of a piece or tool',
  plants: 'Rare plants',
  ambassadors: 'Ambassadors',
};
