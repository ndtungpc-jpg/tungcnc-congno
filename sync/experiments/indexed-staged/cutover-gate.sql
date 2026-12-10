-- Isolated control-plane rehearsal. Install after index schema with an explicit ix3 prefix.
CREATE TABLE ex261209_ix3_demo_legacy_state(id INTEGER PRIMARY KEY CHECK(id=1),seq INTEGER NOT NULL,body TEXT NOT NULL,versions TEXT NOT NULL,last_op TEXT,source_root TEXT NOT NULL);
CREATE TABLE ex261209_ix3_demo_legacy_log(seq INTEGER PRIMARY KEY,operation_id TEXT NOT NULL UNIQUE,body TEXT NOT NULL,payload_hash TEXT NOT NULL);
CREATE TABLE ex261209_ix3_cutover(
 id INTEGER PRIMARY KEY CHECK(id=1), phase TEXT NOT NULL CHECK(phase IN ('legacy','frozen','indexed','recovery')),
 pinned_seq INTEGER,pinned_root TEXT,archive_root TEXT,archived_rows INTEGER,replica_a TEXT,replica_b TEXT,
 epoch INTEGER NOT NULL DEFAULT 0,
 CHECK(archived_rows IS NULL OR archived_rows>=0)
);
INSERT INTO ex261209_ix3_cutover(id,phase) VALUES(1,'legacy');
CREATE TRIGGER ex261209_ix3_legacy_state_guard BEFORE UPDATE ON ex261209_ix3_demo_legacy_state
 WHEN (SELECT phase FROM ex261209_ix3_cutover WHERE id=1)<>'legacy'
 BEGIN
  SELECT RAISE(ABORT,'legacy writes locked');
 END;
CREATE TRIGGER ex261209_ix3_legacy_receipt_guard BEFORE INSERT ON ex261209_ix3_demo_legacy_log
 WHEN (SELECT phase FROM ex261209_ix3_cutover WHERE id=1)<>'legacy'
 BEGIN
  SELECT RAISE(ABORT,'legacy receipts locked');
 END;
CREATE TRIGGER ex261209_ix3_legacy_receipt_changes_guard BEFORE UPDATE ON ex261209_ix3_demo_legacy_log
 BEGIN
  SELECT RAISE(ABORT,'legacy receipt immutable');
 END;
CREATE TRIGGER ex261209_ix3_legacy_receipt_delete_guard BEFORE DELETE ON ex261209_ix3_demo_legacy_log
 BEGIN
  SELECT RAISE(ABORT,'legacy receipt immutable');
 END;
CREATE TRIGGER ex261209_ix3_cutover_guard BEFORE UPDATE ON ex261209_ix3_cutover
 BEGIN
  SELECT CASE WHEN NEW.epoch<>OLD.epoch+1 OR NOT (
      OLD.phase='legacy' AND NEW.phase='frozen'
   OR OLD.phase='frozen' AND NEW.phase IN ('indexed','legacy')
   OR OLD.phase='indexed' AND NEW.phase='recovery'
   OR OLD.phase='recovery' AND NEW.phase='indexed'
  ) THEN RAISE(ABORT,'invalid cutover transition') END;
  SELECT CASE WHEN NEW.phase='frozen' AND NOT EXISTS(
    SELECT 1 FROM ex261209_ix3_demo_legacy_state s WHERE s.id=1 AND s.seq=NEW.pinned_seq AND s.source_root=NEW.pinned_root
      AND NEW.archived_rows>=0 AND length(NEW.archive_root)=64
      AND (SELECT COALESCE(MAX(seq),0) FROM ex261209_ix3_demo_legacy_log)=s.seq
      AND (SELECT COUNT(*) FROM ex261209_ix3_demo_legacy_log)=s.seq
  ) THEN RAISE(ABORT,'source changed since archive') END;
  SELECT CASE WHEN OLD.phase IN ('frozen','indexed','recovery') AND NEW.phase<>'legacy' AND (
    NEW.pinned_seq IS NOT OLD.pinned_seq OR NEW.pinned_root IS NOT OLD.pinned_root OR
    NEW.archive_root IS NOT OLD.archive_root OR NEW.archived_rows IS NOT OLD.archived_rows
  ) THEN RAISE(ABORT,'archive pin cannot change') END;
  SELECT CASE WHEN OLD.phase='frozen' AND NEW.phase='indexed' AND (
    NEW.replica_a IS NOT OLD.archive_root OR NEW.replica_b IS NOT OLD.archive_root OR
    (SELECT seq FROM ex261209_ix3_head WHERE key=1) IS NOT OLD.pinned_seq OR
    (SELECT COUNT(*) FROM ex261209_ix3_record) IS NOT OLD.archived_rows OR
    (SELECT COUNT(*) FROM ex261209_ix3_ordering) IS NOT OLD.archived_rows OR
    NOT EXISTS(SELECT 1 FROM ex261209_ix3_snapshot_meta WHERE id=1)
  ) THEN RAISE(ABORT,'shadow has not reconciled') END;
  SELECT CASE WHEN OLD.phase='recovery' AND NEW.phase='indexed' AND (
    NEW.replica_a IS NULL OR NEW.replica_b IS NOT NEW.replica_a OR
    NEW.replica_a IS OLD.replica_a OR length(NEW.replica_a)<>64
  ) THEN RAISE(ABORT,'recovery readback not freshly reconciled') END;
 END;
CREATE TRIGGER ex261209_ix3_hold_indexed_parts BEFORE INSERT ON ex261209_ix3_part
 WHEN (SELECT phase FROM ex261209_ix3_cutover WHERE id=1)<>'indexed'
 BEGIN
  SELECT RAISE(ABORT,'indexed writes locked');
 END;
CREATE TRIGGER ex261209_ix3_hold_indexed_receipts BEFORE INSERT ON ex261209_ix3_receipt
 WHEN (SELECT phase FROM ex261209_ix3_cutover WHERE id=1)<>'indexed'
 BEGIN
  SELECT RAISE(ABORT,'indexed writes locked');
 END;
