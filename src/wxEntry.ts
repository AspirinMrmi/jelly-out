import { JellyOutApp } from './gameApp';
import { WeChatPlatformAdapter } from './platform/wxAdapter';

declare const wx: {
  createCanvas(): HTMLCanvasElement;
  getWindowInfo?: () => {
    windowWidth: number;
    windowHeight: number;
    pixelRatio: number;
  };
  getSystemInfoSync?: () => {
    windowWidth: number;
    windowHeight: number;
    pixelRatio: number;
  };
  onTouchStart(
    cb: (res: { touches: Array<{ clientX: number; clientY: number }> }) => void
  ): void;
};

const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d')!;

const info = wx.getWindowInfo
  ? wx.getWindowInfo()
  : wx.getSystemInfoSync?.() ?? {
      windowWidth: 375,
      windowHeight: 667,
      pixelRatio: 2,
    };

const dpr = Math.min(3, info.pixelRatio || 2);
const w = info.windowWidth;
const h = info.windowHeight;

canvas.width = Math.floor(w * dpr);
canvas.height = Math.floor(h * dpr);

const adapter = new WeChatPlatformAdapter();
const app = new JellyOutApp(ctx, adapter);
app.resize(w, h, dpr);

wx.onTouchStart((res) => {
  const touch = res.touches[0];
  if (touch) {
    app.handlePointerDown(touch.clientX, touch.clientY);
  }
});

const raf =
  typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : (fn: (t: number) => void) => setTimeout(() => fn(Date.now()), 16);

let lastMs = Date.now();
function tick(): void {
  const now = Date.now();
  const dt = (now - lastMs) / 1000;
  lastMs = now;
  app.update(dt);
  app.render();
  raf(tick);
}

raf(tick);
