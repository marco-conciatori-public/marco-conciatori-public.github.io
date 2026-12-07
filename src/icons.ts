// Icons, read at build time and inlined as SVG by src/components/Icon.astro:
// visitors download no icon font or script. Sources:
// - Font Awesome Free (https://fontawesome.com), licensed CC BY 4.0
//   (https://fontawesome.com/license/free).
// - Simple Icons (https://simpleicons.org), CC0, for logos Font Awesome lacks
//   (Gmail).
//
// `color`: brand logos use their official colour; GitHub's logo is black (white
// on dark), so it follows the text colour. Without `color` an icon takes the
// colour of its link (CV).
import type { IconDefinition } from '@fortawesome/free-brands-svg-icons';
import { faGithub, faGoogleScholar, faLinkedin, faOrcid } from '@fortawesome/free-brands-svg-icons';
import { faFileLines } from '@fortawesome/free-solid-svg-icons';
import { siGmail, type SimpleIcon } from 'simple-icons';

type SiteIcon = { width: number; height: number; path: string; color?: string };

function fa(def: IconDefinition, color?: string): SiteIcon {
  const [width, height, , , path] = def.icon;
  return { width, height, path: Array.isArray(path) ? path.join(' ') : path, color };
}

// Simple Icons are drawn on a 24x24 grid; `hex` is the brand colour.
function si(icon: SimpleIcon): SiteIcon {
  return { width: 24, height: 24, path: icon.path, color: `#${icon.hex}` };
}

export const icons = {
  cv: fa(faFileLines),
  email: si(siGmail),
  github: fa(faGithub, 'var(--text)'),
  linkedin: fa(faLinkedin, '#0a66c2'),
  scholar: fa(faGoogleScholar, '#4285f4'),
  orcid: fa(faOrcid, '#a6ce39'),
} satisfies Record<string, SiteIcon>;

export type IconName = keyof typeof icons;
