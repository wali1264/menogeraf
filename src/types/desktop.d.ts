export interface DesktopInfoBridge {
  platform: string;
  isElectron: boolean;
  getZoomPercent?: () => Promise<number>;
  setZoomPercent?: (percent: number) => Promise<number>;
  adjustZoom?: (deltaPercent: number) => Promise<number>;
  resetZoom?: () => Promise<number>;
  onZoomChanged?: (callback: (percent: number) => void) => () => void;
}

declare global {
  interface Window {
    desktopInfo?: DesktopInfoBridge;
  }
}

export {};
