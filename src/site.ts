// Site-wide facts and navigation, in one place so pages and components stay
// in sync. Edit here, not in individual pages.

export const SITE = {
  name: 'Marco Conciatori',
  // Default meta description; pages can pass their own.
  description:
    'Marco Conciatori: machine learning engineer and AI researcher. Projects, publications and CV.',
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
// TODO(Marco): add an email ({ label: 'Email', href: 'mailto:...' }) if wanted.
export const LINKS: { label: string; href: string }[] = [
  { label: 'GitHub', href: 'https://github.com/marco-conciatori-public' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/marco-conciatori-545a47196/' },
  { label: 'Google Scholar', href: 'https://scholar.google.com/citations?user=zkNBPBsAAAAJ' },
];
