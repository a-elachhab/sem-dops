import type { WorkshopDraft } from "@semagent/core";

/** Document de référence déjà envoyé au serveur. Son contenu n'est jamais renvoyé au navigateur. */
export interface ReferenceDocument {
  id: string;
  name: string;
  size: number;
  characters: number;
  truncated: boolean;
}

/** Atelier enregistré sur le serveur. */
export interface WorkshopConfig extends WorkshopDraft {
  id: string;
  documents: ReferenceDocument[];
  createdAt: string;
  updatedAt: string;
}
