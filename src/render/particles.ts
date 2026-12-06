import { JELLY_PALETTE } from './theme';
import { JellyColor } from '../core/types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'circle' | 'shard';
  rot: number;
  vRot: number;
}

interface FloatingLabel {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export class EffectsManager {
  private particles: Particle[] = [];
  private labels: FloatingLabel[] = [];

  clear(): void {
    this.particles = [];
    this.labels = [];
  }

  /** 三消果冻爆裂碎粒 */
  spawnJellyBurst(x: number, y: number, color: JellyColor, count = 16): void {
    const pal = JELLY_PALETTE[color];
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = 90 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        size: 4 + Math.random() * 6,
        color: i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? pal.light : pal.main,
        alpha: 1,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.22,
        gravity: 480,
        shape: 'circle',
        rot: 0,
        vRot: 0,
      });
    }
  }

  /** 冰层碎裂冰晶粒子 */
  spawnIceShatter(x: number, y: number): void {
    for (let i = 0; i < 10; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 130;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        size: 4 + Math.random() * 4,
        color: i % 2 === 0 ? '#E2F8FF' : '#7AD9FF',
        alpha: 0.95,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.16,
        gravity: 420,
        shape: 'shard',
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 10,
      });
    }
  }

  /** 通关礼花彩带 */
  spawnConfetti(width: number, topY: number): void {
    const colors = Object.values(JELLY_PALETTE).map((p) => p.main);
    for (let i = 0; i < 48; i++) {
      this.particles.push({
        x: Math.random() * width,
        y: topY + Math.random() * 40,
        vx: (Math.random() - 0.5) * 180,
        vy: -120 - Math.random() * 220,
        size: 5 + Math.random() * 5,
        color: colors[i % colors.length],
        alpha: 1,
        life: 0,
        maxLife: 1.1 + Math.random() * 0.5,
        gravity: 340,
        shape: i % 2 === 0 ? 'shard' : 'circle',
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 12,
      });
    }
  }

  spawnFloatingText(x: number, y: number, text: string, color = '#FF477E', scale = 1): void {
    this.labels.push({
      x,
      y,
      vy: -58,
      text,
      color,
      scale,
      life: 0,
      maxLife: 0.82,
    });
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      p.rot += p.vRot * dt;
      p.alpha = Math.max(0, 1 - p.life / p.maxLife);
    }

    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      l.life += dt;
      if (l.life >= l.maxLife) {
        this.labels.splice(i, 1);
        continue;
      }
      l.y += l.vy * dt;
      l.vy *= 0.94;
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const p of this.particles) {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
        ctx.restore();
      }
    }

    for (const l of this.labels) {
      const progress = l.life / l.maxLife;
      const popScale =
        progress < 0.18
          ? 0.6 + (progress / 0.18) * 0.55
          : 1.15 - (progress - 0.18) * 0.2;
      const alpha = progress > 0.68 ? 1 - (progress - 0.68) / 0.32 : 1;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(l.x, l.y);
      ctx.scale(popScale * l.scale, popScale * l.scale);
      ctx.font = '800 18px "PingFang SC", -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText(l.text, 0, 0);
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }
}
