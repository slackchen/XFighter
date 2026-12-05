import { useCallback, useEffect, useRef, useState } from 'react';
import { audioManager } from '../engine/AudioManager';
import { Camera } from '../engine/Camera';
import { CHARACTERS } from '../engine/CharacterData';
import { CombatEngine } from '../engine/CombatEngine';
import { FIXED_DT, LOGICAL_HEIGHT, LOGICAL_WIDTH } from '../engine/constants';
import { FighterRenderer } from '../engine/FighterRenderer';
import { InputManager } from '../engine/InputManager';
import { STAGES } from '../engine/StageData';
import { StageRenderer } from '../engine/StageRenderer';
import type { CombatHudSnapshot, MatchConfig } from '../engine/types';
import { VFXManager } from '../engine/VFXManager';
import { BattleHUD } from './BattleHUD';
import { MoveListModal } from './MoveListModal';
import { useGamepadNav } from './useGamepad';

interface BattleScreenProps {
  config: MatchConfig;
  hitboxDebug: boolean;
  onToggleHitboxDebug: () => void;
  onRematch: () => void;
  onReturnSelect: () => void;
  onReturnTitle: () => void;
}

const STEP_EPS = 0.0012;
const AUTO_SCALE_STEPS = [1.0, 0.8, 0.67] as const;

export function BattleScreen({
  config,
  hitboxDebug,
  onToggleHitboxDebug,
  onRematch,
  onReturnSelect,
  onReturnTitle,
}: BattleScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fpsRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(false);
  const hitboxDebugRef = useRef(hitboxDebug);
  hitboxDebugRef.current = hitboxDebug;

  const [paused, setPaused] = useState(false);
  pausedRef.current = paused;

  const engineRef = useRef<CombatEngine | null>(null);
  const lastHudSigRef = useRef('');
  const [hud, setHud] = useState<CombatHudSnapshot>(() => {
    const p1MaxHp = CHARACTERS[config.p1Char].maxHp;
    const p2MaxHp = CHARACTERS[config.p2Char].maxHp;
    return {
      phase: 'ROUND_ANNOUNCE',
      roundNumber: 1,
      timerSeconds: 99,
      announceText: 'ROUND 1',
      announceSubtext: STAGES[config.stageId].nameZh,
      winnerSlot: 0,
      winReason: '',
      p1: {
        charId: config.p1Char,
        palette: config.p1Palette,
        hp: p1MaxHp,
        maxHp: p1MaxHp,
        trailingHp: p1MaxHp,
        tension: 0,
        comboCount: 0,
        comboDamage: 0,
        roundsWon: 0,
        hitFlash: 0,
        isHurt: false,
      },
      p2: {
        charId: config.p2Char,
        palette: config.p2Palette,
        hp: p2MaxHp,
        maxHp: p2MaxHp,
        trailingHp: p2MaxHp,
        tension: 0,
        comboCount: 0,
        comboDamage: 0,
        roundsWon: 0,
        hitFlash: 0,
        isHurt: false,
      },
      superCutin: null,
      p1Callout: null,
      p2Callout: null,
    };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (engineRef.current?.phase === 'MATCH_OVER') return;
        e.preventDefault();
        setPaused((p) => {
          const next = !p;
          audioManager.playSfx(next ? 'ui_confirm' : 'ui_cancel', 0, 0.8);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const input = new InputManager(config.mode !== 'versus');
    const camera = new Camera();
    const vfx = new VFXManager();
    const stageRenderer = new StageRenderer(config.stageId);
    const fighterRenderer = new FighterRenderer(
      [config.p1Char, config.p2Char],
      [
        { charId: config.p1Char, palette: config.p1Palette },
        { charId: config.p2Char, palette: config.p2Palette },
      ]
    );
    const engine = new CombatEngine(config, input, camera, vfx, audioManager);
    engineRef.current = engine;

    lastHudSigRef.current = engine.getHudSignature();
    setHud(engine.getHudSnapshot());

    let autoScaleIdx = 0;
    let displayWidth = LOGICAL_WIDTH;

    const updateCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0) {
        displayWidth = rect.width;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      const baseScale = Math.max(0.67, Math.min(1.0, (displayWidth * dpr) / LOGICAL_WIDTH));
      const effectiveScale = Math.min(baseScale, AUTO_SCALE_STEPS[autoScaleIdx]);
      const targetW = Math.max(960, Math.round(LOGICAL_WIDTH * effectiveScale));
      const targetH = Math.max(540, Math.round(LOGICAL_HEIGHT * effectiveScale));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    updateCanvasSize();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            updateCanvasSize();
          })
        : null;
    resizeObserver?.observe(canvas);

    let raf = 0;
    const startTime = performance.now();
    let lastTime = startTime;
    let acc = 0;
    let hudSyncCounter = 0;
    let fpsFrames = 0;
    let fpsWindowStart = startTime;
    let lowFpsStreak = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!pausedRef.current) {
        acc = Math.min(acc + dt, FIXED_DT * 4);
        let steps = 0;
        while (acc + (steps === 0 ? STEP_EPS : 0) >= FIXED_DT && steps < 4) {
          engine.step(FIXED_DT);
          stageRenderer.update();
          fighterRenderer.updateTick();
          acc = Math.max(0, acc - FIXED_DT);
          steps++;
        }
      }

      // Render Scene (logical 1920x1080 space scaled to backing resolution)
      const renderScale = canvas.width / LOGICAL_WIDTH;
      ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);

      stageRenderer.renderBackground(
        ctx,
        camera,
        engine.superFreezeFrames,
        engine.superFreezeColor
      );

      const viewBounds = camera.getViewBounds();
      ctx.save();
      camera.applyTransform(ctx);
      stageRenderer.renderWorldFloorAndReflections(
        ctx,
        [engine.p1, engine.p2],
        (c, f) => fighterRenderer.renderReflection(c, f),
        viewBounds
      );
      stageRenderer.renderAmbientPetals(ctx, 'mid', viewBounds);

      // Render non-attacking fighter behind active attacker for crisp clash overlap
      if (engine.p2.state === 'attack' && engine.p1.state !== 'attack') {
        fighterRenderer.renderFighter(ctx, engine.p1, hitboxDebugRef.current);
        fighterRenderer.renderFighter(ctx, engine.p2, hitboxDebugRef.current);
      } else {
        fighterRenderer.renderFighter(ctx, engine.p2, hitboxDebugRef.current);
        fighterRenderer.renderFighter(ctx, engine.p1, hitboxDebugRef.current);
      }

      vfx.renderProjectiles(ctx, engine.projectiles);
      vfx.renderEffects(ctx);
      stageRenderer.renderAmbientPetals(ctx, 'front', viewBounds);
      ctx.restore();

      // Dramatic 2-frame monochrome Impact Frame flash on heavy/counter/KO blows
      if (vfx.impactFrameTimer > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'difference';
        ctx.fillStyle = vfx.impactFrameTimer % 2 === 0 ? 'rgba(255,255,255,0.88)' : 'rgba(220,240,255,0.65)';
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
        ctx.restore();
      }

      hudSyncCounter++;
      if (hudSyncCounter % 2 === 0) {
        const sig = engine.getHudSignature();
        if (sig !== lastHudSigRef.current) {
          lastHudSigRef.current = sig;
          setHud(engine.getHudSnapshot());
        }
      }

      // Direct-DOM FPS meter + non-oscillating auto resolution step-down
      fpsFrames++;
      const fpsElapsed = now - fpsWindowStart;
      if (fpsElapsed >= 500) {
        const fps = Math.round((fpsFrames * 1000) / fpsElapsed);
        if (fpsRef.current) {
          fpsRef.current.textContent = `${fps} FPS`;
        }
        if (
          now - startTime > 2000 &&
          !pausedRef.current &&
          !document.hidden &&
          autoScaleIdx < AUTO_SCALE_STEPS.length - 1
        ) {
          if (fps < 53) {
            lowFpsStreak++;
            if (lowFpsStreak >= 3) {
              autoScaleIdx++;
              lowFpsStreak = 0;
              updateCanvasSize();
            }
          } else {
            lowFpsStreak = 0;
          }
        }
        fpsFrames = 0;
        fpsWindowStart = now;
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      input.destroy();
    };
  }, [config]);

  const handleOpenPause = useCallback(() => {
    setPaused(true);
    audioManager.playSfx('ui_confirm', 0, 0.8);
  }, []);

  useGamepadNav((ev) => {
    if (ev.repeat) return;
    if (ev.action === 'start') {
      if (engineRef.current?.phase === 'MATCH_OVER') return;
      handleOpenPause();
      return true;
    }
    if (ev.action === 'select' && config.mode === 'training') {
      audioManager.playSfx('ui_confirm', 0, 0.8);
      onToggleHitboxDebug();
      return true;
    }
  }, !paused);

  const handleInstantRematch = useCallback(() => {
    setPaused(false);
    if (engineRef.current) {
      engineRef.current.resetMatch();
      lastHudSigRef.current = engineRef.current.getHudSignature();
      setHud(engineRef.current.getHudSnapshot());
      void audioManager.playBgm(STAGES[config.stageId].bgmKey, true, 0.35);
    } else {
      onRematch();
    }
  }, [config.stageId, onRematch]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#050610' }}>
      <canvas
        ref={canvasRef}
        width={LOGICAL_WIDTH}
        height={LOGICAL_HEIGHT}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />

      <div
        ref={fpsRef}
        style={{
          position: 'absolute',
          top: '0.35cqw',
          right: '0.6cqw',
          zIndex: 30,
          pointerEvents: 'none',
          padding: '0.12cqw 0.42cqw',
          background: 'rgba(5, 7, 18, 0.55)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          fontFamily: 'var(--font-tech)',
          fontSize: '0.58cqw',
          fontWeight: 700,
          letterSpacing: '0.08em',
          color: 'rgba(226, 232, 240, 0.82)',
        }}
      >
        -- FPS
      </div>

      <BattleHUD
        hud={hud}
        mode={config.mode}
        isPaused={paused}
        onOpenPause={handleOpenPause}
        onRematch={handleInstantRematch}
        onReturnSelect={onReturnSelect}
        onReturnTitle={onReturnTitle}
      />

      {paused && (
        <MoveListModal
          isBattle
          p1Char={config.p1Char}
          p2Char={config.p2Char}
          hitboxDebug={hitboxDebug}
          onToggleHitboxDebug={onToggleHitboxDebug}
          onClose={() => setPaused(false)}
          onRematch={handleInstantRematch}
          onReturnSelect={onReturnSelect}
          onReturnTitle={onReturnTitle}
        />
      )}
    </div>
  );
}
