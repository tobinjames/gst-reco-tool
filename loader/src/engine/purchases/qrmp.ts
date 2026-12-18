// QRMP (quarterly) filers: GSTR-2B comes for the quarter-end months only (Jun, Sep, Dec, Mar).
/** a return period ("062025") is a quarter end */
export const isQuarterEnd = (p: string) => ['03', '06', '09', '12'].includes(p.slice(0, 2));
/** quarterly: the user ticked it, or every 2B month loaded is a quarter end */
export function isQrmp(loaded: Set<string>, periods: string[], manual: boolean): boolean {
  const have = periods.filter(p => loaded.has(p));
  return manual || (have.length > 0 && have.every(isQuarterEnd));
}
