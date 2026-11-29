// Small number helpers shared by the filing modules.
export const r2 = (x: number) => Math.round(x * 100) / 100;
export const num = (v: unknown) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, '')) || 0);
/** tax columns of the Sales table other than taxable value */
export const TAX_COLS = ['IGST', 'CGST', 'SGST/UTGST', 'Cess'] as const;
