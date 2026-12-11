-- SYNTHETIC REHEARSAL ONLY. Use only the verified isolated test database; never Production.
CREATE TABLE IF NOT EXISTS ex261211_phone_sync_devices(id TEXT PRIMARY KEY,public_jwk TEXT NOT NULL,origin TEXT NOT NULL,label TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','revoked')),created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ex261211_phone_sync_nonces(device_id TEXT NOT NULL,nonce TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(device_id,nonce));
CREATE TABLE IF NOT EXISTS ex261211_phone_sync_rates(bucket TEXT PRIMARY KEY,n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ex261211_phone_sync_state(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,data TEXT NOT NULL,versions TEXT NOT NULL,last_op TEXT);
INSERT OR IGNORE INTO ex261211_phone_sync_state(id,version,data,versions) VALUES(1,0,'{"schemaVersion":2,"revision":0,"partners":[],"orders":[],"payments":[],"audit":[],"trash":[],"recovery":[],"excelImports":[]}','{}');
CREATE TABLE IF NOT EXISTS ex261211_phone_sync_operations(operation_id TEXT PRIMARY KEY,device_id TEXT NOT NULL,payload_hash TEXT NOT NULL,sequence INTEGER NOT NULL UNIQUE,body TEXT NOT NULL,at INTEGER NOT NULL);

-- Additive authorization metadata only. Never recreate or migrate business tables.
CREATE TABLE IF NOT EXISTS ex261211_phone_sync_pair_codes(code_hash TEXT PRIMARY KEY,creator TEXT NOT NULL,expires_at INTEGER NOT NULL,used_by TEXT,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ex261211_phone_sync_device_presence(device_id TEXT PRIMARY KEY,last_sync INTEGER NOT NULL);


CREATE TABLE ex261211_phone_ix2_head(seq INTEGER NOT NULL,key INTEGER PRIMARY KEY CHECK(key=1));
INSERT INTO ex261211_phone_ix2_head VALUES(3,1);
CREATE TABLE ex261211_phone_ix2_record(kind TEXT NOT NULL,id TEXT NOT NULL,v INTEGER NOT NULL,body TEXT,PRIMARY KEY(kind,id));
CREATE TABLE ex261211_phone_ix2_part(op TEXT NOT NULL,n INTEGER NOT NULL CHECK(n>=0),hash TEXT NOT NULL,projection TEXT NOT NULL,body TEXT NOT NULL CHECK(length(CAST(body AS BLOB))<=32000),PRIMARY KEY(op,n));
CREATE TABLE ex261211_phone_ix2_change(op TEXT NOT NULL,n INTEGER NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,base INTEGER NOT NULL CHECK(base>=0),body TEXT,quote_code TEXT,PRIMARY KEY(op,kind,id));
CREATE INDEX ex261211_phone_ix2_change_part ON ex261211_phone_ix2_change(op,n);
CREATE TABLE ex261211_phone_ix2_job(op TEXT PRIMARY KEY,device TEXT NOT NULL,occurred TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision=1));
CREATE TABLE ex261211_phone_ix2_receipt(op TEXT PRIMARY KEY,seq INTEGER UNIQUE NOT NULL,expected_parts INTEGER NOT NULL CHECK(expected_parts BETWEEN 1 AND 128),expected_rows INTEGER NOT NULL CHECK(expected_rows BETWEEN 1 AND 2000),manifest TEXT NOT NULL CHECK(json_type(manifest)='array' AND json_array_length(manifest)=expected_parts));

CREATE TABLE ex261211_phone_ix2_touch(op TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(op,kind,id));
CREATE INDEX ex261211_phone_ix2_orders_owner ON ex261211_phone_ix2_record((body->>'$.partnerId')) WHERE kind='orders' AND body IS NOT NULL;
CREATE INDEX ex261211_phone_ix2_payments_order ON ex261211_phone_ix2_record((body->>'$.orderId')) WHERE kind='payments' AND body IS NOT NULL;
CREATE INDEX ex261211_phone_ix2_payments_group ON ex261211_phone_ix2_record((body->>'$.paymentGroupId')) WHERE kind='payments' AND body IS NOT NULL;

-- quote_code is a projection calculated by the authenticated Worker, not input to trust.
CREATE INDEX ex261211_phone_ix2_sent_export ON ex261211_phone_ix2_record((body->>'$.exportId'))
 WHERE kind='reminderEvents' AND body IS NOT NULL AND body->>'$.kind'='sent';
CREATE TABLE ex261211_phone_ix2_quote_key(
 domain TEXT NOT NULL, key TEXT NOT NULL, owner TEXT NOT NULL,PRIMARY KEY(domain,key)
);
CREATE INDEX ex261211_phone_ix2_quote_owner ON ex261211_phone_ix2_quote_key(owner);
CREATE TRIGGER ex261211_phone_ix2_stage AFTER INSERT ON ex261211_phone_ix2_part BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM ex261211_phone_ix2_job WHERE op=NEW.op) THEN RAISE(ABORT,'unknown job') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261211_phone_ix2_receipt WHERE op=NEW.op) THEN RAISE(ABORT,'committed') END;
 SELECT CASE WHEN json_type(NEW.projection)<>'array' OR json_array_length(NEW.projection)<1 OR json_array_length(NEW.projection)>100 THEN RAISE(ABORT,'bad part') END;
 INSERT INTO ex261211_phone_ix2_change SELECT NEW.op,NEW.n,j.value->>'$.kind',j.value->>'$.id',j.value->>'$.base',NULLIF(j.value->'$.payload','null'), j.value->>'$.normalizedQuoteCode' FROM json_each(NEW.projection) j;
END;
CREATE TRIGGER ex261211_phone_ix2_commit AFTER INSERT ON ex261211_phone_ix2_receipt BEGIN
 SELECT CASE WHEN NEW.seq<>(SELECT seq+1 FROM ex261211_phone_ix2_head WHERE key=1) THEN RAISE(ABORT,'stale head') END;
 SELECT CASE WHEN (SELECT count(*) FROM ex261211_phone_ix2_part WHERE op=NEW.op)<>NEW.expected_parts OR (SELECT max(n) FROM ex261211_phone_ix2_part WHERE op=NEW.op)<>NEW.expected_parts-1 OR (SELECT count(*) FROM ex261211_phone_ix2_change WHERE op=NEW.op)<>NEW.expected_rows THEN RAISE(ABORT,'incomplete batch') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261211_phone_ix2_part p WHERE p.op=NEW.op AND p.hash IS NOT (NEW.manifest->>p.n)) THEN RAISE(ABORT,'manifest mismatch') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261211_phone_ix2_change c WHERE c.op=NEW.op AND (kind NOT IN ('partners','orders','payments','audit','trash','excelImports','reminderTemplates','reminderEvents') OR (body IS NOT NULL AND (json_type(body)<>'object' OR COALESCE(body->>'$.id',body->>'$.sha256') IS NOT id OR (kind IN ('orders','payments') AND (typeof(body->>'$.amount') NOT IN ('integer','real') OR (body->>'$.amount') < 0 OR (body->>'$.amount') > 9007199254740991)))))) THEN RAISE(ABORT,'invalid row') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261211_phone_ix2_change c LEFT JOIN ex261211_phone_ix2_record r ON r.kind=c.kind AND r.id=c.id WHERE c.op=NEW.op AND COALESCE(r.v,0)<>c.base) THEN RAISE(ABORT,'stale record') END;

 INSERT OR IGNORE INTO ex261211_phone_ix2_touch
  SELECT NEW.op,'partner',id FROM ex261211_phone_ix2_change WHERE op=NEW.op AND kind='partners';
 INSERT OR IGNORE INTO ex261211_phone_ix2_touch
  SELECT NEW.op,'order',id FROM ex261211_phone_ix2_change WHERE op=NEW.op AND kind='orders';
 INSERT OR IGNORE INTO ex261211_phone_ix2_touch
  SELECT NEW.op,'order',c.body->>'$.orderId' FROM ex261211_phone_ix2_change c WHERE c.op=NEW.op AND c.kind='payments' AND c.body IS NOT NULL AND c.body->>'$.orderId' IS NOT NULL;
 INSERT OR IGNORE INTO ex261211_phone_ix2_touch
  SELECT NEW.op,'order',r.body->>'$.orderId' FROM ex261211_phone_ix2_change c JOIN ex261211_phone_ix2_record r ON r.kind=c.kind AND r.id=c.id WHERE c.op=NEW.op AND c.kind='payments' AND r.body->>'$.orderId' IS NOT NULL;
 INSERT OR IGNORE INTO ex261211_phone_ix2_touch
  SELECT NEW.op,'group',c.body->>'$.paymentGroupId' FROM ex261211_phone_ix2_change c WHERE c.op=NEW.op AND c.kind='payments' AND c.body->>'$.paymentGroupId' IS NOT NULL;
 INSERT OR IGNORE INTO ex261211_phone_ix2_touch
  SELECT NEW.op,'group',r.body->>'$.paymentGroupId' FROM ex261211_phone_ix2_change c JOIN ex261211_phone_ix2_record r ON r.kind=c.kind AND r.id=c.id WHERE c.op=NEW.op AND c.kind='payments' AND r.body->>'$.paymentGroupId' IS NOT NULL;
 INSERT OR IGNORE INTO ex261211_phone_ix2_touch
  SELECT NEW.op,'group',r.body->>'$.paymentGroupId' FROM ex261211_phone_ix2_change c JOIN ex261211_phone_ix2_record r ON r.kind='payments' AND r.body IS NOT NULL AND r.body->>'$.orderId'=c.id WHERE c.op=NEW.op AND c.kind='orders' AND r.body->>'$.paymentGroupId' IS NOT NULL;
 INSERT INTO ex261211_phone_ix2_record
  SELECT kind,id,base+1,body FROM ex261211_phone_ix2_change WHERE op=NEW.op
  ON CONFLICT(kind,id) DO UPDATE SET v=excluded.v,body=excluded.body;

 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM ex261211_phone_ix2_change c WHERE c.op=NEW.op AND c.body IS NOT NULL AND c.kind='payments' AND (typeof(c.body->>'$.orderId')<>'text' OR c.body->>'$.amount'<=0)
 ) THEN RAISE(ABORT,'invalid payment') END;
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM ex261211_phone_ix2_touch t JOIN ex261211_phone_ix2_record o ON o.kind='orders' AND o.id=t.id AND o.body IS NOT NULL
  LEFT JOIN ex261211_phone_ix2_record p ON p.kind='partners' AND p.id=o.body->>'$.partnerId' AND p.body IS NOT NULL
  WHERE t.op=NEW.op AND t.kind='order' AND p.id IS NULL
 ) OR EXISTS(
  SELECT 1 FROM ex261211_phone_ix2_touch t JOIN ex261211_phone_ix2_record o ON o.kind='orders' AND o.body IS NOT NULL AND o.body->>'$.partnerId'=t.id
  LEFT JOIN ex261211_phone_ix2_record p ON p.kind='partners' AND p.id=t.id AND p.body IS NOT NULL
  WHERE t.op=NEW.op AND t.kind='partner' AND p.id IS NULL
 ) THEN RAISE(ABORT,'orphan order') END;
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM ex261211_phone_ix2_touch t
  JOIN ex261211_phone_ix2_record p ON p.kind='payments' AND p.body IS NOT NULL AND p.body->>'$.orderId'=t.id
  LEFT JOIN ex261211_phone_ix2_record o ON o.kind='orders' AND o.id=t.id AND o.body IS NOT NULL
  WHERE t.op=NEW.op AND t.kind='order'
  GROUP BY t.id HAVING o.id IS NULL OR COALESCE(o.body->>'$.cancelled',0)=1 OR SUM(p.body->>'$.amount')>(o.body->>'$.amount')+0.000001
 ) THEN RAISE(ABORT,'payment exceeds order or orphan') END;
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM ex261211_phone_ix2_touch t
  JOIN ex261211_phone_ix2_record p ON p.kind='payments' AND p.body IS NOT NULL AND p.body->>'$.paymentGroupId'=t.id
  JOIN ex261211_phone_ix2_record o ON o.kind='orders' AND o.id=p.body->>'$.orderId' AND o.body IS NOT NULL
  WHERE t.op=NEW.op AND t.kind='group' GROUP BY t.id HAVING
    COUNT(p.body->>'$.paymentGroupSize')<>COUNT(*) OR MIN(p.body->>'$.paymentGroupSize')<>COUNT(*) OR MAX(p.body->>'$.paymentGroupSize')<>COUNT(*) OR
    COUNT(DISTINCT p.body->>'$.orderId')<>COUNT(*) OR COUNT(DISTINCT o.body->>'$.partnerId')<>1 OR
    COUNT(p.body->>'$.date')<>COUNT(*) OR COUNT(DISTINCT p.body->>'$.date')<>1 OR
    COUNT(p.body->>'$.method')<>COUNT(*) OR COUNT(DISTINCT p.body->>'$.method')<>1
 ) THEN RAISE(ABORT,'incomplete payment group') END;

 SELECT CASE WHEN EXISTS(
   SELECT 1 FROM ex261211_phone_ix2_change c WHERE c.op=NEW.op AND c.kind='orders' AND c.body IS NOT NULL AND
    (COALESCE(c.body->>'$.quoteSourceCode','')<>'' AND c.quote_code IS NULL OR
     COALESCE(c.body->>'$.quoteSourceCode','')='' AND c.quote_code IS NOT NULL)
 ) THEN RAISE(ABORT,'missing quote code projection') END;
 DELETE FROM ex261211_phone_ix2_quote_key WHERE owner IN (SELECT id FROM ex261211_phone_ix2_change WHERE op=NEW.op AND kind='orders');
 INSERT INTO ex261211_phone_ix2_quote_key
 SELECT 'x',body->>'$.quoteTransferId',id FROM ex261211_phone_ix2_change WHERE op=NEW.op AND kind='orders' AND COALESCE(body->>'$.quoteTransferId','')<>''
 UNION ALL
 SELECT 'x',body->>'$.quoteDirectFingerprint',id FROM ex261211_phone_ix2_change WHERE op=NEW.op AND kind='orders' AND COALESCE(body->>'$.quoteDirectFingerprint','')<>''
 UNION ALL
 SELECT 'c',quote_code,id FROM ex261211_phone_ix2_change WHERE op=NEW.op AND kind='orders' AND quote_code IS NOT NULL
 UNION ALL
 SELECT 'o',body->>'$.code',id FROM ex261211_phone_ix2_change WHERE op=NEW.op AND kind='orders' AND COALESCE(body->>'$.code','')<>'';
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM ex261211_phone_ix2_change c
  LEFT JOIN ex261211_phone_ix2_record e ON e.kind='reminderEvents' AND e.id=c.body->>'$.exportId' AND e.body->>'$.kind'='export' AND e.body->>'$.partnerId'=c.body->>'$.partnerId'
  WHERE c.op=NEW.op AND c.kind='reminderEvents' AND c.body->>'$.kind'='sent' AND e.id IS NULL
 ) OR EXISTS(
  SELECT 1 FROM ex261211_phone_ix2_change c JOIN ex261211_phone_ix2_record s ON s.kind='reminderEvents' AND s.body IS NOT NULL AND s.body->>'$.kind'='sent' AND s.body->>'$.exportId'=c.id
  WHERE c.op=NEW.op AND c.kind='reminderEvents' AND (c.body->>'$.kind' IS NOT 'export' OR c.body->>'$.partnerId' IS NOT (s.body->>'$.partnerId'))
 ) THEN RAISE(ABORT,'invalid reminder export link') END;

 DELETE FROM ex261211_phone_ix2_touch WHERE op=NEW.op;
 UPDATE ex261211_phone_ix2_head SET seq=NEW.seq WHERE key=1;
END;

-- ADDITIVE: page order and metadata for the isolated ix2 rehearsal only.
CREATE TABLE ex261211_phone_ix2_ordering (kind TEXT NOT NULL,id TEXT NOT NULL,pos INTEGER UNIQUE NOT NULL,missing_version INTEGER NOT NULL DEFAULT 0 CHECK(missing_version IN (0,1)),PRIMARY KEY(kind,id));
CREATE TABLE ex261211_phone_ix2_snapshot_meta (id INTEGER PRIMARY KEY CHECK(id=1),fields TEXT NOT NULL CHECK(json_type(fields)='array'));
CREATE TRIGGER ex261211_phone_ix2_order_commit AFTER INSERT ON ex261211_phone_ix2_receipt BEGIN
 INSERT INTO ex261211_phone_ix2_ordering(kind,id,pos)
  SELECT j.value->>'$.kind',j.value->>'$.id',NEW.seq*16384+(p.n*100)+CAST(j.key AS INTEGER)
  FROM ex261211_phone_ix2_part p,json_each(p.projection) j WHERE p.op=NEW.op
  ON CONFLICT(kind,id) DO UPDATE SET pos=excluded.pos,missing_version=0;
END;

-- Only for the synthetic runtime's isolated D1. Not a production migration.
CREATE TABLE ex261211_phone_ix2_switch_gate(id INTEGER PRIMARY KEY CHECK(id=1),mode TEXT NOT NULL CHECK(mode IN ('frozen','indexed','recovery')));
INSERT INTO ex261211_phone_ix2_switch_gate VALUES(1,'frozen');
CREATE TRIGGER ex261211_phone_ix2_switch_legacy_state BEFORE UPDATE ON ex261211_phone_sync_state BEGIN
 SELECT RAISE(ABORT,'old ledger read-only in switch rehearsal');
END;
CREATE TRIGGER ex261211_phone_ix2_switch_legacy_log BEFORE INSERT ON ex261211_phone_sync_operations BEGIN
 SELECT RAISE(ABORT,'old receipts read-only in switch rehearsal');
END;
CREATE TRIGGER ex261211_phone_ix2_switch_part BEFORE INSERT ON ex261211_phone_ix2_part BEGIN
 SELECT CASE WHEN COALESCE((SELECT mode FROM ex261211_phone_ix2_switch_gate WHERE id=1),'')<>'indexed' THEN RAISE(ABORT,'staged writes held') END;
END;
CREATE TRIGGER ex261211_phone_ix2_switch_receipt BEFORE INSERT ON ex261211_phone_ix2_receipt BEGIN
 SELECT CASE WHEN COALESCE((SELECT mode FROM ex261211_phone_ix2_switch_gate WHERE id=1),'')<>'indexed' THEN RAISE(ABORT,'staged commits held') END;
END;

UPDATE ex261211_phone_ix2_switch_gate SET mode='indexed' WHERE id=1;
INSERT INTO ex261211_phone_ix2_record VALUES('partners','preview-customer',1,'{"id":"preview-customer","type":"customer","name":"Khách giả lập - kiểm đồng bộ"}');
INSERT INTO ex261211_phone_ix2_ordering VALUES('partners','preview-customer',0,0);
INSERT INTO ex261211_phone_ix2_record VALUES('orders','preview-order',1,'{"id":"preview-order","partnerId":"preview-customer","title":"Đơn mẫu không phải sổ thật","amount":1500000.25,"created":"2026-12-11"}');
INSERT INTO ex261211_phone_ix2_ordering VALUES('orders','preview-order',1,0);
INSERT INTO ex261211_phone_ix2_record VALUES('payments','preview-payment',1,'{"id":"preview-payment","orderId":"preview-order","amount":250000.125,"date":"2026-12-11","method":"Chuyển khoản"}');
INSERT INTO ex261211_phone_ix2_ordering VALUES('payments','preview-payment',2,0);
INSERT INTO ex261211_phone_ix2_snapshot_meta VALUES(1,'[["partners",true,null],["orders",true,null],["payments",true,null],["schemaVersion",false,2],["revision",false,0],["trash",true,null],["audit",true,null],["recovery",false,[]]]');