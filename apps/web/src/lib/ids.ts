/**
 * Identifiant court, sans dépendre de crypto.randomUUID (indisponible hors contexte sécurisé,
 * par exemple sur http://<ip-du-poste>:5173 pendant un atelier).
 */
export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
