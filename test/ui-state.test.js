import test from 'node:test';
import assert from 'node:assert/strict';
import {orderRows,pageRows,priorityOrder} from '../src/table-state.js';

test('table ordering is stable, natural, immutable and places missing values last',()=>{
  const rows=[{title:'Case 10'},{title:'case 2'},{title:'Case 2'},{title:null},{title:'Case 1'}];
  const accessors={title:r=>r.title};
  assert.deepEqual(orderRows(rows,{key:'title',direction:'asc'},accessors),[rows[4],rows[1],rows[2],rows[0],rows[3]]);
  assert.deepEqual(orderRows(rows,{key:'title',direction:'desc'},accessors),[rows[0],rows[1],rows[2],rows[4],rows[3]]);
  assert.equal(rows[0].title,'Case 10');
  assert.equal(orderRows(rows,null,accessors),rows);
  assert.equal(orderRows(rows,{key:'missing'},accessors),rows);
});

test('priority sorting uses severity order rather than alphabetic order',()=>{
  const rows=['critical','low','high','medium'].map(priority=>({priority}));
  assert.deepEqual(orderRows(rows,{key:'priority',direction:'asc'},{priority:r=>priorityOrder[r.priority]}).map(r=>r.priority),['low','medium','high','critical']);
});

test('pagination handles empty, partial, invalid and out-of-range pages',()=>{
  const rows=Array.from({length:25},(_,i)=>i+1);
  assert.deepEqual(pageRows(rows,2,10),{items:rows.slice(10,20),page:2,pages:3,total:25,pageSize:10,first:11,last:20});
  assert.deepEqual(pageRows(rows,90,10).items,[21,22,23,24,25]);
  assert.equal(pageRows(rows,-1,10).page,1);
  assert.equal(pageRows(rows,2,9).pageSize,20);
  assert.deepEqual(pageRows([],3,10),{items:[],page:1,pages:1,total:0,pageSize:10,first:0,last:0});
});
