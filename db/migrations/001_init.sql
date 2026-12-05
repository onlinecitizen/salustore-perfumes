-- SALUSTORE PERFUMES — initial schema
-- Money: BIGINT whole Tanzanian shillings (TZS). No floating point anywhere.
-- Timestamps: TIMESTAMPTZ (stored UTC, displayed in the store timezone).

-- ---------------------------------------------------------------- store
CREATE TABLE stores (
  id               INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name             TEXT NOT NULL DEFAULT 'SALUSTORE PERFUMES' CHECK (length(name) BETWEEN 1 AND 120),
  phone            TEXT,
  email            TEXT,
  address          TEXT,
  logo_asset_id    UUID,
  default_language TEXT NOT NULL DEFAULT 'sw' CHECK (default_language IN ('sw', 'en')),
  currency         TEXT NOT NULL DEFAULT 'TZS' CHECK (currency ~ '^[A-Z]{3}$'),
  timezone         TEXT NOT NULL DEFAULT 'Africa/Dar_es_Salaam',
  receipt_footer   TEXT NOT NULL DEFAULT 'Asante kwa kununua! / Thank you for shopping!',
  receipt_width    TEXT NOT NULL DEFAULT '80mm' CHECK (receipt_width IN ('58mm', '80mm', 'a4')),
  low_stock_default INT NOT NULL DEFAULT 5 CHECK (low_stock_default >= 0),
  mama_can_export  BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO stores (id) VALUES (1);

-- ---------------------------------------------------------------- users
CREATE TABLE users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username       TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,32}$'),
  full_name      TEXT NOT NULL CHECK (length(full_name) BETWEEN 1 AND 80),
  role           TEXT NOT NULL CHECK (role IN ('owner', 'mama', 'employee')),
  password_hash  TEXT,                       -- NULL = cannot sign in
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  can_edit_price BOOLEAN NOT NULL DEFAULT FALSE, -- employees only; denied by default
  can_discount   BOOLEAN NOT NULL DEFAULT TRUE,  -- employees only
  language       TEXT CHECK (language IN ('sw', 'en')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

-- ---------------------------------------------------------------- assets (logo, product images)
CREATE TABLE assets (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mime       TEXT NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  bytes      BYTEA NOT NULL,
  size       INT NOT NULL CHECK (size > 0 AND size <= 1048576),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE stores ADD CONSTRAINT stores_logo_fk FOREIGN KEY (logo_asset_id) REFERENCES assets(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------- catalogue
CREATE TABLE categories (
  code    TEXT PRIMARY KEY,
  name_sw TEXT NOT NULL,
  name_en TEXT NOT NULL,
  sort    INT NOT NULL
);
INSERT INTO categories (code, name_sw, name_en, sort) VALUES
  ('men',      'Manukato ya Wanaume', 'Men''s Perfumes',   1),
  ('women',    'Manukato ya Wanawake', 'Women''s Perfumes', 2),
  ('unisex',   'Unisex',              'Unisex',            3),
  ('oud',      'Oud / Attar',         'Oud / Attar',       4),
  ('body_oil', 'Mafuta ya Mwili',     'Body Oils',         5);

CREATE SEQUENCE product_sku_seq START 1001;

CREATE TABLE products (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku                 TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  category            TEXT NOT NULL REFERENCES categories(code),
  volume_ml           INT CHECK (volume_ml IS NULL OR volume_ml > 0),
  price               BIGINT NOT NULL CHECK (price >= 0),
  -- Perpetual weighted-average costing: stock_value is the total cost of the
  -- units on hand. Average unit cost = stock_value / stock_qty.
  -- These two columns are a cache of SUM(stock_movements); see integrity check.
  stock_qty           INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  stock_value         BIGINT NOT NULL DEFAULT 0 CHECK (stock_value >= 0),
  last_cost           BIGINT NOT NULL DEFAULT 0 CHECK (last_cost >= 0),
  low_stock_threshold INT NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  image_asset_id      UUID REFERENCES assets(id) ON DELETE SET NULL,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (stock_qty > 0 OR stock_value = 0)
);
CREATE INDEX products_name_idx ON products (lower(name));
CREATE INDEX products_category_idx ON products (category);

CREATE TABLE inventory_receipts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id   UUID NOT NULL REFERENCES products(id),
  quantity     INT NOT NULL CHECK (quantity > 0),
  unit_cost    BIGINT NOT NULL CHECK (unit_cost >= 0),
  total_cost   BIGINT NOT NULL CHECK (total_cost = unit_cost * quantity),
  received_on  DATE NOT NULL,
  supplier_ref TEXT,
  note         TEXT,
  created_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  reversed_at  TIMESTAMPTZ,
  reversed_by  UUID REFERENCES users(id)
);
CREATE INDEX inventory_receipts_product_idx ON inventory_receipts(product_id, created_at);

-- ---------------------------------------------------------------- customers
CREATE TABLE customers (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  phone      TEXT,
  phone_norm TEXT,
  notes      TEXT,
  archived   BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX customers_phone_uq ON customers(phone_norm) WHERE phone_norm IS NOT NULL;
CREATE INDEX customers_name_idx ON customers(lower(name));

-- ---------------------------------------------------------------- sales
CREATE SEQUENCE receipt_seq START 1;

CREATE TABLE sales (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no      TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  customer_id     UUID REFERENCES customers(id),
  cashier_id      UUID NOT NULL REFERENCES users(id),
  subtotal        BIGINT NOT NULL CHECK (subtotal >= 0),
  discount_type   TEXT NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none', 'amount', 'percent')),
  discount_value  BIGINT NOT NULL DEFAULT 0 CHECK (discount_value >= 0), -- TZS, or basis points for percent
  discount        BIGINT NOT NULL DEFAULT 0 CHECK (discount >= 0 AND discount <= subtotal),
  total           BIGINT NOT NULL CHECK (total = subtotal - discount),
  cost_total      BIGINT NOT NULL CHECK (cost_total >= 0),
  paid_at_sale    BIGINT NOT NULL CHECK (paid_at_sale >= 0 AND paid_at_sale <= total),
  cash_tendered   BIGINT CHECK (cash_tendered IS NULL OR cash_tendered >= 0),
  change_given    BIGINT NOT NULL DEFAULT 0 CHECK (change_given >= 0),
  is_credit       BOOLEAN NOT NULL DEFAULT FALSE,
  note            TEXT,
  status          TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at       TIMESTAMPTZ,
  voided_by       UUID REFERENCES users(id),
  void_reason     TEXT,
  CHECK (is_credit = (paid_at_sale < total)),
  CHECK (NOT is_credit OR customer_id IS NOT NULL),
  CHECK (status = 'completed' OR (voided_at IS NOT NULL AND void_reason IS NOT NULL))
);
CREATE INDEX sales_created_idx ON sales(created_at);
CREATE INDEX sales_voided_idx ON sales(voided_at) WHERE voided_at IS NOT NULL;
CREATE INDEX sales_customer_idx ON sales(customer_id);
CREATE INDEX sales_cashier_idx ON sales(cashier_id);

CREATE TABLE sale_items (
  id             BIGSERIAL PRIMARY KEY,
  sale_id        UUID NOT NULL REFERENCES sales(id),
  line_no        INT NOT NULL CHECK (line_no > 0),
  product_id     UUID NOT NULL REFERENCES products(id),
  product_name   TEXT NOT NULL,
  volume_ml      INT,
  quantity       INT NOT NULL CHECK (quantity > 0),
  default_price  BIGINT NOT NULL CHECK (default_price >= 0),
  unit_price     BIGINT NOT NULL CHECK (unit_price >= 0),
  line_subtotal  BIGINT NOT NULL CHECK (line_subtotal = unit_price * quantity),
  discount_alloc BIGINT NOT NULL DEFAULT 0 CHECK (discount_alloc >= 0 AND discount_alloc <= line_subtotal),
  line_total     BIGINT NOT NULL CHECK (line_total = line_subtotal - discount_alloc),
  cost_total     BIGINT NOT NULL CHECK (cost_total >= 0), -- COGS recorded at sale time
  UNIQUE (sale_id, line_no)
);
CREATE INDEX sale_items_product_idx ON sale_items(product_id);

-- ---------------------------------------------------------------- debt repayments & payments
CREATE TABLE customer_payments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    UUID NOT NULL REFERENCES customers(id),
  amount         BIGINT NOT NULL CHECK (amount > 0),
  method         TEXT NOT NULL CHECK (method IN ('cash', 'mpesa', 'tigopesa', 'airtel', 'bank')),
  reference      TEXT,
  note           TEXT,
  recorded_by    UUID NOT NULL REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  reversed_at    TIMESTAMPTZ,
  reversed_by    UUID REFERENCES users(id),
  reverse_reason TEXT
);
CREATE INDEX customer_payments_customer_idx ON customer_payments(customer_id, created_at);

-- Every movement of money tied to a sale. Signed: refunds/reversals negative.
-- Balance owed on a completed sale = sales.total - SUM(payments.amount).
CREATE TABLE payments (
  id                  BIGSERIAL PRIMARY KEY,
  sale_id             UUID NOT NULL REFERENCES sales(id),
  customer_payment_id UUID REFERENCES customer_payments(id),
  kind                TEXT NOT NULL CHECK (kind IN ('sale', 'repayment', 'refund', 'repayment_reversal')),
  method              TEXT NOT NULL CHECK (method IN ('cash', 'mpesa', 'tigopesa', 'airtel', 'bank')),
  amount              BIGINT NOT NULL,
  created_by          UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind IN ('sale', 'repayment') AND amount > 0) OR (kind IN ('refund', 'repayment_reversal') AND amount < 0)),
  CHECK ((kind IN ('repayment', 'repayment_reversal')) = (customer_payment_id IS NOT NULL))
);
CREATE INDEX payments_sale_idx ON payments(sale_id);
CREATE INDEX payments_created_idx ON payments(created_at);

-- ---------------------------------------------------------------- stock ledger (append-only)
CREATE TABLE stock_movements (
  id           BIGSERIAL PRIMARY KEY,
  product_id   UUID NOT NULL REFERENCES products(id),
  kind         TEXT NOT NULL CHECK (kind IN ('opening', 'receipt', 'sale', 'void_return', 'adjustment', 'receipt_reversal')),
  qty_change   INT NOT NULL CHECK (qty_change <> 0 OR value_change <> 0),
  value_change BIGINT NOT NULL,
  qty_after    INT NOT NULL CHECK (qty_after >= 0),
  value_after  BIGINT NOT NULL CHECK (value_after >= 0),
  sale_id      UUID REFERENCES sales(id),
  receipt_id   UUID REFERENCES inventory_receipts(id),
  reason       TEXT,
  created_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_product_idx ON stock_movements(product_id, id);
CREATE INDEX stock_movements_created_idx ON stock_movements(created_at);

-- ---------------------------------------------------------------- expenses
CREATE TABLE expenses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  description  TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 200),
  category     TEXT NOT NULL CHECK (category IN ('rent', 'utilities', 'transport', 'salaries', 'advertising', 'packaging', 'other')),
  amount       BIGINT NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL,
  reference    TEXT,
  note         TEXT,
  created_by   UUID NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by   UUID REFERENCES users(id),
  updated_at   TIMESTAMPTZ,
  deleted_at   TIMESTAMPTZ,
  deleted_by   UUID REFERENCES users(id)
);
CREATE INDEX expenses_date_idx ON expenses(expense_date);

-- ---------------------------------------------------------------- audit & backups
CREATE TABLE audit_events (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    UUID REFERENCES users(id),
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  summary     TEXT NOT NULL,
  data        JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  undone_at   TIMESTAMPTZ,
  undone_by   UUID REFERENCES users(id)
);
CREATE INDEX audit_events_created_idx ON audit_events(created_at DESC);

CREATE TABLE backups (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       TEXT NOT NULL CHECK (kind IN ('manual', 'auto_pre_restore', 'auto_pre_clear')),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  size_bytes INT NOT NULL,
  payload    JSONB NOT NULL
);

-- ---------------------------------------------------------------- append-only guards
-- Historical ledgers cannot be modified or deleted. The only exception is the
-- owner-confirmed purge (clear data / restore), which sets salu.allow_purge
-- for the duration of its transaction.
CREATE FUNCTION salu_block_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('salu.allow_purge', true), '') = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'append-only table %: % not allowed', TG_TABLE_NAME, TG_OP USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER stock_movements_append_only BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION salu_block_mutation();
CREATE TRIGGER payments_append_only BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION salu_block_mutation();
CREATE TRIGGER sale_items_append_only BEFORE UPDATE OR DELETE ON sale_items
  FOR EACH ROW EXECUTE FUNCTION salu_block_mutation();
CREATE TRIGGER sales_no_delete BEFORE DELETE ON sales
  FOR EACH ROW EXECUTE FUNCTION salu_block_mutation();
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION salu_block_mutation();

-- Sales may only change by being voided (once); financial columns are frozen.
CREATE FUNCTION salu_sales_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('salu.allow_purge', true), '') = 'on' THEN RETURN NEW; END IF;
  IF OLD.status = 'voided' THEN
    RAISE EXCEPTION 'sale % is already voided', OLD.receipt_no USING ERRCODE = 'P0001';
  END IF;
  IF NEW.receipt_no IS DISTINCT FROM OLD.receipt_no OR NEW.total IS DISTINCT FROM OLD.total
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal OR NEW.discount IS DISTINCT FROM OLD.discount
     OR NEW.cost_total IS DISTINCT FROM OLD.cost_total OR NEW.paid_at_sale IS DISTINCT FROM OLD.paid_at_sale
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.cashier_id IS DISTINCT FROM OLD.cashier_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'completed sales are immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sales_guard BEFORE UPDATE ON sales FOR EACH ROW EXECUTE FUNCTION salu_sales_guard();
