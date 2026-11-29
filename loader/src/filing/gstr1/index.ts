// Public interface of the gstr1 module (see README.md).
export { buildGstr1, fileName, FORMAT_VERSION, type BuildOptions, type BuildIssue, type BuildResult } from './build';
export { preCheck, type PreCheck } from './check';
export { documentSeries, docIssueJson, type SeriesLine } from './docseries';
export { summariseJson, type SectionTotal } from './summary';
export { splitJson } from './split';
export { sha256Hex } from './fingerprint';
export { generateGstr1, markPrepared, type GenerateResult } from './generate';
