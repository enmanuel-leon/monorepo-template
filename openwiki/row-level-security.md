# PostgreSQL Native Row-Level Security (RLS)

This document details the architecture, configuration, policies, and operational procedures for PostgreSQL Native Row-Level Security (RLS) in the monorepo.

---

## 1. Architecture Overview: Database Role Segregation

PostgreSQL Row-Level Security ensures data isolation directly at the database engine level. This creates defense-in-depth: even if application-level tenant checks fail or a raw SQL injection vulnerability occurs, the database engine denies access to rows outside the authenticated tenant or user context.

### Role Segregation Model

Three database roles are relevant to this deployment:

1. **Dedicated Runtime Application Role (`template_app`)**
   - Created by migration `20261228000000_create_template_app_role` with `LOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, and `NOBYPASSRLS`.
   - The password is not stored in migrations; it is set out-of-band with `ALTER ROLE template_app PASSWORD ...`.
   - Grants are scoped to the current template database only: `CONNECT` on the database, `USAGE` on schemas `public` and `rls_auth`, `SELECT`, `INSERT`, `UPDATE`, `DELETE` on `public` tables, sequence privileges, and `EXECUTE` on `rls_auth` functions (including default privileges for future objects).
   - Used by `DATABASE_URL` for API runtime. Cannot bypass Row-Level Security policies under any circumstance.

2. **Administrative Superuser Role (`root` / `postgres`)**
   - Possesses `BYPASSRLS` and superuser privileges.
   - Bypasses all RLS policies automatically.
   - Used via `DATABASE_ADMIN_URL` for running database migrations (`prisma migrate`), schema pushing, seeds, integration test setup and queries, administrative CLI utilities (`pnpm cli`), and privileged Better Auth queries. Falls back to `DATABASE_URL` when unset, but the fail-closed runtime layout requires it.

3. **Legacy Role (`monorepo_app`)**
   - Historical role created by migration `20260930000000_enable_postgresql_rls_and_app_role`.
   - Still present on shared VPS clusters and used by other databases (for example `barajas_db`).
   - Not used by this template's runtime. Do not rotate or modify it when operating `app_template_db`.

> **Enforcement status:** App-wide runtime RLS enforcement is active. `DATABASE_URL` connects as `template_app` (`NOSUPERUSER`, `NOBYPASSRLS`), and business controller handlers execute inside `withSessionRls()` transactions that set `SET LOCAL ROLE template_app` and the session variables below. Transaction or `SET LOCAL ROLE` failures propagate (fail-closed). Better Auth uses the privileged `DATABASE_ADMIN_URL` connection because authentication queries run before a user session context exists.

### Runtime Enforcement Flow

- `apps/api/src/lib/prisma.ts` exports a `PrismaClient`-typed `prisma` proxy backed by `AsyncLocalStorage` (`apps/api/src/lib/rls-context.ts`). Inside a `withRLS()` or `withSessionRls()` callback it delegates to the active transaction client; outside any RLS context it delegates to the runtime client (`template_app`), so queries without session context are denied or filtered by RLS.
- Controllers wrap business service calls in `withSessionRls(session, ...)` after the 401 session check: items, users, organizations, organization invitations, metrics, and notifications.
- `auth.controller.ts` is intentionally not wrapped. Better Auth's Prisma adapter and hooks use `getAdminPrisma()` backed by `DATABASE_ADMIN_URL`; this is a documented server-side trust boundary. Never expose the admin URL to clients or frontend code.
- `reference.controller.ts` is not wrapped; the `country` and `timezone` SELECT policies are `USING (true)`, so read-only catalog queries work as `template_app`.
- Integration tests apply both RLS migrations in `apps/api/tests/setup/global-setup.ts` after the schema push, so fresh test databases have the roles, schemas, policies, and grants before any RLS-wrapped test runs. Tests connect to the test database with admin credentials and exercise RLS via `SET LOCAL ROLE template_app`.

### Session Variable Propagation

PostgreSQL transaction-local settings (`set_config(name, value, is_local = true)`) convey the request context to PostgreSQL:

| Setting Key | Type | Description |
|---|---|---|
| `app.current_user_id` | `uuid` | Current authenticated user ID (`sub` / session subject). |
| `app.current_user_email` | `text` | Current authenticated user email address. |
| `app.is_admin` | `boolean` | Flag indicating whether the caller has platform superadmin rights. |

These variables are initialized at the start of each scoped transaction and are automatically purged at transaction commit or rollback.

---

## 2. SQL Helper Functions (`rls_auth` Schema)

All reusable RLS predicates are encapsulated within a dedicated `rls_auth` schema to prevent naming collisions and decouple policy logic from underlying table schemas.

### `rls_auth.uid() -> uuid`
Reads `app.current_user_id`, converts empty strings to `NULL`, and casts to `uuid`. Catches exceptions if the value is malformed.

### `rls_auth.user_email() -> text`
Reads `app.current_user_email`, returning the trimmed email address or `NULL` when unset.

### `rls_auth.is_admin() -> boolean`
Evaluates whether `app.is_admin` is set to `'true'`. Returns `false` by default.

### `rls_auth.is_org_member(target_org_id uuid) -> boolean`
Executed with `SECURITY DEFINER` to avoid infinite recursion when querying the `member` table. Checks whether the current user (`rls_auth.uid()`) holds an active membership record in `target_org_id`.

### `rls_auth.has_org_role(target_org_id uuid, allowed_roles text[]) -> boolean`
Executed with `SECURITY DEFINER`. Evaluates whether the current user belongs to `target_org_id` and possesses one of the roles specified in `allowed_roles` (e.g., `ARRAY['owner', 'admin']`).

---

## 3. Granular Table Policies

Row-Level Security is enabled on all core tables:

### 3.1 Organization (`organization`)
- **SELECT**: Accessible by platform admins or active members (`rls_auth.is_org_member(id)`).
- **INSERT**: Permitted for any authenticated user (`rls_auth.uid() IS NOT NULL`) or platform admin.
- **UPDATE**: Restricted to platform admins and organization `owner` or `admin`.
- **DELETE**: Restricted to platform admins and organization `owner`.

### 3.2 Member (`member`)
- **SELECT**: Permitted if the user is an admin or a member of the same organization.
- **INSERT**: Permitted for admins, existing organization owners/admins, or self-registration when joining.
- **UPDATE**: Owners can update any member; admins can update non-owner members.
- **DELETE**: Owners can delete members; members can leave (delete self) unless they are the sole owner.

### 3.3 Invitation (`invitation`)
- **SELECT**: Accessible by admins, organization owners/admins, or recipients whose email matches `rls_auth.user_email()`.
- **INSERT**: Restricted to organization owners and admins.
- **UPDATE**: Owners/admins can manage invitations; invitees can update status to `accepted` or `rejected`.
- **DELETE**: Restricted to organization owners and admins.

### 3.4 Item (`item` - Hybrid Personal & Multi-Tenant Model)
- **SELECT**:
  - Personal items: accessible only by the creator (`organization_id IS NULL AND user_id = rls_auth.uid()`).
  - Organization items: accessible by any active organization member (`rls_auth.is_org_member(organization_id)`).
  - Platform admins can view all items.
- **INSERT**: Allowed when `user_id` matches the authenticated caller and either `organization_id` is null or caller is a member.
- **UPDATE / DELETE**: Allowed for personal items by the owner. Allowed for organization items by the creator or organization owners/admins.

### 3.5 Notification (`notification`)
- **ALL**: Strictly isolated to recipient (`user_id = rls_auth.uid()`) or platform admins.

### 3.6 User (`user`)
- **SELECT**: Visible to self, platform admins, or members who share an organization membership.
- **INSERT**: Open for registration (`true`).
- **UPDATE / DELETE**: Strictly limited to self or platform admins.

### 3.7 Authentication Secrets (`user_session`, `account`, `two_factor`, `passkey`)
- **ALL**: Strictly limited to `user_id = rls_auth.uid()`. Cross-user inspection is prohibited at the database engine level.

### 3.8 Reference Catalogs (`country`, `timezone`)
- **SELECT**: Public read for all authenticated and unauthenticated queries.
- **WRITE**: Restricted to platform admins.

### 3.9 Application Behavior Notes Under RLS
- Deleting an item owned by another tenant is hidden by the item SELECT policy and returns `404` instead of `403`, avoiding row-existence leaks.
- Organization metrics invitation counts are filtered by the invitation SELECT policy for callers who are not organization owners or admins.
- Organization creation avoids `INSERT ... RETURNING` on the new organization row by generating the UUID in the application, inserting with `createMany`, and reading the row after owner membership exists.

---

## 4. Protecting New Tables: 3-Step Guide

Follow these three steps whenever introducing a new table to the schema:

### Step 1: Enable Row-Level Security
In your Prisma migration SQL file:
```sql
ALTER TABLE "my_new_table" ENABLE ROW LEVEL SECURITY;
```

### Step 2: Define Policies Using `rls_auth`
Create declarative policies specifying `USING` (for reads, updates, deletes) and `WITH CHECK` (for inserts and updates):
```sql
CREATE POLICY my_new_table_select_policy ON "my_new_table"
  FOR SELECT USING (
    rls_auth.is_admin()
    OR (organization_id IS NOT NULL AND rls_auth.is_org_member(organization_id))
    OR (organization_id IS NULL AND user_id = rls_auth.uid())
  );

CREATE POLICY my_new_table_insert_policy ON "my_new_table"
  FOR INSERT WITH CHECK (
    user_id = rls_auth.uid()
    AND (organization_id IS NULL OR rls_auth.is_org_member(organization_id))
  );
```

### Step 3: Grant Privileges to the Runtime Application Role
Default privileges from `20261228000000_create_template_app_role` cover tables created by the migration role, but explicit grants keep ad-hoc objects safe:
```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "my_new_table" TO template_app;
```

---

## 5. Troubleshooting & Operational Guide

### Application vs. Administrative Connection Strings

The application uses a two-variable model in `apps/api/.env`:

- **`DATABASE_URL`**: Runtime connection using the dedicated `template_app` role. The API is fail-closed: queries outside an RLS transaction return no rows or violate policy checks.
- **`DATABASE_ADMIN_URL`** (required for admin operations): Administrative/superuser connection that bypasses RLS, used for Prisma migrations, seeds, tests, administrative CLI commands, and Better Auth server-side queries. Keep it server-side only. Falls back to `DATABASE_URL` when unset for backward compatibility, but the fail-closed runtime layout requires it.

```bash
# Runtime application connection (dedicated fail-closed RLS role)
DATABASE_URL=postgresql://template_app:<strong-32-char-password>@localhost:5432/app_template_db?schema=public

# Administrative/superuser connection (required for migrations, CLI, seeds, tests, Better Auth)
DATABASE_ADMIN_URL=postgresql://postgres:postgres@localhost:5432/app_template_db?schema=public
```

The documented environment precedence (system environment > `apps/api/.env` > root `.env` > code defaults) is implemented by the API environment loader.

### Operational Procedures

1. **Backup Before Changes**
   Use a PostgreSQL 17 client (for example the `pgvector/pgvector:pg17` image when the host client is older):
   ```bash
   docker run --rm --network host -e PGPASSWORD -v /tmp/backups:/backups \
     pgvector/pgvector:pg17 pg_dump -h <host> -p <port> -U <admin> \
     -Fc -f /backups/app_template_db-<UTC-timestamp>.dump app_template_db
   docker run --rm -v /tmp/backups:/backups pgvector/pgvector:pg17 \
     pg_restore --list /backups/app_template_db-<UTC-timestamp>.dump
   ```
   Confirm the dump is non-empty and lists TOC entries before proceeding.

2. **Apply Migrations**
   Run `pnpm --filter api exec prisma migrate deploy` (Prisma prefers `DATABASE_ADMIN_URL` via `prisma.config.ts`). Confirm with `pnpm --filter api exec prisma migrate status` reporting that the database schema is up to date. Do not use `db push`, `--force-reset`, or `seed` against production data.

3. **Rotate the Runtime Role Password**
   Generate a strong alphanumeric 32-character password out-of-band, run
   `ALTER ROLE template_app PASSWORD '<new-password>';` on `app_template_db` as
   the admin role, update `DATABASE_URL` in `apps/api/.env`, and restart the API.
   Never commit the password or store it in migrations or logs.

4. **Role Creation Order**
   The migration creates `template_app` without a password. After migrating a fresh database, set its password with `ALTER ROLE` before switching `DATABASE_URL` to `template_app`.

### Diagnosing Issues

1. **Query Returns Zero Rows Unexpectedly**
   - Check if RLS is enabled on the table:
     ```sql
     SELECT relname, relrowsecurity FROM pg_class WHERE relname = 'item';
     ```
   - Verify whether session variables are set in the active transaction:
     ```sql
     SELECT current_setting('app.current_user_id', true);
     ```
   - Ensure the transaction is running under `SET LOCAL ROLE template_app` and wrapped in `withRLS()` or `withSessionRls()`.

2. **Permission Denied for Relation**
   - The `template_app` role may be missing table grants. Run:
     ```sql
     GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" TO template_app;
     GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "public" TO template_app;
     ```
   - Ensure new migrations keep `template_app` as the grant target in schema `public` and `rls_auth`.

3. **Running CLI Diagnostics Without RLS Restraints**
   - Set `DATABASE_ADMIN_URL` to the superuser role (`postgres` / `root`) so migrations, seeds, tests, and administrative CLI commands bypass RLS even when `DATABASE_URL` uses `template_app`. When `DATABASE_ADMIN_URL` is unset, these commands fall back to `DATABASE_URL`.
