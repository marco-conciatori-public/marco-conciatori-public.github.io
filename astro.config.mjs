// @ts-check
import { defineConfig } from 'astro/config';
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
  markdown: {
    // External links in Markdown (project write-ups) open in a new tab, marked
    // like the ones made by src/components/Link.astro.
    rehypePlugins: [
      [
        rehypeExternalLinks,
        {
          target: '_blank',
          rel: ['noopener'],
          content: [
            {
              type: 'element',
              tagName: 'span',
              properties: { className: ['ext'], ariaHidden: 'true' },
              children: [{ type: 'text', value: '↗' }],
            },
            {
              type: 'element',
              tagName: 'span',
              properties: { className: ['sr-only'] },
              children: [{ type: 'text', value: ' (opens in a new tab)' }],
            },
          ],
        },
      ],
    ],
  },
});
