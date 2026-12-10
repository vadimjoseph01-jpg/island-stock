-- Run as schema owner AFTER initialization/seed. Provision island_app privately.
-- The runtime login must not own the schema or perform migrations.
GRANT CONNECT ON DATABASE island_stock TO island_app;
GRANT USAGE ON SCHEMA public TO island_app;
GRANT SELECT ON products,suppliers,product_suppliers,stock_transactions,users,roles,revoked_tokens TO island_app;
GRANT INSERT,UPDATE ON products,suppliers TO island_app;
GRANT INSERT,DELETE ON product_suppliers TO island_app;
GRANT INSERT ON stock_transactions,revoked_tokens TO island_app;
GRANT UPDATE(failed_attempts,locked_until) ON users TO island_app;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO island_app;
-- Edit names as needed; review public schema CREATE privileges for your host.
