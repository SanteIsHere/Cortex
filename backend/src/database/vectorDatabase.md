# Vector Reliability V2 — Phase 4A database infrastructure

Base: `c4410e938c75d5442b21c0952b594cd71f328fc4`. **Infrastructure only: nothing is wired into application routes, storage services or durable chat transactions.** Existing database configuration, middleware, SQL, schemas, frontend behavior, provider settings and timeout values remain unchanged. No overall watchdog, client-budget protocol, provider handoff or live test is introduced.

## Reused and narrowed modules

- `vectorDatabase.ts` and `vectorAdmission.ts`: reused from the read-only V1 reference, including acquisition/statement bounds, owned transactions, late destruction, uncertainty metadata, actual-settlement admission accounting and bounded sanitized diagnostics. No production pool/configuration imports.
- `services/vectorDeadline.ts`: reuses monotonic absolute deadline/cap/reserve capabilities, but omits the future client/server allowance helper. Constructing a deadline creates no timer or runtime policy.
- `services/vectorExecution.ts`: reuses trusted AsyncLocalStorage deadline inheritance, optional cancellation and explicitly selected finalization context. Watchdog controls, HTTP-response ownership hooks and provider retained-response callbacks are deliberately omitted. Nested contexts intersect cutoffs rather than extending them. No route supplies this context yet.
- `vectorDatabase.test.ts`: 17 standalone fake-driver tests reused. `vectorBudgetAdmission.test.ts`: 27 selected/adapted deadline/admission/diagnostic cases, using only a small fake clock/deferred fixture. Tests requiring V1's changed saved-chat services/storage and client-budget coordination are deferred rather than importing that runtime integration.
- `vectorInfrastructureCompatibility.test.ts`: eight V2-specific checks. The production source import guard deliberately asserts this phase is unwired; any Phase 4B wiring must explicitly revise that guard as part of its reviewed integration tests, not silently remove coverage.

## API and ownership guarantees

`createVectorDatabase(injectedPool, clock?, admission?)` is inert until an explicit scope operation. Limits are caller-supplied positive finite `timeoutMs`, `acquireTimeoutMs`, `statementTimeoutMs`; there is no default request budget. A scope intersects its one original absolute cutoff with a supplied/inherited deadline. Retries or fresh reads **within that scope** cannot reset it. Creating a fresh scope is a separate caller capability, not an automatic retry mechanism.

- `scope.read(sql, values)` issues one SELECT through one owned connection.
- `scope.write(sql, values)` issues an INSERT/UPDATE/DELETE, preserving parameter and driver result shapes.
- `scope.transaction(work)` owns BEGIN, COMMIT/ROLLBACK and cleanup. The callback receives only read/write statements; no raw connection or lifecycle methods.
- `scope.checkActive()` fences dependent work. `scope.dispose()` is idempotent, stops new work and discards owned handles.

This is an internal SQL interface, not a user-facing SQL sandbox. DDL/manual transaction control and semicolon-separated statements are rejected. Callbacks must await statements; concurrent/unawaited statements on one transaction handle are rejected rather than queued after expiry. Existing statements and transactions are not automatically retried.

A late-acquired connection is destroyed without SQL or release. Before each new statement/control operation, the scope checks deadline, cancellation and ownership. A connection with an in-flight statement or uncertain transaction is discarded; it is never returned via release. A normal callback failure may roll back only a known active, idle transaction. Rollback failure preserves the original error and destroys the handle. No rollback is queued behind an in-flight/uncertain COMMIT. Late callback completion cannot resume discarded work.

`VectorDatabaseInterrupted` exposes fixed reason/stage and conservative `outcomeUncertain`; it contains no raw SQL, values, credentials or driver messages. Original driver errors otherwise remain available to the caller's existing duplicate/reconciliation logic and must not be logged raw. Existing `chatPersistence` still maps unconfirmed outcomes to `503 CHAT_PERSISTENCE_UNCERTAIN` in tests. Do not report interrupted writes/COMMIT as a confirmed rollback. A future caller must reconcile by owner/request ID on a fresh connection while its original deadline permits, or defer recovery to a later authenticated request. This adapter never regenerates AI output or blindly retries writes.

Optional cancellation is explicit. Optional callers should pass their scoped signal; trusted durable finalization may instead select its original finalization deadline, without inheriting client-disconnect cancellation accidentally. This infrastructure does not authorize finalization itself: ownership, immutable hash, active attempt, lease, replay and transaction predicates remain the future service integration's responsibility.

## Installed mysql2 compatibility and capacity review

Inspected installed version: **mysql2 3.24.6**, satisfying the declared `^3.24.4`. Tests compile actual mysql2 `Pool`/`PoolConnection` types against the small driver interfaces without Pool casts or importing the application bootstrap.

Source inspection confirms `PromisePoolConnection.destroy()` delegates to the underlying pooled connection; `PoolConnection.destroy()` removes the connection from its pool before delegating to connection destruction. The underlying implementation uses `close()`/`stream.end()` and prevents further commands. This supports discard-only client ownership. It **does not prove immediate physical/server cancellation**, lock release or whether an already-issued write/COMMIT succeeded. Do not replace it with private driver/socket manipulation. Real TiDB/driver/network behavior remains unverified.

V2's unchanged source configuration is `connectionLimit: 10`, `waitForConnections: true`, `queueLimit: 0`. Retain the previously tested **eight outstanding Vector acquisition promises** as an inert, provisional default; it does not increase a live limit because no runtime path uses this adapter yet. It bounds Vector queue submissions, not active/leased connections, total requests, remote statements, other routes or cross-process traffic. **It does not reserve two pool connections for finalization.** Acquisitions that resolve promptly stop occupying admission while their established connections may remain busy. Pool pressure can therefore still block finalization/reconciliation. No fairness or latency guarantee follows from 8 versus 10.

Do not tune this into a claimed production capacity without separately approved driver/load/fault evidence. The factory permits explicit bounded admission injection for tests or future reviewed policy; it does not inspect or mutate private shared-pool state. All adapter instances for the same pool object share the process-local WeakMap gate. No global pool settings or unrelated callers change.

## Admission diagnostics

The original frozen `snapshot()` remains `{outstanding, limit}`. `diagnostics()` adds fixed scalar gauges for active, timed-out-unsettled, cancelled-unsettled and overdue attempts; oldest ages; saturation/rejection/admission/settlement/failure counts; late-destroy outcomes; and monitoring failures/skipped samples. Active + timed-out + cancelled equals outstanding; overdue is an overlapping gauge. Ages are measured since acquisition start. Clock observation can identify overdue acquisitions before a delayed timeout callback fires.

Only actual underlying acquisition settlement releases a slot, including synchronous driver throw/rejection. Caller timeout/cancellation/disposal never decrement outstanding. Attempt bookkeeping is bounded by capacity; counters and ages saturate at safe numeric maxima. There are no dynamic user/request labels, raw errors/parameters, event histories or diagnostic timers.

`report(trustedSink)` is an explicit out-of-band sampler with at most one pending sink; overlapping reports are dropped/countable, thrown/rejected collectors are observed, and no retry queue is created. Collectors receive only immutable scalar snapshots. No sink is called by acquisition; use trusted nonblocking collectors because JavaScript cannot preempt synchronous collector CPU blocking. No public endpoint/exporter or automatic logging was added. Diagnostic failures cannot replace request results or prevent cleanup.

Eight permanently unresolved acquisitions intentionally retain all eight slots. For sustained saturation, examine consecutive sanitized snapshots from the same gate, stop repeated submissions, and obtain operator approval to drain new Vector work. Zero pending acquisitions is not proof that transactions drained. Never reset/replace a live gate, release an in-flight handle, destroy the shared pool automatically, or retry an ambiguous COMMIT. If driver promises never settle, use a separately approved controlled process-replacement/recovery plan, preserving request IDs and acknowledging uncertain commits. No such action is implemented or executed here.

## Phase 4B integration requirements for teammate features

1. **Start with explicit dependency injection and safe reads/optional operations.** Do not masquerade as a global mysql2 Pool or change unrelated routes. Budget owner/account reads with dependent work, keeping one original operation cutoff. Preserve missing/inactive-user rejection and avoid automatic account provisioning in persistent chat.
2. **Library context:** preserve `recommendationContext.getLibraryContext`'s owner-scoped joins, four permitted statuses, rating/recent ordering, limit 40 and eight bounded review excerpts. Replace only Vector's raw-pool dependency with an explicit bounded reader. Keep Incognito exclusion, optional-degradation behavior, context-size trimming, frozen library context, original request hash and library-title exclusion. Do not overwrite current validation/prompt/context modules with V1 versions.
3. **First-message title:** keep the extra owner-scoped conditional title update in the existing reservation transaction, after message pair/turn-number writes and before attempt/lease update. Preserve its predicates, Unicode title rules and retry behavior; the adapter must fence this additional write too. This phase only tests that the actual SQL/parameters fit the interface; no service is converted.
4. **Single/non-active/all-history deletion:** preserve required Firebase/SQL ownership, active-account checks, endpoint responses, affected-row handling and cascading messages. Include new `removeAll` SQL in future admission/deadline integration; do not leave it as a raw-pool escape. Preserve the distinction between absent/unowned single conversation (404) and empty owner history (zero deleted). Do not add automatic retries of an uncertain deletion.
5. **Difficulty cache:** retain one-hour genre/difficulty caching, shared in-flight results and failure eviction. Bound each caller's wait without capturing the first request's cancelled/deadline capability into a shared cached operation or allowing late completions to dispatch dependent work. Shared-cache lifetime and per-request cancellation need a separate explicit design. This phase changes neither cache nor provider concurrency.
6. **Durable operations are a later staged review:** preserve every reservation/freezing/finalization/reconciliation SQL predicate/order/boundary, request hash, 90s lease, attempt fence, completed replay and finalization-only retry rule. Port owned storage interfaces only with V2-specific service tests. Preserve real model-fallback and v5/library behavior rather than importing V1 service replacements. Do not start with a route-wide Promise.race or activate any overall watchdog.

## Offline evidence and decision

**190 backend tests and 120 frontend tests pass**; backend source, broad tests, benchmark scripts and frontend source/tests compile with zero TypeScript diagnostics. Diff checks pass. Counts are from V2 execution, not historical V1 totals. The 52 added backend cases comprise 17 adapter, 27 selected/adapted deadline/admission and eight V2 compatibility cases. All database operations use fake drivers; existing HTTP tests use only their own ephemeral loopback servers under the offline/read-only guard. No real connection, SQL, credentials, provider request or migration ran.

All earlier Phase 2/3 edits are preserved. The original checkout and V1 worktree are read-only references and remain unchanged. Temporary V2 dependency links are removed after checks; no package installation/dependency mutation is required.

**GO for a separately reviewed, limited Phase 4B integration starting with explicit safe read/optional paths. NO-GO for whole-route watchdog activation, broad durable-transaction rewrites or live rollout.** Real queue settlement, destruction, lock release, commit visibility/uncertainty, server-side late work, acquisition/finalization latency and saturation fairness require a dedicated approved disposable TiDB test plan before production guarantees can be made.

## Phase 4B: bounded reads and optional database operations

This section supersedes Phase 4A's *unwired* status above. Only the following Vector consumers are now wired. There is still **no overall request watchdog**, client-budget header, provider cancellation change or durable transaction conversion.

| Operation | Classification | Integration / deadline |
| --- | --- | --- |
| Conversation list/get and their exact-case Firebase UID / active SQL account lookup | Required reads | `savedChatReads`, one 2,000 ms scope per list/get, shared across owner and conversation statements |
| Saved/stateless preferences, platforms and genres | Required reads | One 2,000 ms scope across all three statements; failure never becomes default preferences |
| Original saved request, immutable input/hash verification | Required read | One 2,000 ms scope; same owner/active account/request/turn predicates and stored-data validation |
| Completed predecessor history for Gemini | Required read | One 2,000 ms scope; same owner, active account, paired completed messages, ordering and 60-row candidate scan |
| Personalized library (saved and stateless) | Optional read | One 2,000 ms scope; same owner, SQL ordering, 40-entry limit, status/exclusion rules and first eight 200-character review excerpts |
| Game cache lookup/upsert, genre/platform associations | Optional read/write algorithm | One 2,000 ms scope for the entire cache algorithm, including any nested metadata await; not 2 seconds per statement |
| Recommendation-history insertion | Optional write | Separate 2,000 ms scope; no replay or blind retry on failure/unknown outcome |
| Reservation, first-message title, context freezing, finalization, reconciliation and lease cleanup | Durable transactions | **Deferred; unchanged** |
| Locked message pagination / request retrieval / retry recovery | Required transactional reads | **Deferred; unchanged**, including all transaction boundaries and lock predicates |
| Conversation creation/deletion/removeAll and their owner reads | Durable transactions | **Deferred; unchanged** |
| Stateless legacy Firebase identity resolution / SQL get-or-create provisioning; Recent Recommendations endpoint | Legacy identity/read/write paths | **Deferred; unchanged**; cannot safely wrap a potentially provisioning operation as a read |

Budgets are caller policy (`createSavedChatReads(..., limits)`), not a global pool setting. The production wiring explicitly chooses 2,000 ms for acquisition, statements **and the complete read algorithm**. This reuses saved chat's existing optional database/library limit; applying it to previously unbounded required reads is a conservative provisional latency policy, not a measured TiDB SLA. Cache/history use the same two-second optional policy for both Vector modes. Each independent algorithm starts its own scope; within that scope callbacks, statements and inherited deadlines cannot reset it. A future inherited absolute request deadline only shortens these scopes. These per-operation bounds do **not** make the entire route bounded: authentication, legacy provisioning, durable transactions and providers remain outside this phase.

`SavedChatReadStorage` exposes only `read`; it is not a mysql2 Pool cast. Existing service/context-store factories accept explicit optional read dependencies and retain their legacy transaction implementations. The newly extracted stateless handler preserves its request validation, preference/time filter, genre/difficulty calls, library exclusion, ranking and existing response-card mapping. Optional cache storage is extracted from the current upstream algorithm with its SQL/metadata unchanged; the global cache service and all unrelated routes keep their original dependencies. Provider game-type filtering stays upstream and unchanged.

### Availability and frozen context

A successfully empty library is `library: []`. An unavailable saved library is frozen as the validated internal `libraryUnavailable: true` marker with no `library` field; these representations cannot coexist. Stateless requests pass `undefined` for unavailable library data. Incognito performs no identity/preferences/library lookup on the stateless path and no preferences/library lookup on the saved path; it freezes neither library nor marker. Existing frozen contexts without either field remain valid and are not refreshed/replaced on retry. The marker is not a model instruction, not part of the client request hash, and requires no schema migration. Preferences, original request and completed-history failures are required-read failures, never library fallbacks. Existing stored-entry validation and size-priority truncation are preserved.

The one-hour shared difficulty-promise cache remains unchanged and receives no caller AbortSignal; one cancelled caller cannot cancel another caller's shared lookup. Its saved caller still has the existing four-second soft wait. Provider-level fencing/physical cancellation remains Phase 5 work.

### Cancellation, uncertainty and admission

The Vector-only disconnect scope supplies cancellation to eligible reads and optional operations; no new whole-route timeout is enabled. It does not pass that signal to legacy durable transactions or interrupt already-authorized durable finalization. A pre-freeze cancellation check prevents starting a new context transaction after disconnection without rewriting that transaction. A cancelled library read must not be converted to an availability fallback that starts a freeze/generation.

`scope.run` bounds a complete nontransactional callback and disposes its capabilities at completion/cutoff. It observes late settlements. It preserves uncertainty if the callback timer and an issued write expire together; no affected handle is released to the pool. Cache metadata waits cannot start dependent SQL after disposal. Existing hydration soft timers also abort the corresponding optional database scope. Already-issued writes can still have executed remotely; destruction is not proof of server cancellation and optional writes are never blindly repeated. Optional cache association updates can be partially applied, as before. Durable commit uncertainty and `CHAT_PERSISTENCE_UNCERTAIN` recovery remain untouched.

All new scopes share the existing process-local per-pool eight-outstanding-acquisition gate and bounded sanitized diagnostics. Timed-out acquisitions remain counted until mysql2 settles; late handles are destroyed. Eight stalled acquisitions still require operator diagnosis/draining, never counter resets. No shared pool/global authentication changes or monitoring SQL were added. Real-driver destruction, queue/lock behavior and remote write outcomes remain unproven without approved disposable TiDB testing.

### Phase 4B verification and next gate

Offline suites use injected fake drivers/providers and the established network/private-file guard; loopback fixture servers are the only permitted network access. New read, library and optional-operation regressions verify production wiring, owner/account predicates, required failures, empty/unavailable/frozen/Incognito context, read/acquisition deadlines, late cleanup, saturated admission, no late dependent writes, uncertain optional writes and durable replay/finalization-only retry compatibility. These are mocked guarantees, not real TiDB evidence.

GO for a separately reviewed Phase 4C durable-storage design/integration. NO-GO for watchdog activation or live reliability guarantees. Durable changes must preserve title updates, creation/deletion/removeAll, ownership, original request hashes, frozen v5 context, attempt fencing and fresh-connection reconciliation. No frontend, prompts/models/fallback, library exclusion or difficulty-cache rewrite is authorized by this phase.

Phase 4B final offline result: **234 backend tests / 120 frontend tests passed**, zero failures or skips. Backend source, broad backend tests, backend scripts (including benchmarks), frontend source and broad frontend tests all type-check with zero diagnostics. `git diff --check` and additional changed/new text-file whitespace checks pass. The previous three Phase 2 test fixes and all Phase 3 frontend changes remain unchanged. Original/reference checkout status and recorded hashes remain unchanged; temporary V2 dependency links were removed after validation.

Compatibility caution: this version reads legacy frozen contexts, but an older backend with the previous strict generation-context validator will reject newly written `libraryUnavailable` markers. Mixed-version readers/downgrades therefore need review; do not claim bidirectional context compatibility or deploy solely on these mocked results.

## Phase 4C: owned durable saved-chat storage

This section supersedes the Phase 4B durable deferrals. The production saved-chat router now explicitly injects `createSavedChatOwnedTransactions`; the global mysql2 pool and global `transaction.ts` are unchanged. Legacy factory callers still use their original transaction implementation. Read-only Phase 4B scopes remain intact.

| Operation | Phase 4C treatment |
| --- | --- |
| Send preflight, exact-case UID/account reads, reservation and reservation reconciliation | Bounded owned operation; original owner/conversation/message locking order and immutable input/hash checks |
| First-message title | V2 title SQL remains between last-turn and lease updates, inside the same reservation transaction; conditional default-title predicate preserved |
| Context freezing | Bounded owned transaction; same active account/attempt/lease locks, original context validation and exactly-two-row update; never replace existing frozen context |
| Finalization and failure persistence | Owned transaction, same SQL/order/fencing; detached validated reply is reused for at most three finalization-only attempts |
| Finalization reconciliation | Fresh acquired connection/transaction, under the same original operation deadline; no new full budget for reconciliation or retries |
| Expired/exhausted lease cleanup | Owned transaction, original request/attempt/expiry rules |
| Locked request retrieval, retry restoration and message pagination | Owned transactions, same predicates, order, pair boundaries and response contracts; restored immutable request is rechecked before reservation |
| Conversation creation | Owned transaction; after statement/COMMIT errors, fresh bounded owner/read reconciliation by creation key; no repeated INSERT |
| Conversation deletion and removeAll | Bounded owner read plus original single autocommit DELETE; **no implicit new transaction or automatic replay**; original count/404/cascade behavior |
| Stateless account provisioning | **Deferred**: shared Firebase/get-or-create behavior is not a pure read or part of the saved-chat idempotency protocol; no risky timeout wrapper or shared-route change |

### Budgets and cancellation domains

Production durable policy is **10,000 ms total per owned operation, 2,000 ms acquisition and 5,000 ms per statement/control call**. Each call is capped by remaining original scope time and any inherited absolute Vector deadline. Account reads, nested transactions, reservation reconciliation, retry restoration/reservation and exhausted-lease cleanup share their operation's scope. Finalization's three attempts, bounded backoff and reconciliation share one scope; the child storage deliberately has no `operation()` factory that could restart its budget. Expiry prevents new statements/retries/reconciliation; the API returns sanitized `503 CHAT_PERSISTENCE_UNCERTAIN` if an outcome cannot be established.

These values selectively reuse the previously mocked policy. Ten seconds allows a five-second statement/COMMIT wait with remaining time for fresh-connection inspection, but does **not guarantee** reconciliation can finish. Lock acquisition is a SELECT statement and gets the same ceiling. Driver destruction is not proof that a statement/write/COMMIT failed remotely. No watchdog is enabled and no real latency SLA has been established.

The send preparation scope is released before calling the unchanged V2 provider. Context freezing and subsequent durable finalization are separate authorized storage stages, not a reset inside a shared transaction or retry loop. They inherit an externally supplied absolute root if one exists; no whole-request root is introduced here. A finalization scope is selected through the existing explicit finalization capability. It does not inherit the optional disconnect signal automatically: disconnect must not accidentally cancel already-authorized durable persistence. Explicit injected deadline/cancellation policies are honored by owned storage and tested during COMMIT; no change to frontend or provider cancellation occurs in this phase.

The adapter destroys in-flight/uncertain handles and never returns them to the pool. Only idle known-active transactions are eligible for rollback. A COMMIT interruption remains uncertain. When budget/cancellation permits, reconciliation acquires a fresh handle and inspects owner-scoped durable state. Reservation and creation writes are never blindly replayed. Finalization-only retries retain the same detached validated response and attempt ID, and re-read/check completed status, active attempt and lease under lock before any new update. Gemini is never re-invoked to recover persistence.

Delete/removeAll uncertainty cannot establish an exact deleted count or prove absence. They return uncertainty without replay or automatic cleanup; the user must refresh history before choosing another action. Existing backend deletion SQL has **no active-request prohibition**; this phase preserves that behavior rather than inventing a new predicate. V2 frontend history controls/confirmations remain unchanged. A deleted conversation cannot be resurrected by late finalization; existing owner-scoped state lookup returns 404. Cross-request delete/generation races still require real integration testing.

### Frozen-library compatibility decision

There is no backward-compatible value in the older strict context contract that distinguishes a known-empty library from unavailable library data: `[]` means empty; omission already covers legacy/Incognito contexts. Encoding unavailability in reviews, difficulty text or sentinel games would corrupt semantics. The Phase 4B validated marker remains explicit; no data migration, permissive unknown-field validation or fabricated context is introduced.

**Deployment blocker:** older strict readers reject newly written `libraryUnavailable: true` contexts. Mixed-version deployment/rollback is unsafe after a marker is persisted. Before deployment the team must approve a coordinated all-readers upgrade/compatibility release and a rollback strategy that retains marker support. Rolling back to the original strict reader requires a separately reviewed compatibility patch, not silent data rewriting. Isolated Phase 5 development can proceed; live/mixed-version deployment cannot. Current readers continue accepting valid old contexts, known-empty libraries, existing frozen content and Incognito flags; hashes are unchanged.

### Verification scope

Reused transaction/recovery fake-engine tests cover late acquisition, statement/lock-read delays, cancellation before dependent writes, uncertain/lost COMMIT acknowledgement, fresh-connection reconciliation, retained replies, bounded finalization-only retries, stale workers, expired leases, restored filtered requests, completed replay, owner/account rejection and locked pagination. V2-specific tests add title SQL ordering/atomic rollback/custom-title preservation, deletion/removeAll owner isolation and uncertain autocommit outcomes, actual Incognito freezing, frozen library availability and old-reader rejection. SQL-literal comparison against base HEAD verifies all 9 turn, 4 context-store and 9 CRUD SQL literals remain identical and in original order.

The fake engine serializes locks and simulates remote cleanup; it is **not evidence of actual TiDB lock release, commit visibility, mysql2 queue/destruction behavior or exactly-once AI generation**. Outstanding acquisition accounting and sanitized diagnostics are reused without resetting counters or changing shared pool configuration. Real driver/lock/fault verification remains a separately approved disposable-database task.

GO for isolated Phase 5 provider reliability work following review. NO-GO for watchdog activation, live reliability guarantees or mixed-version deployment. No schema, migration, environment, model/prompt/fallback, difficulty cache, enrichment or frontend changes were made in Phase 4C.

Phase 4C final offline validation: **288 backend tests and 120 frontend tests passed**, with zero failures/skips. Backend/frontend source and broad test TypeScript checks and backend scripts/benchmark typing have **zero diagnostics**. `git diff --check` plus new-file whitespace checks passed. Original/reference checkout branch/HEAD/status and all 61 recorded reference file hashes remain unchanged. All previous-phase files remain unchanged except the seven explicitly scoped integration/documentation updates; the V2 dependency symlinks were removed after validation.

Remaining performance limit: send preparation (up to 10 seconds), the unchanged provider envelope (up to 45 seconds) and durable finalization (up to 10 seconds), plus transport/authentication, can exceed the frontend's 60-second deadline. This stage does not approve watchdog activation or claim deadline alignment. Validated replies are retained only in memory during the current finalization/retry operation; process failure or exhausted persistence budget can still require later request-ID recovery, and exactly-once external generation is not guaranteed.

## Phase 5: Gemini fallback and provider cancellation

### Preserved policy and new execution bounds

The exact V2 `VECTOR_ATTEMPTS` array remains in `geminiService.ts`: `GEMINI_LITE_MODEL || VECTOR_MODEL`, then `VECTOR_SECONDARY_MODEL`, then `VECTOR_FALLBACK_MODEL`, with the same 12,000 ms per-attempt ceilings and LOW thinking overrides for secondary/fallback. All model identifiers, v5/system prompts, contents, generation settings, three-recommendation limit, library/dislike/session/platform filtering and provider-source rules are unchanged. No new model attempt or retry is added.

The pure injected `vectorFallback.ts` runner accounts for the existing **28,000 ms generation allowance** with `performance.now()`, a single absolute cutoff and the inherited remaining allowance. Starting an attempt still requires **at least 10,000 ms**. A 12-second attempt cutoff is local to that model; eligible timeout/429/server failures may proceed in the original order if sufficient time remains. An explicit request SDK signal, parent cancellation or inherited exhaustion never permits another attempt. Noneligible bad requests still stop immediately. The existing model override is preserved rather than replaced or logged.

The installed **@google/genai 2.32.0** declarations expose `GenerateContentConfig.abortSignal`; its Node implementation forwards this field to the transport. The new runner supplies that supported field and preserves `httpOptions.timeout`. Offline tests compile against the installed API and inspect its implementation, but make no real SDK/API request. Each attempt has its own AbortController; timing out one attempt does not abort its parent allowance. Existing SDK-internal policy is not reconfigured.

`runVectorProvider` observes all eventual settlements, checks monotonic local/inherited cutoffs before accepting results, and fences late work. Failure diagnostics contain fixed stage/outcome, or attempt ordinal/outcome/elapsed milliseconds only. No raw errors, model override strings, credentials, private library data, prompts or responses are logged. DatabaseError/CHAT_PERSISTENCE_UNCERTAIN survives both the pure runner and Gemini public methods. Local cancellation does not prove remote generation/billing stopped.

### Twitch / IGDB / RAWG

`igdbTransport.ts` extracts only the current OAuth/query transport behind injected fetch/options. IGDB filtering, normalization and time-to-beat queries remain in the current V2 service. Vector fetches and their JSON body reads run inside the same bounded cancellation scope: the existing **6,000 ms** provider ceiling and inherited remaining allowance both apply. A late OAuth response cannot update the token cache or dispatch IGDB. The existing valid-token safety buffer remains unchanged.

RAWG search/detail fetches use the same helper. Outside a Vector execution context, existing provider timeout/request behavior is retained. Vector metadata routing fences before provider dispatch, after result arrival and before fallback/health mutation; caller interruption cannot start RAWG fallback or mark a healthy provider unavailable. An ordinary/local IGDB failure may still use RAWG while the parent is active. Detail IDs remain strictly source-specific, with no cross-provider ID substitution. Chained search/detail resolution fences non-cooperative mocks/clients as well as cooperative transports. No enrichment concurrency, metadata response contract, game-type/DLC filter or recommendation count is changed.

Fetch AbortSignals support local transport and body cancellation. Gemini receives its SDK-supported signal. Non-cooperative underlying promises are only logically fenced/observed; no local implementation guarantees service-side cancellation. Optional enrichment cancellation after validated saved generation continues to yield nullable metadata and permits existing durable finalization.

### Shared difficulty promise cache

The one-hour TTL, genre/difficulty key, shared in-flight promise and output construction are preserved. Shared work now owns an independent **20,000 ms** monotonic lifetime, separate from any subscriber's cancellation or deadline. This provisional ceiling permits a typical OAuth + game + playtime chain under the existing six-second hop budgets, but is not a measured provider SLA. It can intentionally cut short a longer fallback chain.

Each Vector subscriber waits through its own cancellation/deadline scope. Cancelling one subscriber does not cancel the shared lookup or evict a healthy promise another subscriber is using. Shared failure/timeout removes the entry even if all subscribers have gone away; identity checks prevent late settlement from deleting a replacement entry. Late shared browse completion is fenced before difficulty construction. Saved chat keeps its existing four-second optional wait; no provider-signal from that caller is used to cancel shared work. Independently bounded shared operations are an explicit exception to inheriting a subscriber's root, not a way to refresh generation/transaction deadlines.

### Vector-only authentication and durable isolation

`middleware/vectorAuth.ts` uses injected Firebase verification and an inherited cutoff capped by a provisional **5,000 ms** local verification allowance. Missing/invalid credentials remain 401; unavailable verification and timeout are sanitized 503; true optional guests need no token. Invalid supplied credentials can no longer silently become anonymous Vector access, including Incognito. Saved authentication remains mandatory. Verified identity is assigned and the handler dispatched only after a final synchronous fence. Firebase verification itself has no supported AbortSignal: its late result/rejection is observed but cannot dispatch handlers, SQL or Gemini. Non-Vector auth middleware/routes are untouched.

The stateless Vector POST consumes the already-verified identity rather than verifying twice; it preserves inactive-account 403 errors. Its legacy SQL get-or-create provisioning remains deferred and is not claimed cancellable/idempotent. A post-provisioning fence prevents dependent provider/optional work, but cannot cancel already-issued legacy SQL or resolve deleted-account reprovisioning risk. Recent Recommendations and shared auth/Library behavior are unchanged.

The existing saved 45-second provider envelope now aborts only its child provider context at expiry/completion, fencing late dependent provider/optional SQL work. It does not pass that cancellation into authorized finalization/reconciliation. Reservation/title/hash/frozen-context/lease/attempt/replay behavior, finalization-only retries and retained validated reply behavior remain unchanged. Database uncertainty never becomes a provider-failed assistant turn. There is no overall backend watchdog or client-budget header.

### Validation and remaining gates

Tests use fake clocks, fake SDK/fetch/Firebase dependencies and loopback-only fixtures under the established offline/private-file guard. They cover model order/eligible failures, model timeout versus parent cancellation, minimum remaining allowance, delayed timer delivery, late rejections, SDK signal/config preservation, OAuth/body cancellation, metadata fallback/chains, shared-cache lifetime/isolation/eviction, auth late verification and authorized durable completion. These are not evidence of real API cancellation or TiDB behavior.

GO for isolated Phase 6 performance evaluation after review. NO-GO for watchdog activation or live deployment. The total frontend/server deadline alignment, shared-cache/auth ceiling tuning, real API/driver fault evidence, legacy provisioning/deleted-account risk and the Phase 4B library-unavailable mixed-version/rollback blocker remain unresolved. No model, prompt, recommendation-limit, schema, environment, deployment or frontend changes were made in Phase 5.

Phase 5 final offline validation: **337 backend tests and 120 frontend tests passed**, with zero failures/skips. Backend/frontend source, broad backend/frontend tests and backend scripts/benchmark typing report **zero TypeScript diagnostics**. `git diff --check` and new-file whitespace checks pass. Model identifiers/prompt files and the exact upstream attempt array/user-context construction match base; durable SQL literals/order, global auth, shared transaction/pool and filtering sources remain unchanged. Original and reference checkout branch/HEAD/status and all 61 recorded reference hashes remain unchanged. Temporary V2 dependency links were removed after validation. Monotonic fractional allowances are floored before passing integer SDK HTTP timeouts, never extending the inherited cutoff.

## Phase 6: retained responses, shared enrichment and flexible counts

### Validated-response handoff and optional enrichment

Both pipelines validate/detach model output before enrichment. Saved generation publishes a validated, detached baseline via its request-local trusted handoff, then optionally publishes matching-content metadata improvements. The turn service accepts handoffs only while processing is active. Later handoffs cannot change reply/title/rank/count or another request's state. After the provider envelope closes, publication is disabled. A retained valid result can survive optional/provider-envelope interruption, but never a required DatabaseError: finalization still checks owner/lease/attempt and must confirm durable persistence before success. Its finalization-only retries and `CHAT_PERSISTENCE_UNCERTAIN` behavior are unchanged. No schema or hash/context fields were added.

`vectorEnrichment.ts` selectively reuses the previous bounded worker implementation, adapted to V2's **Medium** default, existing preferred-difficulty fallback and known difficulty labels (including Variable). It uses **two metadata workers** and **one five-second absolute enrichment budget**, intersected with inherited deadlines/cancellation. Candidate/rank order is deterministic even when completion order differs. All optional cache/history calls are serialized after metadata workers; they retain the two-second per-operation cap and share the original five-second cutoff. They are never blindly retried. Stalled metadata can consume the entire budget, leaving valid external metadata but no optional cache/history writes.

Metadata progress is detached. Closed/expired workers cannot mutate returned cards, start dependent provider/SQL operations or overwrite a finalized conversation. Already-issued optional writes remain potentially applied remotely; cancellation is not rollback. Optional failures preserve generated text, count and ordering with nullable IDs/ratings/metadata. Snapshot fitting trims bounded optional metadata under the existing **32,768-byte aggregate / 10,240-byte per-card maxima**, instead of dropping later cards from larger lists. Original reply text remains separate. Server-generated count/limit notices are appended only when they fit the existing reply bounds.

The Vector cache input marks already-resolved metadata, eliminating duplicate detail fetches previously triggered by missing optional cover/rating. Trusted lookup source, rather than an optional metadata field, binds IGDB/RAWG identities. Stateless `100 + i` internal IDs and internal-ID-as-external-ID fallbacks are removed: unresolved identities stay null. Existing frontend nullable types and external-ID Save gating handle these cards. Unknown platforms remain an empty array rather than fabricating PC; the unchanged UI renders its existing unavailable state. Missing difficulty retains Medium as the default, known labels and the existing preference fallback. Styles, modal layout and history controls are untouched.

### Count policy and compatibility inventory

Three remains the ordinary recommendation default. Explicit English quantities (digits or supported number words), including 1/5/7/10, adjective-rich requests and conversational forms such as “Give me five” are parsed deterministically from the immutable message. No extra AI call is made. “More games” requests three additional cards; “seven more games” requests seven. Discussion such as “Tell me more about the second game” allows a reply with zero new cards. The count-only v5 instruction changes preserve every other model/prompt behavior. Inventory numbers do not increase default workload; numeric game titles are not treated as quantities. More than ten produces a natural limit notice and at most ten actual suggestions. No games are invented or additional generation calls made to fill a short list. A shorter explicit list receives a count notice when space permits.

Within available owner-scoped completed saved context, normalized previous titles and duplicates are excluded unless repetition is explicitly requested. Non-Latin titles do not collapse into the same empty normalized key. Ranking remains deterministic. Library exclusions, dislikes, game-type filters, session constraints and shared difficulty cache are preserved. Frozen preferences/library/filter remain unchanged; retry count comes from the original hashed message, not a browser payload or newly mutable context field. Completed replay makes no provider calls. Incognito still skips profile/library context and recommendation-history writes according to the existing contracts.

Hard-coded boundaries reviewed/updated: shared v5 recommendation/rank instructions; `vectorValidation` candidate/list maxima; `CHAT_MAX_RECOMMENDATIONS`; `snapshotFromHydrated` rank acceptance; history's model-facing schema; stateless parsing/selection; and frontend saved-message count/rank validation. There was no fixed rendering slice in ChatModal. Existing historical-version comments about three recommendations and unrelated platform badges remain untouched. SQL stores cards in JSON and recommendation ranks in INT, so no SQL migration is required or executed. Application JSON byte limits are unchanged. Boundary tests now reject eleven rather than four cards, retaining all other invalid-data scenarios.

Limitations: the count recognizer is deterministic English policy, not a general language parser. Model output may contain fewer suitable results; excluded repeats are not replaced by extra model calls. Title-based exclusion cannot prove that differently named aliases identify different games. Stateless requests still carry no previous conversation context, so count/follow-up wording works there but cross-turn deduplication cannot be promised; no hidden guest persistence/history payload was added. Saved history remains bounded by ten completed exchanges and the existing 64 KiB prompt limit. Those limits can hide older recommendations. Incognito gains no cross-user history or new personal data.

Persistent `maxOutputTokens: 4096` and 64 KiB raw-response validation are unchanged; stateless generation still has no explicit output-token override. Real models may truncate verbose seven/ten-game JSON, particularly when reasoning consumes output allowance. No token, generation (28 seconds), model-attempt or watchdog budget was silently raised. Real-output fit/quality requires Phase 8 verification. The generation model array/configuration and all non-count v5 instructions remain unchanged.

**Rollback/deployment blockers:** in addition to the existing libraryUnavailable strict-reader incompatibility, old readers limited to three cards cannot load newly saved four-to-ten-card lists. Current readers accept valid old lists, but mixed-version readers or rollback need an explicitly reviewed compatibility deployment. Do not rewrite stored data or weaken validation as a workaround. Legacy stateless get-or-create provisioning/deleted-account risk also remains unresolved.

### Deterministic enrichment measurements (not real API latency)

Fixtures use an immediate search, fake detail delay, and immediate fake optional cache/history calls. “Resolved” means a trustworthy external identity and available fixture fields, **not every possible metadata field**. Counts below are logical search/detail calls, not wire HTTP/SQL statements. Metadata concurrency never exceeds two; writes are serialized.

| Requested cards | Fast fixture enrichment (100 ms/detail) | Fast resolved / cache+history calls | Slow fixture (3,000 ms/detail) | Slow resolved / search+detail calls | Immediate failure fixture |
| --- | --- | --- | --- | --- | --- |
| 3 | 200 ms | 3 / 6 | 5,000 ms | 2 / 6 | 0 ms, 0 resolved, 6 provider calls |
| 5 | 300 ms | 5 / 10 | 5,000 ms | 2 / 8 | 0 ms, 0 resolved, 10 provider calls |
| 7 | 400 ms | 7 / 14 | 5,000 ms | 2 / 8 | 0 ms, 0 resolved, 14 provider calls |
| 10 | 500 ms | 10 / 20 | 5,000 ms | 2 / 8 | 0 ms, 0 resolved, 20 provider calls |

Fast search/detail calls are twice the card count. Slow cases perform no optional writes because workers consume the common budget. All cases retain every validated card/text with unknown metadata where necessary. Normal requests select only three candidates, even if a model erroneously returns a larger valid list, so default metadata workload is not increased. The default uses one generation call through the existing eligible model policy; count recognition makes none.

For comparison, a sequential metadata-only fixture would take 300/500/700/1,000 ms at 100 ms per game, versus this implementation's 200/300/400/500 ms. The old saved path's unbounded parallel metadata could finish all fast details in 100 ms, at concurrency N; two workers deliberately trade that fast-case latency for controlled pressure. Old saved per-card optional waits could accumulate beyond the metadata cutoff. Larger-than-three old-path comparisons are formulas/extrapolations because the prior contract did not accept those counts, not executed old-feature benchmarks.

Tests separately label **1,000 ms generation as an assumption**: adding measured enrichment gives 1,200/1,300/1,400/1,500 ms for fast fixtures, 6,000 ms for slow fixtures, or 1,000 ms for immediate failures. These sums exclude authentication, database reservation/freezing/finalization, network response and frontend parsing. They do not measure Gemini or establish real-world speedup, a real total latency SLA, or completion before the frontend's 60-second deadline.

### Next gates

GO for isolated Phase 7 review/browser compatibility work. NO-GO for live deployment or watchdog activation. Phase 8 must separately authorize and verify real model JSON/count/quality/token fit and actual generation latency; IGDB/Twitch/RAWG behavior/rate limits/identity metadata; verified-TLS disposable TiDB locking/commit/recovery/large-JSON behavior; and mounted browser scrolling/rendering/save/history with ten-card lists. No live service or database has been accessed in this phase. Resolve strict-reader rollback and legacy provisioning risks before deployment.

Phase 6 final validation: **391 backend tests / 122 frontend tests passed**, zero failures/skips. Backend/frontend source, broad test and backend script/benchmark TypeScript checks have **zero diagnostics**. `git diff --check` and changed/new text whitespace checks pass. Original/reference branch/HEAD/status and 61 recorded reference hashes remain unchanged; temporary V2 dependency links were removed after validation. Exact upstream model-attempt configuration, all durable SQL, shared pool/global auth, schemas/migrations and UI styling/layout remain preserved.

Snapshot-size caveat: fitting first preserves a list unchanged when it already fits, then trims optional provider descriptions/genre before generated rationale. If generated fields and remaining metadata still exceed the existing fixed JSON capacity, bounded snapshot text/platform/image fitting remains necessary; arbitrarily large rationales cannot all be stored in 32 KiB. Full reply/title/order are retained. Larger model output and rendered snapshot detail need explicit Phase 8 validation; no capacity or token limits were silently increased.

Phase 6 changed-file manifest (relative to the preserved Phase 5 state):

```text
backend/package.json
backend/src/database/chatValidation.ts
backend/src/database/vectorDatabase.md
backend/src/database/vectorValidation.ts
backend/src/services/chatRecommendation.ts
backend/src/services/chatTurns.ts
backend/src/services/chatVectorContext.ts
backend/src/services/geminiChatAdapter.ts
backend/src/services/geminiService.ts
backend/src/services/recommendationCount.ts
backend/src/services/recommendationEnrichment.ts
backend/src/services/recommendationHydration.ts
backend/src/services/statelessVector.ts
backend/src/services/vectorEnrichment.ts
backend/src/services/vectorExecution.ts
backend/src/services/vectorGameCache.ts
backend/src/services/vectorPrompt.ts
backend/tests/chat-enrichment.test.ts
backend/tests/chat-turns.test.ts
backend/tests/chat-vector.test.ts
backend/tests/vectorCounts.test.ts
backend/tests/vectorEnrichment.test.ts
backend/tests/vectorInfrastructureCompatibility.test.ts
frontend/src/services/chatApi.ts
frontend/src/services/guestChat.ts
frontend/tests/persistentChat.test.ts
```

## Phase 7: deadline coordination and deployment-readiness decision

**Decision: NO-GO for implementing/activating an overall runtime watchdog or transmitting remaining-budget headers.** The earlier 45-second total / 35-second processing / ten-second finalization split is a test hypothesis, not a validated V2 policy. This phase adds test-only simulations/guard tests and documentation; all application source remains byte-for-byte unchanged from Phase 6. There is no environment-only activation switch and no production watchdog factory. Normal requests still send no X-Vector-Remaining-Ms header.

### Complete lifecycle and actual current ceilings

| Stage | Saved chat | Stateless Vector |
| --- | --- | --- |
| Browser token, fetch, optional single authorized 401 refresh, body parsing | One original 60-second total, monotonic elapsed accounting; stable serialized payload/request ID | Same 60-second total; no automatic guest resend or 401 generation retry |
| Backend Firebase gate | Required, five-second verification cap, inherited cutoff/cancellation fence | Optional only for absent credentials; invalid supplied tokens are not guests; same local verification cap |
| Preparation/reservation | Ten-second owned scope: account/preflight/reservation, locks/title/pair/lease and fresh reconciliation; 2-second acquisition / 5-second statement ceilings | Personalized get-or-create SQL remains deferred/unbounded; a late return is fenced before dependent work |
| Original request / preferences | Separate required read algorithms, each two seconds; failures are not optional context | Personalized preferences two seconds; guests/Incognito skip profile/library/provisioning |
| Library | Two-second optional lookup, explicitly unavailable vs empty, frozen on saved context | Same optional read; unavailable is not silently a known-empty library |
| Difficulty | Four-second caller soft wait; shared task has an independent 20-second lifetime and one-hour cache | Personalized subscriber can wait for the independent shared lifetime, capped by any caller deadline; Any/guest context avoids lookup |
| Context freeze | Ten-second owned scope; identical owner/request/attempt/lease lock and JSON update | No frozen SQL context |
| Completed history | Two-second owner-scoped predecessor read; ten exchanges/64 KiB prompt limit | No prior conversation payload; no hidden guest tracking |
| Gemini | Same model order, 28-second total, 12-second attempt ceilings, ten-second minimum before another attempt | Same |
| Enrichment | Two workers, one five-second shared budget, serialized optional writes capped at two seconds and remaining time | Same; unresolved identities stay null |
| Provider envelope | Existing 45 seconds includes saved context work, generation and enrichment; retained reply is kept if already validated | No whole-route envelope; only stage bounds |
| Finalization/reconciliation | One ten-second owned operation across fenced finalization-only retries/backoff/fresh inspection; original inherited root caps it | Only optional recommendation/cache writes; no durable guest turn |
| Delivery | Response transport/CORS/proxy/browser parsing still consumes the original frontend allowance | Same |

These bounds cannot all be consumed successfully at once. A saved route can approach 5 auth + 10 preparation + 45 provider + 10 finalization = **70 seconds before delivery**, while stage/context waits compete within the provider envelope. Even the provider's context prefix (load 2 + preferences 2 + difficulty 4 + library 2 + freeze 10 + history 2) can consume 22 seconds before a 28-second generation and five-second enrichment. Personalized stateless flow additionally has unbounded provisioning. A true guest skips that SQL/profile context and ordinarily has only generation/enrichment stage work, but frontend token/network variability still prevents a universal guarantee.

### Reused concepts and experimental protocol

The previous worktree's owned finalization fault fixtures, relative allowance formula and deadline-inheritance tests were selectively adapted. Its executable watchdog was **not ported**: it has HTTP response-ownership/expiry hooks requiring a separate reviewed integration, and its older timing assumptions did not include all V2 limits. Phase 6's retained-response implementation remains untouched.

The proposed relative header is evaluated **only in backend/tests/vectorCoordinationFixture.ts**. It accepts a canonical decimal string 1..60000, rejects duplicate arrays/comma values, controls/whitespace, scientific notation, non-strings, inflation and nonpositive values. Proposed allowance is `min(45000, dispatchRemainingMs - 5000)`; a result at or below the ten-second reserve rejects admission (hypothetical 408), malformed input rejects (hypothetical 400). Absent header keeps the server cap for compatibility, not a client delivery guarantee. These are not active HTTP responses or a runtime authorization mechanism.

A future client would compute allowance from its existing monotonic deadline **after token acquisition**, immediately before each fetch, including the one authorized 401 refresh; it must not reset the original 60 seconds, mutate payload/hash, or resend a guest generation. Client wall timestamps are unnecessary/untrusted. Server values only shorten a server-owned ceiling and never bypass authentication or raise the limit. Recompute after refresh, not once before first token acquisition. Header dispatch time precedes actual arrival, so outbound transit and CORS preflight already consume some advertised allowance. A five-second transport/parse margin is only provisional, never proof against unbounded network latency. Near-expired clients may have enough root reserve but not the ten-second minimum for even one model after preparation; every stage must recheck remaining time.

Current `app.use(cors())` reflects requested headers in an isolated OPTIONS fixture, including authorization/content-type/x-vector-remaining-ms. This does not prove real browser/proxy/service-worker/preflight behavior. No CORS/global middleware change was made.

All request-owned nested stages/retries/reconciliation must inherit one absolute root; optional enrichment stops at processing cutoff while authorized persistence selects only the original finalization root. A timed-out COMMIT is uncertain: destroy its handle, inspect on a fresh bounded connection only if the *same* operation/root still permits it, otherwise return CHAT_PERSISTENCE_UNCERTAIN. Never reset the budget or re-invoke Gemini because a retained reply's persistence is transiently unavailable. Shared difficulty work is deliberately independent for multiple subscribers; it does not extend any subscriber's wait/deadline or authorize that subscriber's late writes. In-memory retention is not crash durability or an exactly-once AI guarantee.

### Timing / fault results and recommended policy

The test-only model uses actual deadline primitives, explicit stage caps and hypothetical durations; it is not an executing HTTP watchdog or a real-service latency measurement. Default examples assume 0.5-second auth, 0.5-second reservation, 0.1-second context stages, an 11-second successful generation, fast Phase 6 enrichment and seven-second finalization:

| Cards | Simulated backend | Simulated client total | Result |
| --- | --- | --- | --- |
| 3 | 19,800 ms | 22,800 ms | Completed in the hypothesis |
| 7 | 20,000 ms | 23,000 ms | Completed in the hypothesis |
| 10 | 20,100 ms | 23,100 ms | Completed in the hypothesis |

Other fixtures show: a stalled verifier stops at its actual five-second cap; an eligible attempt failure may fall back only with sufficient original time; shared difficulty waits consume caller time; processing cutoff can shorten enrichment after a valid reply while seven-second finalization still completes within the root. Eleven-second finalization exceeds the existing ten-second operation cap, and slow lost-ack reconciliation remains uncertain. Actual adapter/fake-engine tests confirm fresh-connection reconciliation, no repeated finalization writes after lost acknowledgement, no extra generation, and cancellation safety. They do **not** prove TiDB visibility/lock/transport behavior.

A frontend fixture spent 13 seconds on its first token, two on a 401 round trip and fourteen on refresh: remaining allowances at dispatch were 47 and 31 seconds (proposed server caps 42 and 26 seconds). The same request ID/payload and single frontend timer were retained; a 503 uncertainty response was not resent. An exhausted refresh did not dispatch a second request. Another timing fixture shows that shrinking a late client's allowance can prevent generation entirely, rather than promise a successful reply. Unbounded outbound/return latency still misses the 60-second client deadline.

Recommendation: keep current runtime stage budgets unchanged. Treat **45 total / 10 reserve** only as a controlled-test candidate. Evaluate **45 / 12** as a second test candidate if data warrants it; a larger reserve shortens processing and does not repair the existing ten-second storage cap or guarantee persistence. Raising a transaction cap without driver/fault evidence is not approved. Choose processing, admission minimum and reserve only after separately authorized stage-latency distributions and recovery tests. Do not promise “ten seconds of margin” simply because frontend 60 exceeds backend 45.

### Deployment compatibility, provisioning and context decisions

**Deployment remains blocked.** Older strict context readers reject libraryUnavailable, and old three-card readers reject saved four-to-ten-card arrays. There is no old-contract representation distinguishing unavailable library from a known empty library without losing meaning. Truncation or unknown-field permissiveness is not an acceptable rollback workaround.

A reviewable safe strategy is a **separate reader-compatibility release first**: strict support for the literal availability marker and complete 1..10 lists/ranks/JSON bounds in backend history/replay/context readers and frontend decoders, while retaining legacy writing/generation behavior. Test it against old and new fixtures. Drain old writers/in-flight requests under operator control; do not enable new writers until all supported server readers and active web/native clients are compatible. This branch currently combines readers and writers without a rollout gate, so that compatibility artifact/gate is still missing. If atomic maintenance cutover is selected, it requires explicit team approval and forced client refresh/version handling; old open tabs must not be assumed safe. Rollback target must retain compatibility readers even if generation/enrichment behavior is rolled back. Rehearse read/replay/deletion/restore on a disposable environment; never modify existing records to make old code parse them.

Stateless get-or-create remains deferred. `users.ensure` performs find → autocommit INSERT → find and duplicate-key handling, with no request idempotency receipt/tombstone distinguishing deleted users from first signup. A Promise.race timeout would not stop the write and could lead to late provisioning or an ambiguous outcome. Rewriting the shared helper would affect unrelated auth/Library behavior. The team must explicitly decide first-time provisioning vs deleted-account rejection (for example, reviewed tombstone/explicit signup policy) and bounded ownership/reconciliation before that path can be called safe. No new rule/schema/account behavior was invented here.

Stateless “more” respects quantity but cannot deduplicate earlier games or resolve “the second game” without prior context. A future, separately reviewed option is bounded, untrusted, in-memory client context cleared on logout/account switch/Incognito boundaries, not persistent guest tracking or a second Gemini call. Saved duplicate avoidance is normalized-title based: aliases require trustworthy source+external-ID evidence. Post-enrichment removal could also violate retained-card identity/count invariants and reduce requested counts; do not force such a rewrite here. Semantic alias coverage remains a Phase 8 acceptance test/limitation.

### Admission operations

Existing eight-outstanding-acquisition diagnostics and bounded collectors are unchanged. Active versus timed-out/cancelled-but-unsettled attempts must stay counted until underlying settlement; age/rejection/late-cleanup counters must not be reset to regain capacity. For sustained saturation: inspect consecutive sanitized snapshots, stop new Vector admissions through approved operational controls, allow authorized durable work to settle, record uncertain outcomes for same-ID recovery, and perform an operator-approved drain/process replacement only against the intended environment. Zero queue attempts is not proof that transactions are idle. No automatic pool replacement, SQL kill, retry or counter reset is implemented.

### Phase 8 controlled integration plan (authorization required; not executed)

1. **Approve boundaries first:** exact reviewed code/tree fingerprint; test owner; separate TiDB instance evidence, endpoint/port/account prefix, uniquely named disposable schema(s), least-privilege test account, trusted CA/hostname validation; permitted reads/writes/migrations/faults/cleanup; provider-call/spend/concurrency limits; test accounts and stop conditions. Reject CortexDB/shared production. Do not assume the-chat-test/chat_manual_test is empty or disposable; it may contain manual test history. Do not inspect/copy credentials into Git/logs or use an administrator account for app tests.
2. **Connectivity then setup, separate gates:** after explicit read-only authorization verify identity, verified TLS/hostname, target/schema/ownership and existing grants/tables. Stop on any mismatch. Only after separate write/setup approval initialize approved empty schemas using either fresh schema or 001_initial → 002_game_metadata → 003_rawg_rating → 004_chat_history, never both paths on one database. Verify ownership markers/row namespace and checksums. No automatic destructive cleanup.
3. **Real TiDB with fake services first:** deterministic fake Firebase/Gemini/metadata; two isolated SQL/Firebase identities; create/title, 3/7/10 turns, frozen library/unavailable/Incognito, refresh/pagination/replay, concurrent same/changed request IDs, stale attempts/leases, deletion/removeAll and owner isolation. Measure acquisition, lock wait, reservation, freeze, finalization/reconciliation separately. Require no partial durable pairs, wrong-owner exposure, stale-worker writes or pool reuse while active/uncertain. Recovery must use original IDs/hashes.
4. **Controlled fault gate:** approve only disposable connections/proxy fault scope. Exercise statement/lock delays, late acquisition and connection loss. A destroyed client is not proof of rollback or of COMMIT failure. Verify ambiguous outcomes with a fresh owner-scoped connection and same request/hash/attempt; never blindly repeat reservation/bulk deletion/generation. Require retained-response finalization-only retries, 503 uncertainty when unresolved, and completed replay without model calls when commit actually applied. A process crash may lose an unpersisted in-memory reply; exactly-once external generation is not an acceptance claim.
5. **Approve real providers separately:** canned nonsensitive prompts/libraries; counts default 3 and explicit 1/5/7/10, more/ordinal discussion, exclusions/aliases, Easy/Medium/Hard/Variable and unknown metadata. Keep the same model strategy/28-second/4096 saved-output limits. Verify actual JSON/token fit, effective fallback, cancellation latency and billed-call limitations. Exercise IGDB/Twitch/RAWG source identity, fallback/rate limits and partial metadata. Start sequentially and increase only to approved concurrency; record aggregate stage times/counts/completeness, never prompt/token/SQL values. Stop on spend/target/data/validation breaches.
6. **Browser acceptance:** real Chrome/Expo web, two authorized test accounts, refresh/reopen/scroll/pagination/3–10 cards, Save identity/source gating, guest/Incognito, logout/switching, one 401 refresh, CORS preflight, parsing/network failures, pending retry and retained-response delivery. Use only test resources. If headers/watchdog are later implemented, first run an explicitly test-only entrypoint and approved browser fixtures; normal runtime remains unchanged. Compare measured client total against server admission/processing/persistence with network margin; classify late durable completion separately from UI delivery success.
7. **Compatibility/rollback gate:** build the reader-first artifact before new-writer rollout, load legacy and marker/ten-card fixtures, rehearse controlled drain and compatible rollback without deleting/truncating records. Obtain explicit team acceptance for supported clients, provisioning/deletion policy, alias limitations, P95/P99/error/uncertainty targets and operational saturation recovery. Mock numbers are not production targets. No deployment/watchdog approval until those blockers and real measurements are reviewed.

GO to separately authorized, bounded Phase 8 testing only after each relevant target/service/action gate is satisfied. NO-GO for deployment or an overall runtime watchdog now. This plan grants no connection, SQL, cloud, fault-injection or spending authorization.

Phase 7 final resumed validation: **432 backend tests / 124 frontend tests passed**, zero failures, cancellations or skips. Backend/frontend source, broad tests and backend script/benchmark TypeScript checks report **zero diagnostics**. `git diff --check` and changed/new text whitespace checks pass. Completed logs were inspected after resumption and checks revalidated successfully; no incomplete runtime edits were found. All Phase 1–6 application source remains unchanged. Original/reference branch/HEAD/status and all 61 recorded reference hashes remain preserved. Only the two verified temporary V2 dependency links were removed; feature files were preserved. Validation helpers/logs remain outside Git under /private/tmp. Phase 8 was not started.

Phase 7 changed files:

```text
backend/package.json
backend/src/database/vectorDatabase.md
backend/tests/vectorCoordination.test.ts
backend/tests/vectorCoordinationFixture.ts
frontend/tests/vectorReliability.test.ts
```
