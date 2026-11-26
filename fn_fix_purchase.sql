DO $$
DECLARE src text;
BEGIN
  SELECT pg_get_functiondef(oid) INTO src FROM pg_proc WHERE proname = 'mamba_purchase_subscription';
  IF src IS NULL THEN RAISE EXCEPTION 'function not found'; END IF;
  IF position('v_transaction_id' in src) > 0 THEN RAISE EXCEPTION 'already fixed'; END IF;
  src := replace(src, 'v_expiry timestamptz;', 'v_expiry timestamptz; v_transaction_id uuid;');
  EXECUTE src;
END $$;
