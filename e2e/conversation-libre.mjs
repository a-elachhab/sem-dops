/**
 * Test de conversation libre SANS micro : un enregistrement fictif (répliques de synthèse vocale,
 * quatre participants puis une interpellation de Cédric) est injecté à la place du micro.
 * Le chemin de code est celui du vrai micro : détection de parole, transcription, adressage, réponse.
 *
 *   pnpm test:conversation   (serveur et front lancés, clés voix et moteur configurées)
 *
 * Attendu : 4 propos retenus comme contexte, 1 réponse de Cédric, la voix lue.
 */
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const WEB = process.env.E2E_WEB_URL ?? "http://localhost:5173/";
const API = process.env.E2E_API_URL ?? "http://127.0.0.1:3001";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WAV_B64 = readFileSync(join(here, "fixtures", "conversation-libre.wav")).toString("base64");

const health = await fetch(`${API}/health`).then((r) => r.json()).catch(() => null);
if (!health?.voice?.stt?.ready || !health?.llm?.ready) {
  console.error("Voix ou moteur non prêts : ce test a besoin des clés voix et moteur. Rien n'a été exécuté.");
  process.exit(2);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--use-fake-ui-for-media-stream"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["microphone"] });
await context.addInitScript((b64) => {
  navigator.mediaDevices.getUserMedia = async () => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ctx = new AudioContext();
    const buffer = await ctx.decodeAudioData(bytes.buffer);
    const dest = ctx.createMediaStreamDestination();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(dest);
    src.start();
    return dest.stream;
  };
}, WAV_B64);

const page = await context.newPage();
const net = { transcribe: 0, turn: 0, synth: 0, remarksSent: -1 };
page.on("request", (r) => {
  if (r.url().includes("/voice/transcribe")) net.transcribe++;
  if (r.url().includes("/agent/turn")) {
    net.turn++;
    try { net.remarksSent = JSON.parse(r.postData() ?? "{}").remarks?.length ?? 0; } catch { /* corps illisible */ }
  }
  if (r.url().includes("/voice/synthesize")) net.synth++;
});
page.on("dialog", (d) => d.accept());
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

const results = [];
const check = (name, ok) => results.push({ name, ok });

await page.goto(WEB);
await page.getByText("Mes ateliers").waitFor({ timeout: 15000 });
await page.getByRole("button", { name: "Nouvel atelier" }).click();
await page.getByLabel("Nom de l'atelier").fill("Atelier conversation libre");
await page.getByLabel("Thématique").fill("Cadrage IA");
await page.getByLabel("Objectif", { exact: false }).first().fill("Décider du périmètre");
await page.getByLabel("Problématique à résoudre").fill("Choix du premier pays");
await page.getByLabel("Résultat attendu").fill("Un pays pilote");
await page.getByRole("button", { name: "Enregistrer et lancer" }).click();
await page.getByRole("heading", { name: "Cédric" }).waitFor({ timeout: 15000 });
// La présentation d'ouverture est lue d'abord : le micro n'écoute pas pendant que Cédric parle.
await page.getByText("Bonjour, et bienvenue").waitFor({ timeout: 15000 });
await page.getByText("Parle", { exact: true }).waitFor({ timeout: 30000 });
await page.getByText("Disponible", { exact: true }).waitFor({ timeout: 240000 });
await page.getByRole("button", { name: /Mode conversation/ }).click();

// L'enregistrement dure environ 31 s ; on laisse le temps à la réponse.
const deadline = Date.now() + 90000;
while (Date.now() < deadline && !(net.turn >= 1 && net.synth >= 1)) await page.waitForTimeout(500);
await page.waitForTimeout(3000);

const body = await page.locator("body").innerText();
const low = body.toLowerCase();
check("cinq segments transcrits", net.transcribe >= 5);
check("les 4 propos non adressés sont envoyés avec la question", net.remarksSent === 4);
check("Cédric répond à l'interpellation (un tour)", net.turn === 1);
check("la réponse est lue à voix haute", net.synth >= 1);
check("la réponse reprend le débat (trois pays / un seul)", low.includes("pays"));
check("aucune erreur JavaScript", errors.length === 0);

for (const r of results) console.log(`${r.ok ? "OK  " : "FAIL"} ${r.name}`);
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} vérifications réussies`);
console.log(`Requêtes : ${JSON.stringify(net)}`);
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
