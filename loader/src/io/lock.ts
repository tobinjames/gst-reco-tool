// One tab per case: a Web Lock named after the case. A second tab opening the same case is told to open it read-only.
// Where Web Locks are not offered the case opens normally (no lock).
export type Held = { release: () => void } | null;
/** try to take the lock for a case; `null` means another tab has it. Without Web Locks, always granted. */
export function takeCaseLock(id: string): Promise<{ ok: boolean; release: () => void }> {
  const locks = (typeof navigator !== 'undefined' && navigator.locks) || null;
  if (!locks) return Promise.resolve({ ok: true, release: () => undefined });
  return new Promise(res => {
    void locks.request('jjcase:' + id, { ifAvailable: true }, lock => {
      if (!lock) {
        res({ ok: false, release: () => undefined });
        return undefined;
      }
      return new Promise<void>(done => res({ ok: true, release: done }));
    });
  });
}
