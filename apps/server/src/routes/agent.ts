import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AGENT_MODES, CEDRIC_PROFILE, buildAgentPrompt, type AgentProfile, type WorkshopDraft } from "@semagent/core";
import type { LLMProvider } from "@semagent/providers";
import type { DocumentStore } from "../db/documentStore.js";

const text = (max: number) => z.string().max(max);

const turnSchema = z.object({
  workshop: z.object({
    name: text(120).min(1),
    theme: text(500),
    objective: text(2000),
    context: text(8000),
    problem: text(2000),
    audience: text(1000),
    expectedOutcome: text(2000),
    specificInstructions: text(4000),
    agentExpertise: text(1000),
    preferredPosture: z.enum(AGENT_MODES),
    language: text(20),
  }),
  documentIds: z.array(z.string().uuid()).max(20).default([]),
  mode: z.enum(AGENT_MODES),
  history: z
    .array(
      z.object({
        speaker: text(60).optional(),
        question: text(4000),
        answer: text(8000),
      }),
    )
    .max(50)
    .default([]),
  remarks: z.array(text(1000)).max(10).default([]),
  question: text(4000).min(1),
});

export interface AgentRouteDeps {
  llm: LLMProvider | null;
  documents: DocumentStore;
  tokenBudget: number;
  maxOutputTokens: number;
  temperature: number;
  profile?: AgentProfile;
}

/**
 * POST /agent/turn — renvoie la réponse en NDJSON (une ligne JSON par événement) :
 *   {"type":"meta", ...}   contexte effectivement envoyé
 *   {"type":"chunk","text"}  fragment de réponse
 *   {"type":"done"}          fin normale
 *   {"type":"error","message"} échec pendant la génération
 * Le NDJSON permet de signaler une erreur après le début du flux, ce qu'un simple texte ne permet pas.
 */
export function registerAgentRoutes(app: FastifyInstance, deps: AgentRouteDeps): void {
  const profile = deps.profile ?? CEDRIC_PROFILE;

  app.post("/agent/turn", async (request, reply) => {
    const parsed = turnSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        details: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      });
    }
    if (!deps.llm) {
      return reply.code(503).send({
        error: "llm_not_configured",
        message: "Aucun fournisseur LLM n'est configuré (ANTHROPIC_API_KEY ou OPENAI_API_KEY).",
      });
    }

    const body = parsed.data;
    const docs = [];
    for (const id of body.documentIds) {
      const doc = deps.documents.get(id);
      if (!doc) {
        return reply.code(404).send({ error: "document_not_found", id });
      }
      docs.push({ name: doc.name, text: doc.text });
    }

    const prompt = buildAgentPrompt({
      profile,
      workshop: body.workshop as WorkshopDraft,
      mode: body.mode,
      documents: docs,
      history: body.history,
      question: body.question,
      remarks: body.remarks,
      tokenBudget: deps.tokenBudget,
    });

    // Flux NDJSON : on prend la main sur la réponse HTTP.
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    });

    const controller = new AbortController();
    // Si le navigateur ferme l'onglet ou coupe l'interruption, on annule la génération.
    raw.on("close", () => {
      if (!raw.writableFinished) controller.abort();
    });

    const write = (event: Record<string, unknown>) => {
      if (!raw.destroyed) raw.write(`${JSON.stringify(event)}\n`);
    };

    write({ type: "meta", model: profile.llmModel, ...prompt.usage });
    const startedAt = performance.now();
    let firstChunkSent = false;

    try {
      for await (const chunk of deps.llm.stream({
        system: prompt.system,
        messages: prompt.messages,
        maxTokens: deps.maxOutputTokens,
        temperature: deps.temperature,
        signal: controller.signal,
      })) {
        if (controller.signal.aborted) break;
        if (!firstChunkSent) {
          firstChunkSent = true;
          // Délai côté serveur jusqu'au premier fragment (sans contenu).
          write({ type: "timing", firstTokenMs: Math.round(performance.now() - startedAt) });
        }
        write({ type: "chunk", text: chunk });
      }
      if (!controller.signal.aborted) write({ type: "done" });
    } catch (error: unknown) {
      request.log.error({ err: errorName(error) }, "Échec de génération LLM");
      write({ type: "error", message: "La génération de la réponse a échoué. Réessayez." });
    } finally {
      raw.end();
    }
  });
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError";
}
