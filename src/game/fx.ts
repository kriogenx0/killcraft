// Particles and ground decals. Simulated here so they age with game time; drawn by the view.
import { G, hooks, tileOf, type FxKind, type Particle } from './state.ts';
import { MW } from './const.ts';
import { lerp, TAU } from '../util/math.ts';

const MAX_PARTICLES = 1200;
const MAX_DECALS = 400;
const GRAVITY: Partial<Record<FxKind, number>> = { blood: 500, chip: 500, debris: 600, spark: 300, ore: 400 };

const visible = (x: number, y: number) => G.vis[tileOf(y) * MW + tileOf(x)] === 2;

export function part(kind: FxKind, x: number, y: number, o: Partial<Particle> = {}): void {
  if (G.headless || G.fx.length > MAX_PARTICLES) return;
  G.fx.push({ kind, x, y, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 2, col: null, rot: Math.random() * TAU, soft: false, landed: false, ex: x, ey: y, ez: 0, ...o });
}

/** A spray of particles; skipped where the player can't see. */
export function burst(kind: FxKind, x: number, y: number, n: number, v0: number, v1: number, col: string | null = null, z0 = 0): void {
  if (!visible(x, y)) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, v = lerp(v0, v1, Math.random()) * 0.5;
    part(kind, x, y, {
      vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6, vz: v * (0.6 + Math.random() * 0.8),
      z: z0 + (kind === 'debris' ? 6 : 4),
      max: kind === 'dust' ? 0.8 + Math.random() * 0.5 : 0.5 + Math.random() * 0.5,
      size: kind === 'debris' ? 2 + Math.random() * 3 : kind === 'dust' ? 4 + Math.random() * 4 : 1.5 + Math.random() * 1.5,
      col,
    });
  }
}

/** Fireball, smoke and flying debris (no mark left on the ground). `size` is roughly the blast radius in px. */
export function explosion(x: number, y: number, size: number): void {
  if (G.headless) return;
  if (!visible(x, y)) return;
  hooks.sfx('explosion', x, y, size);
  part('flash', x, y, { max: 0.15, size: size * 2.2 });
  const n = Math.round(4 + size / 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, d = Math.random() * size * 0.5;
    part('fire', x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, { vz: 20 + Math.random() * 50, max: 0.4 + Math.random() * 0.4, size: size * (0.35 + Math.random() * 0.3) });
    part('smoke', x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, { vz: 15 + Math.random() * 25, max: 1.5 + Math.random() * 1.5, size: size * (0.3 + Math.random() * 0.25), z: 6 });
  }
  burst('debris', x, y, Math.round(size / 2), 80, 220);
}

/**
 * A bolt of lightning from one point to another: a jagged, crackling arc of short streaks that bows
 * up between its ends, a pale glow around a white-hot core, with now and then a little fork off its
 * side. `y` is the ground position and `z` the height (px), as for tracers.
 */
/** the soft blue haze around a bolt (beams add up, so a dim colour glows without washing out to white) */
const GLOW = '#1d4a9c';

export function zap(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: string, life = 0.22, thick = 1): void {
  if (G.headless || (!visible(x0, y0) && !visible(x1, y1))) return;
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(3, Math.min(9, Math.round(d / 12)));
  const nx = d ? -(y1 - y0) / d : 0, ny = d ? (x1 - x0) / d : 0, bow = Math.min(18, 4 + d * 0.12), jag = Math.min(7, 2 + d * 0.05);
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, off = i && i < n ? (Math.random() - 0.5) * 2 * jag : 0;
    pts.push([lerp(x0, x1, t) + nx * off, lerp(y0, y1, t) + ny * off, lerp(z0, z1, t) + Math.sin(t * Math.PI) * bow + (i && i < n ? (Math.random() - 0.5) * jag : 0)]);
  }
  for (let i = 0; i < n; i++) {
    const [ax, ay, az] = pts[i], [bx, by, bz] = pts[i + 1];
    part('tracer', ax, ay, { ex: bx, ey: by, ez: bz, z: az, max: life, col: GLOW, size: 2.4 * thick }); // the glow
    part('tracer', ax, ay, { ex: bx, ey: by, ez: bz, z: az, max: life * 0.8, col, size: 0.7 * thick }); // the core
  }
  // a fork: a short crooked spur off one of the bends
  if (n > 3 && Math.random() < 0.7) {
    const [fx, fy, fz] = pts[1 + Math.floor(Math.random() * (n - 2))], a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 8;
    part('tracer', fx, fy, { ex: fx + Math.cos(a) * r, ey: fy + Math.sin(a) * r, ez: Math.max(0, fz - 4 - Math.random() * 6), z: fz, max: life * 0.7, col, size: 0.6 * thick });
  }
}

/** A shimmer where a unit enters or leaves a portal. */
export function warpFx(x: number, y: number): void {
  if (G.headless || !visible(x, y)) return;
  part('flash', x, y, { max: 0.25, size: 26, col: '#b48cff' });
  burst('spark', x, y, 10, 40, 140, '#c9a8ff');
}

/** A heavy rock landing: dust and flying stones, no fire. */
export function impact(x: number, y: number, size: number): void {
  if (G.headless) return;
  if (visible(x, y)) hooks.sfx('impact', x, y, size);
  burst('dust', x, y, Math.round(size / 2), 40, 120);
  burst('debris', x, y, Math.round(size / 3), 80, 200, '#6e665c');
}

export function updFx(dt: number): void {
  for (const p of G.fx) {
    p.life += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    const g = GRAVITY[p.kind];
    if (g) {
      p.vz -= g * dt;
      if (p.z <= 0) {
        p.z = 0; p.vz = 0; p.vx *= 0.6; p.vy *= 0.6;
      }
    } else {
      p.vx *= 0.98;
      p.vy *= 0.98;
    }
  }
  G.fx = G.fx.filter((p) => p.life < p.max);
  for (const d of G.decals) d.t += dt;
  G.decals = G.decals.filter((d) => d.t < d.max);
  if (G.decals.length > MAX_DECALS) G.decals.splice(0, G.decals.length - MAX_DECALS);
}
