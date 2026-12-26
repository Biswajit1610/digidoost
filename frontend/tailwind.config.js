/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Hind Siliguri"', '"Noto Sans Bengali"', '"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#EEF2FF',
          100: '#E0E7FF',
          500: '#6366F1',
          600: '#4F46E5',
          700: '#4338CA',
        },
        companion: {
          teal: '#0D9488',
          amber: '#D97706',
          emerald: '#059669',
          rose: '#E11D48',
        },
      },
      boxShadow: {
        app: '0 8px 30px -12px rgba(15, 23, 42, 0.08)',
        'app-dark': '0 14px 36px -12px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
};
