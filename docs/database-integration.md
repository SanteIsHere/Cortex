# Database integration and migration review

This branch starts at `37e05577c25a4018d85f437ba25f5a6a62bdb07f`. It does not copy
`.local-visual` or change the existing test checkouts. No production migration is
part of development or application startup.

## Explicit connection modes

All modes require DATABASE_MODE, HOST, PORT, USER, NAME and a nonempty PASSWORD or
PASSWORD_FILE, using the `DATABASE_` prefix. Root is rejected. No credentials or
connection strings are logged. Configuration is validated before pool creation.
Password files should be mounted private files, not committed files.

* `local-test`: requires NODE_ENV other than production, DATABASE_LOCAL_TEST=true,
  exactly 127.0.0.1:3307 and database/user gamefinder_test, DATABASE_SSL=false.
  The additional explicit DATABASE_DISPOSABLE_TEST=true profile permits only
  127.0.0.1:3308 with database/user cortex_disposable, for separately created
  disposable manual-review containers. It does not change direct/proxy mode checks.
  This is intentionally restrictive; never run development tests with production credentials.
* `cloud-sql-direct`: requires DATABASE_SSL=true, DATABASE_HOST equal to the
  certificate DNS identity in DATABASE_TLS_SERVER_NAME, and DATABASE_SSL_CA_FILE.
  Both certificate chain and server identity are verified (`rejectUnauthorized`
  and mysql2 `verifyIdentity`). Optional client certificate/key files must be supplied together.
  DNS resolution/network authorization and instance TLS policy remain deployment tasks.
  If the instance certificate has no usable DNS identity, use the proxy mode;
  do not disable identity verification to retain a public-IP-only configuration.
* `cloud-sql-proxy`: only loopback host, DATABASE_PROXY_CONFIRMED=true and
  DATABASE_SSL=false. Deploy the official Auth Proxy separately, bound only to
  loopback, with its own scoped IAM identity and explicit instance selection.
  The proxy verifies/encrypts its Cloud SQL connection; SQL user/password auth
  still applies. The app cannot attest what process owns a loopback socket;
  proxy process/configuration assurance is an operator responsibility.

Google's deployment references:
[Auth Proxy](https://docs.cloud.google.com/sql/docs/mysql/connect-auth-proxy),
[TLS configuration](https://docs.cloud.google.com/sql/docs/mysql/configure-ssl-instance).
No instance-specific deployment details were inferred or production connections tested.

## Optional isolated Firebase testing

The optional emulator initialization requires explicit NODE_ENV=development and
FIREBASE_LOCAL_TEST=true. Backend configuration additionally requires the exact
disposable local database profile above, FIREBASE_PROJECT_ID=demo-gamefinder-local
and FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9100. Service-account fields and
GOOGLE_APPLICATION_CREDENTIALS must be absent. Admin initializes with only the demo
project ID; no service-account credential is loaded. An emulator host without
explicit opt-in, an existing Admin app, or a production/unspecified NODE_ENV fails.

Frontend process settings must explicitly set EXPO_PUBLIC_FIREBASE_LOCAL_TEST=true,
EXPO_PUBLIC_FIREBASE_PROJECT_ID=demo-gamefinder-local,
EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL=http://127.0.0.1:9100 and
EXPO_PUBLIC_API_URL=http://127.0.0.1:5052/api, with NODE_ENV=development and a dummy
EXPO_PUBLIC_FIREBASE_API_KEY=demo-local-key. Initialization requires a fresh app and
connects Auth to the emulator before exporting it. Production builds reject emulator
mode. Normal Firebase initialization remains unchanged when opt-in is absent.

The emulator CLI, disposable container, credentials, network/binding guards and
manual launchers are local operator tooling, not PR dependencies or committed
files. The emulator must be started separately, bound to loopback. These switches
do not start services or migrate any database automatically. Offline guard tests
mock the SDKs and never contact Firebase. Live manual RAWG/Gemini testing is distinct
from the offline automated suites and requires separately approved API keys.

## Data and API decisions

* Firebase UID is authoritative. Lookups also compare UID bytes, preventing
  case-insensitive MySQL collations from authenticating a different UID. Existing
  case-colliding UID rows cannot be inserted and are rejected, not merged. Changing
  existing collations is deferred pending data audit and separate approval.
* Concurrent creation reselects the canonical row. A different UID with a colliding
  email returns 409. Existing email and role are never overwritten by profile input.
  Email-change/account-linking workflows need a separately reviewed policy.
* Inactive users get 403 consistently, including optional-auth recommendations.
  Explicit sync updates names/last_login; it cannot activate or promote an account.
* POST /api/library uses a RAWG external ID (`game.id`) and returns the internal
  `game_id`. DELETE /api/library/:gameId uses only that internal ID, scoped to the
  user, and returns 404 when no row was removed; malformed IDs/statuses return 400.
  Home/Catalog track returned internal IDs; Vector carries external_api_id separately.
* Library and recent-recommendation response envelopes remain `{library: [...]}`
  and `{recommendations: [...]}`, with flattened joined game fields. Library now
  includes playtime plus cached metadata. Reads no longer repair images. Existing
  get-or-create user behavior on authenticated GETs remains explicit and documented.
* Approved chat contract: `recommendation.gameId` is nullable; `external_api_id`
  is separate. The top-level `persistence` is saved, failed, not_requested, or
  not_available. The reply/recommendation envelope remains. No game ID 101 or
  random frontend game IDs are fabricated. Existing displayed-rating fallback is
  unchanged; correcting that unrelated presentation policy is outside this PR.
  Missing catalog data and persistence failure do not suppress an otherwise useful
  assistant reply, but clients must not treat a null ID as persisted. Invalid or
  inactive optional-auth credentials produce 401/403, not anonymous fallback.
* Anonymous chats do not write cached games. Authenticated cache+recommendation
  insertion is atomic. Cache+Library insertion is also atomic. Metadata fetching
  is outside transactions; SQL writes use one checked-out connection. Duplicate
  cache inserts preserve canonical IDs and fill only absent metadata. Existing
  nonempty values and junction links are not overwritten or deleted.
* Cache enrichment preserves supplied nonblank images when fetched images are absent.
  Supplied and fetched genre/platform names are unioned, trimmed and deduplicated;
  supplied spelling wins. Existing database relationships are retained, and
  repeated/concurrent caching does not duplicate junction links. Missing/partial
  relationship metadata is tolerated without removing supplied relationships.
* Cache enrichment may make a RAWG request when optional metadata was not supplied.
  Failed metadata fetch permits a valid partial cache record. No migration makes
  any external API request or metadata backfill.

## Schema and migrations

`schema.sql` is the latest fresh-install schema, **not an upgrade script**.
`001_initial.sql` is the original 11-table schema. `002_game_metadata.sql` adds
nullable games.metacritic (0–100), website (2048 chars), and
idx_recommendations_user_created(user_id, created_at, recommendation_id).
Existing IDs, records, uniqueness, foreign keys, junctions and rating checks are
preserved. No auto-backfill, deduplication, charset/collation conversion or deletion
is included. Additional time/rank checks are deferred until existing values can
be audited. The index supports the recent-history predicate and stable ordering;
its production benefit must be assessed against actual workload/execution plans.

The migration ledger stores checksums and applying/applied state. A partially
applied DDL migration or changed checksum stops subsequent execution. A named DB
lock serializes migrate and baseline runs. Non-InnoDB tables are refused without
automatic engine conversion. MySQL DDL is not transactionally rolled
back: do not delete ledger entries or blindly retry after partial execution.
The migrator requires MySQL 8.0.16+ for enforced CHECK constraints; test coverage is
MySQL 8.4. Actual deployed MySQL version/SQL mode must be verified before approval.

Run commands from backend with explicit process configuration or a dedicated
secret-free test environment. Never point these commands at production without
separate approval, backup/recovery preparation and a reviewed DDL window.

1. Set DATABASE_MIGRATION_EXPECTED_NAME to the exact intended database name.
2. `npm run db:inspect` is read-only and prints schema metadata plus its SHA256
   fingerprint (no application records or connection credentials).
3. For an **empty disposable** database: set DATABASE_MIGRATION_APPROVED=true and
   run `npm run db:migrate`. It applies both versions and records them.
4. For an **existing database**: manually compare the inspection output with
   001_initial.sql, including types, nullability, defaults, keys, CHECK enforcement,
   engine/charset/collation and cascades. Review drift; do not force adoption.
   Confirm this database has no manually applied portions of migration 002.
5. Only after that review, set DATABASE_BASELINE_REVIEWED_SHA256 to the exact
   inspected fingerprint and DATABASE_MIGRATION_APPROVED=true. Run
   `npm run db:baseline`. This records 001 without recreating tables; automatic
   checks additionally reject missing/extra baseline columns. The fingerprint
   is an operator review acknowledgement, not proof of semantic schema equivalence.
6. Run `npm run db:migrate` separately to apply 002. Do not run schema.sql first.
7. Review row counts/key identity and schema/index results after migration. For
   large tables rehearse ALTER/index build time and locking on a disposable
   representative database; do not silently downgrade to a blocking DDL fallback.

Rollback strategy is application rollback with additive columns/index retained.
Dropping metadata columns would destroy newly written data and is not automated.
For partial DDL failures, inspect actual schema and ledger, prepare a reviewed
recovery plan, and use verified backups if recovery requires restoring data.

## Tests and scope

Node 22: `npm test` runs offline unit tests. `CORTEX_DISPOSABLE_MYSQL_TEST=true npm
run test:integration` requires Docker Desktop context desktop-linux and a cached
mysql:8.4 image. It refuses remote Docker endpoints, creates a unique labeled
container, private credential files and tmpfs storage, publishes only a random
loopback port, and removes only that test-owned container on completion. It never
accepts an existing DB URL or environment password. Port 3307 and the existing
local gamefinder_test container are not used. The test connection is constructed
from its verified Docker binding, not the application's fixed-port local config.

Main already failed frontend compilation: incomplete RecommendationResponse and
legacy fixture-only fields missing from CatalogDisplayGame. Narrow type repairs
are included solely to run both TypeScript checks. The submitted UI design is
unchanged. Firebase UI logout, profile-sync error UX, RAWG blacklist policy and
Google OAuth flows are separate main-branch issues, not fixed or validated here.

No local/prod Firebase service, live RAWG/Gemini request or existing application
server is needed for these tests. HTTP tests inject synthetic authentication;
production Firebase token verification is deliberately not integration-tested.
