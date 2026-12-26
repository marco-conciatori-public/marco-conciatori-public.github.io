// Until December 2026 this address served Mantis's site, now under /mantis/.
// GitHub Pages can't send real redirects, so each of its old pages is a small
// page that forwards to the new address (search engines follow it too).
// Its about.html is left out: GitHub Pages would serve it for "/about", in the
// place of this site's own About page.
import type { APIRoute, GetStaticPaths } from 'astro';

const MOVED = [
  'autonomy',
  'capabilities',
  'changes',
  'controls',
  'drafting',
  'gallery',
  'hardware',
  'interfaces',
  'movement',
  'setup',
  'todos_and_bugs',
  'maps/gpio_pin_connections',
  'maps/ps2_controller_map',
  'maps/robot_buttons_map',
  'maps/robot_wiring',
  'maps/vr_controller_map',
];

export const getStaticPaths = (() => MOVED.map((page) => ({ params: { page } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params, site }) => {
  const path = `/mantis/${params.page}.html`;
  // The script keeps the "?..." and "#..." of the old link; the meta tag is for browsers without JavaScript.
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Moved to ${path}</title>
<link rel="canonical" href="${new URL(path, site)}">
<script>location.replace('${path}' + location.search + location.hash)</script>
<meta http-equiv="refresh" content="0; url=${path}">
</head>
<body><p>This page moved to <a href="${path}">${path}</a>.</p></body>
</html>
`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
};
