// Icons, inlined as SVG by src/components/Icon.astro: visitors download no
// icon font or script. Sources:
// - Font Awesome Free (https://fontawesome.com), licensed CC BY 4.0
//   (https://fontawesome.com/license/free).
// - Gmail: Google's current (2020) multicolour logo, the shapes and colours of
//   the public SVG on Wikimedia Commons ("Gmail icon (2020).svg"). Font Awesome
//   has no Gmail logo; Marco wanted the full-colour one.
//
// Colours: brand logos use their official colours; GitHub's logo is black
// (white on dark), so it follows the text colour. A shape without `fill` takes
// the icon's `color`, or else the colour of its link (CV).
import type { IconDefinition } from '@fortawesome/free-brands-svg-icons';
import { faGithub, faGoogleScholar, faLinkedin, faOrcid } from '@fortawesome/free-brands-svg-icons';
import { faFileLines } from '@fortawesome/free-solid-svg-icons';

type SiteIcon = { viewBox: string; paths: { d: string; fill?: string }[]; color?: string };

function fa(def: IconDefinition, color?: string): SiteIcon {
  const [width, height, , , path] = def.icon;
  return { viewBox: `0 0 ${width} ${height}`, paths: [{ d: Array.isArray(path) ? path.join(' ') : path }], color };
}

const gmail: SiteIcon = {
  viewBox: '52 42 88 66',
  paths: [
    { fill: '#4285f4', d: 'M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6' },
    { fill: '#34a853', d: 'M120 108h14c3.32 0 6-2.69 6-6V59l-20 15' },
    { fill: '#fbbc04', d: 'M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2' },
    { fill: '#ea4335', d: 'M72 74V48l24 18 24-18v26L96 92' },
    { fill: '#c5221f', d: 'M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2' },
  ],
};

export const icons = {
  cv: fa(faFileLines),
  email: gmail,
  github: fa(faGithub, 'var(--text)'),
  linkedin: fa(faLinkedin, '#0a66c2'),
  scholar: fa(faGoogleScholar, '#4285f4'),
  orcid: fa(faOrcid, '#a6ce39'),
} satisfies Record<string, SiteIcon>;

export type IconName = keyof typeof icons;
