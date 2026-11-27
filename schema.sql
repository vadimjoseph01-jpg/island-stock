CREATE SCHEMA IF NOT EXISTS island_stock;
SET LOCAL search_path TO island_stock;
CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY, username text NOT NULL UNIQUE, name text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','inventory_manager','inventory_staff','management')),
  password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY, user_id text NOT NULL REFERENCES users, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS suppliers (
  id text PRIMARY KEY, name text NOT NULL, contact text NOT NULL, email text NOT NULL,
  phone text NOT NULL, address text NOT NULL, active boolean NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id text PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL,
  unit text NOT NULL CHECK (unit IN ('bag','bottle','tin','bar','kg')),
  "supplierId" text NOT NULL REFERENCES suppliers, location text NOT NULL,
  quantity numeric(12,3) NOT NULL CHECK (quantity >= 0),
  reorder numeric(12,3) NOT NULL CHECK (reorder >= 0),
  category text NOT NULL, active boolean NOT NULL
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id text PRIMARY KEY, "productId" text NOT NULL REFERENCES products,
  type text NOT NULL CHECK (type IN ('RECEIVE','ISSUE','ADJUSTMENT')),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  delta numeric(12,3) NOT NULL, "before" numeric(12,3) NOT NULL CHECK ("before" >= 0),
  "after" numeric(12,3) NOT NULL CHECK ("after" >= 0),
  "actorId" text NOT NULL REFERENCES users, reference text NOT NULL, reason text NOT NULL,
  "createdAt" timestamptz NOT NULL,
  CHECK ("before" + delta = "after" AND abs(delta) = quantity)
);
CREATE INDEX IF NOT EXISTS movements_product_date ON stock_movements ("productId", "createdAt");
CREATE TABLE IF NOT EXISTS receipt_drafts (
  user_id text PRIMARY KEY REFERENCES users, id text NOT NULL UNIQUE,
  "productId" text NOT NULL REFERENCES products, quantity text NOT NULL,
  reference text NOT NULL, reason text NOT NULL
);
CREATE TABLE IF NOT EXISTS inventory_meta (
  id integer PRIMARY KEY CHECK (id=1), revision integer NOT NULL,
  "nextTransaction" integer NOT NULL
);
CREATE TABLE IF NOT EXISTS movement_requests (
  user_id text NOT NULL REFERENCES users, request_id uuid NOT NULL,
  payload jsonb NOT NULL, movement_id text NOT NULL REFERENCES stock_movements,
  PRIMARY KEY (user_id, request_id)
);

