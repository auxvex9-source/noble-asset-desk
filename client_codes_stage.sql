-- Client codes for the withdrawal flow (Jim, 2026-12-02).
-- Admin sets up to six codes per client (COT, IMF, TAX, APT, NRT, PIN).
-- During withdrawal the client must enter each set code one step at a time,
-- in this order; a wrong code stops the flow with a code error.
-- Codes are never readable by clients: they only learn which steps are
-- required (withdrawal_code_steps) and whether an entry matches
-- (verify_withdrawal_code). Final submission re-verifies every code
-- server-side inside submit_withdrawal before the request row is created,
-- so the existing hold-funds trigger still runs on insert.

create table if not exists public.client_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  cot_code text not null default '',
  imf_code text not null default '',
  tax_code text not null default '',
  apt_code text not null default '',
  nrt_code text not null default '',
  pin_code text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.client_codes enable row level security;

create policy "Admins view client codes" on public.client_codes
  for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

create policy "Admins create client codes" on public.client_codes
  for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin'::app_role));

create policy "Admins update client codes" on public.client_codes
  for update to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role))
  with check (public.has_role(auth.uid(), 'admin'::app_role));

create policy "Admins delete client codes" on public.client_codes
  for delete to authenticated
  using (public.has_role(auth.uid(), 'admin'::app_role));

create trigger client_codes_touch
  before update on public.client_codes
  for each row execute function public.touch_updated_at();

-- Which code steps the signed-in client must pass (booleans only, no values).
create or replace function public.withdrawal_code_steps()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(
    (select jsonb_build_object(
       'cot', cot_code <> '',
       'imf', imf_code <> '',
       'tax', tax_code <> '',
       'apt', apt_code <> '',
       'nrt', nrt_code <> '',
       'pin', pin_code <> '')
     from public.client_codes
     where user_id = auth.uid()),
    '{"cot": false, "imf": false, "tax": false, "apt": false, "nrt": false, "pin": false}'::jsonb);
$$;

-- Check one step's code for the signed-in client without exposing the code.
create or replace function public.verify_withdrawal_code(p_step text, p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected text;
begin
  select case p_step
      when 'cot' then cot_code
      when 'imf' then imf_code
      when 'tax' then tax_code
      when 'apt' then apt_code
      when 'nrt' then nrt_code
      when 'pin' then pin_code
    end
    into v_expected
    from public.client_codes
    where user_id = auth.uid();
  if v_expected is null or v_expected = '' then
    return true;
  end if;
  return v_expected = btrim(coalesce(p_code, ''));
end;
$$;

-- Submit a withdrawal. Re-verifies every set code server-side, then inserts
-- the request (the hold-funds trigger debits balance/equity on insert and
-- raises if the amount exceeds the balance).
create or replace function public.submit_withdrawal(
  p_amount numeric,
  p_method text,
  p_crypto_key text,
  p_destination text,
  p_codes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.client_codes%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter a valid amount';
  end if;

  select * into v_row from public.client_codes where user_id = auth.uid();
  if found then
    if v_row.cot_code <> '' and v_row.cot_code <> btrim(coalesce(p_codes ->> 'cot', '')) then
      raise exception 'Code error: COT code is incorrect';
    end if;
    if v_row.imf_code <> '' and v_row.imf_code <> btrim(coalesce(p_codes ->> 'imf', '')) then
      raise exception 'Code error: IMF code is incorrect';
    end if;
    if v_row.tax_code <> '' and v_row.tax_code <> btrim(coalesce(p_codes ->> 'tax', '')) then
      raise exception 'Code error: TAX code is incorrect';
    end if;
    if v_row.apt_code <> '' and v_row.apt_code <> btrim(coalesce(p_codes ->> 'apt', '')) then
      raise exception 'Code error: APT code is incorrect';
    end if;
    if v_row.nrt_code <> '' and v_row.nrt_code <> btrim(coalesce(p_codes ->> 'nrt', '')) then
      raise exception 'Code error: NRT code is incorrect';
    end if;
    if v_row.pin_code <> '' and v_row.pin_code <> btrim(coalesce(p_codes ->> 'pin', '')) then
      raise exception 'Code error: PIN is incorrect';
    end if;
  end if;

  insert into public.withdrawal_requests (user_id, amount, method, crypto_key, destination)
  values (auth.uid(), p_amount, p_method::public.withdrawal_method, coalesce(p_crypto_key, ''), p_destination)
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end;
$$;

-- Verification: table exists, functions exist.
select count(*) as client_codes_rows from public.client_codes;
select proname from pg_proc
where proname in ('withdrawal_code_steps', 'verify_withdrawal_code', 'submit_withdrawal')
order by proname;
