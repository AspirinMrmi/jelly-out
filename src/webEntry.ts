import { JellyOutApp } from './gameApp';
import { WebPlatformAdapter } from './platform/webAdapter';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const shell = document.getElementById('app-shell') as HTMLElement;
const ctx = canvas.getContext('2d')!;

const adapter = new WebPlatformAdapter();
const app = new JellyOutApp(ctx, adapter);

function syncCanvasSize(): void {
  const rect = shell.getBoundingClientRect();
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = Math.max(320, Math.floor(rect.width));
  const h = Math.max(540, Math.floor(rect.height));

  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  app.resize(w, h, dpr);
}

syncCanvasSize();
window.addEventListener('resize', syncCanvasSize);

canvas.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const x = ev.clientX - rect.left;
  const y = ev.clientY - rect.top;
  app.handlePointerDown(x, y);
});

let lastTime = performance.now();
function loop(now: number): void {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  app.update(dt);
  app.render();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
