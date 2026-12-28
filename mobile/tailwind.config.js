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
        noir: '#1A0F1F',
        'noir-elevated': '#26162E',
        'noir-card': '#2D1A36',
        alabaster: '#FAF8F5',
        ivory: '#F5EFE6',
        plum: '#6B2D5C',
        'plum-light': '#8E437B',
        mauve: '#8A7385',
        sand: '#E8D5C4',
        emerald: '#10B981',
        amber: '#F59E0B',
        crimson: '#EF4444',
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
