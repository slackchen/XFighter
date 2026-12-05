import { CHARACTER_ORDER } from './CharacterData';
import { MAX_TENSION } from './constants';
import type { Fighter } from './Fighter';
import type { CharacterId, PaletteSlot, SpritePoseKey } from './types';

interface SpriteMetaEntry {
  file: string;
  fileP2: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
}

type SpriteSource = ImageBitmap | HTMLImageElement;

type CharacterSpriteSet = {
  meta: Record<string, SpriteMetaEntry>;
  p1: Record<string, SpriteSource>;
  p2: Record<string, SpriteSource>;
  metaPromise: Promise<Record<string, SpriteMetaEntry>> | null;
  p1Promise: Promise<void> | null;
  p2Promise: Promise<void> | null;
  cutinPromise: Promise<void> | null;
  p1Ready: boolean;
  p2Ready: boolean;
};

export interface FighterRenderSlot {
  charId: CharacterId;
  palette: PaletteSlot;
}

const MAX_TINTED_CACHE_SIZE = 96;

const sharedSets: Record<CharacterId, CharacterSpriteSet> = {
  rin: createEmptySet(),
  lia: createEmptySet(),
  enka: createEmptySet(),
  kirisame: createEmptySet(),
  shione: createEmptySet(),
  serena: createEmptySet(),
};

const tintedCache = new Map<string, HTMLCanvasElement>();

function createEmptySet(): CharacterSpriteSet {
  return {
    meta: {},
    p1: {},
    p2: {},
    metaPromise: null,
    p1Promise: null,
    p2Promise: null,
    cutinPromise: null,
    p1Ready: false,
    p2Ready: false,
  };
}

function isSpriteReady(src: SpriteSource | undefined): src is SpriteSource {
  if (!src) return false;
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
    return src.complete && src.naturalWidth > 0;
  }
  return src.width > 0 && src.height > 0;
}

function loadDecodedImage(src: string): Promise<SpriteSource | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = async () => {
      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await createImageBitmap(img);
          resolve(bmp);
          return;
        } catch {
          // Fallback to HTMLImageElement
        }
      }
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadCharacterMeta(charId: CharacterId): Promise<Record<string, SpriteMetaEntry>> {
  const set = sharedSets[charId];
  if (set.metaPromise) return set.metaPromise;
  const base = `/assets/images/${charId}_sprites`;
  set.metaPromise = fetch(`${base}/meta.json`)
    .then((res) => res.json() as Promise<Record<string, SpriteMetaEntry>>)
    .then((meta) => {
      set.meta = meta;
      return meta;
    })
    .catch(() => set.meta);
  return set.metaPromise;
}

function loadCharacterSprites(charId: CharacterId, needP1 = true, needP2 = true): Promise<void> {
  const set = sharedSets[charId];
  const base = `/assets/images/${charId}_sprites`;
  const jobs: Promise<void>[] = [];

  if (!set.cutinPromise) {
    set.cutinPromise = loadDecodedImage(`/assets/images/${charId}_cutin.png`).then(() => undefined);
  }
  jobs.push(set.cutinPromise);

  if (needP1) {
    if (!set.p1Promise) {
      set.p1Promise = loadCharacterMeta(charId).then(async (meta) => {
        await Promise.all(
          Object.entries(meta).map(async ([pose, entry]) => {
            const src = await loadDecodedImage(`${base}/${entry.file}`);
            if (src) set.p1[pose] = src;
          })
        );
        set.p1Ready = true;
      });
    }
    jobs.push(set.p1Promise);
  }

  if (needP2) {
    if (!set.p2Promise) {
      set.p2Promise = loadCharacterMeta(charId).then(async (meta) => {
        await Promise.all(
          Object.entries(meta).map(async ([pose, entry]) => {
            const src = await loadDecodedImage(`${base}/${entry.fileP2}`);
            if (src) set.p2[pose] = src;
          })
        );
        set.p2Ready = true;
      });
    }
    jobs.push(set.p2Promise);
  }

  return Promise.all(jobs).then(() => undefined);
}

function getTintedCanvas(
  charId: CharacterId,
  palette: PaletteSlot,
  resolvedPose: string,
  img: SpriteSource,
  meta: SpriteMetaEntry,
  tint: string
): HTMLCanvasElement | null {
  const key = `${charId}|${palette}|${resolvedPose}|${tint}`;
  const cached = tintedCache.get(key);
  if (cached) {
    // Refresh LRU position
    tintedCache.delete(key);
    tintedCache.set(key, cached);
    return cached;
  }

  const tw = Math.max(32, Math.ceil(meta.width * 0.5));
  const th = Math.max(32, Math.ceil(meta.height * 0.5));
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const tc = canvas.getContext('2d');
  if (!tc) return null;

  tc.globalCompositeOperation = 'source-over';
  tc.drawImage(img, 0, 0, tw, th);
  tc.globalCompositeOperation = 'source-in';
  tc.fillStyle = tint;
  tc.fillRect(0, 0, tw, th);
  tc.globalCompositeOperation = 'source-over';

  if (tintedCache.size >= MAX_TINTED_CACHE_SIZE) {
    const oldestKey = tintedCache.keys().next().value;
    if (oldestKey !== undefined) {
      tintedCache.delete(oldestKey);
    }
  }
  tintedCache.set(key, canvas);
  return canvas;
}

export class FighterRenderer {
  private requiredSlots: { charId: CharacterId; needP1: boolean; needP2: boolean }[] = [];
  private tick = 0;

  static preload(charsToLoad: CharacterId[] = CHARACTER_ORDER, activeSlots?: FighterRenderSlot[]): void {
    const uniqueChars = Array.from(new Set(charsToLoad));
    for (const cid of uniqueChars) {
      let needP1 = true;
      let needP2 = true;
      if (activeSlots && activeSlots.length > 0) {
        const matching = activeSlots.filter((s) => s.charId === cid);
        if (matching.length > 0) {
          needP1 = matching.some((s) => s.palette === 1);
          needP2 = matching.some((s) => s.palette === 2);
        }
      }
      void loadCharacterSprites(cid, needP1, needP2);
    }
  }

  constructor(charsToLoad: CharacterId[] = CHARACTER_ORDER, activeSlots?: FighterRenderSlot[]) {
    const uniqueChars = Array.from(new Set(charsToLoad));
    for (const cid of uniqueChars) {
      let needP1 = true;
      let needP2 = true;
      if (activeSlots && activeSlots.length > 0) {
        const matching = activeSlots.filter((s) => s.charId === cid);
        if (matching.length > 0) {
          needP1 = matching.some((s) => s.palette === 1);
          needP2 = matching.some((s) => s.palette === 2);
        }
      }
      this.requiredSlots.push({ charId: cid, needP1, needP2 });
      void loadCharacterSprites(cid, needP1, needP2);
    }
  }

  get isReady(): boolean {
    return this.requiredSlots.every((req) => {
      const set = sharedSets[req.charId];
      return (!req.needP1 || set.p1Ready) && (!req.needP2 || set.p2Ready);
    });
  }

  private getSprite(charId: CharacterId, palette: PaletteSlot, pose: SpritePoseKey): {
    img: SpriteSource | undefined;
    meta: SpriteMetaEntry | undefined;
    resolvedPose: string;
  } {
    const set = sharedSets[charId];
    const bank = palette === 2 ? set.p2 : set.p1;
    const fallbackPose = 'stance';
    const hasExact = Boolean(bank[pose] && set.meta[pose]);
    const resolvedPose = hasExact ? pose : fallbackPose;
    const img = bank[resolvedPose];
    const meta = set.meta[resolvedPose];
    return { img, meta, resolvedPose };
  }

  updateTick(): void {
    this.tick++;
  }

  renderReflection(ctx: CanvasRenderingContext2D, f: Fighter): void {
    const pose = f.getActivePose();
    const { img, meta } = this.getSprite(f.charId, f.palette, pose);
    if (!isSpriteReady(img) || !meta) return;

    const drawX = f.x + f.hitShakeX + f.facing * f.attackLungeX;
    ctx.save();
    ctx.translate(drawX, f.y);
    ctx.scale(f.facing * f.squashX, f.squashY);
    if (Math.abs(f.visualRotation) > 0.002) {
      ctx.translate(0, -140);
      ctx.rotate(f.visualRotation);
      ctx.translate(0, 140);
    }
    ctx.drawImage(img, -meta.anchorX, -meta.anchorY, meta.width, meta.height);
    ctx.restore();
  }

  renderFighter(ctx: CanvasRenderingContext2D, f: Fighter, showHitboxes = false): void {
    // 1. Afterimage trails (cached half-resolution tinted silhouettes)
    for (const ghost of f.afterimages) {
      const { img, meta, resolvedPose } = this.getSprite(f.charId, f.palette, ghost.pose);
      if (!isSpriteReady(img) || !meta) continue;
      this.drawTintedGhost(
        ctx,
        f.charId,
        f.palette,
        resolvedPose,
        img,
        meta,
        ghost.x,
        ghost.y,
        ghost.facing,
        ghost.scaleX,
        ghost.scaleY,
        ghost.rotation,
        ghost.tint,
        ghost.alpha * 0.65
      );
    }

    // 2. Main sprite pinned directly at physical foot position f.y
    const pose = f.getActivePose();
    const { img, meta, resolvedPose } = this.getSprite(f.charId, f.palette, pose);
    if (!isSpriteReady(img) || !meta) return;

    const drawX = f.x + f.hitShakeX + f.facing * f.attackLungeX;
    const sx = f.squashX;
    const victoryBreath = f.state === 'victory' ? 1 + Math.sin(this.tick * 0.09) * 0.008 : 1;
    const sy = f.squashY * victoryBreath;
    const blinkAlpha = f.invulnFrames > 0 && f.state === 'wakeup' && Math.floor(this.tick / 2) % 2 === 0 ? 0.65 : 1;

    ctx.save();
    ctx.translate(drawX, f.y);
    if (blinkAlpha < 1) {
      ctx.globalAlpha = blinkAlpha;
    }

    if (f.tension >= MAX_TENSION) {
      ctx.shadowColor = f.accentColor;
      ctx.shadowBlur = 18 + Math.sin(this.tick * 0.2) * 8;
    }

    ctx.scale(f.facing * sx, sy);

    if (Math.abs(f.visualRotation) > 0.002) {
      // Rotate around hips/center-of-mass (~145px above foot anchor)
      ctx.translate(0, -145);
      ctx.rotate(f.visualRotation);
      ctx.translate(0, 145);
    }

    ctx.drawImage(img, -meta.anchorX, -meta.anchorY, meta.width, meta.height);
    ctx.restore();

    // 3. Two-stage ArcSys Hit Flash overlay: crisp white impact -> crimson pain flash
    if (f.hitFlashFrames > 0) {
      const isInitialImpact = f.hitFlashFrames >= 4;
      const flashColor = isInitialImpact ? '#ffffff' : '#ff2e58';
      const flashAlpha = isInitialImpact ? 0.85 : 0.48 * (f.hitFlashFrames / 3);
      this.drawTintedGhost(
        ctx,
        f.charId,
        f.palette,
        resolvedPose,
        img,
        meta,
        drawX,
        f.y,
        f.facing,
        sx,
        sy,
        f.visualRotation,
        flashColor,
        flashAlpha
      );
    }

    // 4. Optional Training Mode Hitbox / Hurtbox Overlay
    if (showHitboxes) {
      const push = f.getPushbox();
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(push.x, push.y, push.w, push.h);

      const hurt = f.getHurtbox();
      if (hurt) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.20)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.fillRect(hurt.x, hurt.y, hurt.w, hurt.h);
        ctx.strokeRect(hurt.x, hurt.y, hurt.w, hurt.h);
      }

      const hit = f.getActiveHitbox();
      if (hit) {
        ctx.fillStyle = 'rgba(244, 63, 94, 0.30)';
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.98)';
        ctx.fillRect(hit.x, hit.y, hit.w, hit.h);
        ctx.strokeRect(hit.x, hit.y, hit.w, hit.h);
      }
      ctx.restore();
    }
  }

  private drawTintedGhost(
    ctx: CanvasRenderingContext2D,
    charId: CharacterId,
    palette: PaletteSlot,
    resolvedPose: string,
    img: SpriteSource,
    meta: SpriteMetaEntry,
    x: number,
    y: number,
    facing: 1 | -1,
    scaleX: number,
    scaleY: number,
    rotation: number,
    tint: string,
    alpha: number
  ): void {
    const tinted = getTintedCanvas(charId, palette, resolvedPose, img, meta, tint);
    if (!tinted) return;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.scale(facing * scaleX, scaleY);
    if (Math.abs(rotation) > 0.002) {
      ctx.translate(0, -145);
      ctx.rotate(rotation);
      ctx.translate(0, 145);
    }
    ctx.drawImage(tinted, -meta.anchorX, -meta.anchorY, meta.width, meta.height);
    ctx.restore();
  }
}
