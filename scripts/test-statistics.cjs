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
