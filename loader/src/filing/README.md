# filing/ — GSTR-1 / GSTR-3B preparation modules

Status: phase 0 (contract, storage interface, boundary check). Plan: `docs/filing-tool/01-filing-tool-prompt-and-handover.md`
(section 10.2 is the module layout; section 11 is storage). Branch: `feature/filing` (module PRs go there, not to main).

| Module        | Purpose                                                                             | Status                                          |
| ------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------- |
| `common/`     | contract (sheets and columns), `ClientStore` interface, in-memory store, lock rules | phase 0                                         |
| `sales/`      | sales register mapping, manual entry, section codes                                 | planned (phase 1)                               |
| `gstr1/`      | GSTR-1 JSON, validation, preview comparison                                         | planned (phase 1)                               |
| `purchases/`  | save Input Reco matches into the workbook                                           | planned (phase 2)                               |
| `itc/`        | blocked-credit (Sec 17(5)) suggestions                                              | planned (phase 2)                               |
| `clientpack/` | client confirmation packs: PDF to read, Excel workings, client-confirmed record     | GSTR-1 pack built; credits and 3B parts planned |
| `gstr3b/`     | GSTR-3B working and filed values                                                    | planned (phase 3)                               |
| `config/`     | dated GSTN config (thresholds, keyword groups, schema versions)                     | planned                                         |

Rules (checked by `test/filing-boundary.test.ts`):

1. Modules never import each other. They share data only through the contract tables, via `ClientStore`.
2. Every module may import `common`; `itc` and `gstr1` may also import `config`.
3. Nothing outside `filing/` and `filingbridge/` imports from `filing/`, except `wizard.ts` and `main.ts`.
4. No module reads or writes workbook sheets directly: use `ClientStore`.
5. One module per pull request, with its tests, Help section and a README in its folder.
