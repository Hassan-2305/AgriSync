/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        forest: { DEFAULT: '#173D2D', 50: '#EEF3EF', 100: '#D9E5DC', 200: '#B3CBB9', 300: '#86AB91', 400: '#4F7F61', 500: '#2F5E45', 600: '#244B38', 700: '#173D2D', 800: '#122F23', 900: '#0D2219' },
        leaf: { DEFAULT: '#729B50', 50: '#F1F6EC', 100: '#E0EBD5', 200: '#C2D7AB', 300: '#9FBF7F', 400: '#729B50', 500: '#5C813F', 600: '#486632' },
        canvas: { DEFAULT: '#F6F5EF', raised: '#FFFFFF', sunken: '#EFEDE4' },
        harvest: { DEFAULT: '#D6A354', 50: '#FBF5EA', 100: '#F6E8CC', 200: '#EDD3A0', 300: '#E3BC76', 400: '#D6A354', 500: '#B9852E', 600: '#8F6521', 700: '#6B4B1A' },
        ink: { DEFAULT: '#202923', soft: '#3A453E', muted: '#5C665F', faint: '#7F887F' },
        stone: { 50: '#FAF9F5', 100: '#F1EFE7', 200: '#E4E1D5', 300: '#D2CEBF', 400: '#ABA695', 500: '#86816F', 600: '#6A6656', 700: '#4F4C40' },
        success: { DEFAULT: '#2F6B3F', soft: '#E3F0E5', border: '#B7D6BD' },
        warning: { DEFAULT: '#8F5F12', soft: '#FAEFD6', border: '#E8CF98' },
        danger: { DEFAULT: '#B4432F', soft: '#F8E5E0', border: '#E5B5AB' },
        info: { DEFAULT: '#1F6577', soft: '#E0EEF1', border: '#AACDD6' },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Manrope Variable"', '"Inter Variable"', 'ui-sans-serif', 'sans-serif'],
      },
      borderRadius: { sm: '4px', DEFAULT: '6px', md: '8px', lg: '10px' },
      fontSize: { micro: ['0.6875rem', { lineHeight: '1rem', letterSpacing: '0.08em' }] },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        'slide-in-right': { from: { transform: 'translateX(100%)' }, to: { transform: 'none' } },
        'slide-in-left': { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
        'overlay-in': { from: { opacity: 0 }, to: { opacity: 1 } },
        'dialog-in': { from: { opacity: 0, transform: 'translate(-50%, -48%) scale(0.98)' }, to: { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' } },
      },
      animation: {
        'fade-in': 'fade-in 160ms ease-out',
        'slide-in-right': 'slide-in-right 200ms ease-out',
        'slide-in-left': 'slide-in-left 200ms ease-out',
        'overlay-in': 'overlay-in 150ms ease-out',
        'dialog-in': 'dialog-in 160ms ease-out',
      },
    },
  },
  plugins: [],
}
