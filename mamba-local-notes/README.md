# Mamba Robot — local notes (do not deploy from here)

The live Mamba Robot backend is the one Lovable Cloud created in the project's
database (tables mamba_packages, mamba_subscriptions, mamba_annual_requests,
mamba_exchange_quotes, mamba_robot_settings, mamba_trade_records,
mamba_admin_audit and the mamba_* functions). The app code in
src/components/dashboard/MambaRobot.tsx and src/components/admin/MambaAdmin.tsx
talks to that backend.

20261126000000_mamba_robot.sql was an earlier standalone design written before
Lovable's backend was discovered. It was NEVER applied and must not be applied:
its table definitions differ from the live ones and would conflict.

Applied to the live database on 2026-11-26 (through the Lovable SQL editor):
- seed_part1.sql, seed_part2.sql, seed_part3.sql: 50 packages + settings row
- fn_create_quote.sql: adds public.mamba_create_quote(uuid, uuid)
- fn_fix_purchase.sql: declares v_transaction_id in mamba_purchase_subscription
