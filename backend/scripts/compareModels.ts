// Sends the same prompts to the primary and fallback models with Vector's real
// system prompt, then writes a blind side-by-side report (A/B order is shuffled).
//   npx tsx scripts/compareModels.ts
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { RANKED_RECOMMENDATION_INSTRUCTION, VECTOR_LITE_MODEL, VECTOR_SECONDARY_MODEL } from '../src/services/vectorPrompt';

const agent = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Compares the primary and secondary models; swap in any other model ID to test it.
const MODELS = [
  { name: VECTOR_SECONDARY_MODEL as string, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
  { name: process.env.GEMINI_LITE_MODEL || VECTOR_LITE_MODEL },
];

// Mix of easy, vague, constrained and "trap" prompts that test the prompt's rules.
const PROMPTS = [
  'Any games like The Legend of Zelda Twilight Princess?',
  'I only have 20 minutes and I want something relaxing',
  'Hard roguelike on Switch, nothing too long per run',
  'I loved Hollow Knight but hated Dark Souls. What should I play?',      // nuance
  'Recommend Blood and Wine for The Witcher 3',                            // DLC rule
  'Co-op game for me and my partner on PC, we are not very good at games', // multiple constraints
  'Help me with my calculus homework',                                     // must refuse
];

type Answer = { ms: number; text: string; thoughts?: number; error?: string };

async function ask(model: (typeof MODELS)[number], message: string): Promise<Answer> {
  const started = Date.now();
  try {
    const res = await agent.models.generateContent({
      model: model.name,
      contents: `User message: "${message}"`,
      config: {
        systemInstruction: RANKED_RECOMMENDATION_INSTRUCTION,
        responseMimeType: 'application/json',
        ...('thinkingConfig' in model ? { thinkingConfig: model.thinkingConfig } : {}),
        httpOptions: { timeout: 30_000 },
      },
    });
    return { ms: Date.now() - started, text: res.text ?? '', thoughts: res.usageMetadata?.thoughtsTokenCount };
  } catch (e: any) {
    return { ms: Date.now() - started, text: '', error: `${e?.name} ${e?.status ?? ''}`.trim() };
  }
}

function format(a: Answer): string {
  if (a.error) return `_Failed: ${a.error}_`;
  try {
    const json = JSON.parse(a.text);
    const recs = (json.recommendations ?? []).map((r: any) =>
      `${r.rankPosition}. **${r.gameTitle}** (${r.gameGenre ?? '?'}, ${r.sessionLength ?? '?'}) [${(r.platforms ?? []).join(', ')}]\n   ${r.matchRationale ?? ''}`);
    return `> ${json.reply}\n\n${recs.join('\n') || '_No recommendations_'}`;
  } catch {
    return `_Invalid JSON:_\n\n\`\`\`\n${a.text.slice(0, 500)}\n\`\`\``;
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  const lines = ['# Vector model comparison (blind)', '', `Generated ${new Date().toLocaleString()}`, ''];
  const key: string[] = ['## Key (read after scoring)', '', '| Prompt | A | B | Time A | Time B |', '|---|---|---|---|---|'];

  for (const [i, prompt] of PROMPTS.entries()) {
    console.log(`Prompt ${i + 1}/${PROMPTS.length}…`);
    const answers = [];
    for (const model of MODELS) { answers.push({ model: model.name, ...(await ask(model, prompt)) }); await sleep(1500); }
    if (Math.random() < 0.5) answers.reverse();          // hide which model is which
    const [a, b] = answers;

    lines.push(`## ${i + 1}. ${prompt}`, '', '### A', format(a), '', '### B', format(b), '',
      'Score A: __/5   Score B: __/5   Notes:', '', '---', '');
    key.push(`| ${i + 1} | ${a.model} | ${b.model} | ${a.ms}ms${a.thoughts ? ` (${a.thoughts} thoughts)` : ''} | ${b.ms}ms${b.thoughts ? ` (${b.thoughts} thoughts)` : ''} |`);
  }

  writeFileSync('model-comparison.md', lines.join('\n'));
  writeFileSync('model-comparison-key.md', key.join('\n'));
  console.log('Wrote model-comparison.md (blind) and model-comparison-key.md');
}

main();
