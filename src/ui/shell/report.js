// Problem reports: a file the player saves and may email to the studio. Nothing
// is sent by the game itself.

import { BUILD, CONTACT_EMAIL, GAME_NAME } from './config.js';
import { download, el, openDialog } from './dom.js';

const errors = [];

export function watchErrors() {
  const note = (text) => {
    errors.push({ at: new Date().toISOString(), text: String(text).slice(0, 500) });
    if (errors.length > 30) errors.shift();
  };
  const onError = (event) => note(`${event.message} (line ${event.lineno})`);
  const onRejection = (event) => note(event.reason?.stack ?? event.reason);
  addEventListener('error', onError);
  addEventListener('unhandledrejection', onRejection);
  return () => {
    removeEventListener('error', onError);
    removeEventListener('unhandledrejection', onRejection);
  };
}

/** A self-contained account of what was on screen. Never throws. */
export function buildReport(controller, words = {}, screen = '', settings = null) {
  let game = null;
  try {
    game = controller ? controller.save() : null;
  } catch (error) {
    game = { error: String(error) };
  }
  return {
    id: `IB-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`,
    build: BUILD,
    screen,
    address: `${globalThis.location?.origin ?? ''}${globalThis.location?.pathname ?? ''}`,
    browser: globalThis.navigator?.userAgent ?? '',
    window: { width: globalThis.innerWidth, height: globalThis.innerHeight },
    settings,
    words,
    errors: errors.slice(),
    game,
  };
}

/** `context()` gives { controller, screen, settings } as things stand now. */
export function openReport(context, dialogOptions) {
  const { controller, screen, settings } = context();
  const frozen = buildReport(controller, {}, screen, settings);
  openDialog('sh-report', 'Report a problem', () => {
    const happened = el('textarea', { rows: 3, maxlength: 2000 });
    const expected = el('textarea', { rows: 2, maxlength: 2000 });
    const done = el('div', { role: 'status' });
    const form = el('form', {
      onsubmit: (event) => {
        event.preventDefault();
        const report = { ...frozen, words: { happened: happened.value.trim(), expected: expected.value.trim() } };
        download(`${report.id}.json`, JSON.stringify(report, null, 2), 'application/json');
        const subject = encodeURIComponent(`${GAME_NAME} problem ${report.id}`);
        const body = encodeURIComponent(`Please attach the saved file ${report.id}.json.`);
        done.replaceChildren(el('p', {}, `Saved as ${report.id}.json. `,
          el('a', { href: `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}` }, `Email it to ${CONTACT_EMAIL}`),
          ' and attach the file.'));
      },
    },
    el('label', {}, 'What happened?', happened),
    el('label', {}, 'What did you expect?', expected),
    el('div', { class: 'sh-buttons' }, el('button', { type: 'submit', class: 'ib-btn ib-main' }, 'Save the report')),
    done);
    return [el('p', {}, 'This saves a file with the game as it is now. Nothing is sent by itself.'), form];
  }, dialogOptions);
}
