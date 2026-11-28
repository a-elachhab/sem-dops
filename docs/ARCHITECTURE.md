# Architecture technique

## Vue d'ensemble

```
┌──────────────────────── Navigateur (apps/web) ────────────────────────┐
│  Accueil (ateliers, historique)  ·  Préparation  ·  Écran agent        │
│  useAgentSession (état, tour, persistance)  ·  useVoiceInput (micro)   │
│  SpeechQueue (lecture phrase par phrase)  ·  TurnTimer (latence)       │
└───────────────┬───────────────────────────────────────────┬────────────┘
                │ /api/* (proxy Vite en dev)                │ audio WAV / MP3
┌───────────────▼──────────── Serveur (apps/server) ───────▼────────────┐
│  Routes : /agent/turn (NDJSON) · /documents · /workshops · /sessions   │
│           /voice/transcribe · /voice/synthesize · /health              │
│  Prompt (packages/core) · Documents (extraction) · Persistance SQLite  │
└───────────────┬───────────────────────────────────────────┬────────────┘
                │ interfaces LLM / STT / TTS                │
┌───────────────▼──────────── Fournisseurs (packages/providers) ────────┐
│  LLM : Anthropic (Claude) · OpenAI                                     │
│  STT : Azure Speech (REST) · OpenAI   TTS : Azure Speech · OpenAI      │
└────────────────────────────────────────────────────────────────────────┘
```

Le navigateur ne détient jamais de clé. Toutes les appels aux fournisseurs passent par le serveur.

## Paquets

| Paquet | Rôle | Dépendances clés |
|---|---|---|
| `packages/core` | Modèle de domaine (`AgentProfile`, `Workshop`, `Session`, `Turn`), profil de Cédric, constructeur de prompt, contrôles de qualité | aucune |
| `packages/providers` | Interfaces `LLMProvider`, `STTProvider`, `TTSProvider` ; adaptateurs Anthropic, OpenAI, Azure ; fournisseurs factices | SDK Anthropic, SDK OpenAI |
| `apps/server` | API HTTP, configuration validée, persistance, documents, orchestration | Fastify, zod, SQLite (`node:sqlite`), unpdf, mammoth, jszip |
| `apps/web` | Interface React : bibliothèque, préparation, session vocale | React, Vite, Tailwind |

Les paquets `core` et `providers` sont compilés (`dist/`) avant les applications : `pnpm build:packages` est lancé automatiquement par `dev:*`, `test` et `typecheck`.

## Flux principaux

### Tour de parole (voix)

1. Le navigateur capture le micro (echoCancellation, noiseSuppression). En push-to-talk, l'enregistrement démarre à l'appui ; en mode conversation, un détecteur de parole par énergie (`EnergyVad`) ouvre et ferme les segments.
2. L'enregistrement (WebM/MP4) est décodé puis rééchantillonné en WAV 16 kHz mono (`toWav16kMono`).
3. `POST /voice/transcribe` renvoie le texte. Le serveur ne journalise ni ne conserve l'audio.
4. En mode conversation, Cédric ne répond que si son prénom figure dans la transcription (`isAddressed`). Les autres propos sont ajoutés comme contexte (« remarques »).
5. La question part vers `POST /agent/turn`.

### Réponse de l'agent (texte et voix)

1. `POST /agent/turn` construit le prompt (`buildAgentPrompt`) dans un budget de tokens : profil, mode, contexte d'atelier, documents délimités comme données, historique le plus récent, remarques, question.
2. La réponse est renvoyée en **NDJSON** : `meta` (contexte envoyé), `timing` (délai jusqu'au premier fragment), `chunk`, `done` ou `error`.
3. Le navigateur découpe le flux en phrases (`takeSentences`). La première phrase part dès 20 caractères. `SpeechQueue` synthétise la phrase suivante pendant la lecture de la courante.
4. À la fin, l'échange est enregistré dans la session (`POST /sessions/:id/turns`), avec le drapeau « interrompu » si besoin.

### Interruption

Le navigateur annule la requête (`AbortController`) et coupe la file de lecture (`SpeechQueue.stop`). Le serveur détecte la fermeture de la connexion et annule la génération du moteur (test d'intégration sur un vrai socket). Une nouvelle question, une prise de parole ou le bouton « Interrompre » déclenchent la même séquence.

### Persistance

SQLite intégré à Node (`node:sqlite`, expérimental en Node 22), fichier `DATABASE_PATH` en 0600.

| Table | Contenu |
|---|---|
| `workshops` | Données de l'atelier (JSON), dates |
| `documents` | Documents de référence (texte extrait), rattachés à un atelier ou libres pendant 24 h |
| `sessions` | Session, statut `active`/`closed`, dates |
| `turns` | Échanges : intervenant, question, réponse, mode, interrompu |

Les suppressions sont en cascade : supprimer un atelier supprime ses documents, ses sessions et leurs transcriptions. Une session se ferme explicitement ou après `SESSION_IDLE_TIMEOUT_MIN` d'inactivité (contrôle toutes les minutes).

## Décisions techniques

- **Fastify** : petit, rapide, bon support du streaming et de `inject()` pour les tests.
- **NDJSON plutôt que SSE** : chaque événement est une ligne JSON, et une erreur peut être signalée après le début de la réponse.
- **REST plutôt que SDK pour Azure Speech** : pas de dépendance native, testable par injection de `fetch`.
- **Énergie plutôt que VAD neuronal** : simple et sans dépendance, mais sensible au bruit de fond (voir limites).
- **Interfaces fournisseurs** : changer de LLM ou de voix ne touche pas à la logique métier. Les fournisseurs sont choisis par configuration.
- **Client-side persistence des tours** : le navigateur envoie chaque échange terminé. Le mode démo est ainsi persisté comme le mode réel.

## Sécurité et confidentialité

- Clés API lues uniquement par le serveur ; `/health` indique si un moteur est prêt, jamais la valeur.
- En-têtes : `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- Documents : texte extrait côté serveur, jamais renvoyé au navigateur ; présentés au modèle comme des données, pas des instructions.
- Audio : transite en mémoire, jamais journalisé ni conservé.
- Base SQLite : permissions 0600, exclue de git (`data/`).
- **Non couvert :** chiffrement au repos, authentification, limitation de débit. À traiter avant tout usage réel (voir `CONFIGURATION.md`).

## Limites connues

- Détection de parole par énergie : sensible au bruit de fond.
- Pas de diarisation : l'intervenant est saisi à la main.
- Pas de reprise d'une session : une nouvelle session est créée à chaque lancement.
- Résumé glissant des anciens échanges non implémenté : seuls les plus récents tiennent dans le budget.
- Azure REST limité à 60 s d'audio par requête.
- `node:sqlite` expérimental en Node 22.
- L'arrêt du serveur coupe les connexions en cours (signal `SIGINT`/`SIGTERM`).
- Le profil de l'agent n'est pas encore entièrement configurable (voir `NOUVEL-AGENT.md`).
