import fs from 'fs'; import JSZip from 'jszip';
const [,, kind, rowsS, out] = process.argv; const N = +rowsS;
const parties = Array.from({length:800},(_,i)=>`Customer Traders ${i} Pvt Ltd`);
const rnd = (i)=> (i*2654435761>>>0);
if (kind==='csv'){
  const ws = fs.createWriteStream(out); ws.write('Date,Voucher No,Particulars,Voucher Type,Narration,Debit,Credit,GSTIN\n');
  for(let i=0;i<N;i++){const r=rnd(i); ws.write(`${1+i%28}-${1+i%12}-2025,V/${i},${parties[r%800]},Sales,"Being sale of goods inv ${i} to party, ref ${r%99999}",${(r%900000)/100},0,32AAACJ${r%9000+1000}K1Z5\n`);}
  ws.end(); await new Promise(r=>ws.on("finish",r));
} else if (kind==='xlsx'){
  const ss=[], idx=new Map(); const S=(s)=>{let k=idx.get(s); if(k===undefined){k=ss.length; ss.push(s); idx.set(s,k);} return k;};
  const rowsXml=[]; const hdr=['Date','Voucher No','Particulars','Voucher Type','Narration','Debit','Credit','GSTIN'];
  rowsXml.push(`<row r="1">${hdr.map((h,j)=>`<c r="${'ABCDEFGH'[j]}1" t="s"><v>${S(h)}</v></c>`).join('')}</row>`);
  for(let i=0;i<N;i++){const r=rnd(i),n=i+2;
    rowsXml.push(`<row r="${n}"><c r="A${n}"><v>${45700+i%300}</v></c><c r="B${n}" t="s"><v>${S('V/'+i)}</v></c><c r="C${n}" t="s"><v>${S(parties[r%800])}</v></c><c r="D${n}" t="s"><v>${S('Sales')}</v></c><c r="E${n}" t="s"><v>${S('Being sale of goods inv '+i+' to party, ref '+(r%99999))}</v></c><c r="F${n}"><v>${(r%900000)/100}</v></c><c r="G${n}"><v>0</v></c><c r="H${n}" t="s"><v>${S('32AAACJ'+(r%9000+1000)+'K1Z5')}</v></c></row>`);}
  const z=new JSZip();
  z.file('[Content_Types].xml','<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
  z.file('_rels/.rels','<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  z.file('xl/workbook.xml','<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="GL" sheetId="1" r:id="rId1"/></sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels','<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>');
  z.file('xl/worksheets/sheet1.xml','<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rowsXml.join('')+'</sheetData></worksheet>');
  z.file('xl/sharedStrings.xml','<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+ss.map(s=>`<si><t>${s.replace(/&/g,'&amp;')}</t></si>`).join('')+'</sst>');
  fs.writeFileSync(out, await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
} else if (kind==='json'){ // GSTR-2B-like: N invoices
  const b2b=[]; for(let s=0;s<Math.ceil(N/40);s++){ b2b.push({ctin:'32AAACJ'+(1000+s%9000)+'K1Z5',trdnm:'Supplier '+s,supfildt:'14-05-2025',inv:Array.from({length:40},(_,k)=>({inum:'INV/'+s+'/'+k,typ:'R',dt:'12-04-2025',val:1000+k,pos:'32',rev:'N',itcavl:'Y',rsn:'',diffprcnt:1,items:[{num:1,rt:18,txval:1000,igst:0,cgst:90,sgst:90,cess:0}]}))}); }
  fs.writeFileSync(out, JSON.stringify({data:{gstin:'32AAACJ1234K1Z5',rtnprd:'042025',docdata:{b2b}}}));
}
console.log(out, (fs.statSync(out).size/1e6).toFixed(1)+' MB');
