import { useFonts as useExpoFonts } from 'expo-font';

import { fontFamily } from './typography';

// Bundled (not fetched from a CDN) so the app renders correctly offline on first launch.
const fontSources = {
  [fontFamily.displaySemiBold]: require('../../../assets/fonts/Outfit_600SemiBold.ttf'),
  [fontFamily.displayBold]: require('../../../assets/fonts/Outfit_700Bold.ttf'),
  [fontFamily.bodyRegular]: require('../../../assets/fonts/Inter_400Regular.ttf'),
  [fontFamily.bodyMedium]: require('../../../assets/fonts/Inter_500Medium.ttf'),
  [fontFamily.bodySemiBold]: require('../../../assets/fonts/Inter_600SemiBold.ttf'),
};

export type FontsState = { ready: boolean; failed: boolean };

// A load failure must not brick the app: the system font is an acceptable fallback.
export function useFonts(): FontsState {
  const [loaded, error] = useExpoFonts(fontSources);
  return { ready: loaded || error !== null, failed: error !== null };
}
