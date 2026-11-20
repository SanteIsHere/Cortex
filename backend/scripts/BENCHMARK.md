# Vector Benchmarks

Response-time and reliability measurements for Vector, The Cortex's Gemini-powered recommendation assistant. Each entry records what changed, how it was measured and what the numbers showed, so later runs can be compared against earlier ones.

**Target:** Vector responds in a few seconds, with no failed requests in a normal run.

## How to run

```bash
# Terminal 1
cd backend && npm run dev

# Terminal 2
cd backend && npx tsx scripts/benchVector.ts
```

`scripts/benchVector.ts` sends 15 requests one at a time (5 prompts × 3 runs) to the guest endpoint `POST /api/recommendations/chat`, then prints the success rate, median, p90 and slowest time for successful requests. Set `BENCH_URL` to test a different host or port.

Saved chats need a Firebase sign-in, so test them by hand in the app. Send about 8 follow-ups in one chat and read the `[Vector]` lines in the backend log.

Google's load varies a lot during the day, so run the benchmark **three times, 10–15 minutes apart**, and report all three.

**Reading the backend log.** `generateWithFallback()` logs one line per Gemini attempt:

```
[Vector] ok   model=<model> ms=<time> prompt=<tokens> thoughts=<tokens> output=<tokens>
[Vector] fail model=<model> ms=<time> name=<error name> status=<HTTP status>
```

High `thoughts=` counts mean the model is spending its time on reasoning. `prompt=` counts that grow over a chat mean history is making requests bigger.

**Gemini status codes seen so far**

| Status | Meaning | What the code does |
|---|---|---|
| 504 | Didn't finish before our deadline (the SDK sends our timeout to Gemini) | Moves on to the next model |
| 503 | Model overloaded | Moves on to the next model |
| 429 | Rate limit or quota used up | Moves on to the next model |
| 400 | Bad request, including a deadline under ~10 s | Stops; not retried |

## Prompts

1. A cozy game for 30 minutes on Switch
2. Hard roguelike like Hades
3. Story-driven RPG for PC
4. Something relaxing to play with a controller
5. Short puzzle game under 20 minutes

Keep these the same between runs so results can be compared.

---

## Summary

| Configuration | Date | Success | Median | p90 | Slowest success |
|---|---|---|---|---|---|
| Baseline: `gemini-3.5-flash` only, 30 s timeout | Nov 14 | Retries often needed | ~6–7 s | — | Failures at ~28–30 s |
| Fallback added, flash primary (15 s) | Nov 19 | 10/15 | 17.8 s | 21.8 s | 21.8 s |
| **Lite primary → 3.8 Flash → 3.5 Flash** | **Nov 20** | **44/45** | **4.3 s** | **6.4 s** | 26.4 s |

---

## Results

### Baseline: before changes (Nov 14, 2026)

From Matteo's investigation (PR #29). No benchmark script yet.

| Metric | Value |
|---|---|
| Successful request time | ~6–7 s |
| Failure mode | Gemini HTTP 504 at ~28–30 s (request timeout was 30 s) |
| RAWG enrichment share | ~3 s of each request |

Settings: `gemini-3.5-flash` only, no fallback, `maxOutputTokens` 4096 (saved chats), 30 s timeout, up to 10 history exchanges.

### Run 1: fallback model added (Nov 19, 2026)

**Change:** added `generateWithFallback()` in `geminiService.ts`. It tried `gemini-3.5-flash` with a 15 s timeout, then `gemini-3.5-flash-lite` with a 12 s timeout. Both guest and saved chats use it.

| Metric | Value |
|---|---|
| Success | **10/15** (run 1: 4/5, run 2: 1/5, run 3: 5/5) |
| Median (successful) | 17,771 ms |
| p90 / max (successful) | 21,834 ms |
| Fastest | 7,163 ms |
| Failures | 5 × HTTP 500, all at 15,080–15,724 ms |

**What the logs showed:**
- The primary hit 504s at ~14 s on 10 requests in a row: Google-side overload, not a bug.
- Lite answered those in ~1.4–1.9 s, but returned **503 (overloaded)** on 5 of them, causing all 5 failures.
- When the primary recovered (run 3), it answered in 3.5–7.9 s, closely tracking its thinking tokens (191 → 3.5 s, ~900 → 7.9 s).
- Prompts are small (~730 tokens; ~950 with a saved library) and outputs ~400 tokens, so output limits and history size weren't the bottleneck.

### Run 2: shorter timeouts (Nov 19, 2026), not a valid result

Shortening the fallback's timeout to 8 s made every fallback call fail instantly with **HTTP 400**: Gemini rejects request deadlines under ~10 s. Fixed by requiring at least 10 s per attempt and capping the total at 28 s (`TOTAL_BUDGET_MS`). The primary was also rate-limited (429) by the end of this run.

### Model comparison: which model should be primary? (Nov 20, 2026)

`scripts/compareModels.ts` sent 7 prompts to two models with Vector's real system prompt and shuffled the answers into A and B. Three team members scored each answer 1–5 without knowing which model wrote it.

**Comparison 1: `gemini-3.5-flash-lite` vs `gemini-3.5-flash` (low thinking, 30 s timeout)**

| | Lite | 3.5 Flash |
|---|---|---|
| Answered | **7/7** (1.5–8.6 s) | **0/7** (all 504 at ~29–29.5 s) |

Blind scores for lite's answers:

| Prompt | Asante | Joseph | Matteo | Avg |
|---|---|---|---|---|
| 1. Like Twilight Princess | 5 | 4 | 4 | 4.33 |
| 2. 20 minutes, relaxing | 5 | 5 | 5 | 5.00 |
| 3. Hard roguelike, Switch | 5 | 4 | 4 | 4.33 |
| 4. Loved Hollow Knight, hated Dark Souls | 4 | 4 | 4 | 4.00 |
| 5. Blood and Wine (DLC rule) | 5 | 5 | 5 | 5.00 |
| 6. Co-op on PC, beginners | 5 | 4 | 5 | 4.67 |
| 7. Calculus homework (refusal) | 5 | 5 | 5 | 5.00 |
| **Average** | **4.86** | **4.43** | **4.57** | **4.62** |

No score was below 4. All three scorers gave 5/5 to the DLC and off-topic prompts, so lite followed Vector's rules. The shared deductions were about loose constraints: Dead Cells for a player who disliked Dark Souls, and roguelike runs over 30 minutes for "nothing too long".

**Comparison 2: `gemini-3.5-flash-lite` vs `gemini-3.8-flash` (low thinking)**

| | Lite | 3.8 Flash |
|---|---|---|
| Answered | **7/7** (0.6–1.6 s) | **0/7** (3 × 503 in 1–2 s, 4 × 504 at ~28–30 s) |

**Decision:** make lite the primary. Keep `gemini-3.8-flash` second and `gemini-3.5-flash` last.

### Run 3: lite primary (Nov 20, 2026)

**Change:** attempt order is `gemini-3.5-flash-lite` (12 s) → `gemini-3.8-flash` (12 s, low thinking) → `gemini-3.5-flash` (low thinking) in whatever time remains, capped at 28 s total.

Three benchmark runs, 10–15 minutes apart:

| Run | Success | Median | p90 | Max |
|---|---|---|---|---|
| A | 15/15 | 4,259 ms | 6,443 ms | 7,305 ms |
| B | 15/15 | 4,322 ms | 6,784 ms | 19,839 ms |
| C | 14/15 | 4,365 ms | 5,451 ms | 26,390 ms |
| **All 45** | **44/45 (97.8%)** | **4,269 ms** | **6,443 ms** | **26,390 ms** |

- **42 of 44 successful requests finished in under 8 s.** The fastest took 1.7 s.
- **Two slow successes (19.8 s and 26.4 s):** likely lite timing out at 12 s and the secondary model answering.
- **One failure (500 at 24.2 s):** matches lite and 3.8 Flash both timing out at 12 s each, leaving too little of the 28 s budget for the last model.
- Roughly 2.5–3 s of a typical request is spent outside Gemini (difficulty lookup and RAWG enrichment).

<details>
<summary>Raw output</summary>

Run A

```
run 1  200    6443ms  A cozy game for 30 minutes on Switch
run 1  200    3840ms  Hard roguelike like Hades
run 1  200    4207ms  Story-driven RPG for PC
run 1  200    4619ms  Something relaxing to play with a controller
run 1  200    7305ms  Short puzzle game under 20 minutes
run 2  200    4761ms  A cozy game for 30 minutes on Switch
run 2  200    4452ms  Hard roguelike like Hades
run 2  200    4217ms  Story-driven RPG for PC
run 2  200    4269ms  Something relaxing to play with a controller
run 2  200    4198ms  Short puzzle game under 20 minutes
run 3  200    4259ms  A cozy game for 30 minutes on Switch
run 3  200    3941ms  Hard roguelike like Hades
run 3  200    4657ms  Story-driven RPG for PC
run 3  200    3769ms  Something relaxing to play with a controller
run 3  200    3121ms  Short puzzle game under 20 minutes

success 15/15
median 4259ms  p90 6443ms  max 7305ms
```

Run B

```
run 1  200    6784ms  A cozy game for 30 minutes on Switch
run 1  200    4346ms  Hard roguelike like Hades
run 1  200    5090ms  Story-driven RPG for PC
run 1  200    3963ms  Something relaxing to play with a controller
run 1  200   19839ms  Short puzzle game under 20 minutes
run 2  200    4322ms  A cozy game for 30 minutes on Switch
run 2  200    4451ms  Hard roguelike like Hades
run 2  200    4119ms  Story-driven RPG for PC
run 2  200    3648ms  Something relaxing to play with a controller
run 2  200    2511ms  Short puzzle game under 20 minutes
run 3  200    4400ms  A cozy game for 30 minutes on Switch
run 3  200    5862ms  Hard roguelike like Hades
run 3  200    4101ms  Story-driven RPG for PC
run 3  200    3836ms  Something relaxing to play with a controller
run 3  200    1726ms  Short puzzle game under 20 minutes

success 15/15
median 4322ms  p90 6784ms  max 19839ms
```

Run C

```
run 1  200    5451ms  A cozy game for 30 minutes on Switch
run 1  200    4459ms  Hard roguelike like Hades
run 1  200    4365ms  Story-driven RPG for PC
run 1  500   24159ms  Something relaxing to play with a controller
run 1  200    1983ms  Short puzzle game under 20 minutes
run 2  200    4552ms  A cozy game for 30 minutes on Switch
run 2  200    4180ms  Hard roguelike like Hades
run 2  200    4139ms  Story-driven RPG for PC
run 2  200   26390ms  Something relaxing to play with a controller
run 2  200    4943ms  Short puzzle game under 20 minutes
run 3  200    4034ms  A cozy game for 30 minutes on Switch
run 3  200    4494ms  Hard roguelike like Hades
run 3  200    4233ms  Story-driven RPG for PC
run 3  200    4169ms  Something relaxing to play with a controller
run 3  200    1903ms  Short puzzle game under 20 minutes

success 14/15
median 4365ms  p90 5451ms  max 26390ms
failure statuses: 500
```

</details>

## Next improvements

- **Cache the difficulty lookup.** `getDifficultyContextForGenre()` browses 40 RAWG games before every recommendation. Caching it per genre and difficulty would cut part of the ~2.5–3 s spent outside Gemini.
- **Tighten constraint-following in the prompt.** Ask Vector to stick closely to stated time limits, and to state its assumption when a dislike is ambiguous (the deductions in the blind comparison).
- **Recheck the secondary model occasionally** with `compareModels.ts`. Both Flash models were overloaded throughout Nov 19–20.
