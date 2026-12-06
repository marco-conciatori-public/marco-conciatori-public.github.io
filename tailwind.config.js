/** @type {import('tailwindcss').Config} */
module.exports = {
  // Files Tailwind scans for class names. A class used anywhere else is
  // stripped from the build, so add new locations here.
  content: [
    './*.html',
    './_layouts/**/*.html',
    './_includes/**/*.html',
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
