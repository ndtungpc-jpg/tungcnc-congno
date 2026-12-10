from __future__ import annotations
import hashlib,json,pathlib,sqlite3,time
db=sqlite3.connect(':memory:')
schema=pathlib.Path(__file__).with_name('schema-integrity-local.sql')
db.executescript(schema.read_text())
def row(kind,id,**kw):
 return {'kind':kind,'id':id,'base':0,'payload':dict(id=id,**kw)}
def v(x): return json.dumps(x,separators=(',',':'),ensure_ascii=False)
def commit(op,seq,changes):
 touched=[]; parts=[]; size=2
 for row in changes:
  byte=len(v(row).encode())+1
  if touched and (size+byte>30000 or len(touched)==100):
   parts.append(v(touched)); touched=[]; size=2
  touched.append(row); size+=byte
 if touched: parts.append(v(touched))
 assert all(len(p.encode())<=32000 for p in parts)
 hashes=[hashlib.sha256(p.encode()).hexdigest() for p in parts]
 db.executemany('insert into ex261209_ix_part values(?,?,?,?)',[(op,i,h,p) for i,(h,p) in enumerate(zip(hashes,parts))])
 args=(op,seq,len(parts),len(changes),v(hashes))
 s=time.perf_counter()
 db.execute('insert into ex261209_ix_receipt values(?,?,?,?,?)',args)
 dur=(time.perf_counter()-s)*1000
 db.execute('insert into ex261209_ix_receipt values(?,?,?,?,?) on conflict(op) do nothing',args)
 assert db.execute('select seq from ex261209_ix_head').fetchone()[0]==seq
 return sum(len(x.encode()) for x in parts),len(parts),round(dur,3)
gross=paid=0
commit('initial',4,[row('partners','partner',type='customer')])
metrics=[]
for m in range(1,13):
 changes=[]
 for i in range(350):
  id=f'm{m}-{i}';group_id=f'm{m}-g{i//2}';amount=200000.25+i
  order=row('orders',id,part='Vách gỗ – Việt 🪵 '+'kích thước theo mẫu '*21,partnerId='partner',amount=amount)
  changes.extend([order,row('audit','a'+id,after=order['payload']),row('payments','pay-'+id,orderId=id,amount=20000.125,paymentGroupId=group_id,paymentGroupSize=2,date=f'2026-{m:02d}-01',method='Chuyển khoản')])
  gross+=amount;paid+=20000.125
 metrics.append(commit(f'month-{m}',m+4,changes))
totals=dict(db.execute("SELECT kind,sum(body->>'$.amount') FROM ex261209_ix_record WHERE kind IN ('orders','payments') GROUP BY kind"))
assert totals=={'orders':gross,'payments':paid}
assert db.execute("SELECT count(*) FROM ex261209_ix_record WHERE kind='orders'").fetchone()[0]==4200
assert db.execute("SELECT count(*) FROM ex261209_ix_receipt").fetchone()[0]==13
print(v({'passed':True,'months':12,'orders':4200,'payments':4200,'bytesPerMonth':max(m[0] for m in metrics),'maxParts':max(m[1] for m in metrics),'commitMsLocal':max(m[2] for m in metrics),'exactTotals':True}))
