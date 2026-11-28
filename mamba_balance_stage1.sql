-- Mamba balance feature, applied via the Lovable SQL editor on 2026-11-28.
-- Stage 1: separate Mamba balance, Mamba deposit label, wider subscription terms,
-- and deposit approval crediting the Mamba balance for Mamba deposits.

ALTER TABLE public.account_balances ADD COLUMN IF NOT EXISTS mamba_balance numeric NOT NULL DEFAULT 0;

ALTER TABLE public.deposit_requests ADD COLUMN IF NOT EXISTS is_mamba boolean NOT NULL DEFAULT false;

ALTER TABLE public.mamba_subscriptions DROP CONSTRAINT IF EXISTS term_check;
ALTER TABLE public.mamba_subscriptions ADD CONSTRAINT term_check CHECK (term = ANY (ARRAY['MONTHLY','QUARTERLY','HALF_YEAR','ANNUAL']::text[]));

CREATE OR REPLACE FUNCTION public.deposit_credit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$ begin if old.status = 'PENDING'::public.withdrawal_status and new.status = 'APPROVED'::public.withdrawal_status then insert into public.account_balances (user_id, balance, equity, mamba_balance) values (new.user_id, new.amount, new.amount, case when new.is_mamba then new.amount else 0 end) on conflict (user_id) do update set balance = public.account_balances.balance + excluded.balance, equity = public.account_balances.equity + excluded.equity, mamba_balance = public.account_balances.mamba_balance + excluded.mamba_balance; insert into public.transactions (user_id, type, amount, note) values (new.user_id, 'DEPOSIT'::public.txn_type, new.amount, 'Deposit approved: ' || new.id::text); end if; return new; end; $function$;
