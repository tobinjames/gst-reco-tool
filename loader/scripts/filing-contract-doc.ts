// Writes docs/filing-tool/workbook-contract.md from the contract. Usage (from loader/): npx tsx scripts/filing-contract-doc.ts
import { writeFileSync } from 'fs';
import { contractMarkdown } from '../src/filing/common/contractdoc';

writeFileSync(new URL('../../docs/filing-tool/workbook-contract.md', import.meta.url), contractMarkdown());
console.log('written docs/filing-tool/workbook-contract.md');
