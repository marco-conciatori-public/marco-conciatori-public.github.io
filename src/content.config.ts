// Content collections: typed Markdown content. Astro validates every file's
// front matter against the schema at build time, so a missing or malformed
// field fails the build instead of producing a broken page.
// https://docs.astro.build/en/guides/content-collections/
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// One Markdown file per project in src/content/projects/. The file body is an
// optional longer write-up, shown under the project on the Projects page.
const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      // One or two sentences on the outcome: what it does, not what it uses.
      summary: z.string(),
      // Main technologies, shown as small labels.
      stack: z.array(z.string()).default([]),
      // Sort key: lower comes first.
      order: z.number().default(100),
      // Featured projects are also shown on the home page.
      featured: z.boolean().default(false),
      links: z
        .object({
          site: z.url().optional(),
          code: z.url().optional(),
        })
        .default({}),
      // Optional image, path relative to the Markdown file.
      image: image().optional(),
      imageAlt: z.string().optional(),
    }),
});

export const collections = { projects };
