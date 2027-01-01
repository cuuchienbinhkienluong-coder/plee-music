/**
 * The Android app is this same site, packed into an APK with Capacitor. Its pages are served from inside the app
 * (as https://localhost), so anything that has to reach the real server, or be opened by somebody else, is given
 * the site's full address.
 */
export const SITE = 'https://xojnek.vercel.app';
/** The version shown on the About page. Kept in step with versionName in android/app/build.gradle. */
export const APP_VERSION = '5.3.0';

interface Cap {
  isNativePlatform?: () => boolean;
}

/** True inside the Android app. */
export const inApp = !!(window as unknown as { Capacitor?: Cap }).Capacitor?.isNativePlatform?.();

/** Where /api requests go: the same site in a browser, the real server from inside the app. */
export const API_BASE = inApp ? SITE : '';

/** What the Android side of the app offers the page (see android/…/MainActivity.java). */
export interface NativeApp {
  nowPlaying?: (title: string, artist: string, album: string, art: string, playing: boolean, position: number, duration: number, rate: number) => void;
  stopped?: () => void;
  share?: (title: string, text: string, url: string) => void;
}
export const nativeApp = (): NativeApp | undefined => (inApp ? (window as unknown as { PleeApp?: NativeApp }).PleeApp : undefined);
