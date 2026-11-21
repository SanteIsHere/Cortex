const ENDPOINT = process.env.BENCH_URL ?? 'http://localhost:5000/api/recommendations/chat';
const RUNS = 3;
const PROMPTS = [
  'A cozy game for 30 minutes on Switch',
  'Hard roguelike like Hades',
  'Story-driven RPG for PC',
  'Something relaxing to play with a controller',
  'Short puzzle game under 20 minutes',
];

async function main() {
  const results: { ms: number; ok: boolean; status: number }[] = [];

  for (let run = 1; run <= RUNS; run++) {
    for (const message of PROMPTS) {
      const started = Date.now();
      let status = 0;
      try {
        const res = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
        });
        status = res.status;
        await res.text();
      } catch {
        status = -1; // network error / server down
      }
      const ms = Date.now() - started;
      results.push({ ms, ok: status === 200, status });
      console.log(`run ${run}  ${status}  ${String(ms).padStart(6)}ms  ${message}`);
    }
  }

  const ok = results.filter(r => r.ok).map(r => r.ms).sort((a, b) => a - b);
  const pct = (p: number) => ok[Math.min(ok.length - 1, Math.floor(p * ok.length))];
  const failures = results.filter(r => !r.ok).map(r => r.status);

  console.log(`\nsuccess ${ok.length}/${results.length}`);
  if (ok.length) console.log(`median ${pct(0.5)}ms  p90 ${pct(0.9)}ms  max ${ok[ok.length - 1]}ms`);
  if (failures.length) console.log(`failure statuses: ${failures.join(', ')}`);
}

main();

// Make this file a module so its top-level names cannot clash with globals.
export {};
