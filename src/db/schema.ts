/** The 11 tables. This is real PostgreSQL, running inside the browser through PGlite. */
export const SCHEMA = `
CREATE TABLE vendors (
  vendor_id text PRIMARY KEY,
  legal_name text NOT NULL,
  gstin text NOT NULL UNIQUE,
  billing_email text NOT NULL,
  contact_phone text NOT NULL,
  bank_account text NOT NULL,
  bank_ifsc text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','INACTIVE'))
);
CREATE TABLE purchase_orders (
  po_id text PRIMARY KEY,
  vendor_id text NOT NULL REFERENCES vendors,
  po_date date NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('DRAFT','OPEN','CLOSED','CANCELLED'))
);
CREATE TABLE po_line_items (
  po_line_id text PRIMARY KEY,
  po_id text NOT NULL REFERENCES purchase_orders,
  item_code text,
  description text NOT NULL,
  quantity_ordered numeric(12,3) NOT NULL,
  cancelled_quantity numeric(12,3) NOT NULL DEFAULT 0,
  unit_of_measure text NOT NULL,
  unit_price numeric(14,2) NOT NULL
);
CREATE TABLE goods_receipts (
  po_line_id text PRIMARY KEY REFERENCES po_line_items,
  quantity_accepted numeric(12,3) NOT NULL,
  last_updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE invoices (
  invoice_id serial PRIMARY KEY,
  vendor_id text REFERENCES vendors,
  vendor_invoice_number text,
  clean_invoice_number text,
  invoice_date date,
  currency text,
  po_references text[] NOT NULL DEFAULT '{}',
  printed_bank_account text,
  printed_bank_ifsc text,
  discount_total numeric(14,2),
  other_charges numeric(14,2),
  tax_total numeric(14,2),
  invoice_total numeric(14,2),
  calculated_total numeric(14,2),
  prices_include_tax boolean NOT NULL DEFAULT false,
  approved_amount numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'PROCESSING'
    CHECK (status IN ('PROCESSING','APPROVED','PARTIALLY_APPROVED','ON_HOLD','REJECTED')),
  decision jsonb,
  extracted_data jsonb,
  corrections jsonb NOT NULL DEFAULT '{}',
  file_name text,
  file_type text,
  file_data bytea,
  file_hash text,
  is_sample_history boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL DEFAULT now()
);
-- Last line of defence against paying twice: one approved invoice per vendor and number.
CREATE UNIQUE INDEX one_approved_invoice_per_number ON invoices (vendor_id, clean_invoice_number)
  WHERE status IN ('APPROVED','PARTIALLY_APPROVED');
CREATE TABLE invoice_line_items (
  invoice_line_id serial PRIMARY KEY,
  invoice_id int NOT NULL REFERENCES invoices ON DELETE CASCADE,
  line_no int NOT NULL,
  po_reference text,
  item_code text,
  description text NOT NULL,
  quantity numeric(12,3),
  unit_of_measure text,
  unit_price numeric(14,2),
  line_discount numeric(14,2) NOT NULL DEFAULT 0,
  line_total numeric(14,2),
  net_unit_price numeric(14,2) -- without tax, which is what gets compared with the PO
);
-- The allocation table: which invoice line uses up which PO line, and how much of it.
CREATE TABLE invoice_line_po_matches (
  match_id serial PRIMARY KEY,
  invoice_line_id int NOT NULL REFERENCES invoice_line_items ON DELETE CASCADE,
  po_line_id text NOT NULL REFERENCES po_line_items,
  matched_quantity numeric(12,3) NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','ON_HOLD','REJECTED')),
  match_method text NOT NULL CHECK (match_method IN ('ITEM_CODE','SAME_WORDS','MODEL_NUMBER','AI','MANUAL')),
  evidence text NOT NULL
);
CREATE TABLE runs (
  run_id serial PRIMARY KEY,
  invoice_id int NOT NULL REFERENCES invoices ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','COMPLETED','FAILED')),
  rules_snapshot jsonb NOT NULL,
  decision jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE TABLE run_steps (
  run_step_id serial PRIMARY KEY,
  run_id int NOT NULL REFERENCES runs ON DELETE CASCADE,
  step int NOT NULL,
  status text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','PASSED','NOTE','PROBLEM','NOT_RUN')),
  summary text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '[]',
  milliseconds int,
  UNIQUE (run_id, step)
);
CREATE TABLE exceptions (
  exception_id serial PRIMARY KEY,
  invoice_id int NOT NULL REFERENCES invoices ON DELETE CASCADE,
  po_reference text,
  line_no int,
  rule_id text NOT NULL,
  description text NOT NULL,
  amount_at_issue numeric(14,2),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  resolution text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_logs (
  audit_id serial PRIMARY KEY,
  invoice_id int,
  action text NOT NULL,
  actor text NOT NULL DEFAULT 'SYSTEM',
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
`

/** Same order as above: parents before children. */
export const TABLES = [
  'vendors', 'purchase_orders', 'po_line_items', 'goods_receipts', 'invoices', 'invoice_line_items',
  'invoice_line_po_matches', 'runs', 'run_steps', 'exceptions', 'audit_logs',
] as const
export type TableName = (typeof TABLES)[number]

/** For databases created before these columns existed. Uploads already in the browser are kept. */
export const UPGRADE = `
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS prices_include_tax boolean NOT NULL DEFAULT false;
ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS net_unit_price numeric(14,2);
`
