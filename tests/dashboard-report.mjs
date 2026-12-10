import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const outputDir=await mkdtemp(join(tmpdir(),'ppms-dashboard-report-'));
const outputFile=join(outputDir,'dashboard-report.mjs');
await build({entryPoints:['src/lib/api/dashboardReport.ts'],bundle:true,platform:'node',format:'esm',outfile:outputFile});
const {reportData}=await import(pathToFileURL(outputFile));
const db={shifts:[{id:'s1',site:'A',date:'2026-11-30',start:'2026-11-30T07:00'},{id:'s2',site:'A',date:'2026-12-01',start:'2026-12-01T07:00'}],products:[{id:'p',name:'Petrol'}],nozzles:[{id:'n',name:'N1',site:'A',product:'p',status:'Inactive'},{id:'empty',name:'N2',site:'A',product:'p',status:'Active'}],accounts:[{id:'cash',name:'Cash'}],transactions:[{id:'e1',site:'A',shift:'s1',date:'2026-12-01',type:'Expense',amount:100,account:'cash'},{id:'e2',site:'B',shift:'s1',type:'Expense',amount:500},{id:'e3',site:'A',shift:'s1',type:'Expense',amount:200,status:'Void'}],meters:[{site:'A',shift:'s2',date:'2026-12-02',nozzle:'n',product:'p',opening:200,closing:250,testing:2,rate:20},{site:'A',shift:'s1',date:'2026-12-01',nozzle:'n',product:'p',opening:100,closing:200,testing:5,rate:10},{site:'B',shift:'s1',nozzle:'foreign',product:'p',opening:0,closing:999,testing:0,rate:10},{site:'A',shift:'s1',nozzle:'n',product:'p',opening:0,closing:999,testing:0,rate:10,status:'Void'}]};
const all=reportData(db,'A','2026-11-30','2026-12-01');const row=all.rows.find(r=>r.nozzle==='n');
assert.equal(row.opening,100);assert.equal(row.closing,250);assert.equal(row.testing,7);assert.equal(row.net,143);assert.equal(row.revenue,1910);assert.equal(all.expenses.length,1);assert.equal(all.expenses[0].businessDate,'2026-11-30');assert.equal(all.expenses[0].accountName,'Cash');assert.equal(all.rows.find(r=>r.nozzle==='empty').opening,undefined);assert.ok(!all.rows.some(r=>r.nozzle==='foreign'));
const single=reportData(db,'A','2026-11-30','2026-11-30');assert.equal(single.rows.find(r=>r.nozzle==='n').closing,200);
assert.equal(reportData(db,'A','2026-12-02','2026-11-30').expenses.length,0);assert.ok(reportData(db,'A','','').rows.every(r=>r.records.length===0));
console.log('Passed: business dates, inclusive boundaries, historic rates, site scope, void exclusion, inactive history, empty nozzles and invalid ranges.');

const closedOnly=reportData(db,'A','2026-11-30','2026-12-01',new Set(['s1']));assert.equal(closedOnly.rows.find(r=>r.nozzle==='n').closing,200);assert.equal(closedOnly.rows.find(r=>r.nozzle==='n').revenue,950);
