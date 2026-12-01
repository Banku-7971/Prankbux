// Browser-provided diagnostics, not a fingerprint or proof of identity. These
// values may be missing or spoofed. Never collect cookies, passwords, GPS,
// browsing history, installed software, or hardware identifiers.
export type BrowserInfo = {
  screenWidth: number;
  screenHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  pixelRatio: number;
  timezone: string;
  language: string;
  platform: string;
  touchPoints: number;
  colorScheme: string;
};

export function collectBrowserInfo(): BrowserInfo {
  return {
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    pixelRatio: window.devicePixelRatio,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    language: navigator.language || "",
    platform: navigator.platform || "",
    touchPoints: navigator.maxTouchPoints || 0,
    colorScheme: window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  };
}
