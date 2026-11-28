import { buildApp } from "./app.js";
import { loadConfig, missingProviderKeys } from "./config.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const app = buildApp({ config, logger: true });

  const missing = missingProviderKeys(config);
  if (missing.length > 0) {
    app.log.warn(
      { missing },
      "Clés de fournisseurs manquantes : le serveur démarre, mais les fonctions correspondantes seront indisponibles.",
    );
  }

  // Arrêt propre : les flux en cours sont coupés (le moteur est annulé), la base est fermée.
  let stopping = false;
  const shutdown = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, "Arrêt du serveur");
    app.server.closeAllConnections();
    await app.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ host: config.SERVER_HOST, port: config.SERVER_PORT });
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
