// ESLint for the Loader. Every rule below is a WARNING on purpose: the codebase is not cleaned up in one go.
// `npm run lint` (scripts/lint-ratchet.ts) counts warnings per rule and per file, compares them with
// lint-baseline.json and fails if any count goes up. Errors always fail.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import tseslint from 'typescript-eslint';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { createNodeResolver, importX } from 'eslint-plugin-import-x';

const loader = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export default tseslint.config(
  { ignores: ['dist/**', 'lint/**', 'test/private/**', '**/*.mjs'] },
  {
    files: ['src/**/*.ts', 'test/**/*.ts', 'scripts/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { project: path.join(loader, 'tsconfig.node.json'), tsconfigRootDir: loader },
    },
    plugins: { '@typescript-eslint': tseslint.plugin, 'import-x': importX },
    settings: {
      'import-x/extensions': ['.ts', '.js'],
      'import-x/parsers': { '@typescript-eslint/parser': ['.ts'] },
      'import-x/resolver-next': [
        createTypeScriptImportResolver({ project: path.join(loader, 'tsconfig.node.json') }),
        createNodeResolver(),
      ],
    },
    // no `eslint-disable` comments: they would hide a warning from the ratchet
    linterOptions: { noInlineConfig: true },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-unsafe-assignment': 'warn',
      'import-x/no-cycle': 'error',
    },
  },
);
