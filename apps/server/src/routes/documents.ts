import type { FastifyInstance } from "fastify";
import { detectKind, extractDocumentText, SUPPORTED_KINDS } from "../documents/extract.js";
import type { DocumentStore } from "../db/documentStore.js";

export interface DocumentRouteDeps {
  documents: DocumentStore;
  maxBytes: number;
}

/** Routes de gestion des documents de référence. Le contenu n'est jamais renvoyé. */
export function registerDocumentRoutes(app: FastifyInstance, deps: DocumentRouteDeps): void {
  app.post("/documents", async (request, reply) => {
    let file;
    try {
      file = await request.file({ limits: { fileSize: deps.maxBytes, files: 1 } });
    } catch {
      return reply.code(400).send({ error: "invalid_upload", message: "Requête multipart invalide." });
    }
    if (!file) {
      return reply.code(400).send({ error: "missing_file", message: "Aucun fichier reçu." });
    }

    const kind = detectKind(file.filename);
    if (!kind) {
      file.file.resume();
      return reply.code(415).send({
        error: "unsupported_format",
        message: `Format non pris en charge. Formats acceptés : ${SUPPORTED_KINDS.join(", ")}.`,
      });
    }

    let data: Buffer;
    try {
      data = await file.toBuffer();
    } catch (error: unknown) {
      if (isTooLarge(error)) {
        return reply.code(413).send({
          error: "file_too_large",
          message: `Fichier trop volumineux (${Math.round(deps.maxBytes / 1024 / 1024)} Mo maximum).`,
        });
      }
      throw error;
    }

    try {
      const { text, truncated } = await extractDocumentText(kind, data);
      if (text.length === 0) {
        return reply.code(422).send({
          error: "empty_document",
          message: "Aucun texte exploitable dans ce document (scan image ou fichier vide).",
        });
      }
      const stored = deps.documents.add({
        name: file.filename,
        kind,
        size: data.length,
        text,
        truncated,
      });
      return reply.code(201).send({
        id: stored.id,
        name: stored.name,
        kind: stored.kind,
        size: stored.size,
        characters: stored.characters,
        truncated: stored.truncated,
      });
    } catch (error: unknown) {
      request.log.error({ err: error instanceof Error ? error.name : "UnknownError", kind }, "Extraction impossible");
      return reply.code(422).send({
        error: "extraction_failed",
        message: "Impossible de lire ce document. Vérifiez qu'il n'est pas protégé par mot de passe.",
      });
    }
  });

  app.delete<{ Params: { id: string } }>("/documents/:id", async (request, reply) => {
    const removed = deps.documents.remove(request.params.id);
    if (!removed) return reply.code(404).send({ error: "document_not_found" });
    return reply.code(204).send();
  });
}

function isTooLarge(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code: string }).code === "FST_REQ_FILE_TOO_LARGE";
}
