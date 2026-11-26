-- Mamba Robot premium automated asset trading ecosystem
-- Adds packages, subscriptions, annual requests, trades, settings and an
-- audit log, plus secure server-side functions for purchase, annual
-- decisions, trade gating and admin actions. No existing table is changed
-- except one new transaction type.

ALTER TYPE public.txn_type ADD VALUE IF NOT EXISTS 'MAMBA_SUBSCRIPTION';

-- ---------------------------------------------------------------- packages
CREATE TABLE IF NOT EXISTS public.mamba_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  price numeric NOT NULL CHECK (price > 0),
  daily_trades integer NOT NULL CHECK (daily_trades > 0),
  max_daily_amount numeric NOT NULL DEFAULT 0,
  asset_categories text NOT NULL DEFAULT '',
  strategy_level text NOT NULL DEFAULT '',
  risk_features text NOT NULL DEFAULT '',
  history_access text NOT NULL DEFAULT '',
  priority_execution boolean NOT NULL DEFAULT false,
  renewal_terms text NOT NULL DEFAULT '',
  upgrade_terms text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------ subscriptions
CREATE TABLE IF NOT EXISTS public.mamba_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  package_id uuid REFERENCES public.mamba_packages(id),
  package_name text NOT NULL,
  price_paid numeric NOT NULL DEFAULT 0,
  period text NOT NULL DEFAULT 'MONTHLY' CHECK (period IN ('MONTHLY','ANNUAL')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED','SUSPENDED','EXPIRED','REPLACED','CANCELLED')),
  daily_allowance integer NOT NULL,
  allowance_override integer,
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mamba_subs_user_idx ON public.mamba_subscriptions (user_id, created_at DESC);

-- ---------------------------------------------------------- annual requests
CREATE TABLE IF NOT EXISTS public.mamba_annual_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  package_id uuid REFERENCES public.mamba_packages(id),
  package_name text NOT NULL,
  proposed_price numeric NOT NULL CHECK (proposed_price > 0),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','DECLINED')),
  admin_note text NOT NULL DEFAULT '',
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid
);

-- ------------------------------------------------------------------ trades
CREATE TABLE IF NOT EXISTS public.mamba_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.mamba_subscriptions(id),
  reference text NOT NULL UNIQUE,
  asset text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('BUY','SELL')),
  amount numeric NOT NULL CHECK (amount > 0),
  run_minutes integer NOT NULL DEFAULT 60,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','EXECUTING','COMPLETED','CANCELLED','FAILED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS mamba_trades_user_day_idx ON public.mamba_trades (user_id, created_at DESC);

-- ---------------------------------------------------------------- settings
CREATE TABLE IF NOT EXISTS public.mamba_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  subscriptions_enabled boolean NOT NULL DEFAULT true,
  global_pause boolean NOT NULL DEFAULT false,
  emergency_shutdown boolean NOT NULL DEFAULT false,
  execution_configured boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.mamba_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- --------------------------------------------------------------- audit log
CREATE TABLE IF NOT EXISTS public.mamba_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  target_user_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------ grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mamba_packages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mamba_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mamba_annual_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mamba_trades TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mamba_settings TO authenticated;
GRANT SELECT, INSERT ON public.mamba_audit_log TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

ALTER TABLE public.mamba_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mamba_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mamba_annual_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mamba_trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mamba_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mamba_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mamba packages readable" ON public.mamba_packages;
CREATE POLICY "mamba packages readable" ON public.mamba_packages
  FOR SELECT TO authenticated USING (enabled OR public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "mamba packages admin write" ON public.mamba_packages;
CREATE POLICY "mamba packages admin write" ON public.mamba_packages
  FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "mamba subs own or admin" ON public.mamba_subscriptions;
CREATE POLICY "mamba subs own or admin" ON public.mamba_subscriptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "mamba annual own or admin" ON public.mamba_annual_requests;
CREATE POLICY "mamba annual own or admin" ON public.mamba_annual_requests
  FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "mamba trades own or admin" ON public.mamba_trades;
CREATE POLICY "mamba trades own or admin" ON public.mamba_trades
  FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "mamba settings readable" ON public.mamba_settings;
CREATE POLICY "mamba settings readable" ON public.mamba_settings
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "mamba audit admin only" ON public.mamba_audit_log;
CREATE POLICY "mamba audit admin only" ON public.mamba_audit_log
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- ------------------------------------------------------------- seed catalog
INSERT INTO public.mamba_packages
  (name, price, daily_trades, max_daily_amount, asset_categories, strategy_level,
   risk_features, history_access, priority_execution, renewal_terms, upgrade_terms, sort)
SELECT v.name, v.price, v.daily_trades, v.max_daily_amount, v.asset_categories, v.strategy_level,
       v.risk_features, v.history_access, v.priority_execution, v.renewal_terms, v.upgrade_terms, v.sort
FROM (VALUES
  ('Mamba Starter', 700, 3, 1750, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 1),
  ('Mamba Spark', 750, 4, 1880, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 2),
  ('Mamba Rise', 899, 6, 2250, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 3),
  ('Mamba Pulse', 975, 7, 2440, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 4),
  ('Mamba Scout', 1025, 9, 2560, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 5),
  ('Mamba Core', 1100, 11, 2750, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 6),
  ('Mamba Boost', 1295, 12, 3240, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 7),
  ('Mamba Wave', 1349, 14, 3370, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 8),
  ('Mamba Prime', 1400, 16, 3500, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 9),
  ('Mamba Edge', 1699, 18, 4250, 'Major forex pairs', 'Starter', 'Stop-loss controls and daily allowance limits', '30 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 10),
  ('Mamba Flux', 1800, 19, 4500, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 11),
  ('Mamba Surge', 1950, 21, 4880, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 12),
  ('Mamba Vertex', 2199, 23, 5500, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 13),
  ('Mamba Orbit', 2375, 25, 5940, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 14),
  ('Mamba Titan', 2625, 27, 6560, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 15),
  ('Mamba Falcon', 2800, 29, 7000, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 16),
  ('Mamba Cobra', 3195, 31, 7990, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 17),
  ('Mamba Viper', 3449, 33, 8620, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 18),
  ('Mamba Strike', 3800, 35, 9500, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 19),
  ('Mamba Zenith', 4199, 37, 10500, 'Forex pairs and major cryptocurrencies', 'Standard', 'Stop-loss controls and daily allowance limits', '90 days trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 20),
  ('Mamba Apex', 4500, 39, 11250, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 21),
  ('Mamba Onyx', 5050, 41, 12620, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 22),
  ('Mamba Quartz', 5599, 43, 14000, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 23),
  ('Mamba Ember', 6075, 45, 15190, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 24),
  ('Mamba Glacier', 6625, 47, 16560, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 25),
  ('Mamba Thunder', 7300, 49, 18250, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 26),
  ('Mamba Lightning', 8095, 51, 20240, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 27),
  ('Mamba Eclipse', 8849, 53, 22120, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 28),
  ('Mamba Solstice', 9700, 55, 24250, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 29),
  ('Mamba Monarch', 10699, 57, 26750, 'Forex, cryptocurrencies and stocks', 'Advanced', 'Stop-loss controls, daily allowance limits and per-trade amount caps', '12 months trade history', false, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 30),
  ('Mamba Sovereign', 11700, 59, 29250, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Stop-loss controls, daily allowance limits and per-trade amount caps', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 31),
  ('Mamba Imperial', 12950, 61, 32380, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Stop-loss controls, daily allowance limits and per-trade amount caps', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 32),
  ('Mamba Dynasty', 14199, 63, 35500, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Stop-loss controls, daily allowance limits and per-trade amount caps', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 33),
  ('Mamba Empire', 15575, 65, 38940, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Stop-loss controls, daily allowance limits and per-trade amount caps', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 34),
  ('Mamba Legend', 17125, 67, 42810, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Stop-loss controls, daily allowance limits and per-trade amount caps', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 35),
  ('Mamba Elite', 18700, 70, 46750, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 36),
  ('Mamba Prestige', 20695, 72, 51740, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 37),
  ('Mamba Signature', 22649, 74, 56620, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 38),
  ('Mamba Reserve', 24900, 76, 62250, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 39),
  ('Mamba Vault', 27399, 78, 68500, 'Forex, cryptocurrencies, stocks and commodities', 'Professional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 40),
  ('Mamba Crown', 30000, 80, 75000, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 41),
  ('Mamba Royal', 33050, 82, 82620, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 42),
  ('Mamba Majestic', 36299, 85, 90750, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 43),
  ('Mamba Supreme', 39875, 87, 99690, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 44),
  ('Mamba Ultimate', 43725, 89, 109310, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 45),
  ('Mamba Infinity', 48000, 91, 120000, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 46),
  ('Mamba Eternity', 52895, 93, 132240, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 47),
  ('Mamba Odyssey', 58049, 96, 145120, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 48),
  ('Mamba Absolute Prime', 63700, 98, 159250, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 49),
  ('Mamba Absolute', 70000, 100, 175000, 'All supported asset classes including indices', 'Institutional', 'Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard', 'Unlimited trade history', true, 'Renews monthly at the package price while the subscription is active.', 'Upgrades take effect immediately; only the price difference is charged.', 50)
) AS v(name, price, daily_trades, max_daily_amount, asset_categories, strategy_level,
       risk_features, history_access, priority_execution, renewal_terms, upgrade_terms, sort)
WHERE NOT EXISTS (SELECT 1 FROM public.mamba_packages LIMIT 1);

-- ============================================================== FUNCTIONS

-- Purchase / renew / upgrade a monthly package. Atomic, idempotent.
CREATE OR REPLACE FUNCTION public.mamba_purchase(p_package_id uuid, p_idempotency_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pkg public.mamba_packages%ROWTYPE;
  v_set public.mamba_settings%ROWTYPE;
  v_bal public.account_balances%ROWTYPE;
  v_cur public.mamba_subscriptions%ROWTYPE;
  v_existing public.mamba_subscriptions%ROWTYPE;
  v_charge numeric;
  v_sub_id uuid;
  v_expires timestamptz;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'A valid reference is required';
  END IF;

  SELECT * INTO v_existing FROM public.mamba_subscriptions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.user_id <> v_user THEN RAISE EXCEPTION 'Reference already used'; END IF;
    RETURN jsonb_build_object('ok', true, 'replayed', true, 'subscription_id', v_existing.id,
                              'charged', v_existing.price_paid, 'expires_at', v_existing.expires_at);
  END IF;

  SELECT * INTO v_set FROM public.mamba_settings WHERE id = 1 FOR UPDATE;
  IF NOT v_set.subscriptions_enabled OR v_set.emergency_shutdown THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SUBSCRIPTIONS_UNAVAILABLE',
      'message', 'Mamba Robot subscriptions are not available right now.');
  END IF;

  SELECT * INTO v_pkg FROM public.mamba_packages WHERE id = p_package_id FOR UPDATE;
  IF NOT FOUND OR NOT v_pkg.enabled THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PACKAGE_UNAVAILABLE',
      'message', 'This package is not available.');
  END IF;

  SELECT * INTO v_bal FROM public.account_balances WHERE user_id = v_user FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.account_balances (user_id, balance, equity, pnl)
    VALUES (v_user, 0, 0, 0) RETURNING * INTO v_bal;
  END IF;

  SELECT * INTO v_cur FROM public.mamba_subscriptions
   WHERE user_id = v_user AND status IN ('ACTIVE','PAUSED') AND expires_at > now()
   ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

  IF FOUND AND v_cur.package_id = v_pkg.id THEN
    v_charge := v_pkg.price;
    v_expires := GREATEST(v_cur.expires_at, now()) + interval '30 days';
  ELSIF FOUND AND v_pkg.price > v_cur.price_paid THEN
    v_charge := v_pkg.price - v_cur.price_paid;
    v_expires := now() + interval '30 days';
  ELSE
    v_charge := v_pkg.price;
    v_expires := now() + interval '30 days';
  END IF;

  IF v_bal.balance < v_charge THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INSUFFICIENT_WALLET_BALANCE',
      'balance', v_bal.balance, 'price', v_charge, 'shortfall', v_charge - v_bal.balance,
      'message', 'Your wallet balance is not enough for this package.');
  END IF;

  UPDATE public.account_balances
     SET balance = balance - v_charge, equity = GREATEST(equity - v_charge, 0)
   WHERE user_id = v_user;

  IF FOUND THEN
    UPDATE public.mamba_subscriptions SET status = 'REPLACED', updated_at = now() WHERE id = v_cur.id;
  END IF;

  INSERT INTO public.mamba_subscriptions
    (user_id, package_id, package_name, price_paid, period, status, daily_allowance, expires_at, idempotency_key)
  VALUES (v_user, v_pkg.id, v_pkg.name, v_charge, 'MONTHLY', 'ACTIVE', v_pkg.daily_trades, v_expires, p_idempotency_key)
  RETURNING id INTO v_sub_id;

  INSERT INTO public.transactions (user_id, type, amount, note)
  VALUES (v_user, 'MAMBA_SUBSCRIPTION', -v_charge, 'Mamba Robot subscription: ' || v_pkg.name);

  INSERT INTO public.mamba_audit_log (actor_id, actor_email, action, target_user_id, details)
  VALUES (v_user, '', 'SUBSCRIPTION_PURCHASE', v_user,
          jsonb_build_object('package', v_pkg.name, 'charged', v_charge, 'subscription_id', v_sub_id));

  RETURN jsonb_build_object('ok', true, 'replayed', false, 'subscription_id', v_sub_id,
                            'charged', v_charge, 'expires_at', v_expires,
                            'balance_after', v_bal.balance - v_charge);
END;
$$;
GRANT EXECUTE ON FUNCTION public.mamba_purchase(uuid, text) TO authenticated;

-- Request an annual subscription at a proposed price (admin decides).
CREATE OR REPLACE FUNCTION public.mamba_request_annual(p_package_id uuid, p_proposed_price numeric, p_idempotency_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pkg public.mamba_packages%ROWTYPE;
  v_req public.mamba_annual_requests%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_proposed_price IS NULL OR p_proposed_price <= 0 THEN RAISE EXCEPTION 'Proposed price must be greater than zero'; END IF;
  SELECT * INTO v_req FROM public.mamba_annual_requests WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_req.user_id <> v_user THEN RAISE EXCEPTION 'Reference already used'; END IF;
    RETURN jsonb_build_object('ok', true, 'replayed', true, 'request_id', v_req.id, 'status', v_req.status);
  END IF;
  SELECT * INTO v_pkg FROM public.mamba_packages WHERE id = p_package_id;
  IF NOT FOUND OR NOT v_pkg.enabled THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PACKAGE_UNAVAILABLE', 'message', 'This package is not available.');
  END IF;
  INSERT INTO public.mamba_annual_requests (user_id, package_id, package_name, proposed_price, idempotency_key)
  VALUES (v_user, v_pkg.id, v_pkg.name, p_proposed_price, p_idempotency_key)
  RETURNING id INTO v_req;
  RETURN jsonb_build_object('ok', true, 'replayed', false, 'request_id', v_req.id, 'status', 'PENDING');
END;
$$;
GRANT EXECUTE ON FUNCTION public.mamba_request_annual(uuid, numeric, text) TO authenticated;

-- Admin decision on an annual request. Approval charges the wallet once.
CREATE OR REPLACE FUNCTION public.mamba_admin_decide_annual(p_request_id uuid, p_approve boolean, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_req public.mamba_annual_requests%ROWTYPE;
  v_pkg public.mamba_packages%ROWTYPE;
  v_bal public.account_balances%ROWTYPE;
  v_sub_id uuid;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  SELECT * INTO v_req FROM public.mamba_annual_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF v_req.status <> 'PENDING' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED', 'status', v_req.status);
  END IF;

  IF NOT p_approve THEN
    UPDATE public.mamba_annual_requests
       SET status = 'DECLINED', admin_note = COALESCE(p_note, ''), decided_at = now(), decided_by = v_admin
     WHERE id = p_request_id;
    INSERT INTO public.mamba_audit_log (actor_id, actor_email, action, target_user_id, details)
    VALUES (v_admin, '', 'ANNUAL_DECLINED', v_req.user_id, jsonb_build_object('request_id', p_request_id));
    RETURN jsonb_build_object('ok', true, 'status', 'DECLINED');
  END IF;

  SELECT * INTO v_bal FROM public.account_balances WHERE user_id = v_req.user_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.account_balances (user_id, balance, equity, pnl)
    VALUES (v_req.user_id, 0, 0, 0) RETURNING * INTO v_bal;
  END IF;
  IF v_bal.balance < v_req.proposed_price THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INSUFFICIENT_WALLET_BALANCE',
      'balance', v_bal.balance, 'price', v_req.proposed_price,
      'shortfall', v_req.proposed_price - v_bal.balance,
      'message', 'The customer wallet balance is not enough for the approved annual price. The request stays pending.');
  END IF;

  SELECT * INTO v_pkg FROM public.mamba_packages WHERE id = v_req.package_id;
  UPDATE public.account_balances
     SET balance = balance - v_req.proposed_price, equity = GREATEST(equity - v_req.proposed_price, 0)
   WHERE user_id = v_req.user_id;
  UPDATE public.mamba_subscriptions SET status = 'REPLACED', updated_at = now()
   WHERE user_id = v_req.user_id AND status IN ('ACTIVE','PAUSED') AND expires_at > now();
  INSERT INTO public.mamba_subscriptions
    (user_id, package_id, package_name, price_paid, period, status, daily_allowance, expires_at)
  VALUES (v_req.user_id, v_req.package_id, v_req.package_name, v_req.proposed_price, 'ANNUAL', 'ACTIVE',
          COALESCE(v_pkg.daily_trades, 3), now() + interval '365 days')
  RETURNING id INTO v_sub_id;
  INSERT INTO public.transactions (user_id, type, amount, note)
  VALUES (v_req.user_id, 'MAMBA_SUBSCRIPTION', -v_req.proposed_price,
          'Mamba Robot annual subscription: ' || v_req.package_name);
  UPDATE public.mamba_annual_requests
     SET status = 'APPROVED', admin_note = COALESCE(p_note, ''), decided_at = now(), decided_by = v_admin
   WHERE id = p_request_id;
  INSERT INTO public.mamba_audit_log (actor_id, actor_email, action, target_user_id, details)
  VALUES (v_admin, '', 'ANNUAL_APPROVED', v_req.user_id,
          jsonb_build_object('request_id', p_request_id, 'charged', v_req.proposed_price, 'subscription_id', v_sub_id));
  RETURN jsonb_build_object('ok', true, 'status', 'APPROVED', 'subscription_id', v_sub_id, 'charged', v_req.proposed_price);
END;
$$;
GRANT EXECUTE ON FUNCTION public.mamba_admin_decide_annual(uuid, boolean, text) TO authenticated;

-- Place a Mamba trade. Enforces subscription, pause switches and the daily
-- allowance on the server. While no execution service is configured it
-- refuses honestly and records nothing.
CREATE OR REPLACE FUNCTION public.mamba_place_trade(p_asset text, p_direction text, p_amount numeric, p_run_minutes integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_set public.mamba_settings%ROWTYPE;
  v_sub public.mamba_subscriptions%ROWTYPE;
  v_used integer;
  v_allow integer;
  v_ref text;
  v_trade_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO v_set FROM public.mamba_settings WHERE id = 1;
  IF v_set.emergency_shutdown OR v_set.global_pause THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TRADING_PAUSED',
      'message', 'Mamba Robot trading is paused right now.');
  END IF;
  SELECT * INTO v_sub FROM public.mamba_subscriptions
   WHERE user_id = v_user AND expires_at > now() AND status IN ('ACTIVE','PAUSED')
   ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NO_ACTIVE_SUBSCRIPTION',
      'message', 'You need an active Mamba Robot subscription to place a trade.');
  END IF;
  IF v_sub.status = 'PAUSED' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SUBSCRIPTION_PAUSED',
      'message', 'Your Mamba Robot subscription is paused.');
  END IF;
  v_allow := COALESCE(v_sub.allowance_override, v_sub.daily_allowance);
  SELECT count(*) INTO v_used FROM public.mamba_trades
   WHERE user_id = v_user AND (created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date
     AND status IN ('PENDING','EXECUTING','COMPLETED');
  IF v_used >= v_allow THEN
    RETURN jsonb_build_object('ok', false, 'error', 'DAILY_ALLOWANCE_REACHED',
      'used', v_used, 'allowance', v_allow,
      'message', 'You have used all of today''s Mamba trades. Your allowance resets at midnight UTC.');
  END IF;
  IF NOT v_set.execution_configured THEN
    RETURN jsonb_build_object('ok', false, 'error', 'LIVE_EXECUTION_NOT_CONFIGURED',
      'message', 'Live execution is not configured. No trade was placed and nothing was charged.');
  END IF;
  v_ref := 'MR-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 10));
  INSERT INTO public.mamba_trades (user_id, subscription_id, reference, asset, direction, amount, run_minutes, status)
  VALUES (v_user, v_sub.id, v_ref, p_asset, p_direction, p_amount, COALESCE(p_run_minutes, 60), 'PENDING')
  RETURNING id INTO v_trade_id;
  RETURN jsonb_build_object('ok', true, 'trade_id', v_trade_id, 'reference', v_ref, 'status', 'PENDING');
END;
$$;
GRANT EXECUTE ON FUNCTION public.mamba_place_trade(text, text, numeric, integer) TO authenticated;

-- Admin actions: subscriber controls, package edits and global switches.
-- Every action is written to the audit log. Prices and completed trade
-- results are never altered here.
CREATE OR REPLACE FUNCTION public.mamba_admin_action(p_action text, p_target_user_id uuid, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_sub public.mamba_subscriptions%ROWTYPE;
  v_days integer;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  p_payload := COALESCE(p_payload, '{}'::jsonb);

  IF p_action = 'set_global' THEN
    UPDATE public.mamba_settings SET
      subscriptions_enabled = COALESCE((p_payload->>'subscriptions_enabled')::boolean, subscriptions_enabled),
      global_pause = COALESCE((p_payload->>'global_pause')::boolean, global_pause),
      emergency_shutdown = COALESCE((p_payload->>'emergency_shutdown')::boolean, emergency_shutdown),
      updated_at = now(), updated_by = v_admin
    WHERE id = 1;
  ELSIF p_action IN ('suspend','resume','pause_user') THEN
    SELECT * INTO v_sub FROM public.mamba_subscriptions
     WHERE user_id = p_target_user_id AND status IN ('ACTIVE','PAUSED','SUSPENDED')
     ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_SUBSCRIPTION'); END IF;
    UPDATE public.mamba_subscriptions SET
      status = CASE p_action WHEN 'suspend' THEN 'SUSPENDED' WHEN 'pause_user' THEN 'PAUSED' ELSE 'ACTIVE' END,
      updated_at = now()
    WHERE id = v_sub.id;
  ELSIF p_action = 'extend' THEN
    v_days := COALESCE((p_payload->>'days')::integer, 0);
    IF v_days = 0 THEN RETURN jsonb_build_object('ok', false, 'error', 'DAYS_REQUIRED'); END IF;
    SELECT * INTO v_sub FROM public.mamba_subscriptions
     WHERE user_id = p_target_user_id ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_SUBSCRIPTION'); END IF;
    UPDATE public.mamba_subscriptions
       SET expires_at = GREATEST(expires_at, now()) + (v_days || ' days')::interval,
           status = CASE WHEN status = 'EXPIRED' THEN 'ACTIVE' ELSE status END,
           updated_at = now()
     WHERE id = v_sub.id;
  ELSIF p_action = 'set_allowance' THEN
    SELECT * INTO v_sub FROM public.mamba_subscriptions
     WHERE user_id = p_target_user_id ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_SUBSCRIPTION'); END IF;
    UPDATE public.mamba_subscriptions
       SET allowance_override = NULLIF((p_payload->>'allowance')::integer, -1), updated_at = now()
     WHERE id = v_sub.id;
  ELSIF p_action = 'change_package' THEN
    SELECT * INTO v_sub FROM public.mamba_subscriptions
     WHERE user_id = p_target_user_id ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_SUBSCRIPTION'); END IF;
    UPDATE public.mamba_subscriptions s SET
      package_id = p.id, package_name = p.name, daily_allowance = p.daily_trades, updated_at = now()
    FROM public.mamba_packages p
    WHERE s.id = v_sub.id AND p.id = (p_payload->>'package_id')::uuid;
  ELSIF p_action = 'update_package' THEN
    UPDATE public.mamba_packages SET
      price = COALESCE((p_payload->>'price')::numeric, price),
      daily_trades = COALESCE((p_payload->>'daily_trades')::integer, daily_trades),
      enabled = COALESCE((p_payload->>'enabled')::boolean, enabled),
      updated_at = now()
    WHERE id = (p_payload->>'package_id')::uuid;
  ELSE
    RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_ACTION');
  END IF;

  INSERT INTO public.mamba_audit_log (actor_id, actor_email, action, target_user_id, details)
  VALUES (v_admin, '', 'ADMIN_' || upper(p_action), p_target_user_id, p_payload);
  RETURN jsonb_build_object('ok', true, 'action', p_action);
END;
$$;
GRANT EXECUTE ON FUNCTION public.mamba_admin_action(text, uuid, jsonb) TO authenticated;
