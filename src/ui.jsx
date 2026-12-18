import React,{useEffect,useLayoutEffect,useState} from 'react';
import {orderRows,pageRows} from './table-state.js';

export function Brand({full=false}){
  return full?<div className="auth-brand"><img src="/brand/testigo-lockup.webp" width="900" height="300" alt="Testigo — Quality Engineering"/></div>:<div className="brand"><img className="brand-mark" src="/brand/testigo-mark.png" width="44" height="44" alt=""/><div className="brand-wordmark"><strong>Testigo</strong><small>Quality engineering</small></div></div>;
}
const THEMES=['system','light','dark'];
function preference(){try{const saved=localStorage.getItem('testigo-theme');return THEMES.includes(saved)?saved:'system';}catch{return 'system';}}
export function useThemePreference(){
  const [theme,setTheme]=useState(preference);
  useLayoutEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const apply=()=>{
      const actual=theme==='system'?(media.matches?'dark':'light'):theme;
      document.documentElement.dataset.theme=actual;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content',actual==='dark'?'#101816':'#f4f6f5');
    };
    apply();media.addEventListener('change',apply);
    try{localStorage.setItem('testigo-theme',theme);}catch{}
    return ()=>media.removeEventListener('change',apply);
  },[theme]);
  return [theme,setTheme];
}
export function ThemeControl({theme,onChange}){
  return <label className="theme-control"><span>Theme</span><select aria-label="Theme" value={theme} onChange={e=>onChange(e.target.value)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>;
}
export function useTableWindow(rows,accessors,scope){
  const [sort,setSort]=useState(null),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(20);
  useEffect(()=>setPage(1),[scope]);
  const sorted=orderRows(rows,sort,accessors);
  const window=pageRows(sorted,page,pageSize);
  function toggle(key){setPage(1);setSort(s=>s?.key===key?{key,direction:s.direction==='asc'?'desc':'asc'}:{key,direction:'asc'});}
  function changeSize(size){setPageSize(size);setPage(1);}
  return {...window,sort,toggle,setPage,changeSize};
}
export function SortHeader({table,column,children}){
  const active=table.sort?.key===column,ascending=table.sort?.direction==='asc';
  return <th scope="col" aria-sort={active?(ascending?'ascending':'descending'):undefined}><button className="sort-header" type="button" onClick={()=>table.toggle(column)} aria-label={'Sort by '+children}>{children}<span aria-hidden="true">{active?(ascending?'↑':'↓'):'↕'}</span></button></th>;
}
export function TablePager({table,label}){
  return <div className="table-pager"><span role="status" aria-label={label+' result count'}>{table.total?('Showing '+table.first+'–'+table.last+' of '+table.total):'0 results'}</span><div className="pager-actions"><label>Rows <select aria-label={label+' rows per page'} value={table.pageSize} onChange={e=>table.changeSize(Number(e.target.value))}>{[10,20,50].map(n=><option key={n} value={n}>{n}</option>)}</select></label><button className="secondary compact" type="button" disabled={table.page<=1} onClick={()=>table.setPage(table.page-1)} aria-label={label+' previous page'}>←</button><span aria-label={'Page '+table.page+' of '+table.pages}>{table.page} / {table.pages}</span><button className="secondary compact" type="button" disabled={table.page>=table.pages} onClick={()=>table.setPage(table.page+1)} aria-label={label+' next page'}>→</button></div></div>;
}
