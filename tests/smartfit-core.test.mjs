import test from 'node:test';
import assert from 'node:assert/strict';
import {assess,moved} from '../storefront/smartfit-core.mjs';
const point=(x,y,visibility=1)=>({x,y,visibility});
function front(){
  const p=Array.from({length:33},()=>point(.5,.45,0));
  Object.assign(p,{0:point(.5,.15),11:point(.35,.28),12:point(.65,.28),15:point(.26,.58),16:point(.74,.58),23:point(.43,.58),24:point(.57,.58),27:point(.44,.89),28:point(.56,.89),31:point(.43,.91),32:point(.57,.91)});
  return p;
}
function side(dir){
  const p=front(); p[0]=point(.5+dir*.045,.15);p[11]=point(.48,.28);p[12]=point(.52,.28);p[23]=point(.48,.58);p[24]=point(.52,.58);p[15]=point(.48,.62,0);p[16]=point(.52,.62);return p;
}
test('valid front and two distinct side views',()=>{
  const f=assess([front()],'front',null,.75);assert.equal(f.ok,true);
  assert.equal(assess([side(-1)],'right',f.metrics,.75).ok,true);
  assert.equal(assess([side(1)],'left',f.metrics,.75).ok,true);
  assert.equal(assess([side(1)],'right',f.metrics,.75).ok,false);
  assert.equal(assess([front()],'right',f.metrics,.75).ok,false);
});
test('reject absent, multiple, clipped, too small, low-confidence poses',()=>{
  assert.equal(assess([],'front').ok,false);
  assert.equal(assess([front(),front()],'front').ok,false);
  const clipped=front();clipped[0].y=.01;assert.match(assess([clipped],'front').message,/backwards/);
  const small=front().map(p=>({...p,y:.3+p.y*.4}));assert.match(assess([small],'front').message,/closer/);
  const hidden=front();hidden[15].visibility=0;assert.equal(assess([hidden],'front').ok,false);
});
test('motion check rejects significant difference',()=>{
  const f=assess([front()],'front').metrics;
  assert.equal(moved(f,{...f}),false);assert.equal(moved(f,{...f,center:f.center+.03}),true);assert.equal(moved(null,f),true);
});
