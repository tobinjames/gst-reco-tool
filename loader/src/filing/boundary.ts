// Import rules between the filing modules (test/filing-boundary.test.ts runs them on the real source).
import { dirname, join, normalize, sep } from 'path';

/** which other filing folders a module may import (common is the shared contract and store) */
export const ALLOWED: Record<string, string[]> = {
  common: ['config'],
  sales: ['common', 'config'],
  gstr1: ['common', 'config'],
  purchases: ['common'],
  itc: ['common', 'config'],
  clientpack: ['common', 'config'],
  gstr3b: ['common'],
  config: [],
};
/** files outside filing/ that may import it */
export const OUTSIDE_OK = ['wizard.ts', 'main.ts'];

export interface Violation {
  file: string;
  import: string;
  why: string;
}

const importsOf = (src: string): string[] =>
  [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(m => m[1]).filter(s => s.startsWith('.'));

/** files: path relative to src (e.g. 'filing/sales/index.ts') -> source text */
export function checkBoundaries(files: Record<string, string>): Violation[] {
  const out: Violation[] = [];
  for (const [file, text] of Object.entries(files)) {
    const parts = file.split('/');
    const inFiling = parts[0] === 'filing';
    const inBridge = parts[0] === 'filingbridge';
    for (const imp of importsOf(text)) {
      const target = normalize(join(dirname(file), imp))
        .split(sep)
        .join('/');
      const tp = target.split('/');
      const intoFiling = tp[0] === 'filing';
      if (inFiling && parts.length === 2) {
        // the tab shell (filing/tab.ts) puts the modules on screen: it may use every module, never the bridge
        if (tp[0] === 'filingbridge') out.push({ file, import: imp, why: 'filing modules may not import the annual bridge' });
      } else if (inFiling && parts.length >= 3) {
        const mod = parts[1];
        if (intoFiling && tp.length >= 2 && tp[1] !== mod && tp[1] !== 'common' && !(ALLOWED[mod] ?? []).includes(tp[1]))
          out.push({ file, import: imp, why: `module "${mod}" may not import "${tp[1]}"` });
        if (tp[0] === 'filingbridge') out.push({ file, import: imp, why: 'filing modules may not import the annual bridge' });
        if (!(mod in ALLOWED)) out.push({ file, import: imp, why: `unknown filing module "${mod}": add it to ALLOWED` });
      } else if (inBridge) {
        if (intoFiling && !(tp[1] === 'common'))
          out.push({ file, import: imp, why: 'filingbridge may import only filing/common (the contract)' });
      } else if (intoFiling && !OUTSIDE_OK.includes(file)) {
        out.push({ file, import: imp, why: 'only wizard.ts and main.ts may import filing/' });
      }
    }
  }
  return out;
}
