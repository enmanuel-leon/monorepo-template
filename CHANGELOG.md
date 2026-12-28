# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.1] - 2026-12-28

### Fixed

- Docker images for Node.js 26 now install pnpm via npm because Node 26 images no
  longer bundle Corepack. This unblocks building the API and web images on
  `node:26-alpine`, where the previous Corepack bootstrap failed at build time.

## [1.1.0] - 2026-12-28

### Added

- Active fail-closed runtime Row-Level Security enforcement for the API using a
  dedicated `template_app` database role (`NOSUPERUSER`, `NOBYPASSRLS`) created by
  a new migration. Business controllers run inside request-scoped RLS transactions
  via `withSessionRls()`, and `prisma` delegates to the active transaction context
  through an `AsyncLocalStorage` proxy. The legacy `monorepo_app` role is not used
  by this template and is left untouched.
- `DATABASE_ADMIN_URL` for migrations, seeds, tests, administrative CLI commands,
  and privileged Better Auth queries. It is required for admin operations in the
  fail-closed layout (falls back to `DATABASE_URL` when unset).
- Optional `PASSKEY_RP_ID` for WebAuthn passkeys. When unset, the relying party
  ID is derived from the hostname of the primary origin (the first `CORS_ORIGIN`
  entry, which defaults to `localhost`).
- `pnpm infra:ps` helper script to show the local Docker Compose service status.

### Security

- Updated runtime, build, and tooling dependencies to versions that resolve the
  `pnpm audit` findings (0 critical, high, moderate, or low advisories remaining):
  Better Auth and Passkey 1.7.31, Fastify 5.12.10, Zod 4.6.7, Nodemailer 11.4.1,
  i18next 27.2.16, react-i18next 18.0.4, Vite 8.4.4, Vitest 5.1.2, Prisma 7.10.1,
  pg 8.23.1, Google Cloud Storage 9.1.0, and Fastify Swagger UI 6.1.5.
- Hardened supply-chain settings in `pnpm-workspace.yaml`:
  - `minimumReleaseAge: 10080` (new versions must be published for at least 7 days).
  - `trustPolicy: no-downgrade` (rejects releases with weaker trust evidence than
    earlier versions).
  - `minimumReleaseAgeExcludePrune: true`.
  - Removed the previous pinning overrides that were no longer needed and kept only
    the four that are still required: `js-yaml`, `mysql2`, `effect`, and
    `fast-xml-parser`.
  - Added `nodemailer` and `prisma@7.10.1` to the documented policy exclusions.
- Regenerated `pnpm-lock.yaml` so transitive dependencies resolve to patched,
  mature releases (`@fastify/static` 10.1.12, `glob` 14.0.9, `minimatch` 11.0.21,
  `cross-spawn` 7.1.2, `fast-uri` 3.1.9, `ws` 8.23.4, `semver` 7.8.6, and
  `es-toolkit` 1.54.0). The `uuid` override was removed because it is no longer
  pulled in by `@google-cloud/storage` 9.1.0.

### Changed

- Bumped the workspace root, API, and web app versions from 1.0.0 to 1.1.0
  (also reflected in `sonar-project.properties`).
- Updated the required pnpm version to `>= 11.10.0` in `package.json` engines and
  `README.md` to match the pinned `packageManager`.
- Migrated the web client from `react-router-dom` to `react-router` 8.5.5 and
  removed `react-router-dom` from the workspace.
- Raised the minimum Node.js runtime requirement to 26.0.0 in `package.json`,
  added `.nvmrc`, and updated the Docker images, CI workflows, and documentation
  to Node.js 26.
- Pinned `country-flag-icons` and `motion` to exact catalog versions, moved
  `happy-dom` to the shared catalog (21.0.4), and added `react-router` 8.5.5 to
  the catalog.
- Fixed environment loading precedence so OS/container variables override
  `apps/api/.env`, which in turn overrides the monorepo root `.env`.
- Prisma CLI operations, seeds, test setup, and administrative CLI commands now
  use `DATABASE_ADMIN_URL` when configured; CLI-spawned operations pass that
  admin URL as `DATABASE_URL`.
- Deleting another user's item now returns `404` instead of `403`, because
  fail-closed RLS hides the row from non-owners.
- Organization metrics invitation counts are filtered by the invitation RLS
  policy for non-admin organization members.

### Notes

- Better Auth 1.7.31 is installed without database schema migrations. Behavior
  changes to be aware of: email OTP verification of an already-verified email, and
  clearing of unproven passwords on OTP sign-in.
- Better Auth uses the privileged `DATABASE_ADMIN_URL` connection as a
  server-side trust boundary (authentication runs before a session context
  exists). Runtime business queries use the fail-closed `template_app` role via
  `DATABASE_URL`.
