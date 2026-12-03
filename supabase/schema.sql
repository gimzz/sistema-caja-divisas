-- ============================================================================
-- Cash & Foreign Exchange Management System (USD Cash / VES Bank)
-- Target Platform: PostgreSQL 15+ / Supabase
-- Normalization: 3NF | Financial Precision: NUMERIC(14, 2) & NUMERIC(14, 4)
-- Security: Row Level Security (RLS) restricted strictly to authenticated users
-- Idempotent: Safe to run on both fresh databases and existing installations
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ============================================================================
-- 2. Tables (3NF) + Idempotent Schema Migrations
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40) NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_customers_full_name_not_empty CHECK (LENGTH(TRIM(full_name)) > 0)
);

CREATE TABLE IF NOT EXISTS public.exchange_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  currency_code VARCHAR(10) NOT NULL,
  rate_value NUMERIC(14, 4) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_exchange_rates_currency_code CHECK (currency_code IN ('EUR', 'USDT')),
  CONSTRAINT chk_exchange_rates_value_positive CHECK (rate_value > 0)
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  transaction_type VARCHAR(20) NOT NULL,
  payment_method VARCHAR(20) NOT NULL,
  amount_usd NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  amount_ves NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  change_usd NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  change_ves NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  applied_rate_id UUID NULL REFERENCES public.exchange_rates(id) ON DELETE SET NULL,
  description TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_transactions_payment_method CHECK (
    payment_method IN ('USD_CASH', 'VES_BANK', 'MIXED')
  ),
  CONSTRAINT chk_transactions_amount_usd_non_negative CHECK (amount_usd >= 0),
  CONSTRAINT chk_transactions_amount_ves_non_negative CHECK (amount_ves >= 0),
  CONSTRAINT chk_transactions_has_nonzero_amount CHECK (amount_usd > 0 OR amount_ves > 0)
);

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS change_usd NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS change_ves NUMERIC(14, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS category_name VARCHAR(80) NULL;

-- Drop old type constraint first, migrate legacy rows into INCOME, then enforce unified constraint
ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_type;

UPDATE public.transactions
SET transaction_type = 'INCOME'
WHERE transaction_type NOT IN ('SALE', 'INCOME', 'USD_PURCHASE', 'USD_SALE', 'EXPENSE', 'CASH_OUT');

ALTER TABLE public.transactions
  ADD CONSTRAINT chk_transactions_type CHECK (
    transaction_type IN (
      'SALE',
      'INCOME',
      'USD_PURCHASE',
      'USD_SALE',
      'EXPENSE',
      'CASH_OUT'
    )
  );

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_change_usd_non_negative;

ALTER TABLE public.transactions
  ADD CONSTRAINT chk_transactions_change_usd_non_negative CHECK (change_usd >= 0);

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_change_ves_non_negative;

ALTER TABLE public.transactions
  ADD CONSTRAINT chk_transactions_change_ves_non_negative CHECK (change_ves >= 0);

CREATE TABLE IF NOT EXISTS public.banknotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  spent_transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  serial_number VARCHAR(30) NOT NULL,
  denomination INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'IN_HAND',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_banknotes_serial_normalized CHECK (
    serial_number = UPPER(TRIM(serial_number)) AND LENGTH(serial_number) > 0
  ),
  CONSTRAINT chk_banknotes_denomination CHECK (
    denomination IN (1, 2, 5, 10, 20, 50, 100)
  ),
  CONSTRAINT chk_banknotes_status CHECK (
    status IN ('IN_HAND', 'SPENT', 'COUNTERFEIT')
  )
);

ALTER TABLE public.banknotes
  ADD COLUMN IF NOT EXISTS spent_transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL;

-- Categories for Income & Expense classification
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind VARCHAR(10) NOT NULL,
  name VARCHAR(80) NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_categories_kind CHECK (kind IN ('INCOME', 'EXPENSE')),
  CONSTRAINT chk_categories_name_not_empty CHECK (LENGTH(TRIM(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_kind_name_lower
  ON public.categories (kind, LOWER(name));

INSERT INTO public.categories (kind, name, is_system)
VALUES
  ('INCOME', 'Venta', TRUE),
  ('INCOME', 'Ingreso de capital / base', TRUE),
  ('INCOME', 'Cobro de fiado', TRUE),
  ('INCOME', 'Otro ingreso', TRUE),
  ('EXPENSE', 'Salario', TRUE),
  ('EXPENSE', 'Proveedor / Mercancía', TRUE),
  ('EXPENSE', 'Gasto operativo', TRUE),
  ('EXPENSE', 'Servicios', TRUE),
  ('EXPENSE', 'Retiro de efectivo', TRUE),
  ('EXPENSE', 'Otro egreso', TRUE)
ON CONFLICT (kind, LOWER(name)) DO NOTHING;

-- Credits / Fiados (Receivables with Single Payment or Installment Plans)
CREATE TABLE IF NOT EXISTS public.credits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  currency VARCHAR(3) NOT NULL,
  principal_amount NUMERIC(14, 2) NOT NULL,
  paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  reference_currency_code VARCHAR(10) NOT NULL DEFAULT 'USDT',
  initial_rate NUMERIC(14, 4) NOT NULL,
  payment_plan VARCHAR(20) NOT NULL DEFAULT 'SINGLE',
  installment_count INT NOT NULL DEFAULT 1,
  frequency_days INT NOT NULL DEFAULT 0,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  first_due_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reason TEXT NOT NULL,
  notes TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_credits_currency CHECK (currency IN ('USD', 'VES')),
  CONSTRAINT chk_credits_principal_positive CHECK (principal_amount > 0),
  CONSTRAINT chk_credits_paid_non_negative CHECK (paid_amount >= 0),
  CONSTRAINT chk_credits_ref_currency CHECK (reference_currency_code IN ('USDT', 'EUR', 'CUSTOM')),
  CONSTRAINT chk_credits_initial_rate_positive CHECK (initial_rate > 0),
  CONSTRAINT chk_credits_payment_plan CHECK (payment_plan IN ('SINGLE', 'INSTALLMENTS')),
  CONSTRAINT chk_credits_installment_count CHECK (installment_count >= 1 AND installment_count <= 60),
  CONSTRAINT chk_credits_frequency_days CHECK (frequency_days IN (0, 7, 15, 30)),
  CONSTRAINT chk_credits_status CHECK (status IN ('OPEN', 'PARTIAL', 'PAID', 'CANCELLED'))
);

CREATE TABLE IF NOT EXISTS public.credit_installments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_id UUID NOT NULL REFERENCES public.credits(id) ON DELETE CASCADE,
  installment_number INT NOT NULL,
  due_date DATE NOT NULL,
  expected_amount NUMERIC(14, 2) NOT NULL,
  paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  paid_at TIMESTAMPTZ NULL,
  applied_rate NUMERIC(14, 4) NULL,
  CONSTRAINT chk_credit_installments_number CHECK (installment_number >= 1),
  CONSTRAINT chk_credit_installments_expected_positive CHECK (expected_amount > 0),
  CONSTRAINT chk_credit_installments_paid_non_negative CHECK (paid_amount >= 0),
  CONSTRAINT chk_credit_installments_status CHECK (status IN ('PENDING', 'PARTIAL', 'PAID')),
  CONSTRAINT uq_credit_installments_number UNIQUE (credit_id, installment_number)
);

CREATE TABLE IF NOT EXISTS public.credit_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_id UUID NOT NULL REFERENCES public.credits(id) ON DELETE CASCADE,
  installment_id UUID NULL REFERENCES public.credit_installments(id) ON DELETE SET NULL,
  transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
  payment_method VARCHAR(20) NOT NULL,
  amount_credit_currency NUMERIC(14, 2) NOT NULL,
  amount_usd NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  amount_ves NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  applied_rate NUMERIC(14, 4) NOT NULL,
  rate_source VARCHAR(10) NOT NULL DEFAULT 'USDT',
  notes TEXT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_credit_payments_method CHECK (payment_method IN ('USD_CASH', 'VES_BANK')),
  CONSTRAINT chk_credit_payments_amount_positive CHECK (amount_credit_currency > 0),
  CONSTRAINT chk_credit_payments_rate_positive CHECK (applied_rate > 0),
  CONSTRAINT chk_credit_payments_rate_source CHECK (rate_source IN ('USDT', 'EUR', 'CUSTOM'))
);

CREATE INDEX IF NOT EXISTS idx_credits_customer_status
  ON public.credits (customer_id, status);

CREATE INDEX IF NOT EXISTS idx_credits_status_issued
  ON public.credits (status, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_credit_installments_credit_due
  ON public.credit_installments (credit_id, due_date ASC);

CREATE INDEX IF NOT EXISTS idx_credit_payments_credit_paid
  ON public.credit_payments (credit_id, paid_at ASC);

-- ============================================================================
-- 3. Indexes
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_customers_full_name_lower
  ON public.customers (LOWER(full_name));

CREATE INDEX IF NOT EXISTS idx_exchange_rates_currency_recorded
  ON public.exchange_rates (currency_code, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_type_created
  ON public.transactions (transaction_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_created_at
  ON public.transactions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_customer_id
  ON public.transactions (customer_id);

CREATE INDEX IF NOT EXISTS idx_banknotes_serial_number
  ON public.banknotes (serial_number);

CREATE INDEX IF NOT EXISTS idx_banknotes_serial_number_trgm
  ON public.banknotes USING GIN (serial_number gin_trgm_ops);

CREATE UNIQUE INDEX IF NOT EXISTS idx_banknotes_unique_in_hand_serial
  ON public.banknotes (serial_number)
  WHERE status = 'IN_HAND';

CREATE INDEX IF NOT EXISTS idx_banknotes_status_denomination
  ON public.banknotes (status, denomination);

CREATE INDEX IF NOT EXISTS idx_banknotes_customer_id
  ON public.banknotes (customer_id);

CREATE INDEX IF NOT EXISTS idx_banknotes_transaction_id
  ON public.banknotes (transaction_id);

CREATE INDEX IF NOT EXISTS idx_banknotes_spent_transaction_id
  ON public.banknotes (spent_transaction_id);

-- ============================================================================
-- 4. Normalization & Timestamp Triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_normalize_banknote_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.serial_number := UPPER(TRIM(NEW.serial_number));
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_banknotes_normalize ON public.banknotes;
CREATE TRIGGER trg_banknotes_normalize
  BEFORE INSERT OR UPDATE ON public.banknotes
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_normalize_banknote_fields();

CREATE OR REPLACE FUNCTION public.fn_normalize_customer_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.full_name := TRIM(NEW.full_name);
  IF NEW.phone IS NOT NULL THEN
    NEW.phone := NULLIF(TRIM(NEW.phone), '');
  END IF;
  IF NEW.notes IS NOT NULL THEN
    NEW.notes := NULLIF(TRIM(NEW.notes), '');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_normalize ON public.customers;
CREATE TRIGGER trg_customers_normalize
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_normalize_customer_fields();

-- ============================================================================
-- 5. Analytical View: vw_account_summary (Unified Inflows, Outflows & Transfers)
-- ============================================================================

DROP VIEW IF EXISTS public.vw_account_summary;

CREATE VIEW public.vw_account_summary
WITH (security_invoker = true)
AS
WITH cash_stats AS (
  SELECT
    COALESCE(SUM(CASE WHEN status = 'IN_HAND' THEN denomination ELSE 0 END), 0)::NUMERIC(14, 2) AS tracked_usd_cash_balance,
    COUNT(*) FILTER (WHERE status = 'IN_HAND')::INT AS total_banknotes_in_hand,
    COUNT(*) FILTER (WHERE status = 'COUNTERFEIT')::INT AS counterfeit_banknotes_count,
    COUNT(*) FILTER (WHERE status = 'IN_HAND' AND denomination = 1)::INT AS denom_1_count,
    COUNT(*) FILTER (WHERE status = 'IN_HAND' AND denomination = 2)::INT AS denom_2_count,
    COUNT(*) FILTER (WHERE status = 'IN_HAND' AND denomination = 5)::INT AS denom_5_count,
    COUNT(*) FILTER (WHERE status = 'IN_HAND' AND denomination = 10)::INT AS denom_10_count,
    COUNT(*) FILTER (WHERE status = 'IN_HAND' AND denomination = 20)::INT AS denom_20_count,
    COUNT(*) FILTER (WHERE status = 'IN_HAND' AND denomination = 50)::INT AS denom_50_count,
    COUNT(*) FILTER (WHERE status = 'IN_HAND' AND denomination = 100)::INT AS denom_100_count
  FROM public.banknotes
),
tx_in_notes AS (
  SELECT transaction_id, COALESCE(SUM(denomination), 0)::NUMERIC(14, 2) AS total_in_notes
  FROM public.banknotes
  GROUP BY transaction_id
),
tx_out_notes AS (
  SELECT spent_transaction_id AS transaction_id, COALESCE(SUM(denomination), 0)::NUMERIC(14, 2) AS total_out_notes
  FROM public.banknotes
  WHERE spent_transaction_id IS NOT NULL
  GROUP BY spent_transaction_id
),
untracked_usd_stats AS (
  SELECT
    COALESCE(SUM(
      CASE
        WHEN t.transaction_type IN ('SALE', 'INCOME', 'USD_PURCHASE')
          THEN (t.amount_usd - COALESCE(in_n.total_in_notes, 0.00))
             - CASE WHEN t.change_usd > 0 THEN GREATEST(t.change_usd - COALESCE(out_n.total_out_notes, 0.00), 0.00) ELSE 0.00 END
        WHEN t.transaction_type = 'USD_SALE'
          THEN -GREATEST(t.amount_usd - COALESCE(out_n.total_out_notes, 0.00), 0.00)
             + GREATEST(t.change_usd - COALESCE(in_n.total_in_notes, 0.00), 0.00)
        WHEN t.transaction_type IN ('EXPENSE', 'CASH_OUT')
          THEN COALESCE(out_n.total_out_notes, 0.00) - COALESCE(in_n.total_in_notes, 0.00) - t.amount_usd
        ELSE 0.00
      END
    ), 0.00)::NUMERIC(14, 2) AS untracked_usd_cash_balance
  FROM public.transactions t
  LEFT JOIN tx_in_notes in_n ON in_n.transaction_id = t.id
  LEFT JOIN tx_out_notes out_n ON out_n.transaction_id = t.id
),
bank_stats AS (
  SELECT
    COALESCE(SUM(
      CASE
        WHEN transaction_type IN ('SALE', 'INCOME', 'USD_SALE') THEN amount_ves - change_ves
        WHEN transaction_type IN ('USD_PURCHASE', 'EXPENSE', 'CASH_OUT') THEN -amount_ves - change_ves
        ELSE 0.00
      END
    ), 0.00)::NUMERIC(14, 2) AS bank_balance_ves
  FROM public.transactions
),
latest_eur AS (
  SELECT id, rate_value, recorded_at
  FROM public.exchange_rates
  WHERE currency_code = 'EUR'
  ORDER BY recorded_at DESC
  LIMIT 1
),
latest_usdt AS (
  SELECT id, rate_value, recorded_at
  FROM public.exchange_rates
  WHERE currency_code = 'USDT'
  ORDER BY recorded_at DESC
  LIMIT 1
)
SELECT
  (cs.tracked_usd_cash_balance + us.untracked_usd_cash_balance)::NUMERIC(14, 2) AS usd_cash_balance,
  cs.tracked_usd_cash_balance,
  us.untracked_usd_cash_balance,
  cs.total_banknotes_in_hand,
  cs.counterfeit_banknotes_count,
  jsonb_build_object(
    '1', cs.denom_1_count,
    '2', cs.denom_2_count,
    '5', cs.denom_5_count,
    '10', cs.denom_10_count,
    '20', cs.denom_20_count,
    '50', cs.denom_50_count,
    '100', cs.denom_100_count
  ) AS denomination_breakdown,
  bs.bank_balance_ves,
  eur.id AS latest_eur_rate_id,
  eur.rate_value AS latest_eur_rate,
  eur.recorded_at AS latest_eur_recorded_at,
  usdt.id AS latest_usdt_rate_id,
  usdt.rate_value AS latest_usdt_rate,
  usdt.recorded_at AS latest_usdt_recorded_at
FROM cash_stats cs
CROSS JOIN untracked_usd_stats us
CROSS JOIN bank_stats bs
LEFT JOIN latest_eur eur ON TRUE
LEFT JOIN latest_usdt usdt ON TRUE;

-- ============================================================================
-- 6. Atomic Transactional RPC Functions (sp_*)
-- ============================================================================

-- Drop ANY historical overloads of our RPC functions so PostgREST never sees ambiguous or stale signatures
DO $$
DECLARE
  v_func RECORD;
BEGIN
  FOR v_func IN
    SELECT p.oid::regprocedure AS proc_signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'sp_register_opening_balance',
        'sp_register_sale',
        'sp_register_usd_purchase',
        'sp_register_usd_sale',
        'sp_register_cash_out',
        'sp_update_transaction',
        'sp_delete_transaction',
        'sp_update_banknote',
        'sp_delete_banknote',
        'sp_create_credit',
        'sp_register_credit_payment'
      )
  LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || v_func.proc_signature || ' CASCADE';
  END LOOP;
END $$;

-- 6.1 sp_register_sale (unified inflow handler for SALE and INCOME with custom date)
CREATE OR REPLACE FUNCTION public.sp_register_sale(
  p_payment_method VARCHAR,
  p_amount_usd NUMERIC(14, 2) DEFAULT 0.00,
  p_amount_ves NUMERIC(14, 2) DEFAULT 0.00,
  p_customer_id UUID DEFAULT NULL,
  p_customer_full_name VARCHAR DEFAULT NULL,
  p_customer_phone VARCHAR DEFAULT NULL,
  p_customer_notes TEXT DEFAULT NULL,
  p_applied_rate_id UUID DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_banknotes JSONB DEFAULT '[]'::JSONB,
  p_change_usd NUMERIC(14, 2) DEFAULT 0.00,
  p_change_ves NUMERIC(14, 2) DEFAULT 0.00,
  p_change_banknote_ids UUID[] DEFAULT ARRAY[]::UUID[],
  p_transaction_type VARCHAR DEFAULT 'SALE',
  p_created_at TIMESTAMPTZ DEFAULT NULL,
  p_category_name VARCHAR DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_customer_id UUID;
  v_note_customer_id UUID;
  v_system_origin_name VARCHAR(150);
  v_is_capital_base BOOLEAN := FALSE;
  v_transaction_id UUID;
  v_tx_timestamp TIMESTAMPTZ := COALESCE(p_created_at, NOW());
  v_banknotes_count INT := 0;
  v_banknotes_sum NUMERIC(14, 2) := 0.00;
  v_distinct_serials_count INT := 0;
  v_change_notes_count INT := 0;
  v_change_notes_sum NUMERIC(14, 2) := 0.00;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_transaction_type NOT IN ('SALE', 'INCOME') THEN
    RAISE EXCEPTION 'Invalid transaction_type: %', p_transaction_type;
  END IF;

  IF p_payment_method NOT IN ('USD_CASH', 'VES_BANK', 'MIXED') THEN
    RAISE EXCEPTION 'Invalid payment_method: %', p_payment_method;
  END IF;

  IF p_amount_usd IS NULL OR p_amount_usd < 0 OR p_amount_ves IS NULL OR p_amount_ves < 0 THEN
    RAISE EXCEPTION 'Amounts must be non-negative';
  END IF;

  IF p_change_usd IS NULL OR p_change_usd < 0 OR p_change_ves IS NULL OR p_change_ves < 0 THEN
    RAISE EXCEPTION 'Change amounts must be non-negative';
  END IF;

  IF p_payment_method = 'USD_CASH' AND (p_amount_usd <= 0 OR p_amount_ves <> 0) THEN
    RAISE EXCEPTION 'USD_CASH transaction requires amount_usd > 0 and amount_ves = 0';
  END IF;

  IF p_payment_method = 'VES_BANK' AND (p_amount_ves <= 0 OR p_amount_usd <> 0) THEN
    RAISE EXCEPTION 'VES_BANK transaction requires amount_ves > 0 and amount_usd = 0';
  END IF;

  IF p_payment_method = 'MIXED' AND (p_amount_usd <= 0 OR p_amount_ves <= 0) THEN
    RAISE EXCEPTION 'MIXED transaction requires both amount_usd > 0 and amount_ves > 0';
  END IF;

  IF p_applied_rate_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.exchange_rates WHERE id = p_applied_rate_id) THEN
      RAISE EXCEPTION 'Referenced exchange rate does not exist';
    END IF;
  END IF;

  IF p_banknotes IS NULL THEN
    p_banknotes := '[]'::JSONB;
  END IF;

  IF jsonb_typeof(p_banknotes) <> 'array' THEN
    RAISE EXCEPTION 'p_banknotes must be a JSONB array';
  END IF;

  v_banknotes_count := jsonb_array_length(p_banknotes);
  v_is_capital_base := LOWER(COALESCE(p_category_name, '')) LIKE '%capital%'
                    OR LOWER(COALESCE(p_category_name, '')) LIKE '%base%';

  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_customer_id
    FROM public.customers
    WHERE id = p_customer_id;

    IF v_customer_id IS NULL THEN
      RAISE EXCEPTION 'Customer not found for id %', p_customer_id;
    END IF;
  ELSIF p_customer_full_name IS NOT NULL AND LENGTH(TRIM(p_customer_full_name)) > 0 THEN
    INSERT INTO public.customers (full_name, phone, notes)
    VALUES (TRIM(p_customer_full_name), NULLIF(TRIM(p_customer_phone), ''), NULLIF(TRIM(p_customer_notes), ''))
    RETURNING id INTO v_customer_id;
  ELSIF p_transaction_type = 'SALE' THEN
    RAISE EXCEPTION 'A customer is required to register a sale';
  END IF;

  IF p_amount_usd > 0 THEN
    IF (p_transaction_type = 'SALE' OR v_is_capital_base) AND v_banknotes_count = 0 THEN
      RAISE EXCEPTION 'At least one banknote serial is required when amount_usd > 0';
    END IF;

    IF v_banknotes_count > 0 THEN
      SELECT
        COALESCE(SUM(b.denomination), 0)::NUMERIC(14, 2),
        COUNT(DISTINCT UPPER(TRIM(b.serial_number)))
      INTO v_banknotes_sum, v_distinct_serials_count
      FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT);

      IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT)
        WHERE b.serial_number IS NULL
           OR LENGTH(TRIM(b.serial_number)) = 0
           OR LENGTH(TRIM(b.serial_number)) > 30
           OR b.denomination IS NULL
           OR b.denomination NOT IN (1, 2, 5, 10, 20, 50, 100)
      ) THEN
        RAISE EXCEPTION 'One or more banknotes have an invalid serial_number or denomination';
      END IF;

      IF v_distinct_serials_count <> v_banknotes_count THEN
        RAISE EXCEPTION 'Duplicate banknote serial numbers detected in the same sale';
      END IF;

      IF (p_transaction_type = 'SALE' OR v_is_capital_base) AND v_banknotes_sum <> p_amount_usd THEN
        RAISE EXCEPTION 'Sum of banknote denominations (%) does not match amount_usd (%)', v_banknotes_sum, p_amount_usd;
      END IF;

      IF p_transaction_type = 'INCOME' AND NOT v_is_capital_base AND v_banknotes_sum > p_amount_usd THEN
        RAISE EXCEPTION 'Sum of banknote denominations (%) exceeds amount_usd (%)', v_banknotes_sum, p_amount_usd;
      END IF;
    END IF;
  ELSE
    IF v_banknotes_count > 0 THEN
      RAISE EXCEPTION 'Banknotes cannot be attached to a transaction with amount_usd = 0';
    END IF;
  END IF;

  -- Resolve banknote traceability origin when no customer was provided (e.g. Capital / Base de Caja)
  v_note_customer_id := v_customer_id;
  IF v_banknotes_count > 0 AND v_note_customer_id IS NULL THEN
    v_system_origin_name := CASE WHEN v_is_capital_base THEN 'Capital / Base de Caja' ELSE 'Ingreso Directo a Caja' END;
    SELECT id INTO v_note_customer_id
    FROM public.customers
    WHERE LOWER(full_name) = LOWER(v_system_origin_name)
    LIMIT 1;

    IF v_note_customer_id IS NULL THEN
      INSERT INTO public.customers (full_name, notes)
      VALUES (v_system_origin_name, 'Origen automático para billetes USD ingresados sin cliente')
      RETURNING id INTO v_note_customer_id;
    END IF;
  END IF;

  IF p_change_banknote_ids IS NOT NULL AND array_length(p_change_banknote_ids, 1) IS NOT NULL THEN
    SELECT COUNT(*), COALESCE(SUM(denomination), 0)::NUMERIC(14, 2)
    INTO v_change_notes_count, v_change_notes_sum
    FROM public.banknotes
    WHERE id = ANY(p_change_banknote_ids)
      AND status = 'IN_HAND';

    IF v_change_notes_count <> array_length(p_change_banknote_ids, 1) THEN
      RAISE EXCEPTION 'One or more selected change banknotes are not currently IN_HAND';
    END IF;

    IF v_change_notes_sum > p_change_usd THEN
      RAISE EXCEPTION 'Sum of selected change banknotes (%) exceeds change_usd (%)', v_change_notes_sum, p_change_usd;
    END IF;
  END IF;

  INSERT INTO public.transactions (
    customer_id,
    transaction_type,
    payment_method,
    amount_usd,
    amount_ves,
    change_usd,
    change_ves,
    applied_rate_id,
    description,
    category_name,
    created_at
  )
  VALUES (
    v_customer_id,
    p_transaction_type,
    p_payment_method,
    p_amount_usd,
    p_amount_ves,
    p_change_usd,
    p_change_ves,
    p_applied_rate_id,
    NULLIF(TRIM(p_description), ''),
    NULLIF(TRIM(p_category_name), ''),
    v_tx_timestamp
  )
  RETURNING id INTO v_transaction_id;

  IF v_banknotes_count > 0 THEN
    INSERT INTO public.banknotes (
      transaction_id,
      customer_id,
      serial_number,
      denomination,
      status,
      received_at
    )
    SELECT
      v_transaction_id,
      v_note_customer_id,
      UPPER(TRIM(b.serial_number)),
      b.denomination,
      'IN_HAND',
      v_tx_timestamp
    FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT);
  END IF;

  IF v_change_notes_count > 0 THEN
    UPDATE public.banknotes
    SET status = 'SPENT',
        spent_transaction_id = v_transaction_id
    WHERE id = ANY(p_change_banknote_ids)
      AND status = 'IN_HAND';
  END IF;

  RETURN jsonb_build_object(
    'transaction_id', v_transaction_id,
    'transaction_type', p_transaction_type,
    'customer_id', v_customer_id,
    'payment_method', p_payment_method,
    'amount_usd', p_amount_usd,
    'amount_ves', p_amount_ves,
    'change_usd', p_change_usd,
    'change_ves', p_change_ves,
    'banknotes_inserted', v_banknotes_count,
    'change_banknotes_spent', v_change_notes_count,
    'created_at', v_tx_timestamp
  );
END;
$$;

-- 6.2 sp_register_usd_purchase (Transfer: Banco Bs.D -> Efectivo USD, with optional change/vuelto)
CREATE OR REPLACE FUNCTION public.sp_register_usd_purchase(
  p_amount_ves NUMERIC(14, 2),
  p_amount_usd NUMERIC(14, 2),
  p_applied_rate_id UUID DEFAULT NULL,
  p_currency_code VARCHAR DEFAULT NULL,
  p_rate_value NUMERIC(14, 4) DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_supplier_full_name VARCHAR DEFAULT NULL,
  p_supplier_phone VARCHAR DEFAULT NULL,
  p_supplier_notes TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_banknotes JSONB DEFAULT '[]'::JSONB,
  p_allow_negative_balance BOOLEAN DEFAULT FALSE,
  p_created_at TIMESTAMPTZ DEFAULT NULL,
  p_change_usd NUMERIC(14, 2) DEFAULT 0.00,
  p_change_ves NUMERIC(14, 2) DEFAULT 0.00,
  p_change_banknote_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_customer_id UUID;
  v_applied_rate_id UUID;
  v_transaction_id UUID;
  v_tx_timestamp TIMESTAMPTZ := COALESCE(p_created_at, NOW());
  v_current_ves_balance NUMERIC(14, 2) := 0.00;
  v_banknotes_count INT := 0;
  v_banknotes_sum NUMERIC(14, 2) := 0.00;
  v_distinct_serials_count INT := 0;
  v_change_notes_count INT := 0;
  v_change_notes_sum NUMERIC(14, 2) := 0.00;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_amount_ves IS NULL OR p_amount_ves <= 0 THEN
    RAISE EXCEPTION 'amount_ves must be greater than 0';
  END IF;

  IF p_amount_usd IS NULL OR p_amount_usd <= 0 THEN
    RAISE EXCEPTION 'amount_usd must be greater than 0';
  END IF;

  IF p_change_usd IS NULL OR p_change_usd < 0 OR p_change_ves IS NULL OR p_change_ves < 0 THEN
    RAISE EXCEPTION 'Change amounts must be non-negative';
  END IF;

  IF p_change_usd >= p_amount_usd THEN
    RAISE EXCEPTION 'Change in USD cannot be greater than or equal to gross USD received';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ves_bank_balance_lock'));

  SELECT bank_balance_ves
  INTO v_current_ves_balance
  FROM public.vw_account_summary;

  IF NOT p_allow_negative_balance AND v_current_ves_balance < (p_amount_ves + p_change_ves) THEN
    RAISE EXCEPTION 'Insufficient VES bank balance (available: %, requested: %)', v_current_ves_balance, (p_amount_ves + p_change_ves);
  END IF;

  IF p_applied_rate_id IS NOT NULL THEN
    SELECT id INTO v_applied_rate_id
    FROM public.exchange_rates
    WHERE id = p_applied_rate_id;

    IF v_applied_rate_id IS NULL THEN
      RAISE EXCEPTION 'Referenced exchange rate does not exist';
    END IF;
  ELSIF p_currency_code IS NOT NULL AND p_rate_value IS NOT NULL THEN
    IF p_currency_code NOT IN ('EUR', 'USDT') THEN
      RAISE EXCEPTION 'Invalid currency_code: %', p_currency_code;
    END IF;
    IF p_rate_value <= 0 THEN
      RAISE EXCEPTION 'rate_value must be greater than 0';
    END IF;

    INSERT INTO public.exchange_rates (currency_code, rate_value, recorded_at)
    VALUES (p_currency_code, p_rate_value, v_tx_timestamp)
    RETURNING id INTO v_applied_rate_id;
  ELSIF p_currency_code IS NOT NULL THEN
    IF p_currency_code NOT IN ('EUR', 'USDT') THEN
      RAISE EXCEPTION 'Invalid currency_code: %', p_currency_code;
    END IF;

    SELECT id INTO v_applied_rate_id
    FROM public.exchange_rates
    WHERE currency_code = p_currency_code
    ORDER BY recorded_at DESC
    LIMIT 1;
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_customer_id
    FROM public.customers
    WHERE id = p_customer_id;

    IF v_customer_id IS NULL THEN
      RAISE EXCEPTION 'Supplier customer record not found for id %', p_customer_id;
    END IF;
  ELSIF p_supplier_full_name IS NOT NULL AND LENGTH(TRIM(p_supplier_full_name)) > 0 THEN
    INSERT INTO public.customers (full_name, phone, notes)
    VALUES (TRIM(p_supplier_full_name), NULLIF(TRIM(p_supplier_phone), ''), NULLIF(TRIM(p_supplier_notes), ''))
    RETURNING id INTO v_customer_id;
  ELSE
    RAISE EXCEPTION 'A supplier/exchanger customer is required to register purchased banknotes';
  END IF;

  IF p_banknotes IS NULL OR jsonb_typeof(p_banknotes) <> 'array' THEN
    RAISE EXCEPTION 'p_banknotes must be a non-empty JSONB array';
  END IF;

  v_banknotes_count := jsonb_array_length(p_banknotes);
  IF v_banknotes_count = 0 THEN
    RAISE EXCEPTION 'At least one banknote serial is required for USD purchase';
  END IF;

  SELECT
    COALESCE(SUM(b.denomination), 0)::NUMERIC(14, 2),
    COUNT(DISTINCT UPPER(TRIM(b.serial_number)))
  INTO v_banknotes_sum, v_distinct_serials_count
  FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT);

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT)
    WHERE b.serial_number IS NULL
       OR LENGTH(TRIM(b.serial_number)) = 0
       OR LENGTH(TRIM(b.serial_number)) > 30
       OR b.denomination IS NULL
       OR b.denomination NOT IN (1, 2, 5, 10, 20, 50, 100)
  ) THEN
    RAISE EXCEPTION 'One or more banknotes have an invalid serial_number or denomination';
  END IF;

  IF v_distinct_serials_count <> v_banknotes_count THEN
    RAISE EXCEPTION 'Duplicate banknote serial numbers detected in the same purchase';
  END IF;

  IF v_banknotes_sum <> p_amount_usd THEN
    RAISE EXCEPTION 'Sum of banknote denominations (%) does not match amount_usd (%)', v_banknotes_sum, p_amount_usd;
  END IF;

  IF p_change_banknote_ids IS NOT NULL AND array_length(p_change_banknote_ids, 1) IS NOT NULL THEN
    SELECT COUNT(*), COALESCE(SUM(denomination), 0)::NUMERIC(14, 2)
    INTO v_change_notes_count, v_change_notes_sum
    FROM public.banknotes
    WHERE id = ANY(p_change_banknote_ids)
      AND status = 'IN_HAND';

    IF v_change_notes_count <> array_length(p_change_banknote_ids, 1) THEN
      RAISE EXCEPTION 'One or more selected change banknotes are not currently IN_HAND';
    END IF;

    IF v_change_notes_sum > p_change_usd THEN
      RAISE EXCEPTION 'Sum of selected change banknotes (%) exceeds change_usd (%)', v_change_notes_sum, p_change_usd;
    END IF;
  END IF;

  INSERT INTO public.transactions (
    customer_id,
    transaction_type,
    payment_method,
    amount_usd,
    amount_ves,
    change_usd,
    change_ves,
    applied_rate_id,
    description,
    created_at
  )
  VALUES (
    v_customer_id,
    'USD_PURCHASE',
    'VES_BANK',
    p_amount_usd,
    p_amount_ves,
    p_change_usd,
    p_change_ves,
    v_applied_rate_id,
    NULLIF(TRIM(p_description), ''),
    v_tx_timestamp
  )
  RETURNING id INTO v_transaction_id;

  INSERT INTO public.banknotes (
    transaction_id,
    customer_id,
    serial_number,
    denomination,
    status,
    received_at
  )
  SELECT
    v_transaction_id,
    v_customer_id,
    UPPER(TRIM(b.serial_number)),
    b.denomination,
    'IN_HAND',
    v_tx_timestamp
  FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT);

  IF v_change_notes_count > 0 THEN
    UPDATE public.banknotes
    SET status = 'SPENT',
        spent_transaction_id = v_transaction_id
    WHERE id = ANY(p_change_banknote_ids)
      AND status = 'IN_HAND';
  END IF;

  RETURN jsonb_build_object(
    'transaction_id', v_transaction_id,
    'customer_id', v_customer_id,
    'applied_rate_id', v_applied_rate_id,
    'amount_ves', p_amount_ves,
    'amount_usd', p_amount_usd,
    'change_usd', p_change_usd,
    'change_ves', p_change_ves,
    'banknotes_inserted', v_banknotes_count,
    'change_banknotes_spent', v_change_notes_count,
    'new_bank_balance_ves', (v_current_ves_balance - p_amount_ves - p_change_ves)::NUMERIC(14, 2),
    'created_at', v_tx_timestamp
  );
END;
$$;

-- 6.3 sp_register_usd_sale (Transfer: Efectivo USD -> Banco Bs.D, with optional change/vuelto)
CREATE OR REPLACE FUNCTION public.sp_register_usd_sale(
  p_amount_usd NUMERIC(14, 2),
  p_amount_ves NUMERIC(14, 2),
  p_applied_rate_id UUID DEFAULT NULL,
  p_currency_code VARCHAR DEFAULT NULL,
  p_rate_value NUMERIC(14, 4) DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_counterparty_full_name VARCHAR DEFAULT NULL,
  p_counterparty_phone VARCHAR DEFAULT NULL,
  p_counterparty_notes TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_spent_banknote_ids UUID[] DEFAULT ARRAY[]::UUID[],
  p_change_usd NUMERIC(14, 2) DEFAULT 0.00,
  p_change_ves NUMERIC(14, 2) DEFAULT 0.00,
  p_change_banknotes JSONB DEFAULT '[]'::JSONB,
  p_allow_negative_balance BOOLEAN DEFAULT FALSE,
  p_created_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_customer_id UUID;
  v_applied_rate_id UUID;
  v_transaction_id UUID;
  v_tx_timestamp TIMESTAMPTZ := COALESCE(p_created_at, NOW());
  v_current_usd_balance NUMERIC(14, 2) := 0.00;
  v_current_ves_balance NUMERIC(14, 2) := 0.00;
  v_spent_notes_count INT := 0;
  v_spent_notes_sum NUMERIC(14, 2) := 0.00;
  v_change_notes_count INT := 0;
  v_change_notes_sum NUMERIC(14, 2) := 0.00;
  v_distinct_serials_count INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_amount_usd IS NULL OR p_amount_usd <= 0 THEN
    RAISE EXCEPTION 'amount_usd must be greater than 0';
  END IF;

  IF p_amount_ves IS NULL OR p_amount_ves <= 0 THEN
    RAISE EXCEPTION 'amount_ves must be greater than 0';
  END IF;

  IF p_change_usd IS NULL OR p_change_usd < 0 OR p_change_ves IS NULL OR p_change_ves < 0 THEN
    RAISE EXCEPTION 'Change amounts must be non-negative';
  END IF;

  IF p_change_usd >= p_amount_usd THEN
    RAISE EXCEPTION 'Change in USD cannot be greater than or equal to gross USD sent';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ves_bank_balance_lock'));

  SELECT usd_cash_balance, bank_balance_ves
  INTO v_current_usd_balance, v_current_ves_balance
  FROM public.vw_account_summary;

  IF NOT p_allow_negative_balance AND v_current_usd_balance < (p_amount_usd - p_change_usd) THEN
    RAISE EXCEPTION 'Insufficient USD cash balance (available: %, requested: %)', v_current_usd_balance, (p_amount_usd - p_change_usd);
  END IF;

  -- Resolve or create exchange rate
  IF p_applied_rate_id IS NOT NULL THEN
    SELECT id INTO v_applied_rate_id
    FROM public.exchange_rates
    WHERE id = p_applied_rate_id;

    IF v_applied_rate_id IS NULL THEN
      RAISE EXCEPTION 'Referenced exchange rate does not exist';
    END IF;
  ELSIF p_currency_code IS NOT NULL AND p_rate_value IS NOT NULL THEN
    IF p_currency_code NOT IN ('EUR', 'USDT') THEN
      RAISE EXCEPTION 'Invalid currency_code: %', p_currency_code;
    END IF;
    IF p_rate_value <= 0 THEN
      RAISE EXCEPTION 'rate_value must be greater than 0';
    END IF;

    INSERT INTO public.exchange_rates (currency_code, rate_value, recorded_at)
    VALUES (p_currency_code, p_rate_value, v_tx_timestamp)
    RETURNING id INTO v_applied_rate_id;
  ELSIF p_currency_code IS NOT NULL THEN
    IF p_currency_code NOT IN ('EUR', 'USDT') THEN
      RAISE EXCEPTION 'Invalid currency_code: %', p_currency_code;
    END IF;

    SELECT id INTO v_applied_rate_id
    FROM public.exchange_rates
    WHERE currency_code = p_currency_code
    ORDER BY recorded_at DESC
    LIMIT 1;
  END IF;

  IF p_change_banknotes IS NULL THEN
    p_change_banknotes := '[]'::JSONB;
  END IF;
  v_change_notes_count := jsonb_array_length(p_change_banknotes);

  -- Resolve optional counterparty (required if returning tracked change banknotes)
  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_customer_id FROM public.customers WHERE id = p_customer_id;
    IF v_customer_id IS NULL THEN
      RAISE EXCEPTION 'Customer not found for id %', p_customer_id;
    END IF;
  ELSIF p_counterparty_full_name IS NOT NULL AND LENGTH(TRIM(p_counterparty_full_name)) > 0 THEN
    INSERT INTO public.customers (full_name, phone, notes)
    VALUES (TRIM(p_counterparty_full_name), NULLIF(TRIM(p_counterparty_phone), ''), NULLIF(TRIM(p_counterparty_notes), ''))
    RETURNING id INTO v_customer_id;
  ELSIF v_change_notes_count > 0 THEN
    RAISE EXCEPTION 'A customer is required to register received change banknotes';
  END IF;

  -- Validate spent banknotes leaving cash box
  IF p_spent_banknote_ids IS NOT NULL AND array_length(p_spent_banknote_ids, 1) IS NOT NULL THEN
    SELECT COUNT(*), COALESCE(SUM(denomination), 0)::NUMERIC(14, 2)
    INTO v_spent_notes_count, v_spent_notes_sum
    FROM public.banknotes
    WHERE id = ANY(p_spent_banknote_ids)
      AND status = 'IN_HAND';

    IF v_spent_notes_count <> array_length(p_spent_banknote_ids, 1) THEN
      RAISE EXCEPTION 'One or more selected banknotes are not currently IN_HAND';
    END IF;

    IF v_spent_notes_sum > p_amount_usd THEN
      RAISE EXCEPTION 'Sum of selected banknotes (%) exceeds amount_usd (%)', v_spent_notes_sum, p_amount_usd;
    END IF;
  END IF;

  -- Validate incoming USD change banknotes (if buyer returned change bills)
  IF v_change_notes_count > 0 THEN
    SELECT
      COALESCE(SUM(b.denomination), 0)::NUMERIC(14, 2),
      COUNT(DISTINCT UPPER(TRIM(b.serial_number)))
    INTO v_change_notes_sum, v_distinct_serials_count
    FROM jsonb_to_recordset(p_change_banknotes) AS b(serial_number TEXT, denomination INT);

    IF EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_change_banknotes) AS b(serial_number TEXT, denomination INT)
      WHERE b.serial_number IS NULL
         OR LENGTH(TRIM(b.serial_number)) = 0
         OR LENGTH(TRIM(b.serial_number)) > 30
         OR b.denomination IS NULL
         OR b.denomination NOT IN (1, 2, 5, 10, 20, 50, 100)
    ) THEN
      RAISE EXCEPTION 'One or more change banknotes have an invalid serial_number or denomination';
    END IF;

    IF v_distinct_serials_count <> v_change_notes_count THEN
      RAISE EXCEPTION 'Duplicate banknote serial numbers detected in change banknotes';
    END IF;

    IF v_change_notes_sum > p_change_usd THEN
      RAISE EXCEPTION 'Sum of change banknotes (%) exceeds change_usd (%)', v_change_notes_sum, p_change_usd;
    END IF;
  END IF;

  INSERT INTO public.transactions (
    customer_id,
    transaction_type,
    payment_method,
    amount_usd,
    amount_ves,
    change_usd,
    change_ves,
    applied_rate_id,
    description,
    created_at
  )
  VALUES (
    v_customer_id,
    'USD_SALE',
    'USD_CASH',
    p_amount_usd,
    p_amount_ves,
    p_change_usd,
    p_change_ves,
    v_applied_rate_id,
    NULLIF(TRIM(p_description), ''),
    v_tx_timestamp
  )
  RETURNING id INTO v_transaction_id;

  IF v_spent_notes_count > 0 THEN
    UPDATE public.banknotes
    SET status = 'SPENT',
        spent_transaction_id = v_transaction_id
    WHERE id = ANY(p_spent_banknote_ids)
      AND status = 'IN_HAND';
  END IF;

  IF v_change_notes_count > 0 THEN
    INSERT INTO public.banknotes (
      transaction_id,
      customer_id,
      serial_number,
      denomination,
      status,
      received_at
    )
    SELECT
      v_transaction_id,
      v_note_customer_id,
      UPPER(TRIM(b.serial_number)),
      b.denomination,
      'IN_HAND',
      v_tx_timestamp
    FROM jsonb_to_recordset(p_change_banknotes) AS b(serial_number TEXT, denomination INT);
  END IF;

  RETURN jsonb_build_object(
    'transaction_id', v_transaction_id,
    'customer_id', v_customer_id,
    'applied_rate_id', v_applied_rate_id,
    'amount_usd', p_amount_usd,
    'amount_ves', p_amount_ves,
    'change_usd', p_change_usd,
    'change_ves', p_change_ves,
    'banknotes_marked_spent', v_spent_notes_count,
    'change_banknotes_inserted', v_change_notes_count,
    'new_usd_cash_balance', (v_current_usd_balance - p_amount_usd + p_change_usd)::NUMERIC(14, 2),
    'new_bank_balance_ves', (v_current_ves_balance + p_amount_ves - p_change_ves)::NUMERIC(14, 2),
    'created_at', v_tx_timestamp
  );
END;
$$;

-- 6.4 sp_register_cash_out (with custom date and optional USD change banknotes when spent bills > amount_usd)
CREATE OR REPLACE FUNCTION public.sp_register_cash_out(
  p_transaction_type VARCHAR DEFAULT 'CASH_OUT',
  p_payment_method VARCHAR DEFAULT 'VES_BANK',
  p_amount_usd NUMERIC(14, 2) DEFAULT 0.00,
  p_amount_ves NUMERIC(14, 2) DEFAULT 0.00,
  p_customer_id UUID DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_spent_banknote_ids UUID[] DEFAULT ARRAY[]::UUID[],
  p_allow_negative_balance BOOLEAN DEFAULT FALSE,
  p_created_at TIMESTAMPTZ DEFAULT NULL,
  p_change_usd NUMERIC(14, 2) DEFAULT 0.00,
  p_change_banknotes JSONB DEFAULT '[]'::JSONB,
  p_counterparty_full_name VARCHAR DEFAULT NULL,
  p_category_name VARCHAR DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_transaction_id UUID;
  v_tx_customer_id UUID;
  v_note_customer_id UUID;
  v_tx_timestamp TIMESTAMPTZ := COALESCE(p_created_at, NOW());
  v_current_ves_balance NUMERIC(14, 2) := 0.00;
  v_current_usd_balance NUMERIC(14, 2) := 0.00;
  v_spent_notes_count INT := 0;
  v_spent_notes_sum NUMERIC(14, 2) := 0.00;
  v_expected_change_usd NUMERIC(14, 2) := 0.00;
  v_change_notes_count INT := 0;
  v_change_notes_sum NUMERIC(14, 2) := 0.00;
  v_distinct_serials_count INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_transaction_type NOT IN ('CASH_OUT', 'EXPENSE') THEN
    RAISE EXCEPTION 'Invalid transaction_type for cash out: %', p_transaction_type;
  END IF;

  IF p_payment_method NOT IN ('USD_CASH', 'VES_BANK', 'MIXED') THEN
    RAISE EXCEPTION 'Invalid payment_method: %', p_payment_method;
  END IF;

  IF p_description IS NULL OR LENGTH(TRIM(p_description)) = 0 THEN
    RAISE EXCEPTION 'A description/reason is required for cash out or expense';
  END IF;

  IF p_amount_usd IS NULL OR p_amount_usd < 0 OR p_amount_ves IS NULL OR p_amount_ves < 0 THEN
    RAISE EXCEPTION 'Amounts must be non-negative';
  END IF;

  IF p_change_usd IS NULL OR p_change_usd < 0 THEN
    RAISE EXCEPTION 'Change amount must be non-negative';
  END IF;

  IF p_payment_method = 'USD_CASH' AND (p_amount_usd <= 0 OR p_amount_ves <> 0) THEN
    RAISE EXCEPTION 'USD_CASH outflow requires amount_usd > 0 and amount_ves = 0';
  END IF;

  IF p_payment_method = 'VES_BANK' AND (p_amount_ves <= 0 OR p_amount_usd <> 0) THEN
    RAISE EXCEPTION 'VES_BANK outflow requires amount_ves > 0 and amount_usd = 0';
  END IF;

  IF p_payment_method = 'MIXED' AND (p_amount_usd <= 0 OR p_amount_ves <= 0) THEN
    RAISE EXCEPTION 'MIXED outflow requires both amount_usd > 0 and amount_ves > 0';
  END IF;

  IF p_change_banknotes IS NULL THEN
    p_change_banknotes := '[]'::JSONB;
  END IF;

  IF jsonb_typeof(p_change_banknotes) <> 'array' THEN
    RAISE EXCEPTION 'p_change_banknotes must be a JSONB array';
  END IF;

  v_change_notes_count := jsonb_array_length(p_change_banknotes);

  PERFORM pg_advisory_xact_lock(hashtext('ves_bank_balance_lock'));

  SELECT usd_cash_balance, bank_balance_ves
  INTO v_current_usd_balance, v_current_ves_balance
  FROM public.vw_account_summary;

  IF NOT p_allow_negative_balance AND p_amount_ves > 0 AND v_current_ves_balance < p_amount_ves THEN
    RAISE EXCEPTION 'Insufficient VES bank balance (available: %, requested: %)', v_current_ves_balance, p_amount_ves;
  END IF;

  IF NOT p_allow_negative_balance AND p_amount_usd > 0 AND v_current_usd_balance < p_amount_usd THEN
    RAISE EXCEPTION 'Insufficient USD cash balance (available: %, requested: %)', v_current_usd_balance, p_amount_usd;
  END IF;

  -- Validate spent banknotes leaving cash box
  IF p_spent_banknote_ids IS NOT NULL AND array_length(p_spent_banknote_ids, 1) IS NOT NULL THEN
    IF p_amount_usd <= 0 THEN
      RAISE EXCEPTION 'Cannot mark USD banknotes as SPENT when amount_usd = 0';
    END IF;

    SELECT COUNT(*), COALESCE(SUM(denomination), 0)::NUMERIC(14, 2)
    INTO v_spent_notes_count, v_spent_notes_sum
    FROM public.banknotes
    WHERE id = ANY(p_spent_banknote_ids)
      AND status = 'IN_HAND';

    IF v_spent_notes_count <> array_length(p_spent_banknote_ids, 1) THEN
      RAISE EXCEPTION 'One or more selected banknotes are not currently IN_HAND';
    END IF;
  END IF;

  -- Calculate expected USD change when outgoing physical banknotes exceed net expense amount
  v_expected_change_usd := GREATEST(v_spent_notes_sum - p_amount_usd, 0.00)::NUMERIC(14, 2);

  IF v_expected_change_usd > 0 THEN
    IF p_change_usd <> v_expected_change_usd THEN
      RAISE EXCEPTION 'Expected change_usd (%) does not match provided change_usd (%)', v_expected_change_usd, p_change_usd;
    END IF;

    IF v_change_notes_count = 0 THEN
      RAISE EXCEPTION 'Change banknotes are required when spent banknotes exceed amount_usd (change: %)', v_expected_change_usd;
    END IF;

    SELECT
      COALESCE(SUM(b.denomination), 0)::NUMERIC(14, 2),
      COUNT(DISTINCT UPPER(TRIM(b.serial_number)))
    INTO v_change_notes_sum, v_distinct_serials_count
    FROM jsonb_to_recordset(p_change_banknotes) AS b(serial_number TEXT, denomination INT);

    IF EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(p_change_banknotes) AS b(serial_number TEXT, denomination INT)
      WHERE b.serial_number IS NULL
         OR LENGTH(TRIM(b.serial_number)) < 3
         OR LENGTH(TRIM(b.serial_number)) > 30
         OR b.denomination IS NULL
         OR b.denomination NOT IN (1, 2, 5, 10, 20, 50, 100)
    ) THEN
      RAISE EXCEPTION 'One or more change banknotes have an invalid serial_number or denomination';
    END IF;

    IF v_distinct_serials_count <> v_change_notes_count THEN
      RAISE EXCEPTION 'Duplicate banknote serial numbers detected in change banknotes';
    END IF;

    IF v_change_notes_sum <> v_expected_change_usd THEN
      RAISE EXCEPTION 'Sum of change banknotes (%) does not match change_usd (%)', v_change_notes_sum, v_expected_change_usd;
    END IF;
  ELSE
    IF p_change_usd > 0 OR v_change_notes_count > 0 THEN
      RAISE EXCEPTION 'Change banknotes can only be attached when spent banknotes exceed amount_usd';
    END IF;
  END IF;

  -- Resolve optional customer / beneficiary
  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_tx_customer_id FROM public.customers WHERE id = p_customer_id;
    IF v_tx_customer_id IS NULL THEN
      RAISE EXCEPTION 'Customer not found for id %', p_customer_id;
    END IF;
  ELSIF p_counterparty_full_name IS NOT NULL AND LENGTH(TRIM(p_counterparty_full_name)) > 0 THEN
    INSERT INTO public.customers (full_name)
    VALUES (TRIM(p_counterparty_full_name))
    RETURNING id INTO v_tx_customer_id;
  END IF;

  -- Ensure a valid customer_id exists for incoming change banknotes (banknotes.customer_id is NOT NULL)
  v_note_customer_id := v_tx_customer_id;
  IF v_change_notes_count > 0 AND v_note_customer_id IS NULL THEN
    SELECT id INTO v_note_customer_id
    FROM public.customers
    WHERE LOWER(full_name) = 'vuelto / cambio en caja'
    LIMIT 1;

    IF v_note_customer_id IS NULL THEN
      INSERT INTO public.customers (full_name, notes)
      VALUES ('Vuelto / Cambio en Caja', 'Registro automático para billetes recibidos como vuelto en egresos')
      RETURNING id INTO v_note_customer_id;
    END IF;
  END IF;

  INSERT INTO public.transactions (
    customer_id,
    transaction_type,
    payment_method,
    amount_usd,
    amount_ves,
    change_usd,
    change_ves,
    description,
    category_name,
    created_at
  )
  VALUES (
    v_tx_customer_id,
    p_transaction_type,
    p_payment_method,
    p_amount_usd,
    p_amount_ves,
    v_expected_change_usd,
    0.00,
    TRIM(p_description),
    NULLIF(TRIM(p_category_name), ''),
    v_tx_timestamp
  )
  RETURNING id INTO v_transaction_id;

  IF v_spent_notes_count > 0 THEN
    UPDATE public.banknotes
    SET status = 'SPENT',
        spent_transaction_id = v_transaction_id
    WHERE id = ANY(p_spent_banknote_ids)
      AND status = 'IN_HAND';
  END IF;

  IF v_change_notes_count > 0 THEN
    INSERT INTO public.banknotes (
      transaction_id,
      customer_id,
      serial_number,
      denomination,
      status,
      received_at
    )
    SELECT
      v_transaction_id,
      v_note_customer_id,
      UPPER(TRIM(b.serial_number)),
      b.denomination,
      'IN_HAND',
      v_tx_timestamp
    FROM jsonb_to_recordset(p_change_banknotes) AS b(serial_number TEXT, denomination INT);
  END IF;

  RETURN jsonb_build_object(
    'transaction_id', v_transaction_id,
    'transaction_type', p_transaction_type,
    'payment_method', p_payment_method,
    'amount_usd', p_amount_usd,
    'amount_ves', p_amount_ves,
    'change_usd', v_expected_change_usd,
    'banknotes_marked_spent', v_spent_notes_count,
    'change_banknotes_inserted', v_change_notes_count,
    'new_usd_cash_balance', (v_current_usd_balance - p_amount_usd)::NUMERIC(14, 2),
    'new_bank_balance_ves', (v_current_ves_balance - p_amount_ves)::NUMERIC(14, 2),
    'created_at', v_tx_timestamp
  );
END;
$$;

-- 6.5 sp_update_transaction (atomic edit keeping vw_account_summary exact)
CREATE OR REPLACE FUNCTION public.sp_update_transaction(
  p_transaction_id UUID,
  p_transaction_type VARCHAR,
  p_payment_method VARCHAR,
  p_amount_usd NUMERIC(14, 2),
  p_amount_ves NUMERIC(14, 2),
  p_change_usd NUMERIC(14, 2) DEFAULT 0.00,
  p_change_ves NUMERIC(14, 2) DEFAULT 0.00,
  p_applied_rate_id UUID DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_created_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_existing public.transactions%ROWTYPE;
  v_next_created_at TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_existing
  FROM public.transactions
  WHERE id = p_transaction_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF p_transaction_type NOT IN ('SALE', 'INCOME', 'USD_PURCHASE', 'USD_SALE', 'EXPENSE', 'CASH_OUT') THEN
    RAISE EXCEPTION 'Invalid transaction_type: %', p_transaction_type;
  END IF;

  IF p_payment_method NOT IN ('USD_CASH', 'VES_BANK', 'MIXED') THEN
    RAISE EXCEPTION 'Invalid payment_method: %', p_payment_method;
  END IF;

  IF p_amount_usd < 0 OR p_amount_ves < 0 OR p_change_usd < 0 OR p_change_ves < 0 THEN
    RAISE EXCEPTION 'Amounts must be non-negative';
  END IF;

  IF p_amount_usd = 0 AND p_amount_ves = 0 THEN
    RAISE EXCEPTION 'At least amount_usd or amount_ves must be greater than 0';
  END IF;

  v_next_created_at := COALESCE(p_created_at, v_existing.created_at);

  UPDATE public.transactions
  SET
    transaction_type = p_transaction_type,
    payment_method = p_payment_method,
    amount_usd = p_amount_usd,
    amount_ves = p_amount_ves,
    change_usd = p_change_usd,
    change_ves = p_change_ves,
    applied_rate_id = p_applied_rate_id,
    customer_id = p_customer_id,
    description = NULLIF(TRIM(p_description), ''),
    created_at = v_next_created_at
  WHERE id = p_transaction_id;

  IF p_created_at IS NOT NULL AND p_created_at <> v_existing.created_at THEN
    UPDATE public.banknotes
    SET received_at = v_next_created_at
    WHERE transaction_id = p_transaction_id;
  END IF;

  RETURN jsonb_build_object(
    'transaction_id', p_transaction_id,
    'transaction_type', p_transaction_type,
    'payment_method', p_payment_method,
    'amount_usd', p_amount_usd,
    'amount_ves', p_amount_ves,
    'change_usd', p_change_usd,
    'change_ves', p_change_ves,
    'applied_rate_id', p_applied_rate_id,
    'customer_id', p_customer_id,
    'description', NULLIF(TRIM(p_description), ''),
    'created_at', v_next_created_at
  );
END;
$$;

-- 6.6 sp_delete_transaction
CREATE OR REPLACE FUNCTION public.sp_delete_transaction(
  p_transaction_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_restored_count INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.transactions WHERE id = p_transaction_id) THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  UPDATE public.banknotes
  SET status = 'IN_HAND',
      spent_transaction_id = NULL
  WHERE spent_transaction_id = p_transaction_id
    AND status = 'SPENT';

  GET DIAGNOSTICS v_restored_count = ROW_COUNT;

  DELETE FROM public.transactions
  WHERE id = p_transaction_id;

  RETURN jsonb_build_object(
    'deleted', TRUE,
    'transaction_id', p_transaction_id,
    'restored_spent_banknotes', v_restored_count
  );
END;
$$;

-- 6.7 sp_update_banknote
CREATE OR REPLACE FUNCTION public.sp_update_banknote(
  p_banknote_id UUID,
  p_serial_number VARCHAR,
  p_denomination INT,
  p_customer_id UUID,
  p_status VARCHAR,
  p_received_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_existing public.banknotes%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_diff NUMERIC(14, 2);
  v_next_received TIMESTAMPTZ;
  v_normalized_serial VARCHAR(30);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_existing FROM public.banknotes WHERE id = p_banknote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Banknote not found';
  END IF;

  v_normalized_serial := UPPER(TRIM(p_serial_number));
  IF LENGTH(v_normalized_serial) < 3 OR LENGTH(v_normalized_serial) > 30 THEN
    RAISE EXCEPTION 'Invalid serial_number length';
  END IF;

  IF p_denomination NOT IN (1, 2, 5, 10, 20, 50, 100) THEN
    RAISE EXCEPTION 'Invalid denomination';
  END IF;

  IF p_status NOT IN ('IN_HAND', 'SPENT', 'COUNTERFEIT') THEN
    RAISE EXCEPTION 'Invalid banknote status';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = p_customer_id) THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;

  v_next_received := COALESCE(p_received_at, v_existing.received_at);
  v_diff := (p_denomination - v_existing.denomination)::NUMERIC(14, 2);

  UPDATE public.banknotes
  SET
    serial_number = v_normalized_serial,
    denomination = p_denomination,
    customer_id = p_customer_id,
    status = p_status,
    received_at = v_next_received,
    spent_transaction_id = CASE WHEN p_status = 'IN_HAND' THEN NULL ELSE spent_transaction_id END
  WHERE id = p_banknote_id;

  IF v_diff <> 0 THEN
    SELECT * INTO v_tx FROM public.transactions WHERE id = v_existing.transaction_id;
    IF FOUND AND (v_tx.amount_usd + v_diff > 0 OR v_tx.amount_ves > 0) AND (v_tx.amount_usd + v_diff >= 0) THEN
      UPDATE public.transactions
      SET amount_usd = amount_usd + v_diff
      WHERE id = v_existing.transaction_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', p_banknote_id,
    'serial_number', v_normalized_serial,
    'denomination', p_denomination,
    'customer_id', p_customer_id,
    'status', p_status,
    'received_at', v_next_received
  );
END;
$$;

-- 6.8 sp_delete_banknote
CREATE OR REPLACE FUNCTION public.sp_delete_banknote(
  p_banknote_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_existing public.banknotes%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_new_amount_usd NUMERIC(14, 2);
  v_parent_deleted BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_existing FROM public.banknotes WHERE id = p_banknote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Banknote not found';
  END IF;

  SELECT * INTO v_tx FROM public.transactions WHERE id = v_existing.transaction_id;

  DELETE FROM public.banknotes WHERE id = p_banknote_id;

  IF FOUND AND v_tx.id IS NOT NULL THEN
    v_new_amount_usd := GREATEST(v_tx.amount_usd - v_existing.denomination::NUMERIC(14, 2), 0.00);
    IF v_new_amount_usd = 0.00 AND v_tx.amount_ves = 0.00 THEN
      DELETE FROM public.transactions WHERE id = v_tx.id;
      v_parent_deleted := TRUE;
    ELSE
      UPDATE public.transactions
      SET amount_usd = v_new_amount_usd
      WHERE id = v_tx.id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'deleted', TRUE,
    'id', p_banknote_id,
    'serial_number', v_existing.serial_number,
    'denomination', v_existing.denomination,
    'parent_transaction_deleted', v_parent_deleted
  );
END;
$$;

-- 6.9 sp_create_credit (Fiado with Single Payment or Exact Installment Schedule)
CREATE OR REPLACE FUNCTION public.sp_create_credit(
  p_currency VARCHAR,
  p_principal_amount NUMERIC(14, 2),
  p_initial_rate NUMERIC(14, 4),
  p_reference_currency_code VARCHAR DEFAULT 'USDT',
  p_payment_plan VARCHAR DEFAULT 'SINGLE',
  p_installment_count INT DEFAULT 1,
  p_frequency_days INT DEFAULT 0,
  p_issued_at TIMESTAMPTZ DEFAULT NULL,
  p_first_due_date DATE DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_customer_full_name VARCHAR DEFAULT NULL,
  p_customer_phone VARCHAR DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_customer_id UUID;
  v_credit_id UUID;
  v_issued_at TIMESTAMPTZ := COALESCE(p_issued_at, NOW());
  v_first_due DATE := COALESCE(p_first_due_date, (COALESCE(p_issued_at, NOW()) AT TIME ZONE 'UTC')::DATE);
  v_count INT;
  v_freq INT;
  v_base_amount NUMERIC(14, 2);
  v_remainder NUMERIC(14, 2);
  v_idx INT;
  v_due DATE;
  v_inst_amount NUMERIC(14, 2);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_currency NOT IN ('USD', 'VES') THEN
    RAISE EXCEPTION 'Invalid credit currency: %', p_currency;
  END IF;

  IF p_principal_amount IS NULL OR p_principal_amount <= 0 THEN
    RAISE EXCEPTION 'principal_amount must be greater than 0';
  END IF;

  IF p_initial_rate IS NULL OR p_initial_rate <= 0 THEN
    RAISE EXCEPTION 'initial_rate must be greater than 0';
  END IF;

  IF p_reference_currency_code NOT IN ('USDT', 'EUR', 'CUSTOM') THEN
    RAISE EXCEPTION 'Invalid reference_currency_code: %', p_reference_currency_code;
  END IF;

  IF p_payment_plan NOT IN ('SINGLE', 'INSTALLMENTS') THEN
    RAISE EXCEPTION 'Invalid payment_plan: %', p_payment_plan;
  END IF;

  IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) = 0 THEN
    RAISE EXCEPTION 'A reason is required to register a credit';
  END IF;

  IF p_payment_plan = 'SINGLE' THEN
    v_count := 1;
    v_freq := 0;
  ELSE
    v_count := GREATEST(COALESCE(p_installment_count, 2), 2);
    IF v_count > 60 THEN
      RAISE EXCEPTION 'installment_count cannot exceed 60';
    END IF;
    v_freq := COALESCE(p_frequency_days, 15);
    IF v_freq NOT IN (7, 15, 30) THEN
      RAISE EXCEPTION 'Invalid frequency_days for installments: %', v_freq;
    END IF;
  END IF;

  -- Resolve or create customer
  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_customer_id FROM public.customers WHERE id = p_customer_id;
    IF v_customer_id IS NULL THEN
      RAISE EXCEPTION 'Customer not found for id %', p_customer_id;
    END IF;
  ELSIF p_customer_full_name IS NOT NULL AND LENGTH(TRIM(p_customer_full_name)) > 0 THEN
    INSERT INTO public.customers (full_name, phone)
    VALUES (TRIM(p_customer_full_name), NULLIF(TRIM(p_customer_phone), ''))
    RETURNING id INTO v_customer_id;
  ELSE
    RAISE EXCEPTION 'A customer is required to register a credit';
  END IF;

  INSERT INTO public.credits (
    customer_id,
    currency,
    principal_amount,
    paid_amount,
    reference_currency_code,
    initial_rate,
    payment_plan,
    installment_count,
    frequency_days,
    issued_at,
    first_due_date,
    reason,
    notes,
    status
  )
  VALUES (
    v_customer_id,
    p_currency,
    p_principal_amount,
    0.00,
    p_reference_currency_code,
    p_initial_rate,
    p_payment_plan,
    v_count,
    v_freq,
    v_issued_at,
    v_first_due,
    TRIM(p_reason),
    NULLIF(TRIM(p_notes), ''),
    'OPEN'
  )
  RETURNING id INTO v_credit_id;

  -- Exact cent distribution across installments
  v_base_amount := FLOOR((p_principal_amount * 100.0) / v_count) / 100.0;
  v_remainder := (p_principal_amount - (v_base_amount * v_count))::NUMERIC(14, 2);

  FOR v_idx IN 1..v_count LOOP
    v_due := v_first_due + ((v_idx - 1) * v_freq);
    v_inst_amount := CASE WHEN v_idx = v_count THEN (v_base_amount + v_remainder)::NUMERIC(14, 2) ELSE v_base_amount END;

    INSERT INTO public.credit_installments (
      credit_id,
      installment_number,
      due_date,
      expected_amount,
      paid_amount,
      status
    )
    VALUES (
      v_credit_id,
      v_idx,
      v_due,
      v_inst_amount,
      0.00,
      'PENDING'
    );
  END LOOP;

  RETURN jsonb_build_object(
    'credit_id', v_credit_id,
    'customer_id', v_customer_id,
    'currency', p_currency,
    'principal_amount', p_principal_amount,
    'installment_count', v_count,
    'initial_rate', p_initial_rate,
    'first_due_date', v_first_due,
    'issued_at', v_issued_at
  );
END;
$$;

-- 6.10 sp_register_credit_payment (Records real cash/bank inflow + updates installments & debt)
CREATE OR REPLACE FUNCTION public.sp_register_credit_payment(
  p_credit_id UUID,
  p_payment_method VARCHAR,
  p_amount_credit_currency NUMERIC(14, 2),
  p_applied_rate NUMERIC(14, 4),
  p_rate_source VARCHAR DEFAULT 'USDT',
  p_installment_id UUID DEFAULT NULL,
  p_banknotes JSONB DEFAULT '[]'::JSONB,
  p_notes TEXT DEFAULT NULL,
  p_paid_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_credit public.credits%ROWTYPE;
  v_customer_name VARCHAR(150);
  v_tx_timestamp TIMESTAMPTZ := COALESCE(p_paid_at, NOW());
  v_remaining_debt NUMERIC(14, 2);
  v_amount_usd NUMERIC(14, 2) := 0.00;
  v_amount_ves NUMERIC(14, 2) := 0.00;
  v_applied_rate_id UUID := NULL;
  v_transaction_id UUID;
  v_payment_id UUID;
  v_banknotes_count INT := 0;
  v_banknotes_sum NUMERIC(14, 2) := 0.00;
  v_distinct_serials INT := 0;
  v_left_to_apply NUMERIC(14, 2);
  v_inst RECORD;
  v_inst_needed NUMERIC(14, 2);
  v_inst_apply NUMERIC(14, 2);
  v_new_paid NUMERIC(14, 2);
  v_new_status VARCHAR(20);
  v_tx_description TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_payment_method NOT IN ('USD_CASH', 'VES_BANK') THEN
    RAISE EXCEPTION 'Invalid payment_method for credit payment: %', p_payment_method;
  END IF;

  IF p_amount_credit_currency IS NULL OR p_amount_credit_currency <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0';
  END IF;

  IF p_applied_rate IS NULL OR p_applied_rate <= 0 THEN
    RAISE EXCEPTION 'applied_rate must be greater than 0';
  END IF;

  IF p_rate_source NOT IN ('USDT', 'EUR', 'CUSTOM') THEN
    RAISE EXCEPTION 'Invalid rate_source: %', p_rate_source;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('credit_payment_' || p_credit_id::TEXT));

  SELECT * INTO v_credit FROM public.credits WHERE id = p_credit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Credit record not found';
  END IF;

  IF v_credit.status = 'PAID' OR v_credit.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'This credit is already settled or cancelled';
  END IF;

  v_remaining_debt := (v_credit.principal_amount - v_credit.paid_amount)::NUMERIC(14, 2);
  IF p_amount_credit_currency > v_remaining_debt + 0.01 THEN
    RAISE EXCEPTION 'Payment amount (%) exceeds remaining debt (%)', p_amount_credit_currency, v_remaining_debt;
  END IF;

  -- Compute actual cash/bank amount received in USD or VES
  IF p_payment_method = 'USD_CASH' THEN
    IF v_credit.currency = 'USD' THEN
      v_amount_usd := p_amount_credit_currency;
    ELSE
      v_amount_usd := ROUND((p_amount_credit_currency / p_applied_rate)::NUMERIC, 2);
    END IF;
    v_amount_ves := 0.00;
  ELSE
    IF v_credit.currency = 'VES' THEN
      v_amount_ves := p_amount_credit_currency;
    ELSE
      v_amount_ves := ROUND((p_amount_credit_currency * p_applied_rate)::NUMERIC, 2);
    END IF;
    v_amount_usd := 0.00;
  END IF;

  IF p_banknotes IS NULL THEN
    p_banknotes := '[]'::JSONB;
  END IF;
  v_banknotes_count := jsonb_array_length(p_banknotes);

  IF v_banknotes_count > 0 THEN
    IF p_payment_method <> 'USD_CASH' THEN
      RAISE EXCEPTION 'Banknotes can only be attached when payment_method is USD_CASH';
    END IF;

    SELECT
      COALESCE(SUM(b.denomination), 0)::NUMERIC(14, 2),
      COUNT(DISTINCT UPPER(TRIM(b.serial_number)))
    INTO v_banknotes_sum, v_distinct_serials
    FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT);

    IF v_distinct_serials <> v_banknotes_count THEN
      RAISE EXCEPTION 'Duplicate banknote serial numbers detected in credit payment';
    END IF;

    IF v_banknotes_sum > v_amount_usd THEN
      RAISE EXCEPTION 'Sum of banknotes (%) exceeds amount_usd (%)', v_banknotes_sum, v_amount_usd;
    END IF;
  END IF;

  -- Record or link exchange rate if USDT or EUR
  IF p_rate_source IN ('USDT', 'EUR') THEN
    SELECT id INTO v_applied_rate_id
    FROM public.exchange_rates
    WHERE currency_code = p_rate_source
      AND rate_value = p_applied_rate
    ORDER BY recorded_at DESC
    LIMIT 1;

    IF v_applied_rate_id IS NULL THEN
      INSERT INTO public.exchange_rates (currency_code, rate_value, recorded_at)
      VALUES (p_rate_source, p_applied_rate, v_tx_timestamp)
      RETURNING id INTO v_applied_rate_id;
    END IF;
  END IF;

  SELECT full_name INTO v_customer_name FROM public.customers WHERE id = v_credit.customer_id;

  v_tx_description := 'Cobro fiado: ' || v_credit.reason ||
    CASE WHEN p_notes IS NOT NULL AND LENGTH(TRIM(p_notes)) > 0 THEN ' · ' || TRIM(p_notes) ELSE '' END;

  -- Insert real INCOME transaction so Cash USD / Bank Bs.D updates immediately
  INSERT INTO public.transactions (
    customer_id,
    transaction_type,
    payment_method,
    amount_usd,
    amount_ves,
    change_usd,
    change_ves,
    applied_rate_id,
    description,
    category_name,
    created_at
  )
  VALUES (
    v_credit.customer_id,
    'INCOME',
    p_payment_method,
    v_amount_usd,
    v_amount_ves,
    0.00,
    0.00,
    v_applied_rate_id,
    v_tx_description,
    'Cobro de fiado',
    v_tx_timestamp
  )
  RETURNING id INTO v_transaction_id;

  -- Insert tracked USD banknotes if provided
  IF v_banknotes_count > 0 THEN
    INSERT INTO public.banknotes (
      transaction_id,
      customer_id,
      serial_number,
      denomination,
      status,
      received_at
    )
    SELECT
      v_transaction_id,
      v_credit.customer_id,
      UPPER(TRIM(b.serial_number)),
      b.denomination,
      'IN_HAND',
      v_tx_timestamp
    FROM jsonb_to_recordset(p_banknotes) AS b(serial_number TEXT, denomination INT);
  END IF;

  -- Record credit payment ledger entry
  INSERT INTO public.credit_payments (
    credit_id,
    installment_id,
    transaction_id,
    payment_method,
    amount_credit_currency,
    amount_usd,
    amount_ves,
    applied_rate,
    rate_source,
    notes,
    paid_at
  )
  VALUES (
    p_credit_id,
    p_installment_id,
    v_transaction_id,
    p_payment_method,
    p_amount_credit_currency,
    v_amount_usd,
    v_amount_ves,
    p_applied_rate,
    p_rate_source,
    NULLIF(TRIM(p_notes), ''),
    v_tx_timestamp
  )
  RETURNING id INTO v_payment_id;

  -- Apply payment across target installment first (if specified), then FIFO unpaid installments
  v_left_to_apply := p_amount_credit_currency;

  IF p_installment_id IS NOT NULL THEN
    SELECT * INTO v_inst
    FROM public.credit_installments
    WHERE id = p_installment_id AND credit_id = p_credit_id AND status <> 'PAID';

    IF FOUND AND v_left_to_apply > 0 THEN
      v_inst_needed := GREATEST(v_inst.expected_amount - v_inst.paid_amount, 0.00);
      v_inst_apply := LEAST(v_left_to_apply, v_inst_needed);
      v_new_paid := (v_inst.paid_amount + v_inst_apply)::NUMERIC(14, 2);
      v_new_status := CASE WHEN v_new_paid >= v_inst.expected_amount - 0.009 THEN 'PAID' ELSE 'PARTIAL' END;

      UPDATE public.credit_installments
      SET
        paid_amount = v_new_paid,
        status = v_new_status,
        paid_at = v_tx_timestamp,
        applied_rate = p_applied_rate
      WHERE id = v_inst.id;

      v_left_to_apply := (v_left_to_apply - v_inst_apply)::NUMERIC(14, 2);
    END IF;
  END IF;

  FOR v_inst IN
    SELECT *
    FROM public.credit_installments
    WHERE credit_id = p_credit_id
      AND status <> 'PAID'
      AND (p_installment_id IS NULL OR id <> p_installment_id)
    ORDER BY installment_number ASC
  LOOP
    EXIT WHEN v_left_to_apply <= 0;
    v_inst_needed := GREATEST(v_inst.expected_amount - v_inst.paid_amount, 0.00);
    v_inst_apply := LEAST(v_left_to_apply, v_inst_needed);
    v_new_paid := (v_inst.paid_amount + v_inst_apply)::NUMERIC(14, 2);
    v_new_status := CASE WHEN v_new_paid >= v_inst.expected_amount - 0.009 THEN 'PAID' ELSE 'PARTIAL' END;

    UPDATE public.credit_installments
    SET
      paid_amount = v_new_paid,
      status = v_new_status,
      paid_at = v_tx_timestamp,
      applied_rate = p_applied_rate
    WHERE id = v_inst.id;

    v_left_to_apply := (v_left_to_apply - v_inst_apply)::NUMERIC(14, 2);
  END LOOP;

  -- Update credit totals and status
  v_new_paid := LEAST((v_credit.paid_amount + p_amount_credit_currency)::NUMERIC(14, 2), v_credit.principal_amount);
  v_new_status := CASE
    WHEN v_new_paid >= v_credit.principal_amount - 0.009 THEN 'PAID'
    WHEN v_new_paid > 0 THEN 'PARTIAL'
    ELSE 'OPEN'
  END;

  UPDATE public.credits
  SET
    paid_amount = v_new_paid,
    status = v_new_status,
    updated_at = NOW()
  WHERE id = p_credit_id;

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'credit_id', p_credit_id,
    'transaction_id', v_transaction_id,
    'customer_name', v_customer_name,
    'payment_method', p_payment_method,
    'amount_credit_currency', p_amount_credit_currency,
    'amount_usd', v_amount_usd,
    'amount_ves', v_amount_ves,
    'applied_rate', p_applied_rate,
    'new_credit_paid_amount', v_new_paid,
    'new_credit_status', v_new_status,
    'banknotes_inserted', v_banknotes_count,
    'paid_at', v_tx_timestamp
  );
END;
$$;

-- ============================================================================
-- 7. Row Level Security (RLS) & Permissions
-- ============================================================================

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banknotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_all_customers" ON public.customers;
DROP POLICY IF EXISTS "authenticated_all_exchange_rates" ON public.exchange_rates;
DROP POLICY IF EXISTS "authenticated_all_transactions" ON public.transactions;
DROP POLICY IF EXISTS "authenticated_all_banknotes" ON public.banknotes;
DROP POLICY IF EXISTS "authenticated_all_categories" ON public.categories;
DROP POLICY IF EXISTS "authenticated_all_credits" ON public.credits;
DROP POLICY IF EXISTS "authenticated_all_credit_installments" ON public.credit_installments;
DROP POLICY IF EXISTS "authenticated_all_credit_payments" ON public.credit_payments;

CREATE POLICY "authenticated_all_customers"
  ON public.customers
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "authenticated_all_exchange_rates"
  ON public.exchange_rates
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "authenticated_all_transactions"
  ON public.transactions
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "authenticated_all_banknotes"
  ON public.banknotes
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "authenticated_all_categories"
  ON public.categories
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "authenticated_all_credits"
  ON public.credits
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "authenticated_all_credit_installments"
  ON public.credit_installments
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "authenticated_all_credit_payments"
  ON public.credit_payments
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

REVOKE ALL ON public.customers FROM PUBLIC, anon;
REVOKE ALL ON public.exchange_rates FROM PUBLIC, anon;
REVOKE ALL ON public.transactions FROM PUBLIC, anon;
REVOKE ALL ON public.banknotes FROM PUBLIC, anon;
REVOKE ALL ON public.categories FROM PUBLIC, anon;
REVOKE ALL ON public.credits FROM PUBLIC, anon;
REVOKE ALL ON public.credit_installments FROM PUBLIC, anon;
REVOKE ALL ON public.credit_payments FROM PUBLIC, anon;
REVOKE ALL ON public.vw_account_summary FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_register_sale(VARCHAR, NUMERIC, NUMERIC, UUID, VARCHAR, VARCHAR, TEXT, UUID, TEXT, JSONB, NUMERIC, NUMERIC, UUID[], VARCHAR, TIMESTAMPTZ, VARCHAR) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_register_usd_purchase(NUMERIC, NUMERIC, UUID, VARCHAR, NUMERIC, UUID, VARCHAR, VARCHAR, TEXT, TEXT, JSONB, BOOLEAN, TIMESTAMPTZ, NUMERIC, NUMERIC, UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_register_usd_sale(NUMERIC, NUMERIC, UUID, VARCHAR, NUMERIC, UUID, VARCHAR, VARCHAR, TEXT, TEXT, UUID[], NUMERIC, NUMERIC, JSONB, BOOLEAN, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_register_cash_out(VARCHAR, VARCHAR, NUMERIC, NUMERIC, UUID, TEXT, UUID[], BOOLEAN, TIMESTAMPTZ, NUMERIC, JSONB, VARCHAR, VARCHAR) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_update_transaction(UUID, VARCHAR, VARCHAR, NUMERIC, NUMERIC, NUMERIC, NUMERIC, UUID, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_delete_transaction(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_update_banknote(UUID, VARCHAR, INT, UUID, VARCHAR, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_delete_banknote(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_create_credit(VARCHAR, NUMERIC, NUMERIC, VARCHAR, VARCHAR, INT, INT, TIMESTAMPTZ, DATE, UUID, VARCHAR, VARCHAR, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sp_register_credit_payment(UUID, VARCHAR, NUMERIC, NUMERIC, VARCHAR, UUID, JSONB, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.exchange_rates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.banknotes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.credits TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.credit_installments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.credit_payments TO authenticated;
GRANT SELECT ON public.vw_account_summary TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_register_sale(VARCHAR, NUMERIC, NUMERIC, UUID, VARCHAR, VARCHAR, TEXT, UUID, TEXT, JSONB, NUMERIC, NUMERIC, UUID[], VARCHAR, TIMESTAMPTZ, VARCHAR) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_register_usd_purchase(NUMERIC, NUMERIC, UUID, VARCHAR, NUMERIC, UUID, VARCHAR, VARCHAR, TEXT, TEXT, JSONB, BOOLEAN, TIMESTAMPTZ, NUMERIC, NUMERIC, UUID[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_register_usd_sale(NUMERIC, NUMERIC, UUID, VARCHAR, NUMERIC, UUID, VARCHAR, VARCHAR, TEXT, TEXT, UUID[], NUMERIC, NUMERIC, JSONB, BOOLEAN, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_register_cash_out(VARCHAR, VARCHAR, NUMERIC, NUMERIC, UUID, TEXT, UUID[], BOOLEAN, TIMESTAMPTZ, NUMERIC, JSONB, VARCHAR, VARCHAR) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_update_transaction(UUID, VARCHAR, VARCHAR, NUMERIC, NUMERIC, NUMERIC, NUMERIC, UUID, UUID, TEXT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_delete_transaction(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_update_banknote(UUID, VARCHAR, INT, UUID, VARCHAR, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_delete_banknote(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_create_credit(VARCHAR, NUMERIC, NUMERIC, VARCHAR, VARCHAR, INT, INT, TIMESTAMPTZ, DATE, UUID, VARCHAR, VARCHAR, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sp_register_credit_payment(UUID, VARCHAR, NUMERIC, NUMERIC, VARCHAR, UUID, JSONB, TEXT, TIMESTAMPTZ) TO authenticated;

-- Force PostgREST (Supabase API) to immediately refresh its schema cache
NOTIFY pgrst, 'reload schema';
