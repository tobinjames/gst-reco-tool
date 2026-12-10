// Workpaper App design system for the case shell: tokens as CSS variables, the wp-* component classes, and the old cs-* shell classes
// restyled to match. Injected only when the case shell runs (shell.ts), so the classic page keeps its own styles.
// Source of truth: the "Workpaper App" design system (tokens.json, components/bundle.css, README).
export const WP_TOKENS = `
:root{
--brand:#2c388e;--brand-hover:#5661a6;--brand-soft:#e8ebf8;--brand-subtle:#eef0fa;--on-brand:#fff;
--canvas:#f5f6fb;--surface:#fff;--surface-hover:#f7f8fc;--border:#e3e6f2;--border-strong:#c9cde0;
--ink:#1f2340;--text-body:#383d56;--text-muted:#525873;
--success:#1d6b45;--success-bg:#e3f5ec;--warning:#8a5a00;--warning-bg:#fff4e0;--danger:#b3261e;--danger-bg:#fdecea;--neutral-bg:#f1f1f5;
--font-sans:"Inter",system-ui,sans-serif;
--space-4:4px;--space-8:8px;--space-12:12px;--space-16:16px;--space-20:20px;--space-24:24px;--space-28:28px;--space-32:32px;--space-40:40px;--space-48:48px;
--radius-xs:6px;--radius-sm:10px;--radius-md:12px;--radius-lg:16px;--radius-xl:20px;--radius-pill:999px;--radius-full:50%;
--size-target:44px;--size-sidebar:248px;--size-content-max:1160px;
--wp-control-h:44px;--wp-row-py:14px;--wp-cell-fs:15px;--wp-card-pad:24px;--wp-gap:16px}
[data-density="compact"]{--wp-control-h:36px;--wp-row-py:7px;--wp-cell-fs:14px;--wp-card-pad:16px;--wp-gap:10px}
[data-text="large"]{font-size:112%}
`;

export const WP_COMPONENTS = `
.wp-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:var(--wp-control-h);padding:0 20px;border-radius:var(--radius-md);font:500 15px/20px var(--font-sans);text-decoration:none;cursor:pointer;border:1px solid transparent;box-sizing:border-box;transition:background-color .15s,border-color .15s,color .15s}
.wp-btn:focus-visible,button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid var(--brand-hover);outline-offset:2px}
.wp-btn--primary{background:var(--brand);color:var(--on-brand)}.wp-btn--primary:hover{background:var(--brand-hover)}
.wp-btn--secondary{background:var(--brand-subtle);color:var(--brand)}.wp-btn--secondary:hover{background:var(--brand-soft)}
.wp-btn--outline{background:var(--surface);color:var(--brand);border-color:var(--border)}.wp-btn--outline:hover{border-color:var(--brand-hover)}
.wp-btn--ghost{background:transparent;color:var(--brand)}.wp-btn--ghost:hover{background:var(--surface-hover)}
.wp-btn--sm{min-height:40px;padding:0 16px;border-radius:var(--radius-sm);font-size:14px}
.wp-btn[disabled]{opacity:.5;cursor:not-allowed}
.wp-badge{display:inline-flex;align-items:center;border-radius:var(--radius-pill);padding:4px 10px;font:500 13px/18px var(--font-sans);white-space:nowrap}
.wp-badge--brand{background:var(--brand-subtle);color:var(--brand)}.wp-badge--success{background:var(--success-bg);color:var(--success)}
.wp-badge--warning{background:var(--warning-bg);color:var(--warning)}.wp-badge--danger{background:var(--danger-bg);color:var(--danger)}
.wp-badge--neutral{background:var(--neutral-bg);color:var(--text-body)}
.wp-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-xl);padding:var(--wp-card-pad);display:flex;flex-direction:column;gap:var(--wp-gap);font-family:var(--font-sans);color:var(--ink);font-variant-numeric:tabular-nums}
.wp-card__head{display:flex;justify-content:space-between;align-items:center;gap:12px}
.wp-card__title{margin:0;font:500 18px/24px var(--font-sans);color:var(--ink)}
.wp-stat{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);padding:20px 22px;display:flex;flex-direction:column;gap:6px;font-family:var(--font-sans);font-variant-numeric:tabular-nums}
.wp-stat__label{font-size:14px;color:var(--text-muted)}.wp-stat__value{font-size:32px;line-height:38px;font-weight:600;color:var(--ink)}
.wp-stat__value.is-warning{color:var(--warning)}.wp-stat__value.is-danger{color:var(--danger)}.wp-stat__value.is-success{color:var(--success)}.wp-stat__value.is-brand{color:var(--brand)}
.wp-stat__note{font-size:14px;color:var(--text-body)}
.wp-field{display:flex;flex-direction:column;gap:6px;font-family:var(--font-sans)}
.wp-field__label{font-size:14px;font-weight:500;color:var(--ink)}.wp-field__hint{font-size:14px;color:var(--text-muted)}
.wp-input,.wp-select{min-height:var(--wp-control-h);padding:0 14px;box-sizing:border-box;background:var(--surface);border:1px solid var(--border-strong);border-radius:var(--radius-md);font:400 var(--wp-cell-fs)/20px var(--font-sans);color:var(--ink)}
.wp-input:focus,.wp-select:focus{border-color:var(--brand);box-shadow:0 0 0 3px var(--brand-soft);outline:0}
.wp-seg{display:inline-flex;background:var(--brand-subtle);border-radius:var(--radius-md);padding:4px;gap:2px}
.wp-seg button{border:0;border-radius:var(--radius-sm);min-height:calc(var(--wp-control-h) - 8px);padding:0 18px;background:transparent;color:var(--text-muted);font:500 15px var(--font-sans);cursor:pointer}
.wp-seg button.is-on{background:var(--surface);color:var(--brand)}
.wp-table-wrap{overflow:auto;border:1px solid var(--border);border-radius:var(--radius-lg);background:var(--surface)}
.wp-table{width:100%;border-collapse:separate;border-spacing:0;font-family:var(--font-sans);font-size:var(--wp-cell-fs);color:var(--ink);font-variant-numeric:tabular-nums}
.wp-table th{position:sticky;top:0;z-index:1;background:var(--surface);text-align:left;font-size:14px;font-weight:500;color:var(--text-muted);padding:12px 16px;border-bottom:1px solid var(--border);white-space:nowrap}
.wp-table td{padding:var(--wp-row-py) 16px;border-bottom:1px solid var(--border);vertical-align:middle}
.wp-table .is-num{text-align:right}.wp-table tbody tr:hover td{background:var(--surface-hover)}
.wp-table tfoot td{font-weight:600;border-top:2px solid var(--ink);border-bottom:0;background:var(--surface)}
.wp-table tbody tr:last-child td{border-bottom:0}
.wp-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:48px 24px;font-family:var(--font-sans);max-width:440px;margin:0 auto}
.wp-empty__title{margin:4px 0 0;font-size:20px;line-height:26px;font-weight:500;color:var(--ink)}.wp-empty__text{margin:0 0 8px;font-size:15px;line-height:22px;color:var(--text-body)}
.wp-alert{display:flex;gap:12px;padding:14px 16px;border-radius:var(--radius-md);font-family:var(--font-sans);font-size:15px;line-height:22px}
.wp-alert--info{background:var(--brand-subtle);color:var(--brand)}.wp-alert--success{background:var(--success-bg);color:var(--success)}
.wp-alert--warning{background:var(--warning-bg);color:var(--warning)}.wp-alert--error{background:var(--danger-bg);color:var(--danger)}
.wp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
`;

/** the existing cs-* shell classes in the design system's look (markup and ids stay as they are) */
export const SHELL_STYLE = `
body.case-ui{margin:0;font:400 15px/22px var(--font-sans);color:var(--text-body);background:var(--canvas);font-variant-numeric:tabular-nums}
.cs-app{display:grid;grid-template-columns:var(--size-sidebar) 1fr;grid-template-rows:auto 1fr;min-height:100vh}
.cs-top{grid-column:1/3;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 32px;background:var(--surface);border-bottom:1px solid var(--border);color:var(--ink)}
.cs-top .muted{color:var(--text-muted)}.cs-save{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cs-save.unsaved #csSaveState{color:var(--warning);font-weight:500}
.cs-menu{background:var(--brand);padding:24px 16px;display:flex;flex-direction:column;gap:6px}
.cs-menu button{text-align:left;border:0;background:none;color:var(--on-brand);min-height:var(--size-target);padding:0 14px;border-radius:var(--radius-md);cursor:pointer;font:400 15px var(--font-sans)}
.cs-menu button:hover{background:rgba(255,255,255,.1)}.cs-menu button.on{background:rgba(255,255,255,.16);font-weight:500}.cs-menu small{opacity:.8}
.cs-menu button:focus-visible{outline:3px solid var(--surface);outline-offset:-3px}
.cs-main{padding:var(--space-32) var(--space-40);max-width:var(--size-content-max);display:flex;flex-direction:column;gap:var(--space-16)}
.cs-main h1{font:500 34px/40px var(--font-sans);color:var(--ink);margin:0}.cs-main h2{font:500 22px/28px var(--font-sans);color:var(--ink);margin:var(--space-12) 0 0}
.cs-main h3{font:500 18px/24px var(--font-sans);color:var(--ink);margin:0}.cs-main p{margin:0}
button{font:500 15px/20px var(--font-sans);min-height:var(--wp-control-h);padding:0 20px;border-radius:var(--radius-md);border:1px solid transparent;background:var(--brand);color:var(--on-brand);cursor:pointer}
button:hover{background:var(--brand-hover)}
button.ghost{background:var(--surface);color:var(--brand);border-color:var(--border)}button.ghost:hover{border-color:var(--brand-hover);background:var(--surface)}
button.link{background:none;border:0;color:var(--brand);padding:0;min-height:0;text-decoration:underline}
button:disabled{opacity:.5;cursor:not-allowed}
.cs-grid{border-collapse:collapse}.cs-grid th,.cs-grid td{border:1px solid var(--border);padding:6px 10px;text-align:center;font-size:14px}
.cs-grid td.ok{background:var(--success-bg);color:var(--success)}.cs-grid td.miss{color:var(--text-muted)}
.cs-list{border-collapse:separate;border-spacing:0;width:100%;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);font-size:var(--wp-cell-fs)}
.cs-list th{text-align:left;font-size:14px;font-weight:500;color:var(--text-muted);padding:12px 16px;border-bottom:1px solid var(--border);background:var(--surface);position:sticky;top:0}
.cs-list td{padding:var(--wp-row-py) 16px;border-bottom:1px solid var(--border);vertical-align:middle;text-align:left}
.cs-list tbody tr:hover td{background:var(--surface-hover)}.cs-list tr.excluded td{color:var(--text-muted);text-decoration:line-through}
.cs-drop,.cs-card{background:var(--surface);border:1px dashed var(--border-strong);border-radius:var(--radius-xl);padding:var(--wp-card-pad);margin:var(--space-8) 0}
.cs-card{border-style:solid;border-color:var(--border);flex:1}
.cs-cards{display:flex;gap:var(--space-20);margin:var(--space-20) 0;flex-wrap:wrap}.cs-start{max-width:900px;margin:var(--space-48) auto;padding:0 var(--space-20)}
.cs-start h1{font:500 34px/40px var(--font-sans);color:var(--ink)}
.cs-msg{background:var(--warning-bg);color:var(--warning);padding:14px 16px;border-radius:var(--radius-md);margin:var(--space-8) 0}
label{display:block;margin:var(--space-12) 0;font-size:14px;font-weight:500;color:var(--ink)}
label input,label select,input,select{font:400 var(--wp-cell-fs)/20px var(--font-sans);color:var(--ink);min-height:var(--wp-control-h);box-sizing:border-box;padding:0 14px;background:var(--surface);border:1px solid var(--border-strong);border-radius:var(--radius-md)}
label input,label select{display:block;margin-top:6px;min-width:260px}
input:focus,select:focus{border-color:var(--brand);box-shadow:0 0 0 3px var(--brand-soft);outline:0}
input[type=checkbox],input[type=radio]{min-height:0;width:18px;height:18px;padding:0;accent-color:var(--brand)}
.muted{color:var(--text-muted)}
.cs-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:var(--space-16);margin:var(--space-8) 0}
.cs-tile{display:flex;flex-direction:column;align-items:flex-start;gap:6px;background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:var(--radius-lg);padding:20px 22px;text-align:left;min-height:0}
.cs-tile:hover{border-color:var(--brand-hover);background:var(--surface)}
.cs-tile span{font-size:14px;color:var(--text-muted)}.cs-tile b{font-size:28px;line-height:34px;font-weight:600}.cs-tile:disabled{opacity:1;cursor:default}
.cs-status{display:flex;gap:12px;align-items:center;padding:14px 16px;border-radius:var(--radius-md);background:var(--brand-subtle);color:var(--brand);margin:var(--space-8) 0}
.cs-status.has-exceptions{background:var(--warning-bg);color:var(--warning)}.cs-status.reviewed{background:var(--success-bg);color:var(--success)}.cs-status.missing-files{background:var(--danger-bg);color:var(--danger)}
.tag{display:inline-flex;align-items:center;background:var(--brand-subtle);color:var(--brand);border-radius:var(--radius-pill);padding:2px 10px;font:500 13px/18px var(--font-sans)}
tr.orphan td{color:var(--warning)}.ok-text{color:var(--success)}td.num{text-align:right;font-variant-numeric:tabular-nums}
#pcSearch{min-width:300px;margin:var(--space-8) 0}
.cs-density{display:flex;gap:var(--space-12);align-items:center;flex-wrap:wrap}
`;
export const WP_HIDDEN = '[hidden]{display:none!important}';
export const WP_CSS = WP_HIDDEN + WP_TOKENS + WP_COMPONENTS + SHELL_STYLE;
