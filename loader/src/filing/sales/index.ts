// Public interface of the sales module (see README.md). Other code imports only from here.
export { deriveSection, supplyType, splitTax, proposePeriod, isoDate } from './derive';
export { fillRow, fillRows, type FillContext } from './fill';
export { validateSales, blocking, type Issue, type ValidateContext } from './validate';
export { salesFromRegister, type RegisterOptions, type RegisterResult } from './register';
export { manualRows, type ManualInvoice, type ManualLine } from './manual';
export { planSales, applySales, type SalesPlan, type ApplyOptions, type ApplyResult } from './save';
