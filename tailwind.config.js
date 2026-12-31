/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          '"Segoe UI Variable Display"',
          '"Segoe UI"',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      colors: {
        console: {
          bg: '#06080d',
          surface: '#111622',
          accent: '#0070d1',
          glow: '#38bdf8',
        },
      },
      boxShadow: {
        'console-focus':
          '0 0 0 3px rgba(255, 255, 255, 0.96), 0 0 28px rgba(56, 189, 248, 0.42), 0 20px 44px rgba(0, 0, 0, 0.72)',
        'console-glass': '0 12px 48px rgba(0, 0, 0, 0.6)',
      },
    },
  },
  plugins: [],
};
