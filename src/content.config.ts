// Content collections: typed Markdown content. Astro validates every file's
// front matter against the schema at build time, so a missing or malformed
// field fails the build instead of producing a broken page.
// https://docs.astro.build/en/guides/content-collections/
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// One Markdown file per project in src/content/projects/. Each gets its own
// page, /projects/<file name>/, with the file body as the write-up.
const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      // One short sentence for cards and lists.
      tagline: z.string(),
      // One or two sentences on the outcome: what it does, not what it uses.
      // The lead paragraph of the project's page.
      summary: z.string(),
      // "main" projects are listed with their picture; "side" ones, smaller,
      // under "On the side".
      kind: z.enum(['main', 'side']).default('main'),
      // An interactive demo shown on the project's page
      // (src/pages/projects/[id].astro picks the component and its place).
      demo: z.enum(['tree-species', 'robot-arm', 'visitor-counting']).optional(),
      // Main technologies, shown as small labels.
      stack: z.array(z.string()).default([]),
      // Sort key: lower comes first.
      order: z.number().default(100),
      // Featured projects are also shown on the home page (main ones only).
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

// The story on the About page: one Markdown file per section in
// src/content/about/, shown by `order` with `title` as the section's label.
// `photos` are shown under the section's text, with their caption; the files
// live in src/content/about/photos/ (cropped, no EXIF/GPS).
const about = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/about' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      order: z.number(),
      photos: z
        .array(
          z.object({
            // Path relative to the Markdown file.
            src: image(),
            alt: z.string(),
            caption: z.string(),
          }),
        )
        .default([]),
    }),
});

export const collections = { projects, about };
