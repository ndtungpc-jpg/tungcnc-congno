-- ADDITIVE: page order and metadata for the isolated ix2 rehearsal only.
CREATE TABLE ex261209_ix2_ordering (kind TEXT NOT NULL,id TEXT NOT NULL,pos INTEGER UNIQUE NOT NULL,missing_version INTEGER NOT NULL DEFAULT 0 CHECK(missing_version IN (0,1)),PRIMARY KEY(kind,id));
CREATE TABLE ex261209_ix2_snapshot_meta (id INTEGER PRIMARY KEY CHECK(id=1),fields TEXT NOT NULL CHECK(json_type(fields)='array'));
CREATE TRIGGER ex261209_ix2_order_commit AFTER INSERT ON ex261209_ix2_receipt BEGIN
 INSERT INTO ex261209_ix2_ordering(kind,id,pos)
  SELECT j.value->>'$.kind',j.value->>'$.id',NEW.seq*16384+(p.n*100)+CAST(j.key AS INTEGER)
  FROM ex261209_ix2_part p,json_each(p.projection) j WHERE p.op=NEW.op
  ON CONFLICT(kind,id) DO UPDATE SET pos=excluded.pos,missing_version=0;
END;
