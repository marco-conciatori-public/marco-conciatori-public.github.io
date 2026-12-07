// Icons, inlined as SVG by src/components/Icon.astro: visitors download no
// icon font or script. Sources:
// - Font Awesome Free (https://fontawesome.com), licensed CC BY 4.0
//   (https://fontawesome.com/license/free).
// - Gmail and Google Scholar: their current multicolour logos, drawn by hand
//   from the shapes and colours of the public SVGs on Wikimedia Commons
//   ("Gmail icon (2020).svg", "Google Scholar logo.svg"); Scholar's colours
//   checked against scholar.google.com's favicon. Font Awesome has no Gmail
//   logo and only a one-colour Scholar one; Marco wanted the full colours.
//
// Colours: brand logos use their official colours; GitHub's logo is black
// (white on dark), so it follows the text colour. The CV is a PDF icon in the
// usual PDF red. A shape without `fill` takes the icon's `color`, or else the
// colour of its link.
import type { IconDefinition } from '@fortawesome/free-brands-svg-icons';
import { faGithub, faLinkedin, faOrcid } from '@fortawesome/free-brands-svg-icons';
import { faFilePdf } from '@fortawesome/free-solid-svg-icons';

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

const scholar: SiteIcon = {
  viewBox: '0 0 512 512',
  paths: [
    { fill: '#4285f4', d: 'M256 411.12 0 202.667 256 0z' },
    { fill: '#356ac3', d: 'm256 411.12 256-208.453L256 0z' },
    { fill: '#a0c3ff', d: 'M106.667 362.667a149.333 149.333 0 1 0 298.666 0 149.333 149.333 0 1 0-298.666 0' },
    { fill: '#76a7fa', d: 'M121.037 298.667c23.968-50.453 75.392-85.334 134.963-85.334s110.995 34.881 134.963 85.334z' },
  ],
};

export const icons = {
  cv: fa(faFilePdf, '#e5252a'),
  email: gmail,
  github: fa(faGithub, 'var(--text)'),
  linkedin: fa(faLinkedin, '#0a66c2'),
  scholar,
  orcid: fa(faOrcid, '#a6ce39'),
} satisfies Record<string, SiteIcon>;

export type IconName = keyof typeof icons;
