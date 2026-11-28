import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AGENT_MODES, type WorkshopDraft } from "@semagent/core";
import { DocumentUnavailableError, type WorkshopStore } from "../db/workshopStore.js";
import { SessionClosedError, type SessionStore } from "../db/sessionStore.js";

const text = (max: number) => z.string().max(max);
const required = (max: number) => z.string().trim().min(1).max(max);

/** Corps d'un atelier : mêmes règles que le formulaire, appliquées aussi côté serveur. */
const workshopSchema = z.object({
  name: required(120),
  theme: required(500),
  objective: required(2000),
  context: text(8000).default(""),
  problem: required(2000),
  audience: text(1000).default(""),
  expectedOutcome: required(2000),
  specificInstructions: text(4000).default(""),
  agentExpertise: text(1000).default(""),
  preferredPosture: z.enum(AGENT_MODES),
  language: z.enum(["fr-FR", "en-US"]),
  documentIds: z.array(z.string().uuid()).max(20).default([]),
});

const turnSchema = z.object({
  speaker: required(60),
  question: required(4000),
  answer: text(8000),
  mode: z.enum(AGENT_MODES),
  interrupted: z.boolean(),
  createdAt: z.string().max(40).optional(),
});

export interface LibraryDeps {
  workshops: WorkshopStore;
  sessions: SessionStore;
}

type Params = { Params: { id: string } };

/**
 * Bibliothèque : ateliers persistés, sessions et transcriptions.
 * Une session se termine explicitement ; une session terminée n'accepte plus de tour.
 */
export function registerLibraryRoutes(app: FastifyInstance, deps: LibraryDeps): void {
  const { workshops, sessions } = deps;

  app.get("/workshops", async () => ({ workshops: workshops.list() }));

  app.post("/workshops", async (request, reply) => {
    const parsed = workshopSchema.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const { documentIds, ...draft } = parsed.data;
    try {
      return reply.code(201).send(workshops.create(draft as WorkshopDraft, documentIds));
    } catch (error: unknown) {
      return documentError(reply, error);
    }
  });

  app.get<Params>("/workshops/:id", async (request, reply) => {
    const workshop = workshops.get(request.params.id);
    return workshop ?? reply.code(404).send({ error: "workshop_not_found" });
  });

  app.put<Params>("/workshops/:id", async (request, reply) => {
    const parsed = workshopSchema.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const { documentIds, ...draft } = parsed.data;
    try {
      const updated = workshops.update(request.params.id, draft as WorkshopDraft, documentIds);
      return updated ?? reply.code(404).send({ error: "workshop_not_found" });
    } catch (error: unknown) {
      return documentError(reply, error);
    }
  });

  app.delete<Params>("/workshops/:id", async (request, reply) => {
    if (!workshops.remove(request.params.id)) return reply.code(404).send({ error: "workshop_not_found" });
    return reply.code(204).send();
  });

  app.get<Params>("/workshops/:id/sessions", async (request, reply) => {
    if (!workshops.get(request.params.id)) return reply.code(404).send({ error: "workshop_not_found" });
    return { sessions: sessions.listForWorkshop(request.params.id) };
  });

  app.post<Params>("/workshops/:id/sessions", async (request, reply) => {
    if (!workshops.get(request.params.id)) return reply.code(404).send({ error: "workshop_not_found" });
    return reply.code(201).send(sessions.create(request.params.id));
  });

  app.get<Params>("/sessions/:id", async (request, reply) => {
    const session = sessions.get(request.params.id);
    if (!session) return reply.code(404).send({ error: "session_not_found" });
    return { session, turns: sessions.turns(session.id) };
  });

  app.post<Params>("/sessions/:id/end", async (request, reply) => {
    const session = sessions.end(request.params.id);
    return session ?? reply.code(404).send({ error: "session_not_found" });
  });

  app.post<Params>("/sessions/:id/turns", async (request, reply) => {
    const parsed = turnSchema.safeParse(request.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    try {
      const turn = sessions.addTurn(request.params.id, {
        ...parsed.data,
        createdAt: parsed.data.createdAt ?? new Date().toISOString(),
      });
      return reply.code(201).send(turn);
    } catch (error: unknown) {
      if (error instanceof SessionClosedError) {
        const unknown = sessions.get(request.params.id) === undefined;
        return unknown
          ? reply.code(404).send({ error: "session_not_found" })
          : reply.code(409).send({ error: "session_closed", message: "Cette session est terminée." });
      }
      throw error;
    }
  });

  app.delete<Params>("/sessions/:id", async (request, reply) => {
    if (!sessions.remove(request.params.id)) return reply.code(404).send({ error: "session_not_found" });
    return reply.code(204).send();
  });
}

function invalid(reply: { code: (n: number) => { send: (b: unknown) => unknown } }, error: z.ZodError) {
  return reply.code(400).send({
    error: "invalid_request",
    details: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
  });
}

function documentError(reply: { code: (n: number) => { send: (b: unknown) => unknown } }, error: unknown) {
  if (error instanceof DocumentUnavailableError) {
    return reply.code(422).send({
      error: "document_unavailable",
      message: "Un document demandé est introuvable ou déjà rattaché à un autre atelier.",
    });
  }
  throw error;
}
