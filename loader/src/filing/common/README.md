# filing/common

The only shared piece of the filing modules.
- `contract.ts`: schema version, table and column names, section codes, statuses. Frozen interface: change only with a schema bump
  (and regenerate `docs/filing-tool/workbook-contract.md` with `npx tsx scripts/filing-contract-doc.ts`).
- `store.ts`: the `ClientStore` interface (async, so a database version can follow) and `MemoryStore`, the reference behaviour:
  stable Row Ids, no deletion (void), period locks (a filed period is locked for good), append-only sign-off log.
- Excel adapter (`ExcelStore`) comes next, in this folder.
Sheets read/written: all tables of the contract (through the store). Config: none. Tests: `test/filing-store.test.ts`, `test/filing-boundary.test.ts`.
