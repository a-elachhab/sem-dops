# AI Workshop Companion

Participant IA vocal pour les ateliers OMEA. Premier agent : **Cédric** (expert et challenger stratégique).

> **Statut : phase 6 — stabilisation.** Ateliers et sessions persistés, réponses en streaming, voix (push-to-talk et mode conversation), moteur Claude ou OpenAI. Les tests automatisés passent. Les fonctions voix et moteur réel n'ont pas encore été vérifiées avec de vraies clés.

## Démarrage rapide

Prérequis : Node.js 22 ou plus, pnpm 9 (`npm i -g pnpm@9`), Google Chrome pour les tests de bout en bout.

```bash
pnpm install
cp .env.example .env          # puis renseigner UNE clé : ANTHROPIC_API_KEY ou OPENAI_API_KEY
pnpm dev:server               # API sur http://127.0.0.1:3001
pnpm dev:web                  # interface sur http://localhost:5173
```

Sans clé, l'application fonctionne en **mode démo** (réponses fictives, bandeau visible). Les données restent sur le poste, dans `./data/`.

## Commandes

| Commande | Rôle |
|---|---|
| `pnpm test` | Tests unitaires et d'intégration (162 tests) |
| `pnpm typecheck` | Vérification TypeScript |
| `pnpm lint` | ESLint |
| `pnpm build` | Build de tous les paquets |
| `pnpm test:e2e` | Parcours complet dans Chrome (`CHROME_PATH` si besoin) |
| `pnpm eval` | Qualité de Cédric et latence sur le moteur réel (clé requise) |

## Documentation

| Document | Contenu |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Composants, flux voix et streaming, persistance, décisions, limites |
| [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | Toutes les variables d'environnement, choix des fournisseurs, conformité |
| [docs/TESTS.md](docs/TESTS.md) | Ce qui est testé, comment, et ce qui reste à tester à la main |
| [docs/NOUVEL-AGENT.md](docs/NOUVEL-AGENT.md) | Créer un agent : état actuel et plan pour une configuration pure |

## Fonctionnalités

- **Ateliers** : préparation complète (thématique, objectif, problématique, résultat attendu, posture, langue, documents de référence), modification, suppression.
- **Documents** : TXT, PDF, DOCX, PPTX jusqu'à 10 Mo. Le texte est extrait côté serveur, puis transmis à l'agent comme donnée, jamais affiché à nouveau.
- **Sessions** : chaque échange est enregistré. Historique par atelier, suppression de transcription.
- **Agent** : cinq modes d'intervention, réponses courtes et orales, distinction faits et hypothèses, pas d'invention de chiffres.
- **Voix** : push-to-talk (bouton ou barre d'espace), mode conversation (Cédric répond quand on l'interpelle), lecture phrase par phrase, interruption à tout moment.
- **Latence** : délai de transcription, de premier mot et de première voix affiché pour chaque tour.

## Parcours de développement

| Phase | Contenu |
|---|---|
| 0 | Socle : monorepo, interfaces fournisseurs, configuration, santé |
| 1 | Interface : préparation de l'atelier, écran de l'agent (mode démo) |
| 2 | Moteur : prompt, Claude et OpenAI en streaming, documents |
| 3 | Voix : transcription, synthèse, mode conversation, micro visible |
| 4 | Streaming : lecture anticipée, interruption de bout en bout, latence |
| 5 | Persistance : ateliers, sessions, transcriptions, suppressions |
| 6 | Stabilisation : fermeture des sessions inactives, arrêt propre, en-têtes de sécurité, tests de bout en bout, évaluation de la qualité, documentation |

## Limites à connaître avant un usage réel

- **Données** : documents et transcriptions sont stockés en clair, sans authentification. Cadrer avec le CISO avant tout usage réel.
- **Fournisseurs** : envoyer des données d'atelier à Claude, OpenAI ou Azure nécessite la validation du CISO et le respect de la charte IA.
- **Non vérifié à ce stade** : la voix avec de vraies clés, le micro dans un navigateur, la qualité des réponses du moteur réel (la relecture humaine reste obligatoire), les latences réelles.
- **Agent** : Cédric est le seul agent, et son nom est codé à plusieurs endroits (voir [docs/NOUVEL-AGENT.md](docs/NOUVEL-AGENT.md)).
