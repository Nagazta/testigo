// Stable sorting and bounded pagination for records already loaded by the UI.
export const priorityOrder={low:0,medium:1,high:2,critical:3};
const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
export function orderRows(rows,sort,accessors){
  if(!sort||!Object.hasOwn(accessors,sort.key))return rows;
  const get=accessors[sort.key],direction=sort.direction==='desc'?-1:1;
  return rows.map((row,index)=>({row,index,value:get(row)})).sort((a,b)=>{
    if(a.value==null||b.value==null)return a.value==null&&b.value==null?a.index-b.index:a.value==null?1:-1;
    const comparison=typeof a.value==='number'&&typeof b.value==='number'?a.value-b.value:collator.compare(String(a.value),String(b.value));
    return comparison*direction||a.index-b.index;
  }).map(x=>x.row);
}
export function pageRows(rows,page,pageSize){
  const size=[10,20,50].includes(pageSize)?pageSize:20,total=rows.length,pages=Math.max(1,Math.ceil(total/size));
  const current=Math.max(1,Math.min(pages,Number.isInteger(page)?page:1));
  const start=(current-1)*size;
  return {items:rows.slice(start,start+size),page:current,pages,total,pageSize:size,first:total?start+1:0,last:Math.min(total,start+size)};
}
