# Configuration

Toute la configuration passe par le fichier `.env` à la racine (copie de `.env.example`). Il n'est jamais versionné.

Le serveur valide la configuration au démarrage : une valeur invalide arrête le démarrage avec un message explicite.

## Serveur

| Variable | Défaut | Rôle |
|---|---|---|
| `SERVER_HOST` | `127.0.0.1` | Adresse d'écoute. Ne pas exposer sans authentification. |
| `SERVER_PORT` | `3001` | Port de l'API |
| `LOG_LEVEL` | `info` | Niveau de journalisation (`fatal` à `trace`, `silent`) |
| `DATABASE_PATH` | `./data/semagent.sqlite` | Fichier SQLite (créé en 0600) |
| `SESSION_IDLE_TIMEOUT_MIN` | `60` | Fermeture automatique d'une session inactive |
| `MAX_DOCUMENT_BYTES` | `10485760` | Taille maximale d'un document (10 Mo) |
| `MAX_AUDIO_BYTES` | `10485760` | Taille maximale d'un segment audio |
| `MAX_TTS_CHARS` | `1500` | Longueur maximale d'un texte lu à voix haute |

## Moteur LLM

Le fournisseur est choisi automatiquement : Anthropic si `ANTHROPIC_API_KEY` est renseignée, sinon OpenAI si `OPENAI_API_KEY` l'est. Forcez avec `LLM_PROVIDER=anthropic` ou `openai`. **Renseignez une seule clé.**

| Variable | Défaut | Rôle |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Clé Anthropic (côté serveur uniquement) |
| `LLM_MODEL` | `claude-sonnet-5-5` | Modèle Anthropic des réponses |
| `OPENAI_API_KEY` | — | Clé OpenAI (côté serveur uniquement) |
| `OPENAI_MODEL` | `gpt-4.1` | Modèle OpenAI des réponses (à vérifier sur votre compte) |
| `LLM_CONTEXT_TOKEN_BUDGET` | `12000` | Budget de contexte par tour (≈ 4 caractères par token) |
| `LLM_MAX_OUTPUT_TOKENS` | `600` | Longueur maximale d'une réponse |
| `LLM_FAST_MODEL`, `OPENAI_FAST_MODEL` | — | **Réservés, non utilisés** à ce jour (prévus pour les résumés) |

## Voix

Fournisseur choisi automatiquement : Azure quand `AZURE_SPEECH_KEY` et `AZURE_SPEECH_REGION` sont renseignées, sinon OpenAI. Forcez avec `STT_PROVIDER` et `TTS_PROVIDER` (`azure` ou `openai`).

| Variable | Défaut | Rôle |
|---|---|---|
| `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` | — | Identifiants Azure Speech (STT et TTS) |
| `STT_LANGUAGE` | `fr-FR` | Langue de transcription |
| `TTS_VOICE` | `fr-FR-HenriNeural` | Voix Azure de Cédric |
| `OPENAI_STT_MODEL` | `gpt-4o-transcribe` | Modèle de transcription OpenAI |
| `OPENAI_TTS_MODEL` | `gpt-4o-mini-tts` | Modèle de synthèse OpenAI. **Annoncé comme déprécié pour janvier 2027** : à migrer. |
| `OPENAI_TTS_VOICE` | `onyx` | Voix OpenAI |

## Interface

| Variable | Défaut | Rôle |
|---|---|---|
| `VITE_PROXY_TARGET` | `http://127.0.0.1:3001` | Serveur vers lequel le proxy Vite relaie `/api` |

Aucune variable `VITE_*` ne doit contenir de clé : tout ce qui est préfixé ainsi est public.

## Ce qui n'est pas encore géré

- Authentification et rôles : aucune. L'accès repose sur le poste et le réseau.
- Chiffrement au repos de la base et des documents.
- Limitation de débit.

## Conformité

Avant d'envoyer de vraies données d'atelier à un fournisseur (texte, documents, audio), il faut la validation du CISO et le respect de la charte IA. Les tests et démonstrations utilisent des données fictives.
