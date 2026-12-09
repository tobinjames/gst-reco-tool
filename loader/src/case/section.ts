// The section contract (docs/architecture/target-structure.md, section 6): every section is one of these, so the shell draws
// status, summary, exceptions and items the same way for all of them, and a new section is a new folder, not a new pattern.
import type { Exception, Figure, Need, Status, Table } from '../types/section';
import type { Case, SectionId } from './types';

export interface ReportDef {
  id: string;
  label: string;
  format: 'xlsx' | 'json';
}
export interface Section<Inp, R> {
  id: SectionId;
  title: string;
  /** what files are missing, with where to get them */
  needs(c: Case): Need[];
  /** the inputs of `derive`, gathered from the case and the parsed files */
  inputs(c: Case, parsed: unknown): Inp;
  /** pure: the same inputs give the same results (a section that builds a workbook is asynchronous) */
  derive(inp: Inp): R | Promise<R>;
  status(r: R | null, c: Case, stale: boolean, month?: string): Status;
  summary(r: R, month?: string): Figure[];
  exceptions(r: R, month?: string): Exception[];
  items(r: R, month?: string): Table;
  reports: ReportDef[];
}

/** results kept by a hash of their inputs: a change recomputes only the sections whose inputs changed */
export function createCache<Inp, R>(hash: (i: Inp) => string, derive: (i: Inp) => R) {
  let last: { h: string; r: R } | null = null;
  return {
    get(inp: Inp): { r: R; hit: boolean; hash: string } {
      const h = hash(inp);
      if (last && last.h === h) return { r: last.r, hit: true, hash: h };
      const r = derive(inp);
      last = { h, r };
      return { r, hit: false, hash: h };
    },
    /** whether the stored results are not those of these inputs (the status line's "out of date") */
    stale(inp: Inp): boolean {
      return !!last && last.h !== hash(inp);
    },
  };
}

/** the same for a section whose `derive` is asynchronous: the promise is kept, so two asks for the same inputs run it once */
export function createAsyncCache<Inp, R>(hash: (i: Inp) => string, derive: (i: Inp) => Promise<R>) {
  let last: { h: string; r: Promise<R> } | null = null;
  return {
    get(inp: Inp): { r: Promise<R>; hit: boolean; hash: string } {
      const h = hash(inp);
      if (last && last.h === h) return { r: last.r, hit: true, hash: h };
      const r = derive(inp);
      last = { h, r };
      r.catch(() => {
        if (last && last.r === r) last = null; // a failed run is not kept
      });
      return { r, hit: false, hash: h };
    },
    stale(inp: Inp): boolean {
      return !!last && last.h !== hash(inp);
    },
  };
}
