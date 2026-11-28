import { useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { AGENT_MODES, CEDRIC_PROFILE, MODE_LABELS, createEmptyWorkshopDraft, type WorkshopDraft } from "@semagent/core";
import { hasErrors, validateWorkshop, type WorkshopErrors } from "../lib/validateWorkshop";
import type { ReferenceDocument, WorkshopConfig } from "../types";
import { deleteDocument, uploadDocument } from "../services/api";
import { createWorkshop, updateWorkshop } from "../services/library";

const ACCEPTED_DOCUMENTS = ".pdf,.docx,.pptx,.txt";

interface Props {
  initial?: WorkshopConfig;
  /** Atelier enregistré ; `start` demande de lancer la session immédiatement. */
  onSaved: (workshop: WorkshopConfig, start: boolean) => void;
  onCancel: () => void;
}

export function WorkshopPrep({ initial, onSaved, onCancel }: Props) {
  const [draft, setDraft] = useState<WorkshopDraft>(() =>
    initial ? stripMeta(initial) : createEmptyWorkshopDraft(),
  );
  const [documents, setDocuments] = useState<ReferenceDocument[]>(initial?.documents ?? []);
  const [errors, setErrors] = useState<WorkshopErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  function update<K extends keyof WorkshopDraft>(field: K, value: WorkshopDraft[K]) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (submitted) setErrors(validateWorkshop(next));
  }

  /** Envoie chaque fichier au serveur, qui en extrait le texte. Le contenu n'est pas réaffiché. */
  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    setUploading(true);
    setUploadError(null);
    const failures: string[] = [];
    for (const file of files) {
      try {
        const uploaded = await uploadDocument(file);
        setDocuments((current) => [
          ...current,
          {
            id: uploaded.id,
            name: uploaded.name,
            size: uploaded.size,
            characters: uploaded.characters,
            truncated: uploaded.truncated,
          },
        ]);
      } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : "erreur inconnue";
        failures.push(`${file.name} : ${reason}`);
      }
    }
    if (failures.length > 0) setUploadError(failures.join(" · "));
    setUploading(false);
  }

  async function removeDocument(doc: ReferenceDocument) {
    setDocuments((current) => current.filter((d) => d.id !== doc.id));
    await deleteDocument(doc.id).catch(() => undefined);
  }

  async function save(start: boolean) {
    setSubmitted(true);
    const found = validateWorkshop(draft);
    setErrors(found);
    if (hasErrors(found)) return;

    setSaving(true);
    setSaveError(null);
    try {
      const payload = {
        ...draft,
        name: draft.name.trim(),
        documentIds: documents.map((d) => d.id),
      };
      const saved = initial ? await updateWorkshop(initial.id, payload) : await createWorkshop(payload);
      onSaved(saved, start);
    } catch (error: unknown) {
      setSaveError(error instanceof Error ? error.message : "Enregistrement impossible");
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void save(false);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 md:py-12">
      <header className="mb-8 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-orange-400">Préparation</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-100">
            {initial ? "Modifier l'atelier" : "Configurer l'atelier"}
          </h1>
          <p className="mt-2 text-sm text-neutral-400">
            {CEDRIC_PROFILE.name} recevra ce contexte avant de démarrer la session.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="shrink-0 rounded-full px-4 py-2 text-sm text-neutral-400 ring-1 ring-neutral-800 hover:text-neutral-200"
        >
          Retour
        </button>
      </header>

      <form onSubmit={handleSubmit} noValidate className="space-y-8">
        <Section title="Atelier">
          <TextField label="Nom de l'atelier" required error={errors.name}>
            <input
              className={inputClass(errors.name)}
              value={draft.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="Ex. Cadrage IA — séminaire OMEA 2027"
            />
          </TextField>
          <TextField label="Thématique" required error={errors.theme}>
            <input
              className={inputClass(errors.theme)}
              value={draft.theme}
              onChange={(e) => update("theme", e.target.value)}
              placeholder="Ex. Industrialisation des cas d'usage IA"
            />
          </TextField>
          <TextField label="Objectif" required error={errors.objective}>
            <textarea
              className={inputClass(errors.objective)}
              rows={2}
              value={draft.objective}
              onChange={(e) => update("objective", e.target.value)}
            />
          </TextField>
        </Section>

        <Section title="Contexte et problématique">
          <TextField label="Contexte" error={errors.context}>
            <textarea
              className={inputClass(errors.context)}
              rows={3}
              value={draft.context}
              onChange={(e) => update("context", e.target.value)}
            />
          </TextField>
          <TextField label="Problématique à résoudre" required error={errors.problem}>
            <textarea
              className={inputClass(errors.problem)}
              rows={2}
              value={draft.problem}
              onChange={(e) => update("problem", e.target.value)}
            />
          </TextField>
          <TextField label="Participants ou audience" error={errors.audience}>
            <input
              className={inputClass(errors.audience)}
              value={draft.audience}
              onChange={(e) => update("audience", e.target.value)}
              placeholder="Ex. Comité de direction pays, 12 personnes"
            />
          </TextField>
          <TextField label="Résultat attendu" required error={errors.expectedOutcome}>
            <input
              className={inputClass(errors.expectedOutcome)}
              value={draft.expectedOutcome}
              onChange={(e) => update("expectedOutcome", e.target.value)}
              placeholder="Ex. Trois décisions à prendre et un pilote retenu"
            />
          </TextField>
        </Section>

        <Section title="Agent">
          <TextField label="Consignes spécifiques" error={errors.specificInstructions}>
            <textarea
              className={inputClass(errors.specificInstructions)}
              rows={2}
              value={draft.specificInstructions}
              onChange={(e) => update("specificInstructions", e.target.value)}
            />
          </TextField>
          <TextField label="Expertise attendue de l'agent" error={errors.agentExpertise}>
            <input
              className={inputClass(errors.agentExpertise)}
              value={draft.agentExpertise}
              onChange={(e) => update("agentExpertise", e.target.value)}
            />
          </TextField>
          <TextField label="Posture privilégiée" error={errors.preferredPosture}>
            <select
              className={inputClass(errors.preferredPosture)}
              value={draft.preferredPosture}
              onChange={(e) => update("preferredPosture", e.target.value as WorkshopDraft["preferredPosture"])}
            >
              {AGENT_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {MODE_LABELS[mode].label} — {MODE_LABELS[mode].description}
                </option>
              ))}
            </select>
          </TextField>
          <TextField label="Langue" error={errors.language}>
            <select
              className={inputClass(errors.language)}
              value={draft.language}
              onChange={(e) => update("language", e.target.value)}
            >
              <option value="fr-FR">Français</option>
              <option value="en-US">English</option>
            </select>
          </TextField>
        </Section>

        <Section title="Documents de référence">
          <label className="block cursor-pointer rounded-xl border border-dashed border-neutral-700 p-5 text-center text-sm text-neutral-400 hover:border-neutral-500">
            <input type="file" multiple accept={ACCEPTED_DOCUMENTS} onChange={handleFiles} className="sr-only" />
            {uploading ? "Envoi en cours…" : "Ajouter des documents (PDF, DOCX, PPTX, TXT)"}
          </label>
          <p className="text-xs text-neutral-500">
            Le serveur extrait le texte de chaque document et le transmet à l'agent. Le contenu n'est pas réaffiché.
          </p>
          {uploadError && <p className="text-sm text-red-400">{uploadError}</p>}
          {documents.length > 0 && (
            <ul className="divide-y divide-neutral-800 rounded-xl border border-neutral-800">
              {documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                  <span className="min-w-0 truncate text-neutral-200">
                    {doc.name}
                    <span className="ml-2 text-xs text-neutral-500">
                      {doc.characters.toLocaleString("fr-FR")} caractères
                      {doc.truncated ? " · tronqué" : ""}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="shrink-0 text-xs text-neutral-400 hover:text-red-400"
                    onClick={() => void removeDocument(doc)}
                  >
                    Retirer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-4 border-t border-neutral-800 bg-neutral-950/90 px-4 py-4 backdrop-blur">
          <div className="min-w-0 text-sm">
            {saveError ? (
              <p className="text-red-400">{saveError}</p>
            ) : (
              <p className="text-neutral-500">
                {submitted && hasErrors(errors)
                  ? "Complétez les champs obligatoires."
                  : "Les champs marqués * sont obligatoires."}
              </p>
            )}
          </div>
          <div className="flex shrink-0 gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-full px-5 py-2.5 text-sm text-neutral-200 ring-1 ring-neutral-700 transition hover:ring-neutral-500 disabled:opacity-40"
            >
              Enregistrer
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void save(true)}
              className="rounded-full bg-orange-500 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 transition hover:bg-orange-400 disabled:opacity-40"
            >
              Enregistrer et lancer
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function stripMeta(workshop: WorkshopConfig): WorkshopDraft {
  const { id: _id, documents: _documents, createdAt: _createdAt, updatedAt: _updatedAt, ...draft } = workshop;
  return draft;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-neutral-800/80 bg-neutral-900/40 p-5 md:p-6">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-300">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function TextField({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm text-neutral-300">
        {label}
        {required && <span className="text-orange-400"> *</span>}
      </span>
      {children}
      {error && <span className="block text-xs text-red-400">{error}</span>}
    </label>
  );
}

function inputClass(error?: string): string {
  return `w-full rounded-lg border bg-neutral-950 px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-600 outline-none transition focus:ring-2 ${
    error
      ? "border-red-500/60 focus:ring-red-500/30"
      : "border-neutral-800 focus:border-neutral-600 focus:ring-orange-500/20"
  }`;
}
