/**
 * Tests de bout en bout dans un vrai navigateur (Chrome installé, piloté via playwright-core).
 *
 *   CHROME_PATH=/chemin/vers/chrome pnpm test:e2e
 *
 * Le script construit le serveur, lance un serveur et un front Vite dédiés sur des ports libres,
 * avec une base SQLite temporaire et SANS clé fournisseur (mode démo). Aucune donnée réelle n'est utilisée.
 */
import { execSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const CHROME =
  process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const API_PORT = Number(process.env.E2E_API_PORT ?? 3910);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5190);

if (!existsSync(CHROME)) {
  console.error(`Chrome introuvable : ${CHROME}. Définissez CHROME_PATH.`);
  process.exit(2);
}

const workDir = mkdtempSync(join(tmpdir(), "semagent-e2e-"));
const children = [];
const cleanup = () => {
  for (const child of children) child.kill("SIGTERM");
  rmSync(workDir, { recursive: true, force: true });
};

async function waitFor(url, timeoutMs = 30000) {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // pas encore prêt
    }
    if (Date.now() - start > timeoutMs) throw new Error(`Délai dépassé : ${url}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, error: String(error.message).split("\n")[0] });
  }
}

let exitCode = 1;
try {
  execSync("pnpm build", { cwd: ROOT, stdio: "ignore" });

  const env = { ...process.env };
  for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AZURE_SPEECH_KEY"]) delete env[key];

  children.push(
    spawn("node", ["apps/server/dist/index.js"], {
      cwd: ROOT,
      env: { ...env, SERVER_PORT: String(API_PORT), DATABASE_PATH: join(workDir, "e2e.sqlite") },
      stdio: "ignore",
    }),
  );
  children.push(
    spawn("pnpm", ["--filter", "@semagent/web", "exec", "vite", "--port", String(WEB_PORT), "--strictPort"], {
      cwd: ROOT,
      env: { ...env, VITE_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
      stdio: "ignore",
    }),
  );
  await waitFor(`http://127.0.0.1:${API_PORT}/health`);
  await waitFor(`http://localhost:${WEB_PORT}/`);

  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const consoleErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on("dialog", (d) => d.accept());
  const base = `http://localhost:${WEB_PORT}/`;

  await step("accueil vide", async () => {
    await page.goto(base);
    await page.getByText("Aucun atelier pour l'instant").waitFor({ timeout: 15000 });
  });

  await step("validation des champs obligatoires", async () => {
    await page.getByRole("button", { name: "Nouvel atelier" }).click();
    await page.getByRole("button", { name: "Enregistrer et lancer" }).click();
    await page.getByText("Champ obligatoire").first().waitFor();
  });

  await step("création d'un atelier et lancement de la session", async () => {
    await page.getByLabel("Nom de l'atelier").fill("Atelier e2e");
    await page.getByLabel("Thématique").fill("Cadrage IA");
    await page.getByLabel("Objectif", { exact: false }).first().fill("Décider du périmètre");
    await page.getByLabel("Problématique à résoudre").fill("La valeur métier n'est pas démontrée");
    await page.getByLabel("Résultat attendu").fill("Un pilote retenu");
    await page.getByRole("button", { name: "Enregistrer et lancer" }).click();
    await page.getByRole("heading", { name: "Cédric" }).waitFor({ timeout: 15000 });
    await page.getByText("Démo · fournisseurs fictifs").waitFor();
    // La présentation d'ouverture apparaît dès le début de la session.
    await page.getByText("Bonjour, et bienvenue").waitFor({ timeout: 10000 });
  });

  await step("question écrite : réponse en streaming", async () => {
    await page.getByPlaceholder("Saisir une question").fill("Cédric, challenge-nous sur cette idée.");
    await page.getByRole("button", { name: "Envoyer" }).click();
    await page.waitForFunction(() => document.body.innerText.includes("Je pense qu'il faut challenger"), null, {
      timeout: 10000,
    });
  });

  await step("interruption pendant la réflexion", async () => {
    await page.getByPlaceholder("Saisir une question").fill("Cédric, propose-nous une autre approche.");
    await page.getByRole("button", { name: "Envoyer" }).click();
    await page.getByRole("button", { name: /Interrompre/ }).click({ timeout: 3000 });
    await page.getByText("(interrompue)").first().waitFor({ timeout: 5000 });
  });

  await step("push-to-talk sans voix : réponse à la phrase de démonstration", async () => {
    const box = await page.getByRole("button", { name: "Parler" }).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(300);
    await page.mouse.up();
    await page.waitForFunction(() => document.body.innerText.split("Cédric").length > 3, null, { timeout: 10000 });
  });

  await step("fin de session", async () => {
    await page.getByRole("button", { name: "Terminer la session" }).click();
    await page.getByText("Session terminée").waitFor();
  });

  await step("retour aux ateliers : l'atelier est listé", async () => {
    await page.getByRole("button", { name: "Retour aux ateliers" }).click();
    await page.getByText("Atelier e2e").waitFor({ timeout: 10000 });
  });

  await step("historique : transcription persistée, interruptions marquées", async () => {
    await page.getByRole("button", { name: "Historique" }).click();
    await page.getByRole("button", { name: "Voir la transcription" }).first().click();
    await page.getByText("(interrompue)").first().waitFor({ timeout: 5000 });
  });

  await step("modification de l'atelier", async () => {
    await page.getByRole("button", { name: "Modifier" }).click();
    await page.getByLabel("Nom de l'atelier").fill("Atelier e2e renommé");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await page.getByText("Atelier e2e renommé").waitFor({ timeout: 10000 });
  });

  await step("suppression de la transcription puis de l'atelier", async () => {
    await page.getByRole("button", { name: "Historique" }).click();
    await page.getByRole("button", { name: "Voir la transcription" }).first().click();
    await page.getByRole("button", { name: "Supprimer la transcription" }).click();
    await page.getByText("Aucune session pour cet atelier.").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Supprimer", exact: true }).first().click();
    await page.getByText("Aucun atelier pour l'instant").waitFor({ timeout: 10000 });
  });

  await step("aucune erreur de console", async () => {
    if (consoleErrors.length > 0) throw new Error(`${consoleErrors.length} erreur(s) : ${consoleErrors[0]}`);
  });

  await browser.close();

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? "OK  " : "FAIL"} ${r.name}${r.ok ? "" : ` : ${r.error}`}`);
  console.log(`\n${results.length - failed.length}/${results.length} étapes réussies`);
  exitCode = failed.length === 0 ? 0 : 1;
} catch (error) {
  console.error(error);
  exitCode = 1;
} finally {
  cleanup();
  process.exit(exitCode);
}
