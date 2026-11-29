// The portal limits one upload file (about 5 MB / 19,000 invoices; see config). A larger return is split by document:
// the invoice sections are chunked, the first file also carries the summary sections (b2cs, nil, at, txpd, hsn, doc_issue).
import { MAX_INVOICES_PER_FILE } from '../config';

const DOC_SECTIONS: [string, string][] = [
  ['b2b', 'inv'],
  ['b2ba', 'inv'],
  ['b2cl', 'inv'],
  ['b2cla', 'inv'],
  ['exp', 'inv'],
  ['expa', 'inv'],
  ['cdnr', 'nt'],
];
/** the JSON as one or more files, none above `max` documents (cdnur counts as documents too) */
export function splitJson(json: Record<string, any>, max = MAX_INVOICES_PER_FILE): Record<string, any>[] {
  const flat: { sec: string; head: any; doc: any; list: string }[] = [];
  for (const [sec, list] of DOC_SECTIONS)
    for (const p of json[sec] ?? []) for (const d of p[list] ?? []) flat.push({ sec, head: p, doc: d, list });
  const ur: any[] = json.cdnur ?? [];
  const total = flat.length + ur.length;
  if (total <= max) return [json];
  const base = { gstin: json.gstin, fp: json.fp, gt: json.gt, cur_gt: json.cur_gt };
  const files: Record<string, any>[] = [];
  const all = [...flat.map(f => ({ ...f })), ...ur.map(doc => ({ sec: 'cdnur', head: null, doc, list: '' }))];
  for (let i = 0; i < all.length; i += max) {
    const f: Record<string, any> = { ...base };
    for (const x of all.slice(i, i + max)) {
      if (x.sec === 'cdnur') (f.cdnur ??= []).push(x.doc);
      else {
        const arr: any[] = (f[x.sec] ??= []);
        const { [x.list]: _l, ...head } = x.head;
        void _l;
        let g = arr.find(a => JSON.stringify({ ...a, [x.list]: undefined }) === JSON.stringify({ ...head, [x.list]: undefined }));
        if (!g) arr.push((g = { ...head, [x.list]: [] }));
        g[x.list].push(x.doc);
      }
    }
    files.push(f);
  }
  for (const k of ['b2cs', 'nil', 'at', 'txpd', 'hsn', 'doc_issue']) if (json[k] !== undefined) files[0][k] = json[k];
  return files;
}
