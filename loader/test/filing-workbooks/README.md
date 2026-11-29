# Saved filing workbooks, one folder per schema version

`vX.Y/` holds a filing workbook written under contract schema X.Y. `test/filing-compat.test.ts` opens all of them with the
current build, so a schema change can never leave an old client workbook unreadable (standing rule: old workbooks keep working).

**When the schema changes** (`SCHEMA_VERSION` in `src/filing/common/contract.ts`): keep the old folder, add the migration step to
`SCHEMA_MIGRATIONS` in `src/filing/common/excelstore.ts`, run `npx tsx scripts/filing-fixture.ts` for the new folder and
`npx tsx test/filing-compat.test.ts --update`. The test fails if there is no folder for the current schema. Never edit an old
fixture to make the test pass.
