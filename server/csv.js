import {requireValue} from './validation.js';
const importColumns=['title','suite','priority','steps','expected'];
/** Strict CSV: quoted fields (including line breaks), doubled quotes and CRLF. */
export function parseManualCases(text){
  requireValue(typeof text==='string'&&text.length<=60000,'CSV must be text under 60,000 characters.');
  text=text.replace(/^\uFEFF/,'');
  const rows=[];let row=[],field='',state='start';
  const pushField=()=>{row.push(field);field='';state='start';};
  const pushRow=()=>{pushField();if(row.some(c=>c.trim()!==''))rows.push(row);row=[];requireValue(rows.length<=101,'Import up to 100 test cases at a time.');};
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(state==='quoted'){
      if(char==='"'){
        if(text[i+1]==='"'){field+='"';i++;}else state='closed';
      }else field+=char;
      continue;
    }
    if(char===','){pushField();continue;}
    if(char==='\n'||char==='\r'){if(char==='\r'&&text[i+1]==='\n')i++;pushRow();continue;}
    requireValue(state!=='closed','Unexpected character after closing CSV quote.');
    if(char==='"'){requireValue(state==='start','Unexpected quote in unquoted CSV field.');state='quoted';}
    else{field+=char;state='plain';}
  }
  requireValue(state!=='quoted','Unclosed quoted CSV field.');
  if(row.length||field||state==='closed')pushRow();
  requireValue(rows.length>=2,'Provide a header and at least one case.');
  const header=rows.shift().map(c=>c.trim().toLowerCase());
  requireValue(header.length===importColumns.length&&new Set(header).size===header.length&&importColumns.every(c=>header.includes(c)),'Required CSV headers: title,suite,priority,steps,expected.');
  return rows.map((cells,i)=>{
    requireValue(cells.length===header.length,`CSV row ${i+2} has the wrong number of fields.`);
    return {...Object.fromEntries(header.map((h,n)=>[h,cells[n]])),kind:'manual',automation:null};
  });
}
function escapeCell(value){
  let valueText=String(value??'');
  // Prevent spreadsheet formula evaluation even after leading whitespace.
  if(/^[\s\uFEFF]*[=+\-@]/.test(valueText)||/^[\t\r\n]/.test(valueText))valueText="'"+valueText;
  return '"'+valueText.replaceAll('"','""')+'"';
}
export function exportCases(cases){
  const columns=['id','root_id','revision','superseded_by','title','suite','priority','kind','steps','expected','automation'];
  return '\uFEFF'+[columns.join(','),...cases.map(c=>columns.map(key=>escapeCell(c[key])).join(','))].join('\r\n')+'\r\n';
}
