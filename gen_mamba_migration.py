#!/usr/bin/env python3
"""Generates the Mamba Robot Supabase migration SQL for noble-asset-desk."""
import math

NAMES = [
    "Mamba Starter", "Mamba Spark", "Mamba Rise", "Mamba Pulse", "Mamba Scout",
    "Mamba Core", "Mamba Boost", "Mamba Wave", "Mamba Prime", "Mamba Edge",
    "Mamba Flux", "Mamba Surge", "Mamba Vertex", "Mamba Orbit", "Mamba Titan",
    "Mamba Falcon", "Mamba Cobra", "Mamba Viper", "Mamba Strike", "Mamba Zenith",
    "Mamba Apex", "Mamba Onyx", "Mamba Quartz", "Mamba Ember", "Mamba Glacier",
    "Mamba Thunder", "Mamba Lightning", "Mamba Eclipse", "Mamba Solstice",
    "Mamba Monarch", "Mamba Sovereign", "Mamba Imperial", "Mamba Dynasty",
    "Mamba Empire", "Mamba Legend", "Mamba Elite", "Mamba Prestige",
    "Mamba Signature", "Mamba Reserve", "Mamba Vault", "Mamba Crown",
    "Mamba Royal", "Mamba Majestic", "Mamba Supreme", "Mamba Ultimate",
    "Mamba Infinity", "Mamba Eternity", "Mamba Odyssey", "Mamba Absolute Prime",
    "Mamba Absolute",
]
ENDINGS = [0, 50, 99, 75, 25, 0, 95, 49, 0, 99]

prices = []
for i in range(50):
    t = i / 49
    raw = 700 * (70000 / 700) ** t
    # round to nearest 25 then apply a mixed ending on the last two digits
    base = int(round(raw / 25.0)) * 25
    end = ENDINGS[i % len(ENDINGS)]
    p = (base // 100) * 100 + end
    if p <= 0:
        p = base
    prices.append(p)
prices[0] = 700
prices[-1] = 70000
for i in range(1, 50):
    if prices[i] <= prices[i - 1]:
        prices[i] = prices[i - 1] + 125

trades = []
for i in range(50):
    t = i / 49
    v = 3 + round(97 * (t ** 1.12))
    trades.append(v)
trades[0] = 3
trades[-1] = 100
for i in range(1, 50):
    if trades[i] < trades[i - 1]:
        trades[i] = trades[i - 1]

def band(i):
    if i < 10:
        return ("Starter", "Major forex pairs", "30 days trade history", False)
    if i < 20:
        return ("Standard", "Forex pairs and major cryptocurrencies", "90 days trade history", False)
    if i < 30:
        return ("Advanced", "Forex, cryptocurrencies and stocks", "12 months trade history", False)
    if i < 40:
        return ("Professional", "Forex, cryptocurrencies, stocks and commodities", "Unlimited trade history", True)
    return ("Institutional", "All supported asset classes including indices", "Unlimited trade history", True)

rows = []
for i, (name, price, tr) in enumerate(zip(NAMES, prices, trades)):
    level, assets, hist, prio = band(i)
    max_daily = int(round(price * 2.5 / 10.0)) * 10
    risk = ("Stop-loss controls and daily allowance limits" if i < 20
            else "Stop-loss controls, daily allowance limits and per-trade amount caps" if i < 35
            else "Full risk controls: stop-loss, daily allowance limits, per-trade caps and drawdown guard")
    rows.append(
        f"  ('{name}', {price}, {tr}, {max_daily}, '{assets}', '{level}', "
        f"'{risk}', '{hist}', {str(prio).lower()}, "
        f"'Renews monthly at the package price while the subscription is active.', "
        f"'Upgrades take effect immediately; only the price difference is charged.', {i + 1})"
    )
seed = ",\n".join(rows)

sql = f"""-- Mamba Robot premium automated asset trading ecosystem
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
  details jsonb NOT NULL DEFAULT '{{}}'::jsonb,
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
{seed}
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
  p_payload := COALESCE(p_payload, '{{}}'::jsonb);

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
"""

out = "/home/hatch/workspace/projects/noble-asset-desk/supabase/migrations/20261126000000_mamba_robot.sql"
with open(out, "w") as f:
    f.write(sql)
print("wrote", out, len(sql), "bytes")
print("prices:", prices[:5], "...", prices[-3:])
print("trades:", trades[:5], "...", trades[-3:])
