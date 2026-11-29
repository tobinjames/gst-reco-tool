// The tabs of the loader in one place: id, name, home-screen text, manual section, demo folder.
// A new tab starts here (then its STEPS / NEEDS in wizard.ts, its settings in settings.ts, its cards in index.html).
export const TABS = {
  itc: {
    name: 'Input Reco',
    home: ['Check purchase ITC', 'Compare GSTR-2B with your purchase register, month by month.'],
    help: 'h-itc',
    demo: 'itc',
  },
  flow: {
    name: 'GST ledger flow',
    home: ['Check the GST ledgers', 'Compare the portal ledgers with the GST accounts in your books.'],
    help: 'h-flow',
    demo: 'flow',
  },
  revenue: {
    name: 'Revenue reco',
    home: ['Check sales and revenue', 'Compare books, GSTR-1 and GSTR-3B for the year.'],
    help: 'h-rev',
    demo: 'revenue',
  },
  filing: {
    name: 'Filing',
    home: ['Prepare GSTR-1', 'Keep one workbook per client, load sales, check them and make the GSTR-1 JSON.'],
    help: 'h-filing',
    demo: 'itc',
  },
  annual: {
    name: 'Annual return',
    home: ['Prepare GSTR-9', 'Build the annual return workbook and the upload file.'],
    help: 'h-annual',
    demo: 'itc',
  },
} as const satisfies Record<string, { name: string; home: readonly [string, string]; help: string; demo: string }>;

export type TabId = keyof typeof TABS;
