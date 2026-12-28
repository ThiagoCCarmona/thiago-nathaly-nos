export const COUPLE_USERNAMES = ['thiago', 'nathaly'] as const;

export type CoupleUsername = (typeof COUPLE_USERNAMES)[number];

export const APP_DOMAIN = 'nos.tccodes.com.br';

/** Maximum active saved places, matching iOS CoreLocation's 20-region limit. */
export const MAX_SAVED_PLACES = 20;

export const NEON_SUAVE_TOKENS = {
  canvas: '#050507',
  surface: '#101015',
  elevated: '#181822',
  borderSubtle: 'rgba(255, 255, 255, 0.10)',
  pink: '#FF4D94',
  pinkText: '#FF85B8',
  blue: '#38BDF8',
  blueText: '#7DD3FC',
  green: '#34D399',
  greenText: '#6EE7B7',
  inkPrimary: '#FAFAFC',
  inkSecondary: '#C4C6D0',
} as const;
