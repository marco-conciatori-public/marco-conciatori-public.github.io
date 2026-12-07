// Which links open in a new tab: anything that leaves the site (http/https)
// and documents such as the CV PDF. Email (mailto:) and internal pages don't.
export function opensNewTab(href: string): boolean {
  return /^https?:\/\//i.test(href) || /\.pdf$/i.test(href);
}
