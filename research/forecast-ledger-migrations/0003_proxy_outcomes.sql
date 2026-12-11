CREATE TABLE IF NOT EXISTS proxy_outcomes (close_ms INTEGER PRIMARY KEY, target REAL NOT NULL, final_price REAL NOT NULL, trade_ms INTEGER NOT NULL CHECK(trade_ms<close_ms), seen_ms INTEGER NOT NULL CHECK(seen_ms>=close_ms), y INTEGER NOT NULL CHECK(y IN (0,1)));
CREATE TRIGGER IF NOT EXISTS proxy_outcomes_no_update BEFORE UPDATE ON proxy_outcomes BEGIN SELECT RAISE(ABORT,'proxy outcomes are append-only'); END;
CREATE TRIGGER IF NOT EXISTS proxy_outcomes_no_delete BEFORE DELETE ON proxy_outcomes BEGIN SELECT RAISE(ABORT,'proxy outcomes are append-only'); END;
