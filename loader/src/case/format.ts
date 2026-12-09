// The case file's JSON: write, read, and bring an older format up to date (same pattern as the workpaper state in state.ts).
import type { Case } from './types';

/** raise it when the Case layout changes, and add the step to CASE_MIGRATIONS */
export const CASE_FORMAT = 1;
/** CASE_MIGRATIONS[n] turns a case of format n into format n + 1 (none yet) */
export const CASE_MIGRATIONS: Record<number, (c: Record<string, unknown>) => Record<string, unknown>> = {};

export class NewerCaseError extends Error {
  constructor(public app?: string) {
    super(
      `This case was saved by a newer version of the tool${app ? ` (v${app})` : ''}. Open the latest version of the tool to use it.`,
    );
  }
}
export const caseToJson = (c: Case): string => JSON.stringify(c);
export function caseFromJson(text: string, migrations = CASE_MIGRATIONS, current = CASE_FORMAT): Case {
  let c = JSON.parse(text) as Record<string, unknown>;
  let v = Number(c.format) || 1;
  if (v > current) throw new NewerCaseError(c.app as string | undefined);
  while (v < current) {
    const m = migrations[v];
    if (!m) throw new Error(`No migration from case format ${v} to ${v + 1}`);
    c = { ...m(c), format: v + 1 };
    v++;
  }
  return c as unknown as Case;
}
