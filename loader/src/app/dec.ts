// A control that records a decision: the decision made when it changes or is clicked (an empty choice takes the decision back).
// The shell wires every element carrying `data-dec` (see wireDecisions in shell/shell.ts).
import { esc } from '../lib/util';

export const decAttr = (d: { section: string; kind: string; key: string; value?: unknown; wrap?: string }) =>
  `data-dec='${esc(JSON.stringify(d))}'`;
