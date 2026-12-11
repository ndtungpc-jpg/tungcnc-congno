'use strict';
// Generates a candidate layout only for disposable tests. No DB connection.
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(__dirname,'../experiments/indexed-staged');
function cloneSchema(){
 const read=f=>fs.readFileSync(path.join(dir,f),'utf8');
 const schema=read('runtime-schema.sql').replace(/INSERT INTO ex261209_ix2_head VALUES\(3,1\);\s*/,'');
 const gate=read('legacy-freeze-clone.sql')
  .replace(/\btg_clone_freeze\b/g,'tg_monthly_idx_switch_gate')
  .replace(/\btg_clone_guard_/g,'tg_monthly_idx_guard_')
  .replace(/\bphase\b/g,'mode');
 return (schema+read('runtime-snapshot.sql')+'\n'+gate).replace(/\bex261209_ix2_/g,'tg_monthly_idx_');
}
module.exports={cloneSchema};
