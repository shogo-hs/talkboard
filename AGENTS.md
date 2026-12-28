# talkboard

- `src/` is the server and the CLI (plain JS), `board/` runs inside the sandboxed frame, `web/` is the page around it (React + Astryx), `skills/talkboard/SKILL.md` is what agents read through `talkboard guide`.
- After changing `web/`, run `npm run build`; the server serves `dist/`. `board/` and `src/` need no build.
- `npm test` runs everything. Run only the file you touched while working: `node --test test/server.test.js`.
- The theme CSS in `web/src/themes/talkboard/` is generated: edit `talkboardTheme.ts`, then `npx @astryxdesign/cli@0.7.35 theme build web/src/themes/talkboard/talkboardTheme.ts`.
- When a command, a flag or a board class changes, change `skills/talkboard/SKILL.md`, both READMEs and `--help` with it.
- `dist/icons/` is made by `scripts/copy-assets.js`. A new set needs a license that allows handing it out, and its text in `scripts/icons.LICENSE`. Do not add company logos to the package: Slack, for one, forbids handing out its logo.
- `dist/board/fonts.css` and its files are made by `scripts/copy-assets.js` as well, so that every device shows the same typeface. A new face needs a license that allows handing it out; Meiryo does not. After changing it, look at a Japanese and an English board, in regular and bold.
- `board/pics.js` holds the pictures of `pic="…"`, all drawn for this project. After adding one, look at it at 88px, in the light and in the dark, without its name.
- `board/arrows.js` draws what `<tb-link does flow carry>` says, on the points `board/route.js` gives. After changing it, look at straight, bent and short arrows at both widths.
- README screenshots come from `node scripts/screenshots.js`.
- To release: raise `version`, `npm pack`, rename the file to `talkboard.tgz`, attach it to a GitHub release `v<version>`. The install command in the READMEs points at the latest one. It is not on npm.
- Do not add MCP. The CLI and HTTP are the interface.
