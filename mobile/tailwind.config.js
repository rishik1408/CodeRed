/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        noir: '#1B0B1E',
        'noir-subtle': '#241028',
        'noir-elevated': '#28152B',
        'noir-card': '#2D1A36',
        alabaster: '#FAF4EC',
        ivory: '#FAF4EC',
        'ivory-dark': '#F0E7DB',
        plum: '#4C324B',
        'plum-cta': '#3A223B',
        'plum-light': '#5D3E5C',
        mauve: '#8A6C86',
        'mauve-light': '#A78BA3',
        sand: '#E6C8B2',
        'sand-light': '#F3DFD0',
        emerald: '#2E7D5B',
        amber: '#D97706',
        crimson: '#D9383A',
      },
      fontFamily: {
        sans: ['PlusJakartaSans_400Regular', 'System'],
        medium: ['PlusJakartaSans_500Medium', 'System'],
        semibold: ['PlusJakartaSans_600SemiBold', 'System'],
        bold: ['PlusJakartaSans_700Bold', 'System'],
      },
    },
  },
  plugins: [],
};
