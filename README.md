Personal site of Marco Conciatori. Built with [Astro](https://astro.build) (static output, plain CSS) and deployed to GitHub Pages by `.github/workflows/deploy.yml` on every push to `main`.

- `scripts/preview.sh` (Git Bash) does the local preview in one go: `npm install` when needed, then serves the site at `http://localhost:4321/` and opens it. Settings (live dev server or the deployed build, port) are at the top of the script.
- By hand: `npm install`, then `npm run dev` for a live preview at `http://localhost:4321/`.
- `npm run build` writes the static site to `dist/`; `npm run preview` serves it.
- Projects are Markdown files in `src/content/projects/`; their front matter is checked against the schema in `src/content.config.ts`.
