import { ArrowLeft, Check, Palette, Shield, Sparkles, Swords } from 'lucide-react';
import { useEffect, useState } from 'react';
import { audioManager } from '../engine/AudioManager';
import { CHARACTER_ORDER, CHARACTERS } from '../engine/CharacterData';
import { STAGE_ORDER, STAGES } from '../engine/StageData';
import type { AIDifficulty, CharacterId, MatchConfig, PaletteSlot, StageId } from '../engine/types';
import { useGamepadNav } from './useGamepad';

interface CharacterSelectProps {
  initialConfig: MatchConfig;
  onConfirm: (config: MatchConfig) => void;
  onBack: () => void;
}

type SelectStep = 'p1' | 'p2' | 'stage' | 'difficulty';

const ROSTER: CharacterId[] = CHARACTER_ORDER;
const DIFFICULTIES: { id: AIDifficulty; label: string }[] = [
  { id: 'casual', label: '入门 CASUAL' },
  { id: 'arcade', label: '街机 ARCADE' },
  { id: 'master', label: '大师 MASTER' },
];

export function CharacterSelect({ initialConfig, onConfirm, onBack }: CharacterSelectProps) {
  const isVersus = initialConfig.mode === 'versus';
  const [p1Char, setP1Char] = useState<CharacterId>(initialConfig.p1Char);
  const [p2Char, setP2Char] = useState<CharacterId>(initialConfig.p2Char);
  const [p1Pal, setP1Pal] = useState<PaletteSlot>(initialConfig.p1Palette);
  const [p2Pal, setP2Pal] = useState<PaletteSlot>(initialConfig.p2Palette);
  const [stageId, setStageId] = useState<StageId>(initialConfig.stageId);
  const [difficulty, setDifficulty] = useState<AIDifficulty>(initialConfig.aiDifficulty);
  const [selectStep, setSelectStep] = useState<SelectStep>('p1');
  const [p1Locked, setP1Locked] = useState(false);
  const [p2Locked, setP2Locked] = useState(false);

  const p1Profile = CHARACTERS[p1Char];
  const p2Profile = CHARACTERS[p2Char];
  const stageProfile = STAGES[stageId];

  const p1Img = `/assets/images/${p1Char}_portrait${p1Pal === 2 ? '_p2' : ''}.png`;
  const p2Img = `/assets/images/${p2Char}_portrait${p2Pal === 2 ? '_p2' : ''}.png`;

  const p1Color = p1Pal === 2 ? p1Profile.p2AccentColor : p1Profile.accentColor;
  const p2Color = p2Pal === 2 ? p2Profile.p2AccentColor : p2Profile.accentColor;

  const stepChar = (cur: CharacterId, delta: number): CharacterId => {
    const idx = ROSTER.indexOf(cur);
    return ROSTER[(idx + delta + ROSTER.length) % ROSTER.length];
  };

  const stepStage = (delta: number) => {
    const idx = STAGE_ORDER.indexOf(stageId);
    const next = STAGE_ORDER[(idx + delta + STAGE_ORDER.length) % STAGE_ORDER.length];
    if (next !== stageId) {
      setStageId(next);
      audioManager.playSfx('ui_move', 0, 0.8);
    }
  };

  const stepDifficulty = (delta: number) => {
    const idx = DIFFICULTIES.findIndex((d) => d.id === difficulty);
    const next = DIFFICULTIES[(idx + delta + DIFFICULTIES.length) % DIFFICULTIES.length];
    if (next && next.id !== difficulty) {
      setDifficulty(next.id);
      audioManager.playSfx('ui_move', 0, 0.75);
    }
  };

  const toggleP1Char = (cid: CharacterId) => {
    if (p1Char !== cid) {
      setP1Char(cid);
      audioManager.playSfx('ui_move', -0.4, 0.8);
    }
  };

  const toggleP2Char = (cid: CharacterId) => {
    if (p2Char !== cid) {
      setP2Char(cid);
      audioManager.playSfx('ui_move', 0.4, 0.8);
    }
  };

  const handleLaunchBattle = (
    c1 = p1Char,
    c2 = p2Char,
    pal1 = p1Pal,
    pal2 = p2Pal,
    diff = difficulty,
    stg = stageId
  ) => {
    audioManager.playSfx('ui_select_lock', 0, 1.0);
    onConfirm({
      mode: initialConfig.mode,
      stageId: stg,
      aiDifficulty: diff,
      p1Char: c1,
      p2Char: c2,
      p1Palette: pal1,
      p2Palette: pal2,
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      const handledCodes = new Set([
        'Escape',
        'Backspace',
        'KeyA',
        'KeyD',
        'KeyW',
        'KeyS',
        'KeyU',
        'KeyJ',
        'KeyK',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Enter',
        'Space',
        'Tab',
        'Numpad1',
        'Numpad2',
        'Numpad4',
        'Comma',
        'Period',
        'Semicolon',
      ]);
      if (!handledCodes.has(code)) return;

      e.preventDefault();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      const isConfirm =
        code === 'KeyJ' || code === 'Enter' || code === 'Space' || code === 'Numpad1' || code === 'Comma';
      const isBack = code === 'Escape' || code === 'Backspace';

      if (!isVersus) {
        if (isBack) {
          if (e.repeat) return;
          audioManager.playSfx('ui_cancel', 0, 0.8);
          if (selectStep === 'difficulty') {
            setSelectStep('stage');
          } else if (selectStep === 'stage') {
            setP2Locked(false);
            setSelectStep('p2');
          } else if (selectStep === 'p2') {
            setP1Locked(false);
            setSelectStep('p1');
          } else {
            onBack();
          }
          return;
        }

        if (selectStep === 'p1') {
          if (code === 'KeyA' || code === 'ArrowLeft') {
            toggleP1Char(stepChar(p1Char, -1));
          } else if (code === 'KeyD' || code === 'ArrowRight') {
            toggleP1Char(stepChar(p1Char, 1));
          } else if (code === 'KeyW' || code === 'ArrowUp' || code === 'KeyS' || code === 'ArrowDown') {
            toggleP1Char(stepChar(p1Char, 3));
          } else if ((code === 'KeyU' || code === 'Tab') && !e.repeat) {
            setP1Pal((p) => (p === 1 ? 2 : 1));
            audioManager.playSfx('ui_move', -0.4, 0.8);
          } else if (isConfirm && !e.repeat) {
            audioManager.playSfx('ui_select_lock', -0.4, 0.9);
            setP1Locked(true);
            setSelectStep('p2');
          }
          return;
        }

        if (selectStep === 'p2') {
          if (code === 'KeyA' || code === 'ArrowLeft') {
            toggleP2Char(stepChar(p2Char, -1));
          } else if (code === 'KeyD' || code === 'ArrowRight') {
            toggleP2Char(stepChar(p2Char, 1));
          } else if (code === 'KeyW' || code === 'ArrowUp' || code === 'KeyS' || code === 'ArrowDown') {
            toggleP2Char(stepChar(p2Char, 3));
          } else if ((code === 'KeyU' || code === 'Tab') && !e.repeat) {
            setP2Pal((p) => (p === 1 ? 2 : 1));
            audioManager.playSfx('ui_move', 0.4, 0.8);
          } else if (isConfirm && !e.repeat) {
            audioManager.playSfx('ui_select_lock', 0.4, 0.9);
            setP2Locked(true);
            setSelectStep('stage');
          }
          return;
        }

        if (selectStep === 'stage') {
          if (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyW' || code === 'ArrowUp') {
            stepStage(-1);
          } else if (code === 'KeyD' || code === 'ArrowRight' || code === 'KeyS' || code === 'ArrowDown') {
            stepStage(1);
          } else if (isConfirm && !e.repeat) {
            if (initialConfig.mode === 'arcade') {
              audioManager.playSfx('ui_select_lock', 0, 0.9);
              setSelectStep('difficulty');
            } else {
              handleLaunchBattle();
            }
          }
          return;
        }

        if (selectStep === 'difficulty') {
          if (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyW' || code === 'ArrowUp') {
            stepDifficulty(-1);
          } else if (code === 'KeyD' || code === 'ArrowRight' || code === 'KeyS' || code === 'ArrowDown') {
            stepDifficulty(1);
          } else if (isConfirm && !e.repeat) {
            handleLaunchBattle();
          }
        }
        return;
      }

      // Local 2P Versus mode
      if (selectStep === 'stage') {
        if (isBack) {
          if (e.repeat) return;
          audioManager.playSfx('ui_cancel', 0, 0.8);
          setP1Locked(false);
          setP2Locked(false);
          setSelectStep('p1');
          return;
        }
        if (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyW' || code === 'ArrowUp') {
          stepStage(-1);
        } else if (code === 'KeyD' || code === 'ArrowRight' || code === 'KeyS' || code === 'ArrowDown') {
          stepStage(1);
        } else if (isConfirm && !e.repeat) {
          handleLaunchBattle();
        }
        return;
      }

      if (code === 'Escape' && !e.repeat) {
        audioManager.playSfx('ui_cancel', 0, 0.8);
        if (p1Locked || p2Locked) {
          setP1Locked(false);
          setP2Locked(false);
        } else {
          onBack();
        }
        return;
      }

      if (!p1Locked) {
        if (code === 'KeyA') {
          toggleP1Char(stepChar(p1Char, -1));
        } else if (code === 'KeyD') {
          toggleP1Char(stepChar(p1Char, 1));
        } else if (code === 'KeyW' || code === 'KeyS') {
          toggleP1Char(stepChar(p1Char, 3));
        } else if (code === 'KeyU' && !e.repeat) {
          setP1Pal((p) => (p === 1 ? 2 : 1));
          audioManager.playSfx('ui_move', -0.4, 0.8);
        } else if ((code === 'KeyJ' || code === 'Enter' || code === 'Space') && !e.repeat) {
          audioManager.playSfx('ui_select_lock', -0.4, 0.9);
          setP1Locked(true);
          if (p2Locked) setSelectStep('stage');
        }
      } else if ((code === 'KeyK' || code === 'Backspace') && !e.repeat) {
        audioManager.playSfx('ui_cancel', -0.4, 0.8);
        setP1Locked(false);
      }

      if (!p2Locked) {
        if (code === 'ArrowLeft') {
          toggleP2Char(stepChar(p2Char, -1));
        } else if (code === 'ArrowRight') {
          toggleP2Char(stepChar(p2Char, 1));
        } else if (code === 'ArrowUp' || code === 'ArrowDown') {
          toggleP2Char(stepChar(p2Char, 3));
        } else if ((code === 'Numpad4' || code === 'Semicolon') && !e.repeat) {
          setP2Pal((p) => (p === 1 ? 2 : 1));
          audioManager.playSfx('ui_move', 0.4, 0.8);
        } else if ((code === 'Numpad1' || code === 'Comma') && !e.repeat) {
          audioManager.playSfx('ui_select_lock', 0.4, 0.9);
          setP2Locked(true);
          if (p1Locked) setSelectStep('stage');
        }
      } else if ((code === 'Numpad2' || code === 'Period') && !e.repeat) {
        audioManager.playSfx('ui_cancel', 0.4, 0.8);
        setP2Locked(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useGamepadNav((ev) => {
    const isConfirm = ev.action === 'confirm' || ev.action === 'start';
    const isAlt = ev.action === 'alt' || ev.action === 'tabPrev' || ev.action === 'tabNext';

    if (!isVersus) {
      if (ev.action === 'cancel' && !ev.repeat) {
        audioManager.playSfx('ui_cancel', 0, 0.8);
        if (selectStep === 'difficulty') {
          setSelectStep('stage');
        } else if (selectStep === 'stage') {
          setP2Locked(false);
          setSelectStep('p2');
        } else if (selectStep === 'p2') {
          setP1Locked(false);
          setSelectStep('p1');
        } else {
          onBack();
        }
        return true;
      }

      if (selectStep === 'p1') {
        if (ev.action === 'left') {
          toggleP1Char(stepChar(p1Char, -1));
        } else if (ev.action === 'right') {
          toggleP1Char(stepChar(p1Char, 1));
        } else if (ev.action === 'up' || ev.action === 'down') {
          toggleP1Char(stepChar(p1Char, 3));
        } else if (isAlt && !ev.repeat) {
          setP1Pal((p) => (p === 1 ? 2 : 1));
          audioManager.playSfx('ui_move', -0.4, 0.8);
        } else if (isConfirm && !ev.repeat) {
          audioManager.playSfx('ui_select_lock', -0.4, 0.9);
          setP1Locked(true);
          setSelectStep('p2');
        }
        return true;
      }

      if (selectStep === 'p2') {
        if (ev.action === 'left') {
          toggleP2Char(stepChar(p2Char, -1));
        } else if (ev.action === 'right') {
          toggleP2Char(stepChar(p2Char, 1));
        } else if (ev.action === 'up' || ev.action === 'down') {
          toggleP2Char(stepChar(p2Char, 3));
        } else if (isAlt && !ev.repeat) {
          setP2Pal((p) => (p === 1 ? 2 : 1));
          audioManager.playSfx('ui_move', 0.4, 0.8);
        } else if (isConfirm && !ev.repeat) {
          audioManager.playSfx('ui_select_lock', 0.4, 0.9);
          setP2Locked(true);
          setSelectStep('stage');
        }
        return true;
      }

      if (selectStep === 'stage') {
        if (ev.action === 'left' || ev.action === 'up') {
          stepStage(-1);
        } else if (ev.action === 'right' || ev.action === 'down') {
          stepStage(1);
        } else if (isConfirm && !ev.repeat) {
          if (initialConfig.mode === 'arcade') {
            audioManager.playSfx('ui_select_lock', 0, 0.9);
            setSelectStep('difficulty');
          } else {
            handleLaunchBattle();
          }
        }
        return true;
      }

      if (selectStep === 'difficulty') {
        if (ev.action === 'left' || ev.action === 'up') {
          stepDifficulty(-1);
        } else if (ev.action === 'right' || ev.action === 'down') {
          stepDifficulty(1);
        } else if (isConfirm && !ev.repeat) {
          handleLaunchBattle();
        }
        return true;
      }
      return;
    }

    // Local 2P Versus mode
    if (selectStep === 'stage') {
      if (ev.action === 'cancel' && !ev.repeat) {
        audioManager.playSfx('ui_cancel', 0, 0.8);
        setP1Locked(false);
        setP2Locked(false);
        setSelectStep('p1');
        return true;
      }
      if (ev.action === 'left' || ev.action === 'up') {
        stepStage(-1);
      } else if (ev.action === 'right' || ev.action === 'down') {
        stepStage(1);
      } else if (isConfirm && !ev.repeat) {
        handleLaunchBattle();
      }
      return true;
    }

    if (ev.slot === 1) {
      if (!p1Locked) {
        if (ev.action === 'left') {
          toggleP1Char(stepChar(p1Char, -1));
        } else if (ev.action === 'right') {
          toggleP1Char(stepChar(p1Char, 1));
        } else if (ev.action === 'up' || ev.action === 'down') {
          toggleP1Char(stepChar(p1Char, 3));
        } else if (isAlt && !ev.repeat) {
          setP1Pal((p) => (p === 1 ? 2 : 1));
          audioManager.playSfx('ui_move', -0.4, 0.8);
        } else if (isConfirm && !ev.repeat) {
          audioManager.playSfx('ui_select_lock', -0.4, 0.9);
          setP1Locked(true);
          if (p2Locked) setSelectStep('stage');
        } else if (ev.action === 'cancel' && !ev.repeat) {
          audioManager.playSfx('ui_cancel', 0, 0.8);
          if (p2Locked) {
            setP2Locked(false);
          } else {
            onBack();
          }
        }
      } else if (ev.action === 'cancel' && !ev.repeat) {
        audioManager.playSfx('ui_cancel', -0.4, 0.8);
        setP1Locked(false);
      }
      return true;
    }

    if (ev.slot === 2) {
      if (!p2Locked) {
        if (ev.action === 'left') {
          toggleP2Char(stepChar(p2Char, -1));
        } else if (ev.action === 'right') {
          toggleP2Char(stepChar(p2Char, 1));
        } else if (ev.action === 'up' || ev.action === 'down') {
          toggleP2Char(stepChar(p2Char, 3));
        } else if (isAlt && !ev.repeat) {
          setP2Pal((p) => (p === 1 ? 2 : 1));
          audioManager.playSfx('ui_move', 0.4, 0.8);
        } else if (isConfirm && !ev.repeat) {
          audioManager.playSfx('ui_select_lock', 0.4, 0.9);
          setP2Locked(true);
          if (p1Locked) setSelectStep('stage');
        }
      } else if (ev.action === 'cancel' && !ev.repeat) {
        audioManager.playSfx('ui_cancel', 0.4, 0.8);
        setP2Locked(false);
      }
      return true;
    }
  });

  const stepTabs: { id: SelectStep; label: string }[] = isVersus
    ? [
        { id: 'p1', label: '① 1P/2P选人' },
        { id: 'stage', label: '② 选择场景' },
      ]
    : initialConfig.mode === 'arcade'
    ? [
        { id: 'p1', label: '① 1P角色' },
        { id: 'p2', label: '② 对手' },
        { id: 'stage', label: '③ 场景' },
        { id: 'difficulty', label: '④ 难度出战' },
      ]
    : [
        { id: 'p1', label: '① 1P角色' },
        { id: 'p2', label: '② 训练对手' },
        { id: 'stage', label: '③ 选择场景' },
      ];

  const totalSteps = initialConfig.mode === 'arcade' ? 4 : 3;
  const activeHint = isVersus
    ? selectStep === 'stage'
      ? '阶段 ② 选择战斗场景：A/D / ←/→ / 手柄 切换场景 · J / Enter / 手柄 A 确认出战 · ESC / 手柄 B 返回选人'
      : '阶段 ① 角色选择：1P WASD/手柄1 · 2P 方向键/手柄2 · X/Y(U/4)换色 · A(J/1)锁定 · B(K/2)解锁 · ESC 返回'
    : selectStep === 'p1'
    ? `步骤 1/${totalSteps}：WASD / 方向键 / 手柄 选 1P 角色 · U / X·Y 切换配色 · J / A 锁定 1P · ESC / B 返回标题`
    : selectStep === 'p2'
    ? `步骤 2/${totalSteps}：WASD / 方向键 / 手柄 选对手角色 · U / X·Y 换配色 · J / A 锁定对手 · ESC / B 重选 1P`
    : selectStep === 'stage'
    ? `步骤 3/${totalSteps}：A/D / ←/→ / 手柄 切换场景 · J / Enter / A 确认 · ESC / B 返回上一步`
    : '步骤 4/4：A/D / ←/→ / 手柄 选择 AI 难度 · J / Enter / A 立即出战 · ESC / B 返回选场景';

  const renderStatBar = (label: string, val: number, color: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5cqw', fontSize: '0.74cqw' }}>
      <span style={{ width: '3.2cqw', color: '#cbd5e1', fontWeight: 700 }}>{label}</span>
      <div style={{ display: 'flex', gap: '0.25cqw', flex: 1 }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            style={{
              height: '0.42cqw',
              flex: 1,
              transform: 'skewX(-18deg)',
              background: i <= val ? color : 'rgba(255,255,255,0.14)',
              boxShadow: i <= val ? `0 0 8px ${color}` : 'none',
            }}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: '#070815',
      }}
    >
      {/* Parallax Stage Sky Background */}
      <img
        key={stageProfile.skyUrl}
        src={stageProfile.skyUrl}
        alt={stageProfile.nameZh}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: 0.58,
          filter: 'blur(2px)',
          transition: 'opacity 0.35s ease',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(circle at 22% 55%, ${p1Color}26 0%, transparent 48%), radial-gradient(circle at 78% 55%, ${p2Color}26 0%, transparent 48%), linear-gradient(180deg, rgba(6,8,20,0.82) 0%, rgba(6,8,20,0.45) 50%, rgba(5,6,16,0.94) 100%)`,
        }}
      />

      {/* Top Header Bar */}
      <div
        style={{
          position: 'relative',
          zIndex: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '1.6% 3%',
          borderBottom: '1px solid rgba(255,255,255,0.12)',
          background: 'rgba(8,10,24,0.68)',
        }}
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            audioManager.playSfx('ui_cancel', 0, 0.8);
            onBack();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.45cqw',
            padding: '0.45cqw 1cqw',
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.2)',
            color: '#e2e8f0',
            fontSize: '0.82cqw',
            fontWeight: 700,
            transform: 'skewX(-14deg)',
            cursor: 'pointer',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.4cqw', transform: 'skewX(14deg)' }}>
            <ArrowLeft size={16} /> 返回标题
          </span>
        </button>

        <div style={{ textAlign: 'center' }}>
          <div
            style={{
              fontFamily: 'var(--font-tech)',
              fontSize: '1.65cqw',
              fontWeight: 900,
              letterSpacing: '0.2em',
              color: '#ffffff',
              textShadow: '0 0 18px rgba(255, 212, 102, 0.45)',
            }}
          >
            CHARACTER SELECT · 角色选择
          </div>
        </div>

        <div
          style={{
            padding: '0.45cqw 1.1cqw',
            background: 'linear-gradient(90deg, rgba(255,42,95,0.75), rgba(42,216,255,0.75))',
            transform: 'skewX(-14deg)',
            fontFamily: 'var(--font-tech)',
            fontSize: '0.8cqw',
            fontWeight: 800,
            letterSpacing: '0.12em',
          }}
        >
          <span style={{ display: 'inline-block', transform: 'skewX(14deg)' }}>
            {initialConfig.mode === 'arcade'
              ? 'VS CPU 街机模式'
              : initialConfig.mode === 'versus'
              ? 'LOCAL 2P 双人对战'
              : 'TRAINING 道场修行'}
          </span>
        </div>
      </div>

      {/* Left (P1) & Right (P2) Character Showcases */}
      <div
        style={{
          position: 'relative',
          zIndex: 5,
          display: 'grid',
          gridTemplateColumns: '1fr 31% 1fr',
          height: '87%',
          padding: '0 2.5%',
          alignItems: 'center',
        }}
      >
        {/* P1 Showcase */}
        <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', paddingBottom: '4.5%' }}>
          <img
            src={p1Img}
            alt={p1Profile.nameZh}
            className="breath-float"
            style={{
              position: 'absolute',
              left: '1%',
              bottom: '6%',
              height: '86%',
              width: 'auto',
              objectFit: 'contain',
              filter: `drop-shadow(0 0 26px ${p1Color}88)`,
              pointerEvents: 'none',
            }}
          />

          {/* P1 Info Card */}
          <div
            style={{
              position: 'relative',
              zIndex: 8,
              width: '86%',
              padding: '1.1cqw 1.3cqw',
              background: 'linear-gradient(135deg, rgba(10,12,28,0.92), rgba(20,16,38,0.82))',
              borderLeft: `5px solid ${p1Color}`,
              borderTop: '1px solid rgba(255,255,255,0.16)',
              boxShadow:
                selectStep === 'p1' && !p1Locked
                  ? `0 12px 35px rgba(0,0,0,0.65), 0 0 24px ${p1Color}66`
                  : `0 12px 35px rgba(0,0,0,0.65), 0 0 20px ${p1Color}33`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontFamily: 'var(--font-tech)', fontSize: '0.78cqw', fontWeight: 900, color: p1Color, letterSpacing: '0.16em' }}>
                PLAYER 1 · {p1Locked ? '✓ READY!' : selectStep === 'p1' ? 'SELECTING ▸' : 'WAITING'}
              </span>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => {
                  setP1Pal((p) => (p === 1 ? 2 : 1));
                  audioManager.playSfx('ui_move', -0.4, 0.8);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35cqw',
                  padding: '0.25cqw 0.7cqw',
                  background: `${p1Color}33`,
                  border: `1px solid ${p1Color}`,
                  color: '#fff',
                  fontSize: '0.72cqw',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Palette size={13} /> 配色 {p1Pal}P [U]
              </button>
            </div>
            <div style={{ marginTop: '0.25cqw', fontSize: '2.1cqw', fontWeight: 900, letterSpacing: '0.06em' }}>
              {p1Profile.nameZh}
            </div>
            <div style={{ fontSize: '0.82cqw', color: '#ffd466', fontWeight: 700 }}>
              {p1Profile.titleZh} · {p1Profile.archetypeZh}
            </div>
            <div style={{ marginTop: '0.65cqw', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35cqw 1cqw' }}>
              {renderStatBar('攻击力', p1Profile.stats.power, p1Color)}
              {renderStatBar('机动性', p1Profile.stats.speed, p1Color)}
              {renderStatBar('攻击距', p1Profile.stats.reach, p1Color)}
              {renderStatBar('技巧度', p1Profile.stats.technique, p1Color)}
            </div>
          </div>
        </div>

        {/* Center Step Progress + Roster Picker + Stage Card + Launch Button */}
        <div
          style={{
            position: 'relative',
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.62cqw',
            height: '100%',
          }}
        >
          {/* Compact Step Progress Indicator */}
          <div style={{ width: '100%', display: 'flex', gap: '0.28cqw' }}>
            {stepTabs.map((st) => {
              const active =
                selectStep === st.id ||
                (isVersus && st.id === 'p1' && selectStep !== 'stage');
              return (
                <button
                  key={st.id}
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    audioManager.playSfx('ui_move', 0, 0.7);
                    if (st.id === 'p1') {
                      setP1Locked(false);
                      if (isVersus) setP2Locked(false);
                    } else if (st.id === 'p2') {
                      setP1Locked(true);
                      setP2Locked(false);
                    } else {
                      setP1Locked(true);
                      setP2Locked(true);
                    }
                    setSelectStep(st.id);
                  }}
                  style={{
                    flex: 1,
                    padding: '0.26cqw 0.15cqw',
                    fontSize: '0.62cqw',
                    fontWeight: 900,
                    fontFamily: 'var(--font-tech)',
                    background: active ? 'rgba(255, 212, 102, 0.24)' : 'rgba(12, 14, 30, 0.86)',
                    border: active ? '1.5px solid #ffd466' : '1px solid rgba(255,255,255,0.16)',
                    color: active ? '#ffd466' : '#94a3b8',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {st.label}
                </button>
              );
            })}
          </div>

          {/* Character Roster Cards (2x2 Grid) */}
          <div
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.38cqw',
              padding: '0.4cqw',
              background:
                selectStep === 'p1' || selectStep === 'p2'
                  ? 'rgba(10, 12, 26, 0.55)'
                  : 'transparent',
              border:
                selectStep === 'p1'
                  ? '2px solid rgba(255, 42, 95, 0.85)'
                  : selectStep === 'p2'
                  ? '2px solid rgba(42, 216, 255, 0.85)'
                  : '2px solid transparent',
              boxShadow:
                selectStep === 'p1'
                  ? '0 0 18px rgba(255, 42, 95, 0.32)'
                  : selectStep === 'p2'
                  ? '0 0 18px rgba(42, 216, 255, 0.32)'
                  : 'none',
            }}
          >
            <div
              style={{
                textAlign: 'center',
                fontSize: '0.68cqw',
                fontFamily: 'var(--font-tech)',
                fontWeight: 800,
                color:
                  selectStep === 'p1'
                    ? '#ff7096'
                    : selectStep === 'p2'
                    ? '#7dd3fc'
                    : '#94a3b8',
                letterSpacing: '0.14em',
              }}
            >
              {isVersus && selectStep !== 'stage'
                ? '▸ 1P (WASD) & 2P (方向键) 同时选人'
                : selectStep === 'p1'
                ? '▸ 选择 1P 角色 · J / Enter 锁定'
                : selectStep === 'p2'
                ? '▸ 选择对手角色 · J / Enter 锁定'
                : 'ROSTER · 点击可随时更改角色'}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '0.36cqw',
                width: '100%',
              }}
            >
              {ROSTER.map((cid) => {
                const prof = CHARACTERS[cid];
                const isP1 = p1Char === cid;
                const isP2 = p2Char === cid;
                return (
                  <div
                    key={cid}
                    style={{
                      position: 'relative',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.28cqw',
                      padding: '0.34cqw 0.36cqw',
                      background: 'rgba(12, 14, 32, 0.9)',
                      border: `2px solid ${isP1 || isP2 ? prof.accentColor : 'rgba(255,255,255,0.16)'}`,
                      boxShadow: isP1 || isP2 ? `0 0 14px ${prof.accentColor}44` : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.34cqw' }}>
                      <img
                        src={`/assets/images/${cid}_hud.png`}
                        alt={prof.nameZh}
                        style={{
                          width: '2.35cqw',
                          height: '2.35cqw',
                          objectFit: 'cover',
                          background: `radial-gradient(circle, ${prof.accentColor}44, #0a0b18)`,
                          border: `1px solid ${prof.accentColor}88`,
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.73cqw', fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {prof.nameZh}
                        </div>
                        <div style={{ fontSize: '0.48cqw', color: '#94a3b8', fontFamily: 'var(--font-tech)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {prof.nameEn}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.24cqw' }}>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => toggleP1Char(cid)}
                        style={{
                          flex: 1,
                          padding: '0.14cqw 0.2cqw',
                          fontSize: '0.56cqw',
                          fontWeight: 900,
                          background: isP1 ? '#ff2a5f' : 'rgba(255,255,255,0.1)',
                          color: '#fff',
                          border: 'none',
                          cursor: 'pointer',
                        }}
                      >
                        {isP1 ? '✓ 1P' : '设 1P'}
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => toggleP2Char(cid)}
                        style={{
                          flex: 1,
                          padding: '0.14cqw 0.2cqw',
                          fontSize: '0.56cqw',
                          fontWeight: 900,
                          background: isP2 ? '#2ad8ff' : 'rgba(255,255,255,0.1)',
                          color: isP2 ? '#051020' : '#fff',
                          border: 'none',
                          cursor: 'pointer',
                        }}
                      >
                        {isP2 ? '✓ 2P' : '设 2P'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Interactive Stage Selector */}
          <div
            style={{
              width: '100%',
              padding: '0.45cqw',
              background: selectStep === 'stage' ? 'rgba(20, 18, 38, 0.96)' : 'rgba(10, 12, 26, 0.9)',
              border: selectStep === 'stage' ? '2px solid #ffd466' : `1px solid ${stageProfile.accentColor}66`,
              boxShadow: selectStep === 'stage' ? '0 0 22px rgba(255, 212, 102, 0.45)' : 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.32cqw',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4cqw', fontSize: '0.66cqw', fontWeight: 900, color: '#ffd466', fontFamily: 'var(--font-tech)', letterSpacing: '0.14em' }}>
              <Sparkles size={12} /> {selectStep === 'stage' ? '▸ 选择战斗场景 · STAGE SELECT (A/D 或 ←/→)' : 'SELECT STAGE · 切换战斗场景'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.34cqw' }}>
              {STAGE_ORDER.map((sid) => {
                const stg = STAGES[sid];
                const active = stageId === sid;
                return (
                  <button
                    key={sid}
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      if (stageId !== sid) {
                        setStageId(sid);
                        audioManager.playSfx('ui_move', 0, 0.8);
                      }
                      setP1Locked(true);
                      setP2Locked(true);
                      setSelectStep('stage');
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '0.14cqw',
                      padding: '0.3cqw 0.36cqw',
                      background: active ? `${stg.accentColor}28` : 'rgba(255,255,255,0.05)',
                      border: `2px solid ${active ? (selectStep === 'stage' ? '#ffd466' : stg.accentColor) : 'rgba(255,255,255,0.14)'}`,
                      color: '#fff',
                      cursor: 'pointer',
                      boxShadow: active ? `0 0 14px ${selectStep === 'stage' ? 'rgba(255,212,102,0.55)' : `${stg.accentColor}44`}` : 'none',
                    }}
                  >
                    <img
                      src={stg.skyUrl}
                      alt={stg.nameZh}
                      style={{
                        width: '100%',
                        height: '2.05cqw',
                        objectFit: 'cover',
                        borderRadius: '2px',
                        border: '1px solid rgba(255,255,255,0.18)',
                      }}
                    />
                    <div style={{ fontSize: '0.7cqw', fontWeight: 900 }}>
                      {active && selectStep === 'stage' ? '▸ ' : ''}
                      {stg.nameZh}
                    </div>
                    <div style={{ fontSize: '0.54cqw', color: active ? stg.accentColor : '#94a3b8' }}>
                      {stg.subtitleZh}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* AI Difficulty Selector (Arcade Mode) */}
          {initialConfig.mode === 'arcade' && (
            <div
              style={{
                width: '100%',
                padding: selectStep === 'difficulty' ? '0.32cqw' : '0',
                background: selectStep === 'difficulty' ? 'rgba(255, 212, 102, 0.12)' : 'transparent',
                border: selectStep === 'difficulty' ? '2px solid #ffd466' : '2px solid transparent',
                boxShadow: selectStep === 'difficulty' ? '0 0 18px rgba(255, 212, 102, 0.38)' : 'none',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.26cqw',
              }}
            >
              {selectStep === 'difficulty' && (
                <div style={{ textAlign: 'center', fontSize: '0.64cqw', fontFamily: 'var(--font-tech)', fontWeight: 900, color: '#ffd466', letterSpacing: '0.12em' }}>
                  ▸ 选择 AI 难度 (A/D 或 ←/→) · 按 J / Enter 出战
                </div>
              )}
              <div style={{ width: '100%', display: 'flex', gap: '0.35cqw' }}>
                {DIFFICULTIES.map((d) => {
                  const active = difficulty === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        setDifficulty(d.id);
                        audioManager.playSfx('ui_move', 0, 0.7);
                      }}
                      style={{
                        flex: 1,
                        padding: '0.38cqw 0.2cqw',
                        background: active ? '#ffd466' : 'rgba(255,255,255,0.08)',
                        color: active ? '#0b0c18' : '#cbd5e1',
                        border: active && selectStep === 'difficulty' ? '2px solid #ffffff' : 'none',
                        fontSize: '0.66cqw',
                        fontWeight: 900,
                        cursor: 'pointer',
                      }}
                    >
                      {active && selectStep === 'difficulty' ? '▸ ' : ''}
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Fight Start CTA */}
          <button
            type="button"
            tabIndex={-1}
            onClick={() => handleLaunchBattle()}
            className="pulse-glow"
            style={{
              width: '100%',
              padding: '0.78cqw 1cqw',
              background: 'linear-gradient(90deg, #ff2a5f 0%, #c026d3 50%, #2ad8ff 100%)',
              border: '2px solid #ffd466',
              transform: 'skewX(-12deg)',
              color: '#fff',
              fontSize: '1.15cqw',
              fontWeight: 900,
              letterSpacing: '0.16em',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.6cqw',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.5cqw', transform: 'skewX(12deg)' }}>
              <Swords size={18} />{' '}
              {(selectStep === 'difficulty' || (initialConfig.mode !== 'arcade' && selectStep === 'stage'))
                ? '▸ 出战对决 · FIGHT! (按 J/Enter)'
                : '出战对决 · FIGHT!'}
            </span>
          </button>
        </div>

        {/* P2 Showcase */}
        <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'flex-end', paddingBottom: '4.5%' }}>
          <div
            className="breath-float"
            style={{
              position: 'absolute',
              right: '1%',
              bottom: '6%',
              height: '86%',
              pointerEvents: 'none',
            }}
          >
            <img
              src={p2Img}
              alt={p2Profile.nameZh}
              style={{
                height: '100%',
                width: 'auto',
                display: 'block',
                objectFit: 'contain',
                transform: 'scaleX(-1)',
                filter: `drop-shadow(0 0 26px ${p2Color}88)`,
              }}
            />
          </div>

          {/* P2 Info Card */}
          <div
            style={{
              position: 'relative',
              zIndex: 8,
              width: '86%',
              padding: '1.1cqw 1.3cqw',
              background: 'linear-gradient(225deg, rgba(10,12,28,0.92), rgba(16,22,42,0.82))',
              borderRight: `5px solid ${p2Color}`,
              borderTop: '1px solid rgba(255,255,255,0.16)',
              boxShadow:
                selectStep === 'p2' && !p2Locked
                  ? `0 12px 35px rgba(0,0,0,0.65), 0 0 24px ${p2Color}66`
                  : `0 12px 35px rgba(0,0,0,0.65), 0 0 20px ${p2Color}33`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => {
                  setP2Pal((p) => (p === 1 ? 2 : 1));
                  audioManager.playSfx('ui_move', 0.4, 0.8);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35cqw',
                  padding: '0.25cqw 0.7cqw',
                  background: `${p2Color}33`,
                  border: `1px solid ${p2Color}`,
                  color: '#fff',
                  fontSize: '0.72cqw',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Palette size={13} /> 配色 {p2Pal}P {isVersus ? '[4 / ;]' : '[U]'}
              </button>
              <span style={{ fontFamily: 'var(--font-tech)', fontSize: '0.78cqw', fontWeight: 900, color: p2Color, letterSpacing: '0.16em' }}>
                {p2Locked
                  ? '✓ READY!'
                  : isVersus
                  ? 'P2 SELECTING ▸'
                  : selectStep === 'p2'
                  ? 'SELECTING RIVAL ▸'
                  : initialConfig.mode === 'arcade'
                  ? 'CPU RIVAL'
                  : 'TRAINING DUMMY'}
              </span>
            </div>
            <div style={{ marginTop: '0.25cqw', fontSize: '2.1cqw', fontWeight: 900, letterSpacing: '0.06em', textAlign: 'right' }}>
              {p2Profile.nameZh}
            </div>
            <div style={{ fontSize: '0.82cqw', color: '#ffd466', fontWeight: 700, textAlign: 'right' }}>
              {p2Profile.titleZh} · {p2Profile.archetypeZh}
            </div>
            <div style={{ marginTop: '0.65cqw', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35cqw 1cqw' }}>
              {renderStatBar('攻击力', p2Profile.stats.power, p2Color)}
              {renderStatBar('机动性', p2Profile.stats.speed, p2Color)}
              {renderStatBar('攻击距', p2Profile.stats.reach, p2Color)}
              {renderStatBar('技巧度', p2Profile.stats.technique, p2Color)}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Dynamic Keyboard Controls Strip */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 12,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '1.5cqw',
          padding: '0.45cqw 1cqw',
          background: 'rgba(6, 7, 16, 0.92)',
          borderTop: '1px solid rgba(255,212,102,0.22)',
          fontSize: '0.73cqw',
          color: '#ffd466',
          fontWeight: 700,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35cqw' }}>
          <Shield size={13} color="#ff2a5f" /> {activeHint}
        </span>
        {isVersus && (
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.3cqw', color: '#7dd3fc', fontWeight: 600 }}>
            <Check size={13} color="#2ad8ff" /> 2P 战斗键: 方向键 + 1~6 / ,./;'[
          </span>
        )}
      </div>
    </div>
  );
}
