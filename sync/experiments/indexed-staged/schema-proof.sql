
CREATE TABLE ex261209_ix_head(seq INTEGER NOT NULL,key INTEGER PRIMARY KEY CHECK(key=1));
INSERT INTO ex261209_ix_head VALUES(3,1);
CREATE TABLE ex261209_ix_record(kind TEXT NOT NULL,id TEXT NOT NULL,v INTEGER NOT NULL,body TEXT,PRIMARY KEY(kind,id));
CREATE TABLE ex261209_ix_part(op TEXT NOT NULL,n INTEGER NOT NULL CHECK(n>=0),hash TEXT NOT NULL,body TEXT NOT NULL CHECK(length(CAST(body AS BLOB))<=32000),PRIMARY KEY(op,n));
CREATE TABLE ex261209_ix_change(op TEXT NOT NULL,n INTEGER NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,base INTEGER NOT NULL CHECK(base>=0),body TEXT,PRIMARY KEY(op,kind,id));
CREATE INDEX ex261209_ix_change_part ON ex261209_ix_change(op,n);
CREATE TABLE ex261209_ix_receipt(op TEXT PRIMARY KEY,seq INTEGER UNIQUE NOT NULL,expected_parts INTEGER NOT NULL CHECK(expected_parts BETWEEN 1 AND 128),expected_rows INTEGER NOT NULL CHECK(expected_rows BETWEEN 1 AND 2000),manifest TEXT NOT NULL CHECK(json_type(manifest)='array' AND json_array_length(manifest)=expected_parts));
CREATE TRIGGER ex261209_ix_stage AFTER INSERT ON ex261209_ix_part BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261209_ix_receipt WHERE op=NEW.op) THEN RAISE(ABORT,'committed') END;
 SELECT CASE WHEN json_type(NEW.body)<>'array' OR json_array_length(NEW.body)<1 OR json_array_length(NEW.body)>100 THEN RAISE(ABORT,'bad part') END;
 INSERT INTO ex261209_ix_change SELECT NEW.op,NEW.n,j.value->>'$.kind',j.value->>'$.id',j.value->>'$.base',NULLIF(j.value->'$.payload','null') FROM json_each(NEW.body) j;
END;
CREATE TRIGGER ex261209_ix_commit AFTER INSERT ON ex261209_ix_receipt BEGIN
 SELECT CASE WHEN NEW.seq<>(SELECT seq+1 FROM ex261209_ix_head WHERE key=1) THEN RAISE(ABORT,'stale head') END;
 SELECT CASE WHEN (SELECT count(*) FROM ex261209_ix_part WHERE op=NEW.op)<>NEW.expected_parts OR (SELECT max(n) FROM ex261209_ix_part WHERE op=NEW.op)<>NEW.expected_parts-1 OR (SELECT count(*) FROM ex261209_ix_change WHERE op=NEW.op)<>NEW.expected_rows THEN RAISE(ABORT,'incomplete batch') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261209_ix_part p WHERE p.op=NEW.op AND p.hash IS NOT (NEW.manifest->>p.n)) THEN RAISE(ABORT,'manifest mismatch') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261209_ix_change c WHERE c.op=NEW.op AND (kind NOT IN ('partners','orders','payments','audit','trash','excelImports','reminderTemplates','reminderEvents') OR (body IS NOT NULL AND (json_type(body)<>'object' OR COALESCE(body->>'$.id',body->>'$.sha256') IS NOT id OR (kind IN ('orders','payments') AND (typeof(body->>'$.amount') NOT IN ('integer','real') OR (body->>'$.amount') < 0 OR (body->>'$.amount') > 9007199254740991)))))) THEN RAISE(ABORT,'invalid row') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM ex261209_ix_change c LEFT JOIN ex261209_ix_record r ON r.kind=c.kind AND r.id=c.id WHERE c.op=NEW.op AND COALESCE(r.v,0)<>c.base) THEN RAISE(ABORT,'stale record') END;
 INSERT INTO ex261209_ix_record
  SELECT kind,id,base+1,body FROM ex261209_ix_change WHERE op=NEW.op
  ON CONFLICT(kind,id) DO UPDATE SET v=excluded.v,body=excluded.body;
 UPDATE ex261209_ix_head SET seq=NEW.seq WHERE key=1;
END;
