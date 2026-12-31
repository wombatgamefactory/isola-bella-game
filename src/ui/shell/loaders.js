// The other parts of the game, each loaded when first needed. One that is missing
// or fails to load gives its stand-in, so that the screens here always work.

const attempt = async (load, fallback) => {
  try {
    return await load();
  } catch (error) {
    console.warn('A part of the game could not be loaded:', error);
    return fallback ? fallback() : null;
  }
};

export const loadTable = () => attempt(() => import('../table/index.js'), () => import('./stand-in-table.js'));

export const loadInsight = () => attempt(() => import('../insight/index.js'), () => import('./stand-in-insight.js'));

/** Null if there is no garden. */
export const loadGarden = () => attempt(() => import('../garden/index.js'));

/** { BOT_LEVELS, chooseAction }. Without the computer players the seats move at random. */
export const loadBots = () => attempt(() => import('../../bots/index.js'), () => ({
  BOT_LEVELS: [
    { id: 'easy', name: 'Easy', description: '' },
    { id: 'medium', name: 'Medium', description: '' },
    { id: 'hard', name: 'Hard', description: '' },
  ],
  chooseAction: undefined,
}));
