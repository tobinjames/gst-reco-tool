# Lint tooling

ESLint lives here, apart from the Loader, because typescript-eslint needs the TypeScript 6 compiler API and the Loader
builds with TypeScript 7 (which has no such API). Nothing in this folder goes into the built page.

- Install once: `npm run lint:setup` (from `loader/`).
- Run: `npm run lint`. It is part of `npm run check` and CI.
- Rules and settings: `lint/eslint.config.mjs`. Every rule is a warning; `eslint-disable` comments are switched off.
- The ratchet (`scripts/lint-ratchet.ts`) compares warning counts per rule and per file with `lint-baseline.json`
  and fails if any count goes up. When you remove warnings, lock the gain in with `npm run lint -- --update`.
- See a file's warnings: `lint/node_modules/.bin/eslint -c lint/eslint.config.mjs src/recon.ts`
