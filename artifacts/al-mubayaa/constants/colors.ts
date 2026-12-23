/**
 * Semantic design tokens for the mobile app.
 *
 * These tokens mirror the naming conventions used in web artifacts (index.css)
 * so that multi-artifact projects share a cohesive visual identity.
 *
 * Replace the placeholder values below with values that match the project's
 * brand. If a sibling web artifact exists, read its index.css and convert the
 * HSL values to hex so both artifacts use the same palette.
 *
 * To add dark mode, add a `dark` key with the same token names.
 * The useColors() hook will automatically pick it up.
 */

const colors = {
  light: {
    text: '#f2eee4',
    tint: '#d5b66f',
    background: '#111512',
    foreground: '#f2eee4',
    card: '#1a211c',
    cardForeground: '#f2eee4',
    primary: '#d5b66f',
    primaryForeground: '#17140c',
    secondary: '#252d27',
    secondaryForeground: '#e9e4d8',
    muted: '#202722',
    mutedForeground: '#a2aa9f',
    accent: '#29352d',
    accentForeground: '#d7e3d7',
    destructive: '#b96455',
    destructiveForeground: '#fff7f4',
    flashRed: '#d9483b',
    flashRedForeground: '#fff7f5',
    flashBlue: '#3b82f6',
    flashBlueForeground: '#f0f7ff',
    border: '#303a32',
    input: '#303a32',
    playerA: '#91b99c',
    playerB: '#d5b66f',
    playerC: '#d58d78',
    tile: '#202722',
    tileBorder: '#364138',
    overlay: '#080a08',
  },
  dark: {
    text: '#f2eee4',
    tint: '#d5b66f',
    background: '#111512',
    foreground: '#f2eee4',
    card: '#1a211c',
    cardForeground: '#f2eee4',
    primary: '#d5b66f',
    primaryForeground: '#17140c',
    secondary: '#252d27',
    secondaryForeground: '#e9e4d8',
    muted: '#202722',
    mutedForeground: '#a2aa9f',
    accent: '#29352d',
    accentForeground: '#d7e3d7',
    destructive: '#b96455',
    destructiveForeground: '#fff7f4',
    flashRed: '#d9483b',
    flashRedForeground: '#fff7f5',
    flashBlue: '#3b82f6',
    flashBlueForeground: '#f0f7ff',
    border: '#303a32',
    input: '#303a32',
    playerA: '#91b99c',
    playerB: '#d5b66f',
    playerC: '#d58d78',
    tile: '#202722',
    tileBorder: '#364138',
    overlay: '#080a08',
  },
  radius: 16,
};

export default colors;
