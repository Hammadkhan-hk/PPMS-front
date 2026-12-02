import assert from 'node:assert/strict';
import {build} from 'esbuild';
await build({entryPoints:['src/demoWeek.ts','src/dashboardReport.ts'],outdir:'/tmp/ppms-week-tests',bundle:true,platform:'node',format:'esm',outExtension:{'.js':'.mjs'}});
const {addDemoWeek}=await import('/tmp/ppms-week-tests/demoWeek.mjs');
const {reportData}=await import('/tmp/ppms-week-tests/dashboardReport.mjs');
const db={settings:[{site:'hascol10'}],shifts:[],products:[],meters:[],nozzles:[],tanks:[],accounts:[],transactions:[],audit:[]};
addDemoWeek(db,'2026-12-03');assert.equal(db.meters.length,16);assert.equal(db.shifts.length,8);
const snapshot=JSON.stringify(db);addDemoWeek(db,'2026-12-04');assert.equal(JSON.stringify(db),snapshot);
const totals=(from,to)=>{const r=reportData(db,'hascol10',from,to);return {net:r.rows.reduce((n,r)=>n+r.net,0),opening:r.rows[0].opening,closing:r.rows[0].closing,expenses:r.expenses.length}};
const week=totals('2026-11-27','2026-12-03'),month=totals('2026-12-01','2026-12-03'),day=totals('2026-12-03','2026-12-03');
assert.ok(week.net>month.net&&month.net>day.net);assert.ok(week.opening<month.opening&&month.opening<day.opening);assert.equal(week.closing,day.closing);assert.equal(week.expenses,7);assert.equal(month.expenses,3);assert.equal(day.expenses,1);
for(const nozzle of db.nozzles){const rows=db.meters.filter(r=>r.nozzle===nozzle.id);for(let i=1;i<rows.length;i++)assert.equal(rows[i].opening,rows[i-1].closing)}
assert.equal(reportData(db,'Other site','2026-11-26','2026-12-03').rows.length,0);
console.log({week,month,day});
console.log('Passed demo date coverage, varying filter totals, continuous counters, site isolation and idempotent reload.');
