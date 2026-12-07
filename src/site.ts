// Site-wide facts and navigation, in one place so pages and components stay
// in sync. Edit here, not in individual pages.

export const SITE = {
  name: 'Marco Conciatori',
  // Default meta description; pages can pass their own.
  description:
    'Marco Conciatori: machine learning engineer and AI researcher. Projects, publications and CV.',
  lang: 'en',
};

// The CV, served from public/. Copy of Marco_Conciatori_CV_no_phone.pdf built
// in C:\Users\Marco\GIT\random_ideas\cv\output; re-copy it when the CV changes.
export const CV = { label: 'CV', href: '/Marco_Conciatori_CV.pdf' };

// Main navigation, in display order. `href` is a site path.
export const NAV: { label: string; href: string }[] = [
  { label: 'Projects', href: '/projects/' },
  { label: 'About', href: '/about/' },
  CV,
];

// Contact and profile links, shown in the footer and on the home page.
// Only public channels: no phone number or address.
export const LINKS: { label: string; href: string }[] = [
  { label: 'Email', href: 'mailto:conciatori.marco91@gmail.com' },
  { label: 'GitHub', href: 'https://github.com/marco-conciatori-public' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/marco-conciatori-545a47196/' },
  { label: 'Google Scholar', href: 'https://scholar.google.com/citations?user=zkNBPBsAAAAJ' },
  { label: 'ORCID', href: 'https://orcid.org/0000-0002-8254-0347' },
];
