# sem-dops

Projet généré avec AIMEA 1.0.0 le 2026-11-28. / Project generated with AIMEA 1.0.0 on 2026-11-28.

## Univers / Universe

- Application web / Web application

## Contexte projet / Project context

- Où l'application sera-t-elle hébergée ? / Where will the application be hosted?: À préciser / To be defined
- Quel mode d'authentification ? / Which authentication method?: À préciser / To be defined
- Quelles langues pour l'interface ? / Which interface languages?: À préciser / To be defined

## Stack et commandes / Stack and commands

- Stack: monorepo pnpm 9 (Node >= 22), TypeScript, serveur Node (`apps/server`), interface web Vite/React (`apps/web`), paquets partagés `packages/core` et `packages/providers` (LLM et voix). / pnpm 9 monorepo (Node >= 22), TypeScript, Node server, Vite/React web app, shared packages.
- Installer / Install: `pnpm install`
- Lancer / Run: `pnpm dev:server` et `pnpm dev:web` (les paquets sont compilés automatiquement) / `pnpm dev:server` and `pnpm dev:web`
- Tests: `pnpm test` (unitaires), `pnpm test:e2e` (bout en bout), `pnpm eval` (évaluations) / unit, end-to-end and evals
- Lint et types: `pnpm lint`, `pnpm typecheck` / lint and typecheck

## Flux de travail / Workflow

1. Planifier avant de coder (`/plan`). / Plan before coding.
2. Tests d'abord (skill `tdd-workflow`). / Tests first.
3. Revue de code puis revue sécurité. / Code review then security review.
4. Vérifier avant livraison. / Verify before delivery.
5. Commits conventionnels en anglais: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`. / Conventional commits in English.

## Contrôles avant livraison / Delivery gates

- `security-review`
- `e2e-testing`
- `verification-loop`

## Règles / Rules

- Aucun secret dans le code ni dans les dépôts. / No secrets in code or repositories.
- Valider toute entrée externe aux frontières du système. / Validate all external input at system boundaries.
- Ne pas modifier en place les objets: créer de nouvelles copies. / Do not mutate objects in place.
- Couverture de tests visée: 80 % ou plus. / Target test coverage: 80% or more.
- Répondre dans la langue de la demande (français ou anglais). / Answer in the language of the request.

## Skills et rôles recommandés / Recommended skills and roles

Voir `AGENTS.md`. / See `AGENTS.md`.
