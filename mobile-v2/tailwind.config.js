/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        cove: {
          noir: "#1B0B1E",
          "noir-subtle": "#241028",
          plum: "#4C324B",
          "plum-light": "#5D3E5C",
          mauve: "#8A6C86",
          "mauve-light": "#A78BA3",
          sand: "#E6C8B2",
          "sand-light": "#F3DFD0",
          ivory: "#FAF4EC",
          "ivory-dark": "#F0E7DB",
          warm: "#F5EDE3",
          alert: "#D9383A",
          success: "#2E7D5B",
          warning: "#D97706",
          emerald: "#2E7D5B",
          amber: "#D97706",
        },
      },
    },
  },
  plugins: [],
};
