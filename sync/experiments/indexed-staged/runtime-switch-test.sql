-- Only for the synthetic runtime's isolated D1. Not a production migration.
CREATE TABLE ex261209_ix2_switch_gate(id INTEGER PRIMARY KEY CHECK(id=1),mode TEXT NOT NULL CHECK(mode IN ('frozen','indexed','recovery')));
INSERT INTO ex261209_ix2_switch_gate VALUES(1,'frozen');
CREATE TRIGGER ex261209_ix2_switch_legacy_state BEFORE UPDATE ON sync_state BEGIN
 SELECT RAISE(ABORT,'old ledger read-only in switch rehearsal');
END;
CREATE TRIGGER ex261209_ix2_switch_legacy_log BEFORE INSERT ON sync_operations BEGIN
 SELECT RAISE(ABORT,'old receipts read-only in switch rehearsal');
END;
CREATE TRIGGER ex261209_ix2_switch_part BEFORE INSERT ON ex261209_ix2_part BEGIN
 SELECT CASE WHEN COALESCE((SELECT mode FROM ex261209_ix2_switch_gate WHERE id=1),'')<>'indexed' THEN RAISE(ABORT,'staged writes held') END;
END;
CREATE TRIGGER ex261209_ix2_switch_receipt BEFORE INSERT ON ex261209_ix2_receipt BEGIN
 SELECT CASE WHEN COALESCE((SELECT mode FROM ex261209_ix2_switch_gate WHERE id=1),'')<>'indexed' THEN RAISE(ABORT,'staged commits held') END;
END;
