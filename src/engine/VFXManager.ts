import { CHARACTERS } from './CharacterData';
import type { Fighter } from './Fighter';
import type { CharacterId, MoveVfxSpec, Projectile } from './types';

interface SlashArcEffect {
  ownerSlot?: 1 | 2;
  localOffsetX: number;
  localOffsetY: number;
  x: number;
  y: number;
  facing: 1 | -1;
  radiusX: number;
  radiusY: number;
  startAngle: number;
  endAngle: number;
  color: string;
  thickness: number;
  age: number;
  maxAge: number;
}

interface ThrustBeamEffect {
  ownerSlot?: 1 | 2;
  localOffsetX: number;
  localOffsetY: number;
  x: number;
  y: number;
  facing: 1 | -1;
  length: number;
  width: number;
  angle: number;
  spiralRings: boolean;
  color: string;
  age: number;
  maxAge: number;
}

interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  scaleY: number;
  rotation: number;
  color: string;
  age: number;
  maxAge: number;
  lineWidth: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  kind: 'shard' | 'petal' | 'crystal' | 'ember' | 'spark_bolt' | 'frost_flake' | 'holy_feather' | 'dust' | 'streak';
  rot: number;
  vRot: number;
  age: number;
  maxAge: number;
}

interface GroundCrack {
  x: number;
  y: number;
  lines: { dx1: number; dy1: number; dx2: number; dy2: number }[];
  age: number;
  maxAge: number;
}

interface GuardBarrierEffect {
  x: number;
  y: number;
  facing: 1 | -1;
  color: string;
  age: number;
  maxAge: number;
}

interface SuperSpectacle {
  charId: CharacterId;
  color: string;
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  facing: 1 | -1;
  age: number;
  maxAge: number;
  slashLines: { x1: number; y1: number; x2: number; y2: number; delay: number; width: number }[];
}

const MAX_PARTICLES = 160;
const MAX_GLOW_CACHE_SIZE = 48;

function bakeDustSprite(): HTMLCanvasElement {
  const size = 64;
  const half = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const dctx = canvas.getContext('2d');
  if (dctx) {
    const g = dctx.createRadialGradient(half, half, 1, half, half, half);
    g.addColorStop(0, 'rgba(226, 232, 248, 0.85)');
    g.addColorStop(0.55, 'rgba(180, 195, 230, 0.35)');
    g.addColorStop(1, 'rgba(140, 160, 210, 0)');
    dctx.fillStyle = g;
    dctx.fillRect(0, 0, size, size);
  }
  return canvas;
}

export class VFXManager {
  private slashes: SlashArcEffect[] = [];
  private beams: ThrustBeamEffect[] = [];
  private rings: ShockwaveRing[] = [];
  private particles: SparkParticle[] = [];
  private cracks: GroundCrack[] = [];
  private guards: GuardBarrierEffect[] = [];
  private spectacles: SuperSpectacle[] = [];
  private dustSprite: HTMLCanvasElement;
  private glowSprites = new Map<string, HTMLCanvasElement>();

  impactFrameTimer = 0;

  constructor() {
    this.dustSprite = bakeDustSprite();
  }

  private getGlowSprite(color: string): HTMLCanvasElement {
    const cached = this.glowSprites.get(color);
    if (cached) {
      this.glowSprites.delete(color);
      this.glowSprites.set(color, cached);
      return cached;
    }

    const size = 64;
    const half = size * 0.5;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const gctx = canvas.getContext('2d');
    if (gctx) {
      const grad = gctx.createRadialGradient(half, half, 1, half, half, half);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.35)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, size, size);
      gctx.globalCompositeOperation = 'source-in';
      gctx.fillStyle = color;
      gctx.fillRect(0, 0, size, size);
      gctx.globalCompositeOperation = 'source-over';
    }

    if (this.glowSprites.size >= MAX_GLOW_CACHE_SIZE) {
      const oldestKey = this.glowSprites.keys().next().value;
      if (oldestKey !== undefined) {
        this.glowSprites.delete(oldestKey);
      }
    }
    this.glowSprites.set(color, canvas);
    return canvas;
  }

  clear(): void {
    this.slashes = [];
    this.beams = [];
    this.rings = [];
    this.particles = [];
    this.cracks = [];
    this.guards = [];
    this.spectacles = [];
    this.impactFrameTimer = 0;
  }

  triggerImpactFrame(frames = 2): void {
    this.impactFrameTimer = Math.max(this.impactFrameTimer, frames);
  }

  spawnMoveVfx(
    fighterX: number,
    fighterY: number,
    facing: 1 | -1,
    vfx?: MoveVfxSpec,
    colorOverride?: string,
    ownerSlot?: 1 | 2,
    scale = 1.0
  ): void {
    if (!vfx) return;
    if (vfx.slashArc) {
      const s = vfx.slashArc;
      this.slashes.push({
        ownerSlot: s.trackOwner ? ownerSlot : undefined,
        localOffsetX: s.offsetX,
        localOffsetY: s.offsetY,
        x: fighterX + facing * s.offsetX,
        y: fighterY + s.offsetY,
        facing,
        radiusX: s.radiusX * scale,
        radiusY: s.radiusY * scale,
        startAngle: s.startAngle,
        endAngle: s.endAngle,
        color: colorOverride ?? s.color,
        thickness: s.thickness * scale,
        age: 0,
        maxAge: 13,
      });
    }
    if (vfx.thrustBeam) {
      const b = vfx.thrustBeam;
      this.beams.push({
        ownerSlot: b.trackOwner ? ownerSlot : undefined,
        localOffsetX: b.offsetX,
        localOffsetY: b.offsetY,
        x: fighterX + facing * b.offsetX,
        y: fighterY + b.offsetY,
        facing,
        length: b.length * scale,
        width: b.width * scale,
        angle: b.angle ?? 0,
        spiralRings: Boolean(b.spiralRings),
        color: colorOverride ?? b.color,
        age: 0,
        maxAge: 14,
      });
    }
    if (vfx.groundBurst) {
      const gb = vfx.groundBurst;
      this.spawnGroundBurst(
        fighterX + facing * gb.offsetX,
        fighterY + gb.offsetY,
        gb.radius * scale,
        colorOverride ?? gb.color
      );
    }
  }

  spawnGroundBurst(x: number, y: number, radius: number, color: string): void {
    this.rings.push({
      x,
      y: y - 4,
      radius: Math.max(18, radius * 0.2),
      maxRadius: radius,
      scaleY: 0.34,
      rotation: 0,
      color,
      age: 0,
      maxAge: 16,
      lineWidth: 10,
    });
    this.rings.push({
      x,
      y: y - 4,
      radius: 10,
      maxRadius: radius * 0.72,
      scaleY: 0.34,
      rotation: 0,
      color: '#ffffff',
      age: 0,
      maxAge: 12,
      lineWidth: 5,
    });
    this.spawnGroundImpact(x, y, color);
  }

  spawnTeleportBurst(x: number, y: number, color: string): void {
    for (let k = 0; k < 2; k++) {
      this.rings.push({
        x,
        y,
        radius: 14,
        maxRadius: k === 0 ? 150 : 95,
        scaleY: 1.55,
        rotation: 0,
        color: k === 0 ? color : '#ffffff',
        age: 0,
        maxAge: 14,
        lineWidth: k === 0 ? 7 : 4,
      });
    }
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12;
      const spd = 6 + Math.random() * 11;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 40,
        y: y + (Math.random() - 0.5) * 140,
        vx: Math.cos(ang) * spd * 0.75,
        vy: Math.sin(ang) * spd - 1.5,
        size: 12 + Math.random() * 14,
        color: i % 3 === 0 ? '#38bdf8' : color,
        kind: i % 2 === 0 ? 'spark_bolt' : 'streak',
        rot: ang,
        vRot: 0,
        age: 0,
        maxAge: 13,
      });
    }
  }

  spawnAirDashBurst(x: number, y: number, dir: 1 | -1, color: string): void {
    // Crisp aerodynamic sonic shock ring perpendicular to dash vector
    this.rings.push({
      x: x - dir * 30,
      y,
      radius: 18,
      maxRadius: 135,
      scaleY: 1.0,
      rotation: 0,
      color,
      age: 0,
      maxAge: 14,
      lineWidth: 9,
    });
    this.rings.push({
      x: x - dir * 24,
      y,
      radius: 10,
      maxRadius: 90,
      scaleY: 1.0,
      rotation: 0,
      color: '#ffffff',
      age: 0,
      maxAge: 11,
      lineWidth: 5,
    });
    for (let i = 0; i < 12; i++) {
      this.particles.push({
        x: x - dir * (10 + Math.random() * 65),
        y: y + (Math.random() - 0.5) * 140,
        vx: -dir * (10 + Math.random() * 14),
        vy: (Math.random() - 0.5) * 2.2,
        size: 32 + Math.random() * 38,
        color: i % 3 === 0 ? '#ffffff' : color,
        kind: 'streak',
        rot: 0,
        vRot: 0,
        age: 0,
        maxAge: 12 + Math.floor(Math.random() * 6),
      });
    }
  }

  spawnGroundImpact(x: number, y: number, color = '#cbd5e1'): void {
    // Expanding horizontal ground shockwave ellipse
    this.rings.push({
      x,
      y: y - 4,
      radius: 26,
      maxRadius: 210,
      scaleY: 0.28,
      rotation: 0,
      color,
      age: 0,
      maxAge: 16,
      lineWidth: 8,
    });
    // Ground fissure crack lines radiating from impact point
    const lines = [];
    for (let i = 0; i < 7; i++) {
      const ang = (Math.PI * i) / 6 + (Math.random() - 0.5) * 0.2;
      const len = 55 + Math.random() * 65;
      lines.push({
        dx1: Math.cos(ang) * 10,
        dy1: Math.sin(ang) * 3,
        dx2: Math.cos(ang) * len,
        dy2: (Math.random() - 0.35) * 22,
      });
    }
    this.cracks.push({ x, y: y - 2, lines, age: 0, maxAge: 38 });
    this.spawnDust(x, y, 0, 12);
  }

  spawnHitSpark(
    x: number,
    y: number,
    color: string,
    strength: 'light' | 'medium' | 'heavy' | 'super',
    charId: CharacterId
  ): void {
    const count = strength === 'super' ? 28 : strength === 'heavy' ? 20 : strength === 'medium' ? 13 : 8;
    const maxR = strength === 'super' ? 230 : strength === 'heavy' ? 175 : strength === 'medium' ? 120 : 80;
    this.rings.push({
      x,
      y,
      radius: 18,
      maxRadius: maxR,
      scaleY: 1.0,
      rotation: 0,
      color,
      age: 0,
      maxAge: strength === 'heavy' || strength === 'super' ? 18 : 12,
      lineWidth: strength === 'heavy' || strength === 'super' ? 12 : 7,
    });
    if (strength === 'heavy' || strength === 'super') {
      this.rings.push({
        x,
        y,
        radius: 8,
        maxRadius: maxR * 0.65,
        scaleY: 1.0,
        rotation: 0,
        color: '#ffffff',
        age: 0,
        maxAge: 14,
        lineWidth: 6,
      });
    }

    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = (strength === 'heavy' || strength === 'super' ? 9 : 6) + Math.random() * 14;
      const hitParticle = CHARACTERS[charId].hitParticle;
      const kind: SparkParticle['kind'] = i % 3 === 0 ? hitParticle : 'shard';
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 10 + Math.random() * 16,
        color: i % 4 === 0 ? '#ffffff' : color,
        kind,
        rot: ang,
        vRot: (Math.random() - 0.5) * 0.35,
        age: 0,
        maxAge: 14 + Math.floor(Math.random() * 14),
      });
    }
  }

  spawnHitRecoilBurst(
    x: number,
    y: number,
    knockDir: 1 | -1,
    strength: 'light' | 'medium' | 'heavy' | 'super',
    color: string
  ): void {
    const streakCount = strength === 'super' ? 14 : strength === 'heavy' ? 10 : strength === 'medium' ? 7 : 4;
    const baseAngle = knockDir === 1 ? 0 : Math.PI;
    for (let i = 0; i < streakCount; i++) {
      const ang = baseAngle + (Math.random() - 0.5) * 0.96;
      const spd = (strength === 'heavy' || strength === 'super' ? 15 : 10) + Math.random() * 11;
      const isStreak = i % 2 === 0;
      this.particles.push({
        x: x + knockDir * (12 + Math.random() * 24),
        y: y + (Math.random() - 0.5) * 110,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 1.2,
        size: isStreak ? 22 + Math.random() * 26 : 8 + Math.random() * 9,
        color: i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#ff4d6d' : color,
        kind: isStreak ? 'streak' : 'shard',
        rot: ang,
        vRot: isStreak ? 0 : (Math.random() - 0.5) * 0.3,
        age: 0,
        maxAge: (isStreak ? 10 : 14) + Math.floor(Math.random() * 5),
      });
    }
  }

  spawnGuardSpark(x: number, y: number, facing: 1 | -1, color: string): void {
    this.guards.push({ x, y, facing, color, age: 0, maxAge: 14 });
    for (let i = 0; i < 9; i++) {
      const ang = (Math.random() - 0.5) * 2.2 + (facing === 1 ? Math.PI : 0);
      const spd = 5 + Math.random() * 10;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 8 + Math.random() * 10,
        color: i % 2 === 0 ? '#93e5ff' : '#ffffff',
        kind: 'shard',
        rot: ang,
        vRot: 0,
        age: 0,
        maxAge: 12,
      });
    }
  }

  spawnDust(x: number, y: number, dirX: number, count = 6): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 65,
        y: y - 6 - Math.random() * 14,
        vx: dirX * (2.5 + Math.random() * 5.5) + (Math.random() - 0.5) * 4.5,
        vy: -0.6 - Math.random() * 2.4,
        size: 26 + Math.random() * 28,
        color: 'rgba(220, 226, 248, 0.45)',
        kind: 'dust',
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.08,
        age: 0,
        maxAge: 18 + Math.floor(Math.random() * 10),
      });
    }
  }

  spawnSuperSpectacle(
    charId: CharacterId,
    color: string,
    originX: number,
    originY: number,
    targetX: number,
    targetY: number,
    facing: 1 | -1
  ): void {
    const slashLines: SuperSpectacle['slashLines'] = [];
    const spectacleKind = CHARACTERS[charId].superSpectacle;
    if (spectacleKind === 'crimson_moon') {
      const angles = [-0.55, 0.48, -0.22, 0.85, -0.95, 0.15, -0.45];
      for (let i = 0; i < angles.length; i++) {
        const a = angles[i];
        const len = i === angles.length - 1 ? 760 : 520;
        const cx = targetX + (Math.random() - 0.5) * 140;
        const cy = targetY - 190 + (Math.random() - 0.5) * 140;
        slashLines.push({
          x1: cx - Math.cos(a) * len * 0.5,
          y1: cy - Math.sin(a) * len * 0.5,
          x2: cx + Math.cos(a) * len * 0.5,
          y2: cy + Math.sin(a) * len * 0.5,
          delay: i * 5,
          width: i === angles.length - 1 ? 32 : 16,
        });
      }
    } else if (spectacleKind === 'dragon_inferno') {
      const angles = [-0.35, 0.25, -0.78, 0.62, -1.25];
      for (let i = 0; i < angles.length; i++) {
        const a = angles[i];
        const len = i === angles.length - 1 ? 780 : 560;
        const cx = targetX + (i - 2) * 38;
        const cy = targetY - 210 - i * 18;
        slashLines.push({
          x1: cx - Math.cos(a) * len * 0.5,
          y1: cy - Math.sin(a) * len * 0.5,
          x2: cx + Math.cos(a) * len * 0.5,
          y2: cy + Math.sin(a) * len * 0.5,
          delay: i * 6,
          width: i === angles.length - 1 ? 46 : 26,
        });
      }
    } else if (spectacleKind === 'phantom_eclipse') {
      const angles = [-0.62, 0.62, -0.18, 0.92, -1.05, 0.34, -0.42, 0.74, 0.05];
      for (let i = 0; i < angles.length; i++) {
        const a = angles[i];
        const len = i === angles.length - 1 ? 820 : 590;
        const cx = targetX + ((i % 3) - 1) * 65;
        const cy = targetY - 215 + (((i + 1) % 3) - 1) * 55;
        slashLines.push({
          x1: cx - Math.cos(a) * len * 0.5,
          y1: cy - Math.sin(a) * len * 0.5,
          x2: cx + Math.cos(a) * len * 0.5,
          y2: cy + Math.sin(a) * len * 0.5,
          delay: i * 4,
          width: i === angles.length - 1 ? 38 : 15,
        });
      }
    } else if (spectacleKind === 'absolute_zero') {
      const angles = [-0.25, 0.25, -0.75, 0.75, -1.25, 1.25];
      for (let i = 0; i < angles.length; i++) {
        const a = angles[i];
        const len = 680;
        const cx = targetX + (i - 2.5) * 44;
        const cy = targetY - 220;
        slashLines.push({
          x1: cx - Math.cos(a) * len * 0.5,
          y1: cy - Math.sin(a) * len * 0.5,
          x2: cx + Math.cos(a) * len * 0.5,
          y2: cy + Math.sin(a) * len * 0.5,
          delay: i * 5,
          width: i >= 4 ? 34 : 18,
        });
      }
    } else if (spectacleKind === 'valkyrie_judgment') {
      for (let i = 0; i < 6; i++) {
        const lx = targetX + (i - 2.5) * 95;
        slashLines.push({
          x1: lx - facing * 85,
          y1: targetY - 820,
          x2: lx + facing * 20,
          y2: targetY + 30,
          delay: i * 5,
          width: i === 2 || i === 3 ? 42 : 24,
        });
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const lx = targetX + (i - 2) * 105;
        slashLines.push({
          x1: lx - facing * 140,
          y1: targetY - 820,
          x2: lx + facing * 35,
          y2: targetY + 40,
          delay: i * 7,
          width: i === 2 ? 48 : 30,
        });
      }
    }

    this.spectacles.push({
      charId,
      color,
      originX,
      originY,
      targetX,
      targetY,
      facing,
      age: 0,
      maxAge: 46,
      slashLines,
    });
  }

  update(freezeFrame: boolean, fighters?: Fighter[]): void {
    if (this.impactFrameTimer > 0) this.impactFrameTimer--;
    if (freezeFrame) return;

    const findOwner = (slot?: 1 | 2) => (slot && fighters ? fighters.find((f) => f.slot === slot) : undefined);

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      const owner = findOwner(s.ownerSlot);
      if (owner) {
        s.x = owner.x + owner.facing * s.localOffsetX;
        s.y = owner.y + s.localOffsetY;
        s.facing = owner.facing;
      }
      s.age++;
      if (s.age >= s.maxAge) this.slashes.splice(i, 1);
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      const owner = findOwner(b.ownerSlot);
      if (owner) {
        b.x = owner.x + owner.facing * b.localOffsetX;
        b.y = owner.y + b.localOffsetY;
        b.facing = owner.facing;
      }
      b.age++;
      if (b.age >= b.maxAge) this.beams.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].age++;
      if (this.rings[i].age >= this.rings[i].maxAge) this.rings.splice(i, 1);
    }
    for (let i = this.cracks.length - 1; i >= 0; i--) {
      this.cracks[i].age++;
      if (this.cracks[i].age >= this.cracks[i].maxAge) this.cracks.splice(i, 1);
    }
    for (let i = this.guards.length - 1; i >= 0; i--) {
      this.guards[i].age++;
      if (this.guards[i].age >= this.guards[i].maxAge) this.guards.splice(i, 1);
    }
    for (let i = this.spectacles.length - 1; i >= 0; i--) {
      this.spectacles[i].age++;
      if (this.spectacles[i].age >= this.spectacles[i].maxAge) this.spectacles.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age++;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vRot;
      if (p.kind === 'dust') {
        p.vx *= 0.94;
        p.size *= 1.022;
      } else if (p.kind === 'streak') {
        p.vx *= 0.92;
      } else {
        p.vx *= 0.94;
        p.vy *= 0.94;
      }
      if (p.age >= p.maxAge) this.particles.splice(i, 1);
    }
    if (this.particles.length > MAX_PARTICLES) {
      this.particles.splice(0, this.particles.length - MAX_PARTICLES);
    }
  }

  renderProjectiles(ctx: CanvasRenderingContext2D, projectiles: Projectile[]): void {
    for (const p of projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      const s = p.scale ?? 1.0;
      ctx.scale(p.facing * s, s);
      ctx.globalCompositeOperation = 'lighter';

      if (p.kind === 'sakura_wave') {
        const pulse = 1 + Math.sin(p.age * 0.45) * 0.08;
        ctx.scale(pulse, pulse);
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = 0.55;
        ctx.drawImage(glow, -135, -115, 230, 230);
        ctx.globalAlpha = 1;

        ctx.beginPath();
        ctx.arc(-18, 0, 82, -1.05, 1.05, false);
        ctx.arc(-44, 0, 74, 1.05, -1.05, true);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(-14, 0, 78, -0.95, 0.95, false);
        ctx.arc(-28, 0, 72, 0.95, -0.95, true);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        for (let k = 0; k < 4; k++) {
          const ox = -35 - k * 24;
          const oy = Math.sin(p.age * 0.5 + k * 1.6) * 32;
          ctx.fillStyle = k % 2 === 0 ? '#ffd1e0' : p.color;
          ctx.beginPath();
          ctx.ellipse(ox, oy, 10, 5, p.age * 0.2 + k, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === 'ember_wave') {
        const pulse = 1 + Math.sin(p.age * 0.55) * 0.1;
        ctx.scale(pulse, pulse);
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = 0.58;
        ctx.drawImage(glow, -135, -115, 240, 230);
        ctx.globalAlpha = 1;

        const comet = ctx.createRadialGradient(12, 0, 6, -18, 0, 92);
        comet.addColorStop(0, '#fff7d6');
        comet.addColorStop(0.35, '#ffaa2b');
        comet.addColorStop(0.75, p.color);
        comet.addColorStop(1, 'rgba(255, 50, 10, 0)');
        ctx.fillStyle = comet;
        ctx.beginPath();
        ctx.moveTo(74, 0);
        ctx.quadraticCurveTo(22, -48, -118, -14);
        ctx.lineTo(-82, 0);
        ctx.lineTo(-118, 14);
        ctx.quadraticCurveTo(22, 48, 74, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(18, 0, 28, 18, 0, 0, Math.PI * 2);
        ctx.fill();

        for (let k = 0; k < 5; k++) {
          const ox = -36 - k * 22;
          const oy = Math.sin(p.age * 0.65 + k * 1.4) * 26;
          ctx.fillStyle = k % 2 === 0 ? '#fde047' : p.color;
          ctx.beginPath();
          ctx.arc(ox, oy, 6 - k * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === 'magma_pillar') {
        // Phase 1: Ground fissure telegraph glow before volcanic eruption
        if (p.age < p.delayFrames) {
          const warnT = p.age / Math.max(1, p.delayFrames);
          ctx.restore();
          ctx.save();
          ctx.translate(p.x, p.y + p.height * 0.48);
          ctx.globalCompositeOperation = 'lighter';
          const glow = this.getGlowSprite(p.color);
          ctx.globalAlpha = 0.35 + 0.35 * warnT;
          ctx.drawImage(glow, -p.width * 0.9, -46, p.width * 1.8, 92);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 4;
          ctx.globalAlpha = 0.45 + 0.5 * warnT;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.width * 0.65 * (0.4 + 0.6 * warnT), 18, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#fde047';
          for (let k = -2; k <= 2; k++) {
            ctx.beginPath();
            ctx.arc(k * 20, -warnT * 34 - ((k * 7) % 14), 4, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          continue;
        }
        // Phase 2: Towering Volcanic Magma Eruption Column
        const activeAge = p.age - p.delayFrames;
        const activeDur = Math.max(1, p.maxAge - p.delayFrames);
        const lifeT = activeAge / activeDur;
        const rise = Math.min(1, activeAge / 4.5);
        const fade = lifeT > 0.72 ? Math.max(0, 1 - (lifeT - 0.72) / 0.28) : 1;

        const halfW = p.width * 0.5 * (1 - lifeT * 0.18);
        const colH = p.height * rise;
        const botY = p.height * 0.5;
        const topY = botY - colH;

        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = fade * 0.55;
        ctx.drawImage(glow, -halfW * 2.2, topY - 40, halfW * 4.4, colH + 80);
        ctx.globalAlpha = fade;

        const g = ctx.createLinearGradient(0, botY, 0, topY);
        g.addColorStop(0, '#ff3b1f');
        g.addColorStop(0.55, p.color);
        g.addColorStop(1, '#fff7d6');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-halfW, botY);
        ctx.quadraticCurveTo(-halfW * 1.15, botY - colH * 0.48, -halfW * 0.35, topY);
        ctx.lineTo(0, topY - 26 * rise);
        ctx.lineTo(halfW * 0.35, topY);
        ctx.quadraticCurveTo(halfW * 1.15, botY - colH * 0.48, halfW, botY);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(-halfW * 0.42, botY);
        ctx.lineTo(0, topY + 12 * rise);
        ctx.lineTo(halfW * 0.42, botY);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, botY - 4, halfW * 1.35, 20, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'frost_mine') {
        const armed = p.age >= p.delayFrames;
        const lifeT = p.age / Math.max(1, p.maxAge);
        const fade = lifeT > 0.86 ? Math.max(0, 1 - (lifeT - 0.86) / 0.14) : 1;
        const pulse = 1 + Math.sin(p.age * 0.28) * 0.12;
        ctx.scale(pulse, pulse);
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = fade * (armed ? 0.55 : 0.28);
        ctx.drawImage(glow, -92, -92, 184, 184);
        ctx.globalAlpha = fade * (armed ? 0.96 : 0.62);

        ctx.rotate(p.age * 0.08);
        ctx.strokeStyle = armed ? p.color : '#94a3b8';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k;
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * 56, Math.sin(a) * 56);
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 38, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = armed ? '#ffffff' : '#cbd5e1';
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const a = (Math.PI * 0.5) * k;
          const rx = Math.cos(a) * 24;
          const ry = Math.sin(a) * 24;
          if (k === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'ice_spire') {
        if (p.age < p.delayFrames) {
          const warnT = p.age / Math.max(1, p.delayFrames);
          ctx.restore();
          ctx.save();
          ctx.translate(p.x, p.y + p.height * 0.48);
          ctx.globalCompositeOperation = 'lighter';
          const glow = this.getGlowSprite(p.color);
          ctx.globalAlpha = 0.35 + 0.35 * warnT;
          ctx.drawImage(glow, -p.width * 0.9, -46, p.width * 1.8, 92);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 4;
          ctx.globalAlpha = 0.45 + 0.5 * warnT;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.width * 0.65 * (0.4 + 0.6 * warnT), 18, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        const activeAge = p.age - p.delayFrames;
        const activeDur = Math.max(1, p.maxAge - p.delayFrames);
        const lifeT = activeAge / activeDur;
        const rise = Math.min(1, activeAge / 4.0);
        const fade = lifeT > 0.72 ? Math.max(0, 1 - (lifeT - 0.72) / 0.28) : 1;

        const halfW = p.width * 0.52;
        const colH = p.height * rise;
        const botY = p.height * 0.5;
        const topY = botY - colH;

        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = fade * 0.55;
        ctx.drawImage(glow, -halfW * 2.2, topY - 40, halfW * 4.4, colH + 80);
        ctx.globalAlpha = fade;

        const ig = ctx.createLinearGradient(0, botY, 0, topY);
        ig.addColorStop(0, '#0284c7');
        ig.addColorStop(0.55, p.color);
        ig.addColorStop(1, '#ffffff');
        ctx.fillStyle = ig;
        ctx.beginPath();
        ctx.moveTo(-halfW, botY);
        ctx.lineTo(-halfW * 0.65, botY - colH * 0.52);
        ctx.lineTo(-halfW * 0.25, topY + 34 * rise);
        ctx.lineTo(0, topY - 22 * rise);
        ctx.lineTo(halfW * 0.35, topY + 26 * rise);
        ctx.lineTo(halfW * 0.75, botY - colH * 0.48);
        ctx.lineTo(halfW, botY);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(-halfW * 0.25, botY);
        ctx.lineTo(0, topY - 12 * rise);
        ctx.lineTo(halfW * 0.25, botY);
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(0, botY - 4, halfW * 1.35, 18, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'holy_spear') {
        if (p.age < p.delayFrames) {
          const warnT = p.age / Math.max(1, p.delayFrames);
          const glow = this.getGlowSprite(p.color);
          ctx.globalAlpha = 0.35 + 0.4 * warnT;
          ctx.drawImage(glow, -80, -80, 160, 160);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 4;
          ctx.globalAlpha = 0.45 + 0.55 * warnT;
          ctx.beginPath();
          ctx.ellipse(0, 0, 56 * (1.2 - warnT * 0.3), 18, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(0, -40);
          ctx.lineTo(0, 50 + warnT * 120);
          ctx.stroke();
          ctx.restore();
          continue;
        }
        const ang = Math.atan2(p.vy, p.vx * p.facing);
        ctx.rotate(ang);
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = 0.52;
        ctx.drawImage(glow, -165, -75, 280, 150);
        ctx.globalAlpha = 1;

        const sg = ctx.createLinearGradient(-150, 0, 75, 0);
        sg.addColorStop(0, 'rgba(245, 158, 11, 0)');
        sg.addColorStop(0.55, p.color);
        sg.addColorStop(1, '#ffffff');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(82, 0);
        ctx.lineTo(12, -18);
        ctx.lineTo(-148, -6);
        ctx.lineTo(-125, 0);
        ctx.lineTo(-148, 6);
        ctx.lineTo(12, 18);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(76, 0);
        ctx.lineTo(18, -8);
        ctx.lineTo(-88, 0);
        ctx.lineTo(18, 8);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'kunai_fan') {
        const ang = Math.atan2(p.vy, p.vx * p.facing);
        ctx.rotate(ang);
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = 0.5;
        ctx.drawImage(glow, -115, -55, 200, 110);
        ctx.globalAlpha = 1;

        const tail = ctx.createLinearGradient(-110, 0, 52, 0);
        tail.addColorStop(0, 'rgba(182, 76, 255, 0)');
        tail.addColorStop(0.6, p.color);
        tail.addColorStop(1, '#ffffff');
        ctx.fillStyle = tail;
        ctx.beginPath();
        ctx.moveTo(56, 0);
        ctx.lineTo(-10, -13);
        ctx.lineTo(-105, 0);
        ctx.lineTo(-10, 13);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.moveTo(52, 0);
        ctx.lineTo(6, -6);
        ctx.lineTo(-16, 0);
        ctx.lineTo(6, 6);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'thunder_chakram') {
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = 0.55;
        ctx.drawImage(glow, -105, -105, 210, 210);
        ctx.globalAlpha = 1;
        ctx.rotate(p.age * 0.56);

        ctx.strokeStyle = p.color;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(0, 0, 52, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, 34, 0, Math.PI * 2);
        ctx.stroke();

        for (let b = 0; b < 6; b++) {
          ctx.save();
          ctx.rotate((Math.PI / 3) * b);
          ctx.fillStyle = b % 2 === 0 ? p.color : '#ffffff';
          ctx.beginPath();
          ctx.moveTo(34, -8);
          ctx.lineTo(74, 0);
          ctx.lineTo(34, 8);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      } else if (p.kind === 'phantom_shuriken') {
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = 0.55;
        ctx.drawImage(glow, -96, -96, 192, 192);
        ctx.globalAlpha = 1;
        ctx.rotate(p.age * 0.42);

        ctx.strokeStyle = p.color;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.stroke();

        for (let b = 0; b < 4; b++) {
          ctx.save();
          ctx.rotate((Math.PI * 0.5) * b);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(66, -4);
          ctx.lineTo(14, 12);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(6, -4);
          ctx.lineTo(54, -2);
          ctx.lineTo(14, 5);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      } else {
        const glow = this.getGlowSprite(p.color);
        ctx.globalAlpha = 0.55;
        ctx.drawImage(glow, -145, -80, 260, 160);
        ctx.globalAlpha = 1;

        const grad = ctx.createLinearGradient(-110, 0, 90, 0);
        grad.addColorStop(0, 'rgba(42,216,255,0)');
        grad.addColorStop(0.45, p.color);
        grad.addColorStop(1, '#ffffff');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(95, 0);
        ctx.lineTo(15, -24);
        ctx.lineTo(-125, -8);
        ctx.lineTo(-95, 0);
        ctx.lineTo(-125, 8);
        ctx.lineTo(15, 24);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(88, 0);
        ctx.lineTo(18, -10);
        ctx.lineTo(-70, 0);
        ctx.lineTo(18, 10);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#b8f5ff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(-12, 0, 14, 34, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  renderEffects(ctx: CanvasRenderingContext2D): void {
    // 0. Ground impact fissure cracks (batched per color)
    for (const c of this.cracks) {
      const alpha = 1 - Math.max(0, (c.age - 14) / Math.max(1, c.maxAge - 14));
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = '#090b16';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const l of c.lines) {
        ctx.moveTo(l.dx1, l.dy1);
        ctx.lineTo(l.dx2, l.dy2);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 212, 102, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const l of c.lines) {
        ctx.moveTo(l.dx1, l.dy1 - 1);
        ctx.lineTo(l.dx2 * 0.65, l.dy2 - 1);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 1. Soft gradient wispy dust puffs (pre-baked radial sprite)
    ctx.save();
    for (const p of this.particles) {
      if (p.kind !== 'dust') continue;
      const t = 1 - p.age / p.maxAge;
      ctx.globalAlpha = t * 0.52;
      ctx.drawImage(this.dustSprite, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    }
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 2. Progressive Sweeping Tapered Slash Arcs (outer glow stroke + crisp stroke + white core)
    for (const s of this.slashes) {
      const progress = s.age / s.maxAge;
      const alpha = Math.sin((1 - progress) * Math.PI * 0.5);
      const sweepT = Math.min(1, progress * 3.2);
      const curEnd = s.startAngle + (s.endAngle - s.startAngle) * sweepT;
      const curStart = s.startAngle + (s.endAngle - s.startAngle) * Math.max(0, (progress - 0.25) * 0.85);

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.scale(s.facing, 1);

      const anticlockwise = s.endAngle < s.startAngle;
      const baseW = s.thickness * (1 - progress * 0.5);
      ctx.lineCap = 'round';
      ctx.strokeStyle = s.color;

      ctx.globalAlpha = alpha * 0.26;
      ctx.lineWidth = baseW * 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, s.radiusX, s.radiusY, 0, curStart, curEnd, anticlockwise);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.88;
      ctx.lineWidth = baseW;
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(3, s.thickness * 0.38 * (1 - progress * 0.35));
      ctx.beginPath();
      ctx.ellipse(0, 0, s.radiusX * 1.02, s.radiusY * 1.02, 0, curStart, curEnd, anticlockwise);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Angled Weapon-Aligned Thrust Beams & Spiral Drill Vortices
    for (const b of this.beams) {
      const progress = b.age / b.maxAge;
      const alpha = 1 - progress;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(b.facing, 1);
      ctx.rotate(b.angle);

      const curLen = b.length * (0.7 + 0.38 * Math.min(1, progress * 3.5));
      const curW = b.width * (1 - progress * 0.6);

      ctx.fillStyle = b.color;
      ctx.globalAlpha = alpha * 0.26;
      ctx.beginPath();
      ctx.moveTo(curLen * 1.05, 0);
      ctx.lineTo(0, -curW * 0.85);
      ctx.lineTo(-42, 0);
      ctx.lineTo(0, curW * 0.85);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(curLen, 0);
      ctx.lineTo(0, -curW * 0.5);
      ctx.lineTo(-32, 0);
      ctx.lineTo(0, curW * 0.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(curLen * 0.94, 0);
      ctx.lineTo(8, -curW * 0.22);
      ctx.lineTo(-14, 0);
      ctx.lineTo(8, curW * 0.22);
      ctx.closePath();
      ctx.fill();

      // Helical rotating vortex rings for Lia's Spiral Drive & Super
      if (b.spiralRings) {
        for (let r = 0; r < 3; r++) {
          const rx = ((r * 0.3 + progress * 1.4) % 1) * curLen * 0.85;
          const ry = curW * (0.68 - r * 0.12);
          ctx.strokeStyle = r % 2 === 0 ? '#ffffff' : b.color;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(rx, 0, 14, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 4. Guard Hex Barriers
    for (const g of this.guards) {
      const t = 1 - g.age / g.maxAge;
      const r = 68 + (1 - t) * 28;
      ctx.save();
      ctx.translate(g.x + g.facing * 55, g.y);
      const glow = this.getGlowSprite('#2ad8ff');
      ctx.globalAlpha = t * 0.55;
      ctx.drawImage(glow, -r * 1.25, -r * 1.25, r * 2.5, r * 2.5);

      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + Math.PI / 6;
        const px = Math.cos(a) * r * 0.72;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      ctx.strokeStyle = '#2ad8ff';
      ctx.lineWidth = 12;
      ctx.globalAlpha = t * 0.28;
      ctx.stroke();

      ctx.globalAlpha = t;
      ctx.strokeStyle = '#8ef0ff';
      ctx.fillStyle = 'rgba(80, 210, 255, 0.22)';
      ctx.lineWidth = 5;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 5. Shockwave Rings (circular or elliptical ground rings)
    for (const r of this.rings) {
      const t = r.age / r.maxAge;
      const rad = r.radius + (r.maxRadius - r.radius) * (1 - Math.pow(1 - t, 2.5));
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(r.rotation);
      ctx.scale(1, r.scaleY);
      ctx.strokeStyle = r.color;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);

      ctx.globalAlpha = (1 - t) * 0.26;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.7) * 2.3;
      ctx.stroke();

      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.7);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Super Art Full-Screen Spectacles
    for (const sp of this.spectacles) {
      ctx.save();
      const specKind = CHARACTERS[sp.charId].superSpectacle;
      const glow = this.getGlowSprite(sp.color);
      if (specKind === 'astral_seal') {
        const t = sp.age / sp.maxAge;
        const alpha = t < 0.15 ? t / 0.15 : 1 - Math.max(0, (t - 0.65) / 0.35);
        ctx.save();
        ctx.translate(sp.targetX, sp.targetY - 560);
        ctx.scale(1.3, 0.42);
        ctx.rotate(sp.age * 0.045);
        ctx.globalAlpha = alpha * 0.45;
        ctx.drawImage(glow, -280, -280, 560, 560);
        ctx.strokeStyle = sp.color;
        ctx.beginPath();
        ctx.arc(0, 0, 230, 0, Math.PI * 2);
        ctx.moveTo(175, 0);
        ctx.arc(0, 0, 175, 0, Math.PI * 2);
        for (let k = 0; k < 6; k++) {
          const a1 = (Math.PI * 2 * k) / 6;
          const a2 = (Math.PI * 2 * ((k + 2) % 6)) / 6;
          ctx.moveTo(Math.cos(a1) * 225, Math.sin(a1) * 225);
          ctx.lineTo(Math.cos(a2) * 225, Math.sin(a2) * 225);
        }
        ctx.globalAlpha = alpha * 0.26;
        ctx.lineWidth = 14;
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.92;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.restore();
      } else if (specKind === 'dragon_inferno') {
        const t = sp.age / sp.maxAge;
        const alpha = t < 0.16 ? t / 0.16 : 1 - Math.max(0, (t - 0.58) / 0.42);
        ctx.save();
        ctx.translate(sp.targetX, sp.targetY - 190);
        ctx.globalAlpha = alpha * 0.48;
        ctx.drawImage(glow, -290, -290, 580, 580);
        ctx.strokeStyle = sp.color;
        ctx.beginPath();
        ctx.ellipse(0, 165, 220 + t * 130, 48 + t * 24, 0, 0, Math.PI * 2);
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = 26;
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.85;
        ctx.lineWidth = 12;
        ctx.stroke();
        for (let f = -2; f <= 2; f++) {
          ctx.fillStyle = f % 2 === 0 ? '#fde047' : sp.color;
          ctx.beginPath();
          ctx.moveTo(f * 52 - 22, 180);
          ctx.quadraticCurveTo(f * 68, -60 - t * 180, f * 52, -260 - t * 220);
          ctx.quadraticCurveTo(f * 36 + 22, -40 - t * 150, f * 52 + 22, 180);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (specKind === 'phantom_eclipse') {
        const t = sp.age / sp.maxAge;
        const alpha = t < 0.14 ? t / 0.14 : 1 - Math.max(0, (t - 0.62) / 0.38);
        ctx.save();
        ctx.translate(sp.targetX, sp.targetY - 220);
        ctx.rotate(-sp.age * 0.055);
        ctx.globalAlpha = alpha * 0.48;
        ctx.drawImage(glow, -290, -290, 580, 580);
        ctx.globalAlpha = alpha * 0.88;
        ctx.fillStyle = 'rgba(10, 6, 28, 0.72)';
        ctx.beginPath();
        ctx.arc(0, 0, 210, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = sp.color;
        ctx.beginPath();
        ctx.arc(0, 0, 225, 0, Math.PI * 2);
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = 18;
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.88;
        ctx.lineWidth = 8;
        ctx.stroke();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (Math.PI * 2 * k) / 8;
          ctx.moveTo(Math.cos(a) * 165, Math.sin(a) * 165);
          ctx.lineTo(Math.cos(a) * 285, Math.sin(a) * 285);
        }
        ctx.stroke();
        ctx.restore();
      } else if (specKind === 'absolute_zero') {
        const t = sp.age / sp.maxAge;
        const alpha = t < 0.14 ? t / 0.14 : 1 - Math.max(0, (t - 0.60) / 0.40);
        ctx.save();
        ctx.translate(sp.targetX, sp.targetY - 220);
        ctx.rotate(sp.age * 0.045);
        ctx.globalAlpha = alpha * 0.48;
        ctx.drawImage(glow, -290, -290, 580, 580);
        ctx.strokeStyle = sp.color;
        ctx.beginPath();
        ctx.arc(0, 0, 235, 0, Math.PI * 2);
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = 14;
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.90;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k;
          ctx.moveTo(Math.cos(a) * 45, Math.sin(a) * 45);
          ctx.lineTo(Math.cos(a) * 285, Math.sin(a) * 285);
        }
        ctx.stroke();
        ctx.restore();
      } else if (specKind === 'valkyrie_judgment') {
        const t = sp.age / sp.maxAge;
        const alpha = t < 0.14 ? t / 0.14 : 1 - Math.max(0, (t - 0.60) / 0.40);
        ctx.save();
        ctx.translate(sp.targetX, sp.targetY - 250);
        ctx.globalAlpha = alpha * 0.48;
        ctx.drawImage(glow, -300, -440, 600, 600);
        ctx.strokeStyle = sp.color;
        ctx.beginPath();
        ctx.arc(0, -140, 220, 0, Math.PI * 2);
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = 20;
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.90;
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(side * 24, -40);
          ctx.quadraticCurveTo(side * 260, -240, side * 340, -90);
          ctx.quadraticCurveTo(side * 210, -20, side * 24, 30);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else {
        const t = sp.age / sp.maxAge;
        const alpha = t < 0.2 ? t / 0.2 : 1 - t;
        ctx.save();
        ctx.translate(sp.targetX, sp.targetY - 210);
        ctx.globalAlpha = alpha * 0.42;
        ctx.drawImage(glow, -320, -320, 640, 640);
        ctx.strokeStyle = sp.color;
        ctx.beginPath();
        ctx.arc(0, 0, 240 + t * 80, 0, Math.PI * 2);
        ctx.globalAlpha = alpha * 0.24;
        ctx.lineWidth = 22;
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.72;
        ctx.lineWidth = 10;
        ctx.stroke();
        ctx.restore();
      }

      for (const line of sp.slashLines) {
        const localAge = sp.age - line.delay;
        if (localAge < 0 || localAge > 22) continue;
        const lt = localAge / 22;
        const la = 1 - lt;
        ctx.save();
        ctx.strokeStyle = sp.color;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(line.x1, line.y1);
        ctx.lineTo(line.x2, line.y2);

        ctx.globalAlpha = la * 0.26;
        ctx.lineWidth = line.width * (1 - lt * 0.65) * 2.1;
        ctx.stroke();

        ctx.globalAlpha = la;
        ctx.lineWidth = line.width * (1 - lt * 0.65);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(3, line.width * 0.34 * (1 - lt * 0.5));
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // 7. Sparks, Petals, Crystals & Air-Dash Speed Streaks (pre-baked glow sprite + crisp core)
    for (const p of this.particles) {
      if (p.kind === 'dust') continue;
      const t = 1 - p.age / p.maxAge;
      const glow = this.getGlowSprite(p.color);
      const glowDiam = p.size * 2.1;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = t * 0.52;
      ctx.drawImage(glow, -glowDiam * 0.5, -glowDiam * 0.5, glowDiam, glowDiam);

      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;

      if (p.kind === 'streak') {
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-p.size, 0);
        ctx.lineTo(p.size, 0);
        ctx.stroke();
      } else if (p.kind === 'shard') {
        ctx.beginPath();
        ctx.moveTo(p.size * 1.4, 0);
        ctx.lineTo(0, -p.size * 0.25);
        ctx.lineTo(-p.size * 0.7, 0);
        ctx.lineTo(0, p.size * 0.25);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'petal') {
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 0.65, p.size * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'ember') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff7d6';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.18, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark_bolt') {
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-p.size * 0.9, -p.size * 0.25);
        ctx.lineTo(-p.size * 0.15, p.size * 0.3);
        ctx.lineTo(p.size * 0.2, -p.size * 0.3);
        ctx.lineTo(p.size * 0.9, p.size * 0.2);
        ctx.stroke();
      } else if (p.kind === 'frost_flake') {
        ctx.lineWidth = 2.5;
        for (let b = 0; b < 3; b++) {
          const a = (Math.PI / 3) * b;
          ctx.beginPath();
          ctx.moveTo(-Math.cos(a) * p.size * 0.7, -Math.sin(a) * p.size * 0.7);
          ctx.lineTo(Math.cos(a) * p.size * 0.7, Math.sin(a) * p.size * 0.7);
          ctx.stroke();
        }
      } else if (p.kind === 'holy_feather') {
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 0.95, p.size * 0.24, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -p.size * 0.8);
        ctx.lineTo(p.size * 0.45, 0);
        ctx.lineTo(0, p.size * 0.8);
        ctx.lineTo(-p.size * 0.45, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }
}
