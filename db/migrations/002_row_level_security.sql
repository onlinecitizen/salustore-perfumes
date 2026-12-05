-- Least-privilege hardening.
--
-- The application never exposes the database to browsers: every read and
-- write goes through the Next.js server, which authenticates the session and
-- enforces role permissions before running SQL.
--
-- On Supabase, the auto-generated PostgREST/GraphQL APIs would otherwise let
-- the public `anon` and `authenticated` roles reach these tables using the
-- publishable key. We enable Row Level Security on every table with NO
-- policies for those roles (deny-all) and revoke their privileges, so the
-- data is reachable only through the application server's database role.
--
-- The application's role owns the tables, so RLS does not restrict it.

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['stores','users','sessions','assets','categories','products',
    'inventory_receipts','customers','sales','sale_items','customer_payments','payments',
    'stock_movements','expenses','audit_events','backups']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM authenticated', t);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;
  END IF;
END $$;
