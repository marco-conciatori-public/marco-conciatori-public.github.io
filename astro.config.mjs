// @ts-check
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import rehypeExternalLinks from 'rehype-external-links';

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
  // Absolute URL of the deployed site: used for canonical links and the
  // sitemap. This repo becomes the GitHub user site, served at the domain
  // root, so there is no `base` path. Change this when a custom domain is set.
  site: 'https://marco-conciatori-public.github.io',
  integrations: [sitemap()],
  // The dev-only toolbar floats over the page and hides content in previews.
  devToolbar: { enabled: false },
  // The Python environments under tools/ hold tens of thousands of files: with
  // them, the dev server's file watcher takes minutes to start.
  vite: {
    server: { watch: { ignored: ['**/.venv/**'] } },
    // three.js (the robot arm demo) is one 720 kB file, 180 kB compressed. It
    // loads only when a visitor gets near the demo, so no warning is needed.
    build: { chunkSizeWarningLimit: 800 },
    // The visitor counting demo's detector runs in a worker that loads its library with import().
    worker: { format: 'es' },
    // Without this the dev server finds that library only when the camera starts, and reloads the page to prepare it.
    optimizeDeps: { include: ['onnxruntime-web/wasm'] },
  },
  markdown: {
    // The remark/rehype processor (Astro 7's default is Sätteri, which runs no
    // rehype plugins), so that external links in Markdown (project write-ups)
    // open in a new tab, like the ones made by src/components/Link.astro.
    processor: unified({
      rehypePlugins: [
        [
          rehypeExternalLinks,
          {
            target: '_blank',
            rel: ['noopener'],
            content: {
              type: 'element',
              tagName: 'span',
              properties: { className: ['sr-only'] },
              children: [{ type: 'text', value: ' (opens in a new tab)' }],
            },
          },
        ],
      ],
    }),
  },
});
