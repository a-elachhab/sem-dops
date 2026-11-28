# Tests

| Commande | Ce qu'elle couvre | Prérequis |
|---|---|---|
| `pnpm test` | Tests unitaires et d'intégration de tous les paquets (162 tests : 21 core, 19 providers, 65 serveur, 57 web) | aucun |
| `pnpm typecheck` | Vérification TypeScript de tous les paquets | aucun |
| `pnpm lint` | ESLint sur tout le dépôt | aucun |
| `pnpm test:e2e` | Parcours complet dans un navigateur réel | Google Chrome, variable `CHROME_PATH` si nécessaire |
| `pnpm eval` | Qualité de Cédric sur 12 scénarios, latence | une clé Anthropic ou OpenAI dans `.env` |

## Ce que couvrent les tests unitaires

- **core** : prompt (budget, troncature, historique, remarques, documents délimités), contrôles de qualité.
- **providers** : adaptateurs Anthropic, OpenAI, Azure (requêtes, erreurs sans fuite de clé, SSML échappé), fabriques.
- **server** : configuration et résolution des fournisseurs, extraction TXT/PDF/DOCX/PPTX, routes (validation, 503, 404, 409, 413, 415, 422), voix, ateliers et sessions, cascades, fermeture des sessions inactives, interruption sur un vrai socket, mesure de latence, en-têtes.
- **web** : machine d'états (interruption, remarques, lecture audio), découpage en phrases, file de lecture pipelinée, détection de parole, encodage WAV, adressage de Cédric, minuteur de latence, client NDJSON, rendu des écrans.

## Tests de latence

- Côté serveur : délai jusqu'au premier fragment, émis dans l'événement `timing`.
- Côté navigateur : `TurnTimer` mesure fin de parole → transcription → premier mot → première voix (horloge factice dans les tests).
- Sur de vrais fournisseurs : `pnpm eval -- --repeat 3` donne p50 et p95. **Non encore mesuré** : aucune clé n'était disponible pendant le développement.

## Évaluation de la qualité

`pnpm eval` joue les scénarios de `evals/cedric-scenarios.json` contre le moteur réel et applique des contrôles automatiques : longueur orale, absence de listes, absence de flatterie d'ouverture, question quand elle est attendue, absence de chiffre inventé. Le rapport (`evals/reports/`, ignoré par git) donne aussi les critères qualitatifs à juger à la main.

**Les contrôles automatiques ne jugent pas la pertinence du challenge.** Cette relecture humaine reste indispensable avant toute démonstration.

Le script refuse de tourner sans moteur configuré et n'invente aucun résultat.

## Tests de bout en bout

`pnpm test:e2e` construit le serveur, lance un serveur et un front dédiés sur des ports libres (3910 et 5190), avec une base temporaire et **sans clé fournisseur** (mode démo). Il exécute 12 étapes : accueil, validation, création, session, streaming, interruption, push-to-talk, fin de session, historique, modification, suppression, absence d'erreur de console.

## Ce qui reste à tester à la main

- Micro réel, mode conversation, lecture audio (aucun matériel ni clé voix pendant le développement).
- Moteur réel de bout en bout avec clés.
- Largeurs mobiles.
- Rechargement de la page en pleine session.
