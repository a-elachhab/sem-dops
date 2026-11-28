/**
 * Évaluation de Cédric contre le moteur RÉEL configuré (clé Anthropic ou OpenAI dans .env).
 *
 *   pnpm eval                      # 1 passage par scénario
 *   pnpm eval -- --repeat 3        # 3 passages : mesures de latence plus fiables
 *
 * Contrôles automatiques : longueur orale, pas de liste, pas de flatterie, question si attendue,
 * pas de chiffre inventé. Le rapport liste aussi les critères qualitatifs à juger par un humain.
 * Sans moteur configuré, le script s'arrête sans rien produire.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkResponse } from "../packages/core/dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const API = process.env.EVAL_API_URL ?? "http://127.0.0.1:3001";
const repeat = Number(process.argv[process.argv.indexOf("--repeat") + 1]) || 1;
const scenarios = JSON.parse(readFileSync(join(here, "cedric-scenarios.json"), "utf8")).scenarios;

const health = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
if (!health) {
  console.error(`Serveur injoignable : ${API}. Lancez pnpm dev:server.`);
  process.exit(2);
}
if (!health.llm?.ready) {
  console.error(
    `Moteur LLM non prêt (${health.llm?.provider}). Renseignez ANTHROPIC_API_KEY ou OPENAI_API_KEY dans .env. Aucune évaluation effectuée.`,
  );
  process.exit(2);
}
console.log(`Moteur : ${health.llm.provider} · ${health.llm.model} · ${repeat} passage(s) par scénario\n`);

async function runOnce(scenario) {
  const w = scenario.workshop;
  const payload = {
    workshop: {
      name: w.name,
      theme: w.theme,
      objective: w.objective,
      context: w.context ?? "",
      problem: w.problem,
      audience: "",
      expectedOutcome: w.expectedOutcome,
      specificInstructions: "",
      agentExpertise: "",
      preferredPosture: scenario.mode,
      language: w.language ?? "fr-FR",
    },
    documentIds: [],
    remarks: [],
    mode: scenario.mode,
    history: [],
    question: scenario.question,
  };
  const started = performance.now();
  const res = await fetch(`${API}/agent/turn`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  let answer = "";
  let firstTokenMs = null;
  let error = null;
  for (const line of (await res.text()).split("\n").filter(Boolean)) {
    const event = JSON.parse(line);
    if (event.type === "timing") firstTokenMs = event.firstTokenMs;
    if (event.type === "chunk") answer += event.text;
    if (event.type === "error") error = event.message;
  }
  const totalMs = Math.round(performance.now() - started);
  return { answer: answer.trim(), firstTokenMs, totalMs, error };
}

const percentile = (values, p) => {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

const report = { engine: health.llm, startedAt: new Date().toISOString(), repeat, scenarios: [] };
let allPassed = true;

for (const scenario of scenarios) {
  const runs = [];
  for (let i = 0; i < repeat; i++) {
    const result = await runOnce(scenario);
    const checks = result.error
      ? [{ name: "génération", passed: false, detail: result.error }]
      : checkResponse(result.answer, {
          ...scenario.criteria,
          sourceText: scenario.sourceText ?? scenario.workshop.context ?? "",
        });
    const passed = checks.every((c) => c.passed);
    allPassed = allPassed && passed;
    runs.push({ ...result, checks, passed });
  }
  const mark = runs.every((r) => r.passed) ? "OK  " : "FAIL";
  console.log(`${mark} ${scenario.id} — ${scenario.title}`);
  for (const run of runs.filter((r) => !r.passed)) {
    for (const c of run.checks.filter((c) => !c.passed)) console.log(`       · ${c.name}${c.detail ? ` : ${c.detail}` : ""}`);
  }
  report.scenarios.push({ id: scenario.id, title: scenario.title, mode: scenario.mode, rubric: scenario.rubric, runs });
}

const firsts = report.scenarios.flatMap((s) => s.runs.map((r) => r.firstTokenMs));
const totals = report.scenarios.flatMap((s) => s.runs.map((r) => r.totalMs));
report.latency = {
  firstTokenMs: { p50: percentile(firsts, 50), p95: percentile(firsts, 95) },
  totalMs: { p50: percentile(totals, 50), p95: percentile(totals, 95) },
};
report.passed = allPassed;

console.log(
  `\nLatence (ms) — premier fragment : p50 ${report.latency.firstTokenMs.p50} / p95 ${report.latency.firstTokenMs.p95} · total : p50 ${report.latency.totalMs.p50} / p95 ${report.latency.totalMs.p95}`,
);
console.log(`Contrôles automatiques : ${allPassed ? "tous réussis" : "des échecs à examiner"}`);

const outDir = resolve(here, "reports");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const file = join(outDir, `eval-${stamp}.json`);
writeFileSync(file, JSON.stringify(report, null, 2));
console.log(`Rapport détaillé : ${file}`);
console.log("Relecture humaine à faire sur les réponses : voir « rubric » dans le rapport.");
process.exit(allPassed ? 0 : 1);
