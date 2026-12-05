import { GROUND_Y, LOGICAL_HEIGHT, LOGICAL_WIDTH, STAGE_WIDTH } from './constants';
import type { Camera } from './Camera';
import type { Fighter } from './Fighter';
import { STAGES } from './StageData';
import type { StageId } from './types';

type StageImageSource = ImageBitmap | HTMLImageElement;

interface ViewBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface AmbientPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  depth: number; // <1 mid, >1 foreground
  hue: 'sakura' | 'astral' | 'cyber_cyan' | 'cyber_violet' | 'golden_feather' | 'sun_mote';
}

interface StageAssetCacheEntry {
  skySrc: StageImageSource | null;
  midSrc: StageImageSource | null;
  floorSrc: StageImageSource | null;
  loadedCount: number;
  floorCacheCanvas: HTMLCanvasElement | null;
  floorBakedWithImg: boolean;
  loadingPromise: Promise<void> | null;
}

const FLOOR_TOP = GROUND_Y - 125;
const FLOOR_BOTTOM = GROUND_Y + 420;
const FLOOR_HEIGHT = FLOOR_BOTTOM - FLOOR_TOP;
const FLOOR_CACHE_MIN_X = -400;
const FLOOR_CACHE_W = STAGE_WIDTH + 800;
const FLOOR_CACHE_MIN_Y = FLOOR_TOP - 16;
const FLOOR_CACHE_H = FLOOR_BOTTOM - FLOOR_CACHE_MIN_Y;

const stageCache: Partial<Record<StageId, StageAssetCacheEntry>> = {};

function isSourceReady(src: StageImageSource | null): src is StageImageSource {
  if (!src) return false;
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
    return src.complete && src.naturalWidth > 0;
  }
  return src.width > 0 && src.height > 0;
}

function getSourceSize(src: StageImageSource): { w: number; h: number } {
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
    return { w: src.naturalWidth, h: src.naturalHeight };
  }
  return { w: src.width, h: src.height };
}

function loadStageImage(url: string): Promise<StageImageSource | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await createImageBitmap(img);
          resolve(bmp);
          return;
        } catch {
          // Fallback to HTMLImageElement if createImageBitmap fails
        }
      }
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function getOrCreateCacheEntry(stageId: StageId): StageAssetCacheEntry {
  let entry = stageCache[stageId];
  if (!entry) {
    entry = {
      skySrc: null,
      midSrc: null,
      floorSrc: null,
      loadedCount: 0,
      floorCacheCanvas: null,
      floorBakedWithImg: false,
      loadingPromise: null,
    };
    stageCache[stageId] = entry;
  }
  if (!entry.loadingPromise) {
    const cfg = STAGES[stageId];
    entry.loadingPromise = Promise.all([
      loadStageImage(cfg.skyUrl).then((src) => {
        entry!.skySrc = src;
        if (src) entry!.loadedCount++;
      }),
      loadStageImage(cfg.midgroundUrl).then((src) => {
        entry!.midSrc = src;
        if (src) entry!.loadedCount++;
      }),
      loadStageImage(cfg.floorUrl).then((src) => {
        entry!.floorSrc = src;
        if (src) entry!.loadedCount++;
      }),
    ]).then(() => undefined);
  }
  return entry;
}

function bakeFloorCache(stageId: StageId, entry: StageAssetCacheEntry): HTMLCanvasElement {
  const hasFloor = isSourceReady(entry.floorSrc);
  if (entry.floorCacheCanvas && (entry.floorBakedWithImg || !hasFloor)) {
    return entry.floorCacheCanvas;
  }

  const canvas = entry.floorCacheCanvas ?? document.createElement('canvas');
  canvas.width = FLOOR_CACHE_W;
  canvas.height = FLOOR_CACHE_H;
  const fctx = canvas.getContext('2d');
  if (!fctx) {
    entry.floorCacheCanvas = canvas;
    return canvas;
  }

  fctx.clearRect(0, 0, FLOOR_CACHE_W, FLOOR_CACHE_H);

  // 1. Base gradient
  const floorOffsetY = FLOOR_TOP - FLOOR_CACHE_MIN_Y;
  const baseGrad = fctx.createLinearGradient(0, floorOffsetY, 0, FLOOR_CACHE_H);
  baseGrad.addColorStop(0, '#0e1124');
  baseGrad.addColorStop(0.28, '#171c36');
  baseGrad.addColorStop(1, '#090b16');
  fctx.fillStyle = baseGrad;
  fctx.fillRect(0, floorOffsetY, FLOOR_CACHE_W, FLOOR_HEIGHT);

  // 2. Perspective-projected stone floor strips (baked once!)
  if (entry.floorSrc && hasFloor) {
    const { w: tw, h: th } = getSourceSize(entry.floorSrc);
    const strips = 26;
    const stripDestH = FLOOR_HEIGHT / strips;
    const stageCenter = STAGE_WIDTH * 0.5;

    for (let s = 0; s < strips; s++) {
      const t0 = s / strips;
      const t1 = (s + 1) / strips;
      const persp = 0.72 + t0 * 0.78;
      const srcY = Math.floor(t0 * (th - 1));
      const srcH = Math.max(2, Math.ceil((t1 - t0) * th));
      const destY = floorOffsetY + s * stripDestH;
      const tileDestW = 540 * persp;

      fctx.globalAlpha = 0.42 + t0 * 0.42;
      for (let k = -4; k <= 4; k++) {
        const dx = stageCenter + k * tileDestW - tileDestW * 0.5 - FLOOR_CACHE_MIN_X;
        fctx.drawImage(entry.floorSrc, 0, srcY, tw, srcH, dx, destY, tileDestW + 1.5, stripDestH + 1.5);
      }
    }
    entry.floorBakedWithImg = true;
  }

  // 3. Horizon mist & glow
  fctx.globalAlpha = 1;
  const horizonGlow = fctx.createLinearGradient(0, 0, 0, 96);
  horizonGlow.addColorStop(0, 'rgba(14, 15, 34, 0.92)');
  horizonGlow.addColorStop(
    0.32,
    stageId === 'skybridge'
      ? 'rgba(56, 189, 248, 0.24)'
      : stageId === 'sanctum'
      ? 'rgba(245, 158, 11, 0.24)'
      : 'rgba(255, 110, 145, 0.18)'
  );
  horizonGlow.addColorStop(1, 'rgba(14, 15, 34, 0)');
  fctx.fillStyle = horizonGlow;
  fctx.fillRect(0, 0, FLOOR_CACHE_W, 96);

  // 4. Duel ring ellipse
  fctx.strokeStyle =
    stageId === 'skybridge'
      ? 'rgba(56, 189, 248, 0.28)'
      : stageId === 'sanctum'
      ? 'rgba(255, 212, 102, 0.28)'
      : 'rgba(255, 200, 120, 0.18)';
  fctx.lineWidth = 3;
  fctx.beginPath();
  fctx.ellipse(STAGE_WIDTH * 0.5 - FLOOR_CACHE_MIN_X, GROUND_Y + 12 - FLOOR_CACHE_MIN_Y, 620, 56, 0, 0, Math.PI * 2);
  fctx.stroke();

  entry.floorCacheCanvas = canvas;
  return canvas;
}

function createMoonGlowCanvas(stageId: StageId): { canvas: HTMLCanvasElement; radius: number } {
  const radius = stageId === 'skybridge' ? 520 : stageId === 'sanctum' ? 540 : 440;
  const size = 256;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const gctx = canvas.getContext('2d');
  if (gctx) {
    const r0 = (30 / radius) * half;
    const grad = gctx.createRadialGradient(half, half, r0, half, half, half);
    if (stageId === 'skybridge') {
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.85)');
      grad.addColorStop(0.5, 'rgba(168, 85, 247, 0.42)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else if (stageId === 'sanctum') {
      grad.addColorStop(0, 'rgba(255, 212, 102, 0.92)');
      grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.45)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 110, 120, 1)');
      grad.addColorStop(0.5, 'rgba(255, 50, 90, 0.4)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    }
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, size, size);
  }
  return { canvas, radius };
}

function createLanternGlowCanvas(stageId: StageId): HTMLCanvasElement {
  const size = 256;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const gctx = canvas.getContext('2d');
  if (gctx) {
    const r0 = (15 / 290) * half;
    const grad = gctx.createRadialGradient(half, half, r0, half, half, half);
    if (stageId === 'skybridge') {
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.85)');
      grad.addColorStop(1, 'rgba(139, 92, 246, 0)');
    } else if (stageId === 'sanctum') {
      grad.addColorStop(0, 'rgba(251, 191, 36, 0.9)');
      grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 195, 90, 1)');
      grad.addColorStop(1, 'rgba(255, 140, 40, 0)');
    }
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, size, size);
  }
  return canvas;
}

function createContactShadowCanvas(): HTMLCanvasElement {
  const w = 160;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const sctx = canvas.getContext('2d');
  if (sctx) {
    sctx.save();
    sctx.translate(w * 0.5, h * 0.5);
    sctx.scale(1, 28 / 128);
    const r = 74;
    const grad = sctx.createRadialGradient(0, 0, 4, 0, 0, r);
    grad.addColorStop(0, 'rgba(4, 4, 14, 1)');
    grad.addColorStop(1, 'rgba(4, 4, 14, 0)');
    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.arc(0, 0, r, 0, Math.PI * 2);
    sctx.fill();
    sctx.restore();
  }
  return canvas;
}

type PetalSpriteKey =
  | 'sakura_mid'
  | 'sakura_front'
  | 'astral'
  | 'cyber_cyan'
  | 'cyber_violet'
  | 'golden_feather'
  | 'sun_mote';

const PETAL_SPRITE_SIZE = 64;
const PETAL_REF_SIZE = 14;

function bakePetalSprite(key: PetalSpriteKey): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PETAL_SPRITE_SIZE;
  canvas.height = PETAL_SPRITE_SIZE;
  const pctx = canvas.getContext('2d');
  if (!pctx) return canvas;

  const half = PETAL_SPRITE_SIZE * 0.5;
  pctx.translate(half, half);

  const drawHalo = (rgbInner: string, rgbOuter: string, radius: number) => {
    const halo = pctx.createRadialGradient(0, 0, 1, 0, 0, radius);
    halo.addColorStop(0, rgbInner);
    halo.addColorStop(0.45, rgbOuter);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    pctx.fillStyle = halo;
    pctx.beginPath();
    pctx.arc(0, 0, radius, 0, Math.PI * 2);
    pctx.fill();
  };

  if (key === 'sakura_mid' || key === 'sakura_front') {
    pctx.fillStyle = key === 'sakura_front' ? '#ff7aa8' : '#ffa6c9';
    pctx.beginPath();
    pctx.ellipse(0, 0, PETAL_REF_SIZE, PETAL_REF_SIZE * 0.52, 0, 0, Math.PI * 2);
    pctx.fill();
  } else if (key === 'cyber_cyan' || key === 'cyber_violet') {
    const isCyan = key === 'cyber_cyan';
    drawHalo(
      isCyan ? 'rgba(56, 189, 248, 0.55)' : 'rgba(192, 132, 252, 0.55)',
      isCyan ? 'rgba(56, 189, 248, 0.16)' : 'rgba(192, 132, 252, 0.16)',
      24
    );
    pctx.fillStyle = isCyan ? '#38bdf8' : '#c084fc';
    pctx.beginPath();
    pctx.moveTo(0, -PETAL_REF_SIZE * 0.52);
    pctx.lineTo(PETAL_REF_SIZE * 0.42, 0);
    pctx.lineTo(0, PETAL_REF_SIZE * 0.52);
    pctx.lineTo(-PETAL_REF_SIZE * 0.42, 0);
    pctx.closePath();
    pctx.fill();
  } else if (key === 'golden_feather') {
    drawHalo('rgba(245, 158, 11, 0.52)', 'rgba(245, 158, 11, 0.14)', 25);
    pctx.fillStyle = '#fde047';
    pctx.beginPath();
    pctx.ellipse(0, 0, PETAL_REF_SIZE * 1.05, PETAL_REF_SIZE * 0.28, 0, 0, Math.PI * 2);
    pctx.fill();
  } else if (key === 'sun_mote') {
    drawHalo('rgba(245, 158, 11, 0.62)', 'rgba(245, 158, 11, 0.18)', 24);
    pctx.fillStyle = '#fef08a';
    pctx.beginPath();
    pctx.arc(0, 0, PETAL_REF_SIZE * 0.36, 0, Math.PI * 2);
    pctx.fill();
  } else {
    drawHalo('rgba(42, 216, 255, 0.55)', 'rgba(42, 216, 255, 0.16)', 22);
    pctx.fillStyle = '#7de8ff';
    pctx.beginPath();
    pctx.arc(0, 0, PETAL_REF_SIZE * 0.34, 0, Math.PI * 2);
    pctx.fill();
  }

  return canvas;
}

export class StageRenderer {
  private stageId: StageId;
  private cache: StageAssetCacheEntry;
  private moonGlowCanvas: HTMLCanvasElement;
  private moonGlowRadius: number;
  private lanternGlowCanvas: HTMLCanvasElement;
  private contactShadowCanvas: HTMLCanvasElement;
  private petalSprites: Record<PetalSpriteKey, HTMLCanvasElement>;

  private petals: AmbientPetal[] = [];
  private tick = 0;

  static preload(stageId: StageId): void {
    const entry = getOrCreateCacheEntry(stageId);
    void entry.loadingPromise?.then(() => {
      bakeFloorCache(stageId, entry);
    });
  }

  constructor(stageId: StageId = 'shrine') {
    this.stageId = stageId;
    this.cache = getOrCreateCacheEntry(stageId);
    bakeFloorCache(stageId, this.cache);

    const moon = createMoonGlowCanvas(stageId);
    this.moonGlowCanvas = moon.canvas;
    this.moonGlowRadius = moon.radius;
    this.lanternGlowCanvas = createLanternGlowCanvas(stageId);
    this.contactShadowCanvas = createContactShadowCanvas();
    this.petalSprites = {
      sakura_mid: bakePetalSprite('sakura_mid'),
      sakura_front: bakePetalSprite('sakura_front'),
      astral: bakePetalSprite('astral'),
      cyber_cyan: bakePetalSprite('cyber_cyan'),
      cyber_violet: bakePetalSprite('cyber_violet'),
      golden_feather: bakePetalSprite('golden_feather'),
      sun_mote: bakePetalSprite('sun_mote'),
    };

    const cfg = STAGES[stageId];
    const isCyber = cfg.particleTheme === 'cyber';
    const isGolden = cfg.particleTheme === 'golden';
    for (let i = 0; i < 54; i++) {
      this.petals.push({
        x: Math.random() * STAGE_WIDTH,
        y: Math.random() * (GROUND_Y + 120),
        vx: isCyber
          ? (i % 2 === 0 ? 0.5 : -0.5) * (0.6 + Math.random())
          : isGolden
          ? 0.9 + Math.random() * 1.4
          : -1.4 - Math.random() * 2.2,
        vy: isCyber ? -(0.8 + Math.random() * 1.4) : isGolden ? 0.7 + Math.random() * 1.1 : 1.1 + Math.random() * 1.9,
        size: 7 + Math.random() * 11,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.08,
        depth: i < 36 ? 0.65 : 1.32,
        hue: isCyber
          ? i % 3 === 0
            ? 'cyber_violet'
            : 'cyber_cyan'
          : isGolden
          ? i % 3 === 0
            ? 'sun_mote'
            : 'golden_feather'
          : i % 4 === 0
          ? 'astral'
          : 'sakura',
      });
    }
  }

  get isReady(): boolean {
    return this.cache.loadedCount >= 3;
  }

  update(): void {
    this.tick++;
    const theme = STAGES[this.stageId].particleTheme;
    const isCyber = theme === 'cyber';
    const isGolden = theme === 'golden';
    for (const p of this.petals) {
      p.x += p.vx * p.depth + Math.sin(this.tick * 0.03 + p.y * 0.01) * (isCyber ? 0.35 : 0.7);
      p.y += p.vy * p.depth;
      p.rot += p.vRot;
      if (isCyber) {
        if (p.y < -50) {
          p.y = GROUND_Y + 140;
          p.x = Math.random() * STAGE_WIDTH;
        }
      } else {
        if (p.y > GROUND_Y + 150) {
          p.y = -40;
          p.x = Math.random() * (STAGE_WIDTH + 300) - (isGolden ? 200 : 0);
        }
        if (p.x < -80) {
          p.x = STAGE_WIDTH + 80;
        } else if (p.x > STAGE_WIDTH + 80) {
          p.x = -80;
        }
      }
    }
  }

  renderBackground(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    superFreezeFrames: number,
    superColor: string
  ): void {
    const camOffset = camera.x - STAGE_WIDTH * 0.5;
    const camYOffset = camera.y - (GROUND_Y - 265);
    const skyReady = isSourceReady(this.cache.skySrc);

    ctx.save();
    if (!skyReady) {
      ctx.fillStyle = '#090918';
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    // 1. Far Sky Layer (Screen-space 0.14x parallax, overscanned for high-jump lift & shake safety)
    if (skyReady && this.cache.skySrc) {
      const overscan = 1.28;
      const drawW = LOGICAL_WIDTH * overscan;
      const drawH = LOGICAL_HEIGHT * overscan;
      const sx = (LOGICAL_WIDTH - drawW) * 0.5 - camOffset * 0.12 + camera.shakeOffsetX * 0.15;
      const sy = (LOGICAL_HEIGHT - drawH) * 0.5 - camYOffset * 0.12 + camera.shakeOffsetY * 0.15;
      ctx.drawImage(this.cache.skySrc, sx, sy, drawW, drawH);

      // Pulsing Crimson Moon / Orbital Ring / Golden Halo atmospheric bloom (bounded pre-baked sprite)
      const moonX = sx + drawW * 0.5;
      const moonY = sy + drawH * (this.stageId === 'skybridge' ? 0.32 : this.stageId === 'sanctum' ? 0.24 : 0.25);
      const pulse = 0.24 + Math.sin(this.tick * 0.035) * 0.05;
      const r = this.moonGlowRadius;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = pulse;
      ctx.drawImage(this.moonGlowCanvas, moonX - r, moonY - r, r * 2, r * 2);
      ctx.restore();
    }

    // 2. Midground Architecture (0.42x parallax)
    if (isSourceReady(this.cache.midSrc) && this.cache.midSrc) {
      const midW = LOGICAL_WIDTH * 1.38;
      const midH = LOGICAL_HEIGHT * 1.16;
      const mx = (LOGICAL_WIDTH - midW) * 0.5 - camOffset * 0.42 + camera.shakeOffsetX * 0.42;
      const my = LOGICAL_HEIGHT - midH - 90 - camYOffset * 0.34 + camera.shakeOffsetY * 0.35;
      ctx.drawImage(this.cache.midSrc, mx, my, midW, midH);

      // Soft ambient glow behind midground pillars/lanterns (bounded pre-baked sprite)
      const glowAlpha = 0.18 + Math.sin(this.tick * 0.06) * 0.05;
      const lx = mx + midW * 0.5;
      const ly = my + midH * 0.72;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = glowAlpha;
      ctx.drawImage(this.lanternGlowCanvas, lx - 290, ly - 290, 580, 580);
      ctx.restore();
    }

    // Super Flash dramatic background veil + radial anime speedlines (batched into 4 strokes)
    if (superFreezeFrames > 0) {
      ctx.fillStyle = 'rgba(4, 6, 22, 0.78)';
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      ctx.save();
      ctx.translate(LOGICAL_WIDTH * 0.5, LOGICAL_HEIGHT * 0.5);
      ctx.globalCompositeOperation = 'lighter';
      const lineCount = 46;
      const outerR = 1280;
      const groups: { color: string; lineWidth: number; alpha: number; mod3: boolean; mod2: number }[] = [
        { color: '#ffffff', lineWidth: 4, alpha: 0.46, mod3: true, mod2: 0 },
        { color: '#ffffff', lineWidth: 2, alpha: 0.46, mod3: true, mod2: 1 },
        { color: superColor, lineWidth: 4, alpha: 0.42, mod3: false, mod2: 0 },
        { color: superColor, lineWidth: 2, alpha: 0.42, mod3: false, mod2: 1 },
      ];
      for (const grp of groups) {
        ctx.strokeStyle = grp.color;
        ctx.lineWidth = grp.lineWidth;
        ctx.globalAlpha = grp.alpha;
        ctx.beginPath();
        for (let i = 0; i < lineCount; i++) {
          if ((i % 3 === 0) !== grp.mod3 || i % 2 !== grp.mod2) continue;
          const angle = (Math.PI * 2 * i) / lineCount + this.tick * 0.04;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const innerR = 260 + ((i * 37 + this.tick * 19) % 180);
          ctx.moveTo(cos * innerR, sin * innerR);
          ctx.lineTo(cos * outerR, sin * outerR);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  renderWorldFloorAndReflections(
    ctx: CanvasRenderingContext2D,
    fighters: Fighter[],
    renderReflectionFn: (ctx: CanvasRenderingContext2D, fighter: Fighter) => void,
    viewBounds?: ViewBounds
  ): void {
    // 1. Pre-baked perspective-projected shrine stone floor (single clipped drawImage!)
    const floorCanvas = bakeFloorCache(this.stageId, this.cache);
    const visLeft = viewBounds
      ? Math.max(FLOOR_CACHE_MIN_X, Math.floor(viewBounds.left - 48))
      : FLOOR_CACHE_MIN_X;
    const visRight = viewBounds
      ? Math.min(FLOOR_CACHE_MIN_X + FLOOR_CACHE_W, Math.ceil(viewBounds.right + 48))
      : FLOOR_CACHE_MIN_X + FLOOR_CACHE_W;
    const visW = visRight - visLeft;
    if (visW > 0) {
      ctx.drawImage(
        floorCanvas,
        visLeft - FLOOR_CACHE_MIN_X,
        0,
        visW,
        FLOOR_CACHE_H,
        visLeft,
        FLOOR_CACHE_MIN_Y,
        visW,
        FLOOR_CACHE_H
      );
    }

    // 2. Wet-stone subtle mirrored fighter reflections
    ctx.save();
    ctx.beginPath();
    ctx.rect(-300, GROUND_Y - 10, STAGE_WIDTH + 600, 360);
    ctx.clip();
    for (const f of fighters) {
      ctx.save();
      ctx.globalAlpha = 0.17;
      ctx.translate(0, GROUND_Y * 2 + 12);
      ctx.scale(1, -0.45);
      renderReflectionFn(ctx, f);
      ctx.restore();
    }
    ctx.restore();

    // 3. Soft ground contact shadows (pre-baked radial ellipse)
    ctx.save();
    for (const f of fighters) {
      const airHeight = Math.max(0, GROUND_Y - f.y);
      const isDown = (f.state === 'knockdown' || f.state === 'ko') && f.isGrounded;
      const isLowWeight =
        f.state === 'crouch' ||
        f.state === 'block_low' ||
        f.state === 'jumpsquat' ||
        f.state === 'land' ||
        f.state === 'dash_brake';
      const weightBoost = isDown ? 1.45 : isLowWeight ? 1.15 : 1.0;
      const airRatio = Math.max(0.32, 1 - airHeight / 780);
      const shadowScale = airRatio * weightBoost;
      const alphaCore = (isLowWeight || isDown ? 0.84 : 0.74) * airRatio;
      const hw = 132 * shadowScale;
      const hh = 30 * shadowScale;
      ctx.globalAlpha = alphaCore;
      ctx.drawImage(this.contactShadowCanvas, f.x - hw, GROUND_Y + 4 - hh, hw * 2, hh * 2);
    }
    ctx.restore();
  }

  renderAmbientPetals(ctx: CanvasRenderingContext2D, layer: 'mid' | 'front', viewBounds?: ViewBounds): void {
    const isFrontLayer = layer === 'front';
    const margin = 64;
    const minX = viewBounds ? viewBounds.left - margin : -Infinity;
    const maxX = viewBounds ? viewBounds.right + margin : Infinity;
    const minY = viewBounds ? viewBounds.top - margin : -Infinity;
    const maxY = viewBounds ? viewBounds.bottom + margin : Infinity;
    const alpha = isFrontLayer ? 0.62 : 0.78;
    const baseDrawSize = PETAL_SPRITE_SIZE / PETAL_REF_SIZE;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Pass 1: opaque sakura petals (source-over)
    for (const p of this.petals) {
      if ((p.depth > 1.0) !== isFrontLayer) continue;
      if (p.hue !== 'sakura') continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const sprite = isFrontLayer ? this.petalSprites.sakura_front : this.petalSprites.sakura_mid;
      const drawSize = p.size * baseDrawSize;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
    }

    // Pass 2: additive glowing particles (single composite switch)
    let switchedLighter = false;
    for (const p of this.petals) {
      if ((p.depth > 1.0) !== isFrontLayer) continue;
      if (p.hue === 'sakura') continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      if (!switchedLighter) {
        ctx.globalCompositeOperation = 'lighter';
        switchedLighter = true;
      }
      const sprite = this.petalSprites[p.hue];
      const drawSize = p.size * baseDrawSize;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
    }

    ctx.restore();
  }
}
