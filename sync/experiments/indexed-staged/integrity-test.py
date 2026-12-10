import sqlite3, json, hashlib, pathlib
db=sqlite3.connect(':memory:')
db.executescript(pathlib.Path(__file__).with_name('schema-integrity-local.sql').read_text())
def row(kind,id,base=0,**fields):
    return dict(kind=kind,id=id,base=base,payload=dict(id=id,**fields))
def stage(op, rows):
    body=json.dumps(rows,separators=(',',':'),ensure_ascii=False)
    digest=hashlib.sha256(body.encode()).hexdigest()
    db.execute('insert into ex261209_ix_part values(?,?,?,?)',(op,0,digest,body))
    return [digest],len(rows)
def commit(op, rows, error=None):
    h,n=stage(op,rows); cursor=db.execute('select seq from ex261209_ix_head').fetchone()[0]
    try:
        db.execute('insert into ex261209_ix_receipt values(?,?,?,?,?)',(op,cursor+1,1,n,json.dumps(h)))
        assert error is None
    except sqlite3.IntegrityError as exc:
        assert error in str(exc),str(exc)
        assert db.execute('select seq from ex261209_ix_head').fetchone()[0]==cursor
        assert not db.execute('select 1 from ex261209_ix_receipt where op=?',(op,)).fetchone()
common=dict(paymentGroupId='g',paymentGroupSize=2,date='2026-12-10',method='Chuyển khoản')
commit('seed',[row('partners','p',type='customer'),row('orders','a',partnerId='p',amount=123456.25),row('orders','b',partnerId='p',amount=500000.25)])
commit('partial-group',[row('payments','pay1',orderId='a',amount=2345.25,**common)],'incomplete payment group')
commit('full-group',[row('payments','pay1',orderId='a',amount=2345.25,**common),row('payments','pay2',orderId='b',amount=3456.75,**common)])
commit('orphan',[row('payments','pay3',orderId='missing',amount=23.5)],'orphan')
commit('overpayment',[row('payments','pay4',orderId='a',amount=123456.25)],'exceeds')
commit('delete-order',[{**row('orders','a',1),'payload':None}],'orphan')
commit('delete-partner',[{**row('partners','p',1),'payload':None}],'orphan order')
commit('delete-group-member',[{**row('payments','pay1',1),'payload':None}],'incomplete payment group')
commit('delete-entire-group',[{**row('payments','pay1',1),'payload':None},{**row('payments','pay2',1),'payload':None}])
assert db.execute("select (body->>'$.amount') from ex261209_ix_record where kind='orders' and id='a'").fetchone()[0]==123456.25
print('PASS partial-group/overpayment/orphans/deletions rejected atomically; decimal VND preserved')
