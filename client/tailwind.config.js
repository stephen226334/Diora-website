/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sand: {
          DEFAULT: '#D8C3A5',
          light: '#E6D6BE',
          dark: '#C4AB88',
        },
        cream: {
          DEFAULT: '#F7F2E9',
          deep: '#F0E7D8',
        },
        warmwhite: '#FFFDF9',
        beige: '#EAE0D2',
        ink: {
          DEFAULT: '#29251F',
          soft: '#443E35',
          deep: '#1C1915',
        },
        muted: '#898174',
        gold: {
          DEFAULT: '#B89A65',
          dark: '#9C7F4D',
          light: '#CFAF7A',
        },
        forest: '#3D5A45',
        terracotta: '#A94438',
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      letterSpacing: {
        editorial: '0.22em',
        luxury: '0.14em',
      },
      boxShadow: {
        soft: '0 8px 30px -12px rgba(41, 37, 31, 0.08)',
        elevated: '0 20px 50px -18px rgba(41, 37, 31, 0.14)',
        card: '0 2px 12px -4px rgba(41, 37, 31, 0.05)',
      },
    },
  },
  plugins: [],
};
