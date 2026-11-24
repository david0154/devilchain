import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: { devil: { DEFAULT: '#CC0000', dark: '#990000', light: '#FF3333' } },
    },
  },
  plugins: [],
};
export default config;
