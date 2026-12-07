// Icons from Font Awesome Free (https://fontawesome.com), licensed CC BY 4.0
// (https://fontawesome.com/license/free). Read at build time and inlined as
// SVG by src/components/Icon.astro: visitors download no icon font or script.
import { faGithub, faGoogleScholar, faLinkedin, faOrcid } from '@fortawesome/free-brands-svg-icons';
import { faEnvelope, faFileLines } from '@fortawesome/free-solid-svg-icons';

export const icons = {
  cv: faFileLines,
  email: faEnvelope,
  github: faGithub,
  linkedin: faLinkedin,
  scholar: faGoogleScholar,
  orcid: faOrcid,
};

export type IconName = keyof typeof icons;
