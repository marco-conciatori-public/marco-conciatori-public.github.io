// Helpers for reading the `projects` content collection.
import { getCollection, type CollectionEntry } from 'astro:content';

type Project = CollectionEntry<'projects'>;

// All projects, sorted by their `order` field, then by title.
export async function getProjects(): Promise<Project[]> {
  const projects = await getCollection('projects');
  return projects.sort(
    (a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title),
  );
}

// The project's own page (src/pages/projects/[id].astro).
export function projectUrl(project: Project): string {
  return `/projects/${project.id}/`;
}
