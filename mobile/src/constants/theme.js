// One palette for the whole app: cream + burgundy, matching sign-in and the
// circles screens. (Replaced the old dating-era navy/pink/purple theme.)
export const COLORS = {
  bg: '#F7F3EF',
  bgLight: '#FFFFFF',
  bgCard: '#FFFFFF',
  primary: '#AA2246',
  primaryLight: '#C4506D',
  onPrimary: '#FFFFFF',
  secondary: '#7A6380',
  accent: '#7A6380',      // soft plum (was bright purple)
  text: '#1E1A1D',
  textSecondary: '#6B6168',
  textMuted: '#9A8F96',
  border: '#ECE5DF',
  success: '#3E7D5A',
  warning: '#B7791F',
  danger: '#B3261E',
  inputBg: '#FFFFFF',
  chipBg: '#EFE7E1',
  cardShadow: '#000000',
};

// Soft palette for the front door (splash, login, sign-up), matching the
// colors the circles screens already use (Home, Circles, Circle).
export const AUTH_COLORS = {
  bg: '#F7F3EF',
  inputBg: '#FFFFFF',
  primary: '#AA2246',
  onPrimary: '#FFFFFF',
  text: '#1E1A1D',
  textSecondary: '#6B6168',
  textMuted: '#9A8F96',
  border: '#ECE5DF',
};

export const FONTS = {
  regular: 'System',
  bold: 'System',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const BORDER_RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  round: 999,
};

export const PROMPTS = [
  "My ideal quiet evening looks like...",
  "I recharge by...",
  "My favorite comfort activity is...",
  "A perfect weekend for me involves...",
  "I feel most connected when...",
  "The book/show that changed my perspective...",
  "My go-to comfort food is...",
  "I'm secretly passionate about...",
];

export const PERSONALITY_TYPES = ['Introvert', 'Ambivert', 'Extrovert'];

export const INTEREST_OPTIONS = [
  'Books', 'Gaming', 'Cooking', 'Hiking', 'Art', 'Music',
  'Movies', 'Photography', 'Writing', 'Yoga', 'Plants',
  'Board Games', 'Anime', 'Podcasts', 'Crafts', 'Astronomy',
];
