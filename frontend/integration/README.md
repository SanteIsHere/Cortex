# Offline mounted Vector browser runner

The Part 2 runner mounts the actual ChatModal and persistent controller with the existing React Native Web/Metro dependencies and an installed Chrome/Chromium. No dependencies are downloaded. Production App/AuthModal/Firebase are not mounted; test identity and all API responses are local deterministic memory fixtures.

The included `browserScenarios.ts` defines the mounted browser scenarios, including restoration and pagination scrolling. `../tests/browserRunner.test.ts` tests runner guards and deterministic API fixtures offline; these unit tests do not themselves launch Chrome. See the limitations below when interpreting fixture results.

## Run only the offline fixture mode

Use an already installed Node 22+ and approved installed Chrome. Start from a clean environment with no service secrets, NODE_OPTIONS or NODE_PATH. Do not source any application .env. From frontend:

```sh
CORTEX_BROWSER_ENABLE=OFFLINE_FIXTURES_ONLY CORTEX_BROWSER_RUN_ID=<fresh-16-lowercase-hex> npm run test:browser:fixtures
```

The run ID is a public identifier, not a credential. The runner exclusively creates integration/.local/<runId>; reusing an existing directory fails. Existing listeners on 5100/8082 cause refusal. It never attaches to the database harness. Fresh browser profiles, bundle/cache, screenshots and sanitized API/step traces remain in this ignored directory for review. It closes only owned servers and its spawned browser; no automatic file deletion occurs.

The explicit integration/index.ts entry and Metro config alias only the test authentication module and reject Firebase/production App modules. Bundling disables dotenv/telemetry and network APIs. Browser traffic is restricted by a deny proxy, DNS rules, CSP and CDP interception to the two numeric loopback fixture origins. No ordinary Expo startup or production entry is used.

Scenarios cover guest confirmation, authenticated creation/send, refresh, history switching, whole-turn pagination/scrolling, New Chat, deletion, failed retry, filtered pending recovery and account switching. Fixtures do not prove SQL, real lease races, Firebase lifecycle timing, production auth modal Cancel, native layout, accessibility or real providers. The browser runner intentionally cannot switch to a database-backed API; such an adapter needs separate review and authorization.
