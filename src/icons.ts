// Icons from Font Awesome Free (https://fontawesome.com), licensed CC BY 4.0
// (https://fontawesome.com/license/free). Read at build time and inlined as
// SVG by src/components/Icon.astro: visitors download no icon font or script.
//
// `color`: brand logos use their official colour; GitHub's logo is black (white
// on dark), so it follows the text colour. Without `color` an icon takes the
// colour of its link (CV, email).
import type { IconDefinition } from '@fortawesome/free-brands-svg-icons';
import { faGithub, faGoogleScholar, faLinkedin, faOrcid } from '@fortawesome/free-brands-svg-icons';
import { faEnvelope, faFileLines } from '@fortawesome/free-solid-svg-icons';

type SiteIcon = { def: IconDefinition; color?: string };

export const icons = {
  cv: { def: faFileLines },
  email: { def: faEnvelope },
  github: { def: faGithub, color: 'var(--text)' },
  linkedin: { def: faLinkedin, color: '#0a66c2' },
  scholar: { def: faGoogleScholar, color: '#4285f4' },
  orcid: { def: faOrcid, color: '#a6ce39' },
} satisfies Record<string, SiteIcon>;

export type IconName = keyof typeof icons;
