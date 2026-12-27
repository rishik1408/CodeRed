/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Cove Official Brand Palette
        cove: {
          noir: '#1B0B1E',       // Deep Aubergine / Plum Noir (primary dark surfaces & high contrast)
          'noir-subtle': '#241028',
          plum: '#4C324B',       // Rich Plum (secondary containers, active states, brand accents)
          'plum-light': '#5D3E5C',
          mauve: '#8A6C86',      // Muted Mauve / Dusty Plum (subtle borders, secondary badges)
          'mauve-light': '#A78BA3',
          sand: '#E6C8B2',       // Warm Peach / Sand (soft highlights, callout accents)
          'sand-light': '#F3DFD0',
          ivory: '#FAF4EC',      // Warm Alabaster / Cream Ivory (canvas & crisp light text)
          'ivory-dark': '#F0E7DB',
          alert: '#D9383A',      // Clinical Emergency / Safety Gate Red
          'alert-bg': 'rgba(217, 56, 58, 0.12)',
          success: '#2E7D5B',    // Verified / Complete Green
          'success-bg': 'rgba(46, 125, 91, 0.12)',
          warning: '#D97706',    // High Wait / Urgent Amber
          'warning-bg': 'rgba(217, 119, 6, 0.12)',
        },
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Inter"', '"Bricolage Grotesque"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Bricolage Grotesque"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
        accent: ['"Playfair Display"', 'Georgia', 'serif'],
      },
      boxShadow: {
        cove: '0 4px 20px -2px rgba(27, 11, 30, 0.08), 0 2px 6px -1px rgba(27, 11, 30, 0.04)',
        'cove-deep': '0 12px 36px -4px rgba(27, 11, 30, 0.22), 0 4px 12px -2px rgba(27, 11, 30, 0.12)',
        'cove-glow': '0 0 24px rgba(230, 200, 178, 0.25)',
        'alert-glow': '0 0 24px rgba(217, 56, 58, 0.35)',
      },
      letterSpacing: {
        tagline: '0.22em',
        ethos: '0.28em',
      },
    },
  },
  plugins: [],
}
