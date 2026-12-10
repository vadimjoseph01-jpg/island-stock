-- Dalya: back up, compare schema, and test on a COPY before applying.
-- Assumes original six tables use the submitted unquoted names and column types.
-- This script never resets stock or drops a table.
BEGIN;
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(supplier_id);
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS reference VARCHAR(100);
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS balance_before INTEGER;
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS balance_after INTEGER;
ALTER TABLE stock_transactions ADD COLUMN IF NOT EXISTS created_at TIMESTAMP;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP;
CREATE TABLE IF NOT EXISTS revoked_tokens(jti VARCHAR(255) PRIMARY KEY,expires_at TIMESTAMP NOT NULL);
UPDATE stock_transactions SET idempotency_key='legacy:'||transaction_id WHERE idempotency_key IS NULL;
-- Old records had dates, not precise times. Midnight here is inferred.
UPDATE stock_transactions SET created_at=transaction_date::timestamp WHERE created_at IS NULL;
ALTER TABLE stock_transactions ALTER COLUMN idempotency_key SET NOT NULL;
ALTER TABLE stock_transactions ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE stock_transactions ALTER COLUMN created_at SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS integration_idempotency_unique ON stock_transactions(idempotency_key);
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='integration_nonnegative_attempts' AND conrelid='users'::regclass) THEN
  ALTER TABLE users ADD CONSTRAINT integration_nonnegative_attempts CHECK(failed_attempts>=0);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='integration_nonnegative_balances' AND conrelid='stock_transactions'::regclass) THEN
  ALTER TABLE stock_transactions ADD CONSTRAINT integration_nonnegative_balances CHECK((balance_before IS NULL OR balance_before>=0) AND (balance_after IS NULL OR balance_after>=0));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='integration_supplier_fk' AND conrelid='stock_transactions'::regclass) THEN
  ALTER TABLE stock_transactions ADD CONSTRAINT integration_supplier_fk FOREIGN KEY(supplier_id) REFERENCES suppliers(supplier_id);
 END IF;
END $$;
COMMIT;
