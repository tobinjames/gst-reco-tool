// Orchestrates: classify input files → parse → write workbook.
// The code lives in src/build/ (classify, readstate, itc, annual, preview) and the types in src/types/; this file only
// re-exports it, so every `import ... from '../../build'` keeps working.
export { LOADER_VERSION } from '../../lib/version';
export type { InFile, Kind } from '../../types/files';
export type { Decisions, ReconExtra } from '../../types/build';
export * from './build/classify';
export * from './build/readstate';
export * from './build/itc';
export * from './build/preview';
export * from './build/annual';
