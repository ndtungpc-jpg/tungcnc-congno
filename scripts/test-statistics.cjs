'use strict';
const assert=require('node:assert/strict');
const {model,demo}=require('../statistics.js');
const s={partners:[{id:'c',name:'Khách A',type:'customer'},{id:'n',name:'NCC',type:'supplier'}],orders:[
 {id:'1',partnerId:'c',amount:200,created:'2026-12-01'},
 {id:'2',partnerId:'c',amount:100,created:'',updatedAt:'2026-12-02'},
 {id:'3',partnerId:'c',amount:100,created:'2025-12-05'},
 {id:'4',partnerId:'c',amount:999,created:'2025-12-08'},
 {id:'5',partnerId:'c',amount:500,created:'2026-12-04',cancelled:true},
 {id:'6',partnerId:'n',amount:600,created:'2026-12-05'},
 {id:'7',partnerId:'c',amount:90,created:'2026-12-07',excelImportBatchId:'fallback'},
 {id:'8',partnerId:'c',amount:25,created:'2026-12-07',excelImportBatchId:'monthly'},
 {id:'9',partnerId:'c',amount:25,created:'2026-12-09'}
],payments:[
 {id:'p1',paymentGroupId:'receipt',orderId:'1',date:'2026-12-03',amount:50},
 {id:'p2',paymentGroupId:'receipt',orderId:'2',date:'2026-12-03',amount:40},
 {id:'p3',orderId:'2',date:'',amount:20},
 {id:'p4',orderId:'6',date:'2026-12-05',amount:100},
 {id:'legacy-ledger',orderId:'3',date:'2026-12-04',amount:10},
 {id:'next',orderId:'1',date:'2026-12-08',amount:10}
],excelImports:[{id:'fallback',at:'2026-12-06T18:05:00Z'},{id:'monthly',at:'2026-12-06T18:05:00Z'}],recovery:[{id:'monthly',source:'excel-month'}]};
const before=JSON.stringify(s);
const d=model(s,'2026-12-07');
assert.equal(d.monthly,225);
assert.equal(d.current.length,2);
assert.equal(d.received,90);
assert.equal(d.change,125);
assert.equal(d.unknown.orders.length,2);
assert.equal(d.unknown.receipts.length,2);
assert.equal(d.totals.customer,1409);
assert.equal(d.totals.supplier,500);
assert.equal(d.top[0].value,d.totals.customer);
assert.equal(d.bins.length,6);
assert.equal(d.bins.at(-1).received,90);
assert.equal(model(s,'2026-12-07',12).bins.length,12);
assert.equal(model(s,'2026-12-07','year').bins.length,12);
assert.equal(model(s,'2026-02-07','year').bins.length,2);
assert.equal(model(s,'2026-02-07').change,null);
assert.equal(model(s,'2028-02-29').prevEnd,'2027-02-28');
assert.equal(JSON.stringify(s),before);
const example=model(demo('2026-12-07'),'2026-12-07');
assert.equal(example.monthly,200e6);assert.equal(example.received,160e6);assert.equal(example.change,25);assert.equal(example.current.length,8);
console.log('Statistics: date provenance, split receipts, exclusions, comparison, balance, filters and immutability PASS');
const {comparePeriods}=require('../statistics.js');
const quarter=comparePeriods(d,'quarter','2026-10','2025-10');
assert.equal(quarter.partial,true);
assert.deepEqual(quarter.results.map(x=>[x.from,x.to,x.value,x.count,x.received]),[
 ['2026-10-01','2026-12-07',225,2,90],['2025-10-01','2025-12-07',100,1,null]
]);
const year=comparePeriods(d,'year','2026-01','2025-01');
assert.equal(year.results[1].to,'2025-12-07');
const priorQuarter=comparePeriods(d,'quarter','2025-10','2024-10');
assert.equal(priorQuarter.partial,false);
assert.equal(priorQuarter.results[0].to,'2025-12-31');
assert.deepEqual(priorQuarter.results[1],{from:'2024-10-01',to:'2024-12-31',value:null,count:null,received:null});
const month=comparePeriods(d,'month','2026-12','2026-11');
assert.equal(month.results[1].to,'2026-11-07');
assert.equal(comparePeriods(d,'month','2026-12','2026-12').same,true);
assert.equal(comparePeriods(d,'quarter','2026-11','2025-11'),null);
assert.equal(comparePeriods(d,'month','2027-01','2026-12'),null);
const leap=comparePeriods(model(s,'2028-02-29'),'year','2028-01','2027-01');
assert.equal(leap.results[1].to,'2027-02-28');
const monthEnd=comparePeriods(model(s,'2026-03-30'),'month','2026-03','2026-02');
assert.equal(monthEnd.results[1].to,'2026-02-28');
const exampleQuarter=comparePeriods(example,'quarter','2026-10','2025-10');
assert(exampleQuarter.results.every(x=>x.value>0&&x.received>0));
assert.equal(JSON.stringify(s),before);
console.log('Comparison: month / quarter / year, partial cutoff, invalid & missing periods, leap day and unchanged ledger PASS');

const {barWidths}=require('../statistics.js');
assert.deepEqual(barWidths(200,160),[100,80]);
assert.deepEqual(barWidths(0,10),[0,100]);
assert.deepEqual(barWidths(null,0),[null,0]);
assert.deepEqual(barWidths(null,null),[null,null]);
console.log('Paired chart: shared scale, zero and missing values PASS');
