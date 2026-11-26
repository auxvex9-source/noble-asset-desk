CREATE OR REPLACE FUNCTION public.mamba_create_quote(p_package_id uuid, p_annual_request_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_package public.mamba_packages%ROWTYPE;
  v_request public.mamba_annual_requests%ROWTYPE;
  v_currency text;
  v_price numeric;
  v_quote public.mamba_exchange_quotes%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT upper(COALESCE(currency_code, 'USD')) INTO v_currency FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND THEN v_currency := 'USD'; END IF;
  IF v_currency <> 'USD' THEN RAISE EXCEPTION 'Mamba subscriptions are billed in USD for now; your wallet currency is %', v_currency; END IF;
  SELECT * INTO v_package FROM public.mamba_packages WHERE id = p_package_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Mamba package is unavailable'; END IF;
  IF p_annual_request_id IS NULL THEN
    v_price := v_package.price_usd;
    INSERT INTO public.mamba_exchange_quotes (user_id, package_id, quote_type, price_usd, wallet_currency, exchange_rate, wallet_amount, rate_date, expires_at)
    VALUES (v_user_id, v_package.id, 'MONTHLY', v_price, 'USD', 1, v_price, CURRENT_DATE, now() + interval '15 minutes')
    RETURNING * INTO v_quote;
  ELSE
    SELECT * INTO v_request FROM public.mamba_annual_requests WHERE id = p_annual_request_id AND user_id = v_user_id;
    IF NOT FOUND OR v_request.status <> 'APPROVED_AWAITING_PAYMENT' OR v_request.package_id <> v_package.id THEN RAISE EXCEPTION 'Annual request is not approved for payment'; END IF;
    v_price := v_request.annual_price_usd;
    INSERT INTO public.mamba_exchange_quotes (user_id, package_id, annual_request_id, quote_type, price_usd, wallet_currency, exchange_rate, wallet_amount, rate_date, expires_at)
    VALUES (v_user_id, v_package.id, v_request.id, 'ANNUAL', v_price, 'USD', 1, v_price, CURRENT_DATE, now() + interval '15 minutes')
    RETURNING * INTO v_quote;
  END IF;
  RETURN jsonb_build_object('quote_id', v_quote.id, 'price_usd', v_quote.price_usd, 'wallet_amount', v_quote.wallet_amount, 'wallet_currency', v_quote.wallet_currency, 'expires_at', v_quote.expires_at);
END;
$function$;
GRANT EXECUTE ON FUNCTION public.mamba_create_quote(uuid, uuid) TO authenticated;
