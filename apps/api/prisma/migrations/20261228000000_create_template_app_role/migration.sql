-- ==============================================================================
-- Dedicated runtime role for this template (no password in migration)
-- ==============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'template_app') THEN
    CREATE ROLE template_app WITH LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOBYPASSRLS;
  END IF;
END $$;

-- Scope privileges strictly to the current database and its public/rls_auth schemas
GRANT USAGE ON SCHEMA "public" TO template_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" TO template_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO template_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "public" TO template_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT USAGE, SELECT ON SEQUENCES TO template_app;

GRANT USAGE ON SCHEMA rls_auth TO template_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA rls_auth TO template_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA rls_auth GRANT EXECUTE ON FUNCTIONS TO template_app;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO template_app', current_database());
END $$;
