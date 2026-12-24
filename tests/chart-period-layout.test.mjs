import test from 'node:test';
import assert from 'node:assert/strict';
import {billingPeriods} from '../docs/chart-periods-v14.js';
import {readFileSync} from 'node:fs';
test('date displays two day numbers above respective months and keeps full dates',()=>{
 const rows=[{periodStart:'2026-02-14',periodEnd:'2026-03-15',date:'2026-03-17',total:90,kwh:200}];
 for(const metric of ['total','kwh'])assert.deepEqual(billingPeriods(rows,'2026-03',metric),[{start:{day:'14',month:'feb'},end:{day:'15',month:'mar'},label:'14/02/2026 – 15/03/2026',unknown:false}]);
});
test('bar widths remain identical and the billing labels cannot expand columns',()=>{
 const css=readFileSync(new URL('../docs/style.css',import.meta.url),'utf8');
 assert.match(css,/\.bar\{width:70%/);assert.match(css,/\.bar-wrap\{flex:1 0 42px;max-width:88px/);assert.match(css,/contain:inline-size/);
});
