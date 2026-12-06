// Site-wide facts and navigation, in one place so pages and components stay
// in sync. Edit here, not in individual pages.

export const SITE = {
  name: 'Marco Conciatori',
  // Default meta description; pages can pass their own.
  description: 'Personal site of Marco Conciatori.',
  lang: 'en',
};

// Main navigation, in display order. `href` is a site path.
// TODO: add { label: 'CV', href: '/cv.pdf' } once public/cv.pdf exists.
export const NAV: { label: string; href: string }[] = [
  { label: 'Projects', href: '/projects/' },
  { label: 'About', href: '/about/' },
];

// Contact and profile links, shown in the footer and on the home page.
// Only public channels: no phone number or address.
// TODO: add email and LinkedIn once Marco confirms which to show.
export const LINKS: { label: string; href: string }[] = [
  { label: 'GitHub', href: 'https://github.com/marco-conciatori-public' },
];
