Personal site of Marco Conciatori. Built with [Astro](https://astro.build) (static output, plain CSS) and deployed to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`.

- `npm install`, then `npm run dev` for a live preview at `http://localhost:4321/`.
- `npm run build` writes the static site to `dist/`; `npm run preview` serves it.
- Projects are Markdown files in `src/content/projects/`; their front matter is checked against the schema in `src/content.config.ts`.
