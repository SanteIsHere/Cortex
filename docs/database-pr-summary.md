# Proposed PR: Preserve canonical database identities and make Cloud SQL persistence explicit

Concurrent user/game creation and mixed RAWG/database IDs could cause failed saves,
incorrect removals or misleading success responses. This change reselects canonical
Firebase UID users, rejects identity conflicts/inactive users, and uses atomic
cache+Library/recommendation writes with explicit internal/external IDs.

Cloud SQL connections now require an explicitly selected verified direct-TLS or
loopback Auth Proxy mode; local tests require a strictly validated local target.
Strict development-only demo Firebase emulator support permits isolated manual
review without service-account credentials; disposable database targets remain
explicit and separate from Cloud SQL modes. Local runtime tooling is excluded.
Versioned additive migrations introduce nullable cached game metadata and a
recent-recommendations index, with reviewed adoption for existing databases,
checksum/partial-DDL detection and no automatic data backfill/deletion.

Intentional compatibility changes:

* Deployment must explicitly configure DATABASE_MODE and required security settings.
* Library removal returns 404 when nothing was removed; malformed inputs return 400.
* Inactive identities return 403; conflicting email/UID identities return 409.
* Chat gameId is nullable, external_api_id is separate and persistence is explicit.
* Anonymous chat does not cache games; GET reads no longer repair missing images.

Validation: backend TypeScript build, frontend TypeScript check, offline unit and
frontend-handler contract tests, and disposable MySQL 8.4 integration tests covering
fresh install/template parity, populated upgrade, concurrency, rollback and HTTP
save/update/delete, supplied-image preservation and missing/overlapping relationship
enrichment. No existing database, Cloud SQL, Firebase or live RAWG/Gemini
service is used by tests. See database-integration.md for commands and limitations.

Main already had frontend type errors: incomplete RecommendationResponse and
legacy fixture fields missing from their declared type. Narrow compile repairs
are included; the UI design and unrelated OAuth/logout/RAWG filter behavior remain.
