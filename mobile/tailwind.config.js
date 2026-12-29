/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  // Android picks a font file by family name only, so weights below map to families, not to
  // numeric font weights (which would make it draw a fake bold on top of the real one).
  corePlugins: { fontWeight: false },
  theme: {
    extend: {
      // The same palette as frontend-v2/tailwind.config.js, without the "cove-" prefix.
      colors: {
        noir: '#1B0B1E',
        'noir-subtle': '#241028',
        'noir-elevated': '#28152B',
        plum: '#4C324B',
        'plum-cta': '#3A223B',
        'plum-light': '#5D3E5C',
        mauve: '#8A6C86',
        'mauve-light': '#A78BA3',
        // Mauve text on ivory or white misses the 4.5:1 contrast that small text needs on a phone.
        'mauve-text': '#765A72',
        sand: '#E6C8B2',
        'sand-light': '#F3DFD0',
        ivory: '#FAF4EC',
        'ivory-dark': '#F0E7DB',
        alert: '#D9383A',
        success: '#2E7D5B',
        warning: '#D97706',
        'warning-text': '#A65300',
        telegram: '#229ED9',
      },
      fontFamily: {
        sans: ['Inter_400Regular'],
        medium: ['Inter_500Medium'],
        semibold: ['Inter_600SemiBold'],
        bold: ['Inter_700Bold'],
        display: ['BricolageGrotesque_600SemiBold'],
        'display-bold': ['BricolageGrotesque_700Bold'],
        mono: ['JetBrainsMono_400Regular'],
        'mono-semibold': ['JetBrainsMono_600SemiBold'],
        serif: ['PlayfairDisplay_600SemiBold'],
        'serif-italic': ['PlayfairDisplay_500Medium_Italic'],
      },
    },
  },
  plugins: [],
};
