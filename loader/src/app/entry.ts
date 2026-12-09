// The page's entry: the new case shell when the address has ?ui=case, otherwise the current four-tab page.
if (new URLSearchParams(location.search).get('ui') === 'case') void import('./shell/shell').then(m => m.mountShell());
else void import('./main');
