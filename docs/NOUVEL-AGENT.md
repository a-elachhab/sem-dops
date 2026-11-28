# Créer un nouvel agent

**État actuel : la création d'un agent n'est pas encore faite par simple configuration.** Cédric est le seul agent, et son nom est codé à plusieurs endroits. Ce guide décrit ce qui existe aujourd'hui et ce qu'il faudrait faire pour un agent de plus.

## Ce qui est déjà configurable

Le profil de l'agent est une donnée (`AgentProfile` dans `packages/core/src/domain.ts`). Il contient : identité, expertise, prompt système, personnalité, modes disponibles, mode par défaut, langues, modèle LLM, voix.

Le profil de Cédric est défini dans `packages/core/src/seed.ts` (`CEDRIC_PROFILE`). Le prompt système y est rédigé en français, avec les règles de posture (faits, hypothèses, opinions, pas d'invention, réponses orales courtes).

Les **modes** (Expert, Challenger, Créatif, Facilitateur, Contradicteur) et leurs consignes sont dans `packages/core/src/prompt.ts` (`MODE_INSTRUCTIONS`) et `seed.ts` (`MODE_LABELS`).

## Ce qui est codé en dur aujourd'hui

Le nom « Cédric » et `CEDRIC_PROFILE` sont utilisés dans :

| Fichier | Usage |
|---|---|
| `apps/web/src/screens/AgentScreen.tsx` | Affichage du nom, de l'expertise, détection d'interpellation |
| `apps/web/src/screens/Home.tsx` | Texte d'accueil |
| `apps/web/src/screens/WorkshopPrep.tsx` | Texte de préparation |
| `apps/web/src/state/demoAgent.ts` | Réponses du mode démo |
| `apps/web/src/lib/addressing.ts` | Reconnaissance du prénom (paramètre, pas de constante) |
| `apps/server/src/routes/agent.ts` | Profil par défaut de la route |
| `packages/core/src/quality.ts` | Commentaires uniquement |

Il n'y a pas encore de registre d'agents, ni de sélection d'agent dans l'atelier. Le workshop n'a pas de champ `agentId`.

## Pour ajouter un agent aujourd'hui

1. Créer un profil dans `packages/core` (sur le modèle de `CEDRIC_PROFILE`), avec un identifiant, un nom, un prompt système et une voix.
2. Dans `apps/web`, remplacer les références à `CEDRIC_PROFILE` par le profil choisi, en le passant en prop depuis l'atelier.
3. Côté serveur, `registerAgentRoutes` accepte déjà un paramètre `profile` ; `buildApp` ne le transmet pas encore et utilise Cédric par défaut.
4. Ajouter des scénarios dans `evals/` pour le nouvel agent et relire les réponses à la main.

Cette procédure touche le code, ce qui va à l'encontre de l'objectif de configuration.

## Plan recommandé pour une configuration pure

1. Ajouter `agentId` à l'atelier (persisté en base).
2. Stocker les profils dans un fichier `agents/*.json` validé par zod (identité, prompt, modes, voix, langue).
3. Charger le profil par `agentId` côté serveur ; le front reçoit nom, description, avatar et modes depuis l'API.
4. Supprimer les constantes codées en dur et paramétrer l'adressage par le nom du profil.

Ce chantier est à planifier avant la phase « expert Finance », « expert RH », etc.
