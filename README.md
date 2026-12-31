# Isola Bella

**A board game in development** for 2 to 4 players, played in the browser.

Turn a bare rock into the grandest garden in Italy. Raise your statues early, before your rivals build across the view.

Rival garden designers build a stepped garden for a Count, on an island in Lake Maggiore. On your turn you play one card to one of the garden's four sides, or you Rest. You lay plinths and raise statues on them. Four times a game there is a fête, and every statue scores for the view it has left.

The game is still being developed, so its rules may change.

## Playing

[Play it online](https://www.wombatgamefactory.com/isola-bella-game/).

- Choose two, three or four seats. Each seat is a person or a computer player (Easy, Medium or Hard). Several people can share one screen, and every seat can be a computer if you want to watch.
- **How to play** is on the first screen and in the game.
- The first press on a choice shows its price and its result. The second press does it.
- **Walk round** turns the garden into a model that you can look at from each side.
- **Insight** shows where each player's points have come from and what the next fête would score.
- **Playtest rules**, on the first screen, holds optional rule changes to try. Leave it alone for the standard rules.
- An unfinished game is kept in your browser and can be carried on later.

Keys during a game: 1 to 6 choose a card, Enter confirms, Escape goes back, R rests, E ends the turn, S swaps goods, U undoes, V walks round, I opens Insight and H opens How to play.

## Running it

There is no build step, and the game has no runtime dependencies. It uses ES modules, so it needs a web server: opening `index.html` as a file will not work.

```
npm run dev      then open http://localhost:8080/
```

`index.html?plain=1` gives a bare screen with no pictures, used to test the rules.

## Tests

The tests need Node 22 or later.

```
npm test            rules, computer players and screen logic
npm run sweep       what would be published: nothing private, oversized or missing
```

The browser checks need [Playwright](https://playwright.dev/), installed once with `npm install` and `npx playwright install chromium`. Each can be run on its own.

```
node tests/qa/play.mjs medium       a whole game through the published layout; see the file for the other parts
node tests/browser/shell.mjs        first screen, How to play, end screen, saving
node tests/browser/table-game.mjs 2 the game table; see the file for the other parts
node tests/browser/garden.mjs       the model of the garden
node tests/browser/insight.mjs      the Insight panel
node tests/browser/plain-game.mjs   whole games on the plain screen
node tests/qa/planted.mjs           shows that the sweep fails when it should
```

## Layout

| Folder | What is in it |
|---|---|
| `src/engine/` | The rules |
| `src/game/` | Turns, one small choice at a time, the captions and the record of play |
| `src/bots/` | The computer players |
| `src/ui/` | The screens |
| `assets/` | Pictures and fonts |
| `tests/` | Tests |
| `tools/` | Rebuilding the card and board data, and pitting computer players against each other |

## Privacy

The published page uses Google Analytics and Metricool to count visits, subject to the consent banner. Google Analytics also receives anonymous notes of games started, finished and left, and of How to play being opened: the number of players, the computer levels, the rules used, how long the game took and how it ended. No names or typed text are sent. Nothing is sent when the game runs on your own computer.

Your set-up, settings, unfinished game and finished results are kept in your own browser. A problem report is a file saved to your computer. It holds the game as it stood, including the names typed in, and your browser's name and window size. It goes nowhere unless you email it.

## Credits

Game design: Dean Morris, Wombat Game Factory. The fonts are Atkinson Hyperlegible and Cinzel, used under the SIL Open Font License 1.1. Their licences are in `assets/fonts/`.

## Copyright

© 2026 Dean Morris. All rights reserved. See [LICENSE](LICENSE.md).

Contact: info@wombatgamefactory.com
