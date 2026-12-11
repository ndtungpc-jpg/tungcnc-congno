-- CLONE REHEARSAL ONLY. Do not execute on a hosted or live ledger.
-- Uses the deployed legacy table names in a disposable SQLite clone.
CREATE TABLE tg_clone_freeze(
 id INTEGER PRIMARY KEY CHECK(id=1),
 phase TEXT NOT NULL CHECK(phase IN ('legacy','frozen','indexed','recovery')),
 cursor INTEGER, last_op TEXT, archive_hash TEXT, archive_rows INTEGER, proof_a TEXT, proof_b TEXT,
 epoch INTEGER NOT NULL DEFAULT 0
);
INSERT INTO tg_clone_freeze(id,phase) VALUES(1,'legacy');
CREATE TRIGGER tg_clone_guard_legacy_state_i BEFORE INSERT ON sync_state
 WHEN (SELECT phase FROM tg_clone_freeze WHERE id=1) IS NOT 'legacy'
 BEGIN SELECT RAISE(ABORT,'legacy state frozen'); END;
CREATE TRIGGER tg_clone_guard_legacy_state_u BEFORE UPDATE ON sync_state
 WHEN (SELECT phase FROM tg_clone_freeze WHERE id=1) IS NOT 'legacy'
 BEGIN SELECT RAISE(ABORT,'legacy state frozen'); END;
CREATE TRIGGER tg_clone_guard_legacy_state_d BEFORE DELETE ON sync_state
 WHEN (SELECT phase FROM tg_clone_freeze WHERE id=1) IS NOT 'legacy'
 BEGIN SELECT RAISE(ABORT,'legacy state frozen'); END;
CREATE TRIGGER tg_clone_guard_legacy_receipt_i BEFORE INSERT ON sync_operations
 WHEN (SELECT phase FROM tg_clone_freeze WHERE id=1) IS NOT 'legacy'
 BEGIN SELECT RAISE(ABORT,'legacy receipts frozen'); END;
CREATE TRIGGER tg_clone_guard_legacy_receipt_replace BEFORE INSERT ON sync_operations
 WHEN (SELECT phase FROM tg_clone_freeze WHERE id=1)='legacy'
   AND EXISTS(SELECT 1 FROM sync_operations WHERE operation_id=NEW.operation_id OR sequence=NEW.sequence)
 BEGIN SELECT RAISE(ABORT,'old receipt immutable'); END;
CREATE TRIGGER tg_clone_guard_legacy_receipt_u BEFORE UPDATE ON sync_operations
 BEGIN SELECT RAISE(ABORT,'old receipt immutable'); END;
CREATE TRIGGER tg_clone_guard_legacy_receipt_d BEFORE DELETE ON sync_operations
 BEGIN SELECT RAISE(ABORT,'old receipt immutable'); END;
CREATE TRIGGER tg_clone_guard_phase_i BEFORE INSERT ON tg_clone_freeze
 BEGIN SELECT RAISE(ABORT,'phase cannot be replaced'); END;
CREATE TRIGGER tg_clone_guard_phase_d BEFORE DELETE ON tg_clone_freeze
 BEGIN SELECT RAISE(ABORT,'phase cannot be removed'); END;
CREATE TRIGGER tg_clone_guard_phase_u BEFORE UPDATE ON tg_clone_freeze
BEGIN
 SELECT CASE WHEN NEW.id<>OLD.id OR NEW.epoch<>OLD.epoch+1 OR NOT(
      OLD.phase='legacy' AND NEW.phase='frozen'
   OR OLD.phase='frozen' AND NEW.phase='frozen' AND OLD.archive_hash IS NULL
   OR OLD.phase='frozen' AND NEW.phase IN ('indexed','legacy')
   OR OLD.phase='indexed' AND NEW.phase='recovery'
 ) THEN RAISE(ABORT,'invalid phase change') END;
 SELECT CASE WHEN OLD.phase='legacy' AND (
   NOT EXISTS(SELECT 1 FROM sync_state s WHERE s.id=1 AND s.version=NEW.cursor AND s.version>=0
     AND s.last_op IS NEW.last_op AND NEW.last_op IS (SELECT operation_id FROM sync_operations WHERE sequence=s.version)
     AND (SELECT COUNT(*) FROM sync_operations)=s.version
     AND COALESCE((SELECT MAX(sequence) FROM sync_operations),0)=s.version
     AND COALESCE((SELECT MIN(sequence) FROM sync_operations),1)=1)
   OR NEW.archive_hash IS NOT NULL OR NEW.archive_rows IS NOT NULL OR NEW.proof_a IS NOT NULL OR NEW.proof_b IS NOT NULL
 ) THEN RAISE(ABORT,'legacy head mismatch') END;
 SELECT CASE WHEN OLD.phase<>'legacy' AND NEW.phase<>'legacy' AND (
   NEW.cursor IS NOT OLD.cursor OR NEW.last_op IS NOT OLD.last_op
   OR OLD.archive_hash IS NOT NULL AND (NEW.archive_hash IS NOT OLD.archive_hash OR NEW.archive_rows IS NOT OLD.archive_rows)
 ) THEN RAISE(ABORT,'anchor cannot change') END;
 SELECT CASE WHEN NEW.phase='frozen' AND OLD.phase='frozen' AND (
   length(COALESCE(NEW.archive_hash,''))<>64 OR NEW.archive_hash GLOB '*[^0-9a-f]*'
   OR NEW.archive_rows IS NULL OR NEW.archive_rows<0
   OR NEW.proof_a IS NOT NULL OR NEW.proof_b IS NOT NULL
 ) THEN RAISE(ABORT,'archive hash required') END;
 SELECT CASE WHEN NEW.phase='indexed' AND (
   OLD.archive_hash IS NULL OR NEW.proof_a IS NOT OLD.archive_hash OR NEW.proof_b IS NOT OLD.archive_hash
   OR (SELECT seq FROM ex261209_ix2_head WHERE key=1) IS NOT OLD.cursor
   OR NOT EXISTS(SELECT 1 FROM ex261209_ix2_snapshot_meta WHERE id=1)
   OR (SELECT COUNT(*) FROM ex261209_ix2_record) IS NOT OLD.archive_rows
   OR (SELECT COUNT(*) FROM ex261209_ix2_ordering) IS NOT OLD.archive_rows
   OR EXISTS(SELECT 1 FROM ex261209_ix2_record r LEFT JOIN ex261209_ix2_ordering o ON o.kind=r.kind AND o.id=r.id WHERE o.id IS NULL)
   OR EXISTS(SELECT 1 FROM ex261209_ix2_receipt)
 ) THEN RAISE(ABORT,'shadow/backup proofs required') END;
 SELECT CASE WHEN NEW.phase='legacy' AND (
   NEW.cursor IS NOT NULL OR NEW.last_op IS NOT NULL OR NEW.archive_hash IS NOT NULL
   OR NEW.proof_a IS NOT NULL OR NEW.proof_b IS NOT NULL
   OR EXISTS(SELECT 1 FROM ex261209_ix2_receipt) OR EXISTS(SELECT 1 FROM ex261209_ix2_part)
 ) THEN RAISE(ABORT,'cannot reopen legacy') END;
END;
CREATE TRIGGER tg_clone_guard_indexed_parts BEFORE INSERT ON ex261209_ix2_part
 WHEN (SELECT phase FROM tg_clone_freeze WHERE id=1) IS NOT 'indexed'
 BEGIN SELECT RAISE(ABORT,'indexed writes held'); END;
CREATE TRIGGER tg_clone_guard_indexed_receipts BEFORE INSERT ON ex261209_ix2_receipt
 WHEN (SELECT phase FROM tg_clone_freeze WHERE id=1) IS NOT 'indexed'
 BEGIN SELECT RAISE(ABORT,'indexed writes held'); END;
