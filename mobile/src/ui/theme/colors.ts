/**
 * Qik palette: a deep navy brand colour on white and cool light greys, with a softer navy-blue
 * accent for interactive details. Every text colour passes WCAG AA on the surface it is used on
 * (`textMuted` is reserved for placeholders, which are not essential content).
 */
export const colors = {
  // Brand
  brand: '#0A1F44',
  brandPressed: '#16336B',
  brandSoft: '#E8EDF7',
  accent: '#2F5BB7',

  // Surfaces
  background: '#F4F6FA',
  surface: '#FFFFFF',
  border: '#E2E7EF',
  borderStrong: '#C7D0DE',
  track: '#E9EDF4',

  // Text on light surfaces
  text: '#0B1730',
  textSecondary: '#566178',
  textMuted: '#8C96A8',

  // Text on the brand colour
  onBrand: '#FFFFFF',
  onBrandMuted: '#AAB7D1',
  onBrandSubtle: 'rgba(255, 255, 255, 0.10)',
  onBrandSubtlePressed: 'rgba(255, 255, 255, 0.20)',

  // Money direction and errors
  positive: '#12794A',
  positiveSoft: '#E6F4EC',
  positiveOnBrand: '#7FE3B0',
  negative: '#B42318',
  negativeSoft: '#FDECEA',
  negativeBorder: '#F5C6C1',
  negativeOnBrand: '#FFB0A8',

  shadow: '#0A1F44',
} as const;

export type ColorName = keyof typeof colors;
