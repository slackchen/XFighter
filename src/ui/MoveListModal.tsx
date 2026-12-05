import { Eye, Play, RotateCcw, Swords, Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { audioManager } from '../engine/AudioManager';
import { CHARACTER_ORDER, CHARACTERS } from '../engine/CharacterData';
import type { AudioVolumes, CharacterId, MoveId } from '../engine/types';
import { useGamepadNav } from './useGamepad';

type FocusId =
  | 'resume'
  | 'vol_master'
  | 'vol_bgm'
  | 'vol_sfx'
  | 'vol_announcer'
  | 'hitbox'
  | 'rematch'
  | 'select'
  | 'title';

const VOLUME_ROWS: [keyof AudioVolumes, FocusId, string][] = [
  ['master', 'vol_master', '总音量 MASTER'],
  ['bgm', 'vol_bgm', '战斗音乐 BGM'],
  ['sfx', 'vol_sfx', '打击与刀光 SFX'],
  ['announcer', 'vol_announcer', '播报语音 VOICE'],
];

const VOLUME_FOCUS_MAP: Partial<Record<FocusId, keyof AudioVolumes>> = {
  vol_master: 'master',
  vol_bgm: 'bgm',
  vol_sfx: 'sfx',
  vol_announcer: 'announcer',
};

interface MoveListModalProps {
  isBattle: boolean;
  p1Char: CharacterId;
  p2Char: CharacterId;
  hitboxDebug: boolean;
  onToggleHitboxDebug: () => void;
  onClose: () => void;
  onRematch?: () => void;
  onReturnSelect?: () => void;
  onReturnTitle?: () => void;
}

const ORDERED_MOVES: MoveId[] = [
  '5L',
  '5M',
  '5H',
  '2L',
  '2M',
  '2H',
  'jL',
  'jM',
  'jH',
  'special_1',
  'special_2',
  'special_3',
  'super',
];

export function MoveListModal({
  isBattle,
  p1Char,
  p2Char,
  hitboxDebug,
  onToggleHitboxDebug,
  onClose,
  onRematch,
  onReturnSelect,
  onReturnTitle,
}: MoveListModalProps) {
  const [tabChar, setTabChar] = useState<CharacterId>(p1Char);
  const [volumes, setVolumes] = useState<AudioVolumes>(() => audioManager.getVolumes());
  const [focusId, setFocusId] = useState<FocusId>('resume');
  const moveListRef = useRef<HTMLDivElement | null>(null);
  const profile = CHARACTERS[tabChar];

  const focusItems = useMemo<FocusId[]>(() => {
    if (isBattle) {
      const items: FocusId[] = ['vol_master', 'vol_bgm', 'vol_sfx', 'vol_announcer', 'hitbox', 'resume'];
      if (onRematch) items.push('rematch');
      if (onReturnSelect) items.push('select');
      if (onReturnTitle) items.push('title');
      return items;
    }
    return ['resume', 'vol_master', 'vol_bgm', 'vol_sfx', 'vol_announcer', 'hitbox'];
  }, [isBattle, onRematch, onReturnSelect, onReturnTitle]);

  const updateVol = useCallback((key: keyof AudioVolumes, val: number) => {
    const clamped = Math.round(Math.max(0, Math.min(1, val)) * 100) / 100;
    setVolumes((prev) => {
      const next = { ...prev, [key]: clamped };
      audioManager.setVolumes({ [key]: clamped });
      return next;
    });
  }, []);

  const stepVol = useCallback((key: keyof AudioVolumes, delta: number) => {
    setVolumes((prev) => {
      const clamped = Math.round(Math.max(0, Math.min(1, prev[key] + delta)) * 100) / 100;
      if (clamped === prev[key]) return prev;
      audioManager.setVolumes({ [key]: clamped });
      audioManager.playSfx('ui_move', 0, 0.65);
      return { ...prev, [key]: clamped };
    });
  }, []);

  const stepTab = useCallback((delta: number) => {
    setTabChar((prev) => {
      const idx = CHARACTER_ORDER.indexOf(prev);
      const next = CHARACTER_ORDER[(idx + delta + CHARACTER_ORDER.length) % CHARACTER_ORDER.length];
      return next;
    });
    moveListRef.current?.scrollTo({ top: 0 });
    audioManager.playSfx('ui_move', 0, 0.7);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      const isNavKey =
        code === 'Escape' ||
        code === 'KeyW' ||
        code === 'ArrowUp' ||
        code === 'KeyS' ||
        code === 'ArrowDown' ||
        code === 'KeyA' ||
        code === 'ArrowLeft' ||
        code === 'KeyD' ||
        code === 'ArrowRight' ||
        code === 'KeyQ' ||
        code === 'KeyE' ||
        code === 'BracketLeft' ||
        code === 'BracketRight' ||
        code === 'PageUp' ||
        code === 'PageDown' ||
        code === 'Enter' ||
        code === 'Space' ||
        code === 'KeyJ' ||
        code === 'Numpad1' ||
        code === 'Comma';

      if (!isNavKey) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      if (code === 'Escape') {
        if (!e.repeat) {
          audioManager.playSfx('ui_cancel', 0, 0.8);
          onClose();
        }
        return;
      }

      if (code === 'KeyW' || code === 'ArrowUp') {
        setFocusId((cur) => {
          const idx = focusItems.indexOf(cur);
          const nextIdx = (idx <= 0 ? focusItems.length : idx) - 1;
          return focusItems[nextIdx];
        });
        audioManager.playSfx('ui_move', 0, 0.75);
        return;
      }

      if (code === 'KeyS' || code === 'ArrowDown') {
        setFocusId((cur) => {
          const idx = focusItems.indexOf(cur);
          const nextIdx = idx < 0 ? 0 : (idx + 1) % focusItems.length;
          return focusItems[nextIdx];
        });
        audioManager.playSfx('ui_move', 0, 0.75);
        return;
      }

      if (code === 'KeyQ' || code === 'BracketLeft') {
        stepTab(-1);
        return;
      }

      if (code === 'KeyE' || code === 'BracketRight') {
        stepTab(1);
        return;
      }

      if (code === 'PageUp') {
        moveListRef.current?.scrollBy({ top: -200, behavior: 'smooth' });
        return;
      }

      if (code === 'PageDown') {
        moveListRef.current?.scrollBy({ top: 200, behavior: 'smooth' });
        return;
      }

      if (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyD' || code === 'ArrowRight') {
        const dir = code === 'KeyA' || code === 'ArrowLeft' ? -1 : 1;
        const volKey = VOLUME_FOCUS_MAP[focusId];
        if (volKey) {
          stepVol(volKey, dir * 0.05);
        } else if (focusId === 'select' && onReturnTitle) {
          setFocusId('title');
          audioManager.playSfx('ui_move', 0, 0.75);
        } else if (focusId === 'title' && onReturnSelect) {
          setFocusId('select');
          audioManager.playSfx('ui_move', 0, 0.75);
        } else if (focusId === 'hitbox') {
          if (!e.repeat) {
            audioManager.playSfx('ui_confirm', 0, 0.75);
            onToggleHitboxDebug();
          }
        } else {
          stepTab(dir);
        }
        return;
      }

      if (
        code === 'Enter' ||
        code === 'Space' ||
        code === 'KeyJ' ||
        code === 'Numpad1' ||
        code === 'Comma'
      ) {
        if (e.repeat) return;
        if (focusId === 'resume') {
          audioManager.playSfx('ui_cancel', 0, 0.8);
          onClose();
        } else if (focusId === 'hitbox') {
          audioManager.playSfx('ui_confirm', 0, 0.8);
          onToggleHitboxDebug();
        } else if (focusId === 'rematch' && onRematch) {
          audioManager.playSfx('ui_confirm', 0, 0.9);
          onRematch();
        } else if (focusId === 'select' && onReturnSelect) {
          audioManager.playSfx('ui_cancel', 0, 0.8);
          onReturnSelect();
        } else if (focusId === 'title' && onReturnTitle) {
          audioManager.playSfx('ui_cancel', 0, 0.8);
          onReturnTitle();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [focusItems, focusId, onClose, onToggleHitboxDebug, onRematch, onReturnSelect, onReturnTitle, stepTab, stepVol]);

  useGamepadNav((ev) => {
    if (ev.action === 'cancel' || ev.action === 'start') {
      if (!ev.repeat) {
        audioManager.playSfx('ui_cancel', 0, 0.8);
        onClose();
      }
      return true;
    }

    if (ev.action === 'up') {
      setFocusId((cur) => {
        const idx = focusItems.indexOf(cur);
        const nextIdx = (idx <= 0 ? focusItems.length : idx) - 1;
        return focusItems[nextIdx];
      });
      audioManager.playSfx('ui_move', 0, 0.75);
      return true;
    }

    if (ev.action === 'down') {
      setFocusId((cur) => {
        const idx = focusItems.indexOf(cur);
        const nextIdx = idx < 0 ? 0 : (idx + 1) % focusItems.length;
        return focusItems[nextIdx];
      });
      audioManager.playSfx('ui_move', 0, 0.75);
      return true;
    }

    if (ev.action === 'tabPrev') {
      stepTab(-1);
      return true;
    }

    if (ev.action === 'tabNext') {
      stepTab(1);
      return true;
    }

    if (ev.action === 'pageUp') {
      moveListRef.current?.scrollBy({ top: -200, behavior: 'smooth' });
      return true;
    }

    if (ev.action === 'pageDown') {
      moveListRef.current?.scrollBy({ top: 200, behavior: 'smooth' });
      return true;
    }

    if (ev.action === 'left' || ev.action === 'right') {
      const dir = ev.action === 'left' ? -1 : 1;
      const volKey = VOLUME_FOCUS_MAP[focusId];
      if (volKey) {
        stepVol(volKey, dir * 0.05);
      } else if (focusId === 'select' && onReturnTitle) {
        setFocusId('title');
        audioManager.playSfx('ui_move', 0, 0.75);
      } else if (focusId === 'title' && onReturnSelect) {
        setFocusId('select');
        audioManager.playSfx('ui_move', 0, 0.75);
      } else if (focusId === 'hitbox') {
        if (!ev.repeat) {
          audioManager.playSfx('ui_confirm', 0, 0.75);
          onToggleHitboxDebug();
        }
      } else {
        stepTab(dir);
      }
      return true;
    }

    if (ev.action === 'confirm' && !ev.repeat) {
      if (focusId === 'resume') {
        audioManager.playSfx('ui_cancel', 0, 0.8);
        onClose();
      } else if (focusId === 'hitbox') {
        audioManager.playSfx('ui_confirm', 0, 0.8);
        onToggleHitboxDebug();
      } else if (focusId === 'rematch' && onRematch) {
        audioManager.playSfx('ui_confirm', 0, 0.9);
        onRematch();
      } else if (focusId === 'select' && onReturnSelect) {
        audioManager.playSfx('ui_cancel', 0, 0.8);
        onReturnSelect();
      } else if (focusId === 'title' && onReturnTitle) {
        audioManager.playSfx('ui_cancel', 0, 0.8);
        onReturnTitle();
      }
      return true;
    }
  }, true);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 50,
        background: 'rgba(5, 7, 18, 0.86)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2.5%',
      }}
    >
      <div
        style={{
          width: '92%',
          height: '90%',
          background: 'linear-gradient(145deg, rgba(14,16,36,0.98), rgba(8,10,22,0.98))',
          border: '1px solid rgba(255, 212, 102, 0.38)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.85)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.85cqw 1.6cqw',
            borderBottom: '1px solid rgba(255,255,255,0.12)',
            background: 'rgba(255,255,255,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.8cqw' }}>
            <Swords size={21} color="#ffd466" />
            <span style={{ fontFamily: 'var(--font-tech)', fontSize: '1.2cqw', fontWeight: 900, letterSpacing: '0.14em' }}>
              {isBattle ? 'PAUSE · 出招表与对战设置' : 'COMMAND LIST & AUDIO · 出招指南与音效'}
            </span>
          </div>
          <button
            type="button"
            tabIndex={-1}
            onMouseEnter={() => {
              if (!isBattle) setFocusId('resume');
            }}
            onClick={() => {
              audioManager.playSfx('ui_cancel', 0, 0.8);
              onClose();
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4cqw',
              padding: '0.38cqw 0.95cqw',
              background: !isBattle && focusId === 'resume' ? 'rgba(255, 212, 102, 0.2)' : 'rgba(255,255,255,0.1)',
              border: !isBattle && focusId === 'resume' ? '2px solid #ffd466' : '1px solid rgba(255,255,255,0.2)',
              boxShadow: !isBattle && focusId === 'resume' ? '0 0 18px rgba(255,212,102,0.5)' : 'none',
              color: '#fff',
              fontSize: '0.8cqw',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <X size={15} /> {!isBattle && focusId === 'resume' ? '▸ ' : ''}继续 / 关闭 (ESC)
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '66% 34%', minHeight: 0 }}>
          {/* Left: Move List */}
          <div style={{ display: 'flex', flexDirection: 'column', padding: '0.95cqw 1.4cqw', borderRight: '1px solid rgba(255,255,255,0.1)', minHeight: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.35cqw', marginBottom: '0.65cqw' }}>
              <span
                style={{
                  fontFamily: 'var(--font-tech)',
                  fontSize: '0.64cqw',
                  padding: '0.18cqw 0.4cqw',
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.18)',
                  color: '#ffd466',
                  fontWeight: 800,
                }}
              >
                [Q / LB]
              </span>
              {CHARACTER_ORDER.map((cid) => {
                const prof = CHARACTERS[cid];
                const active = tabChar === cid;
                const badge = cid === p1Char && cid === p2Char ? '1P / 2P' : cid === p1Char ? '1P' : cid === p2Char ? '2P' : '';
                return (
                  <button
                    key={cid}
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      setTabChar(cid);
                      moveListRef.current?.scrollTo({ top: 0 });
                      audioManager.playSfx('ui_move', 0, 0.7);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35cqw',
                      padding: '0.32cqw 0.56cqw',
                      background: active ? `${prof.accentColor}33` : 'rgba(255,255,255,0.05)',
                      border: `2px solid ${active ? prof.accentColor : 'rgba(255,255,255,0.15)'}`,
                      color: '#fff',
                      fontSize: '0.73cqw',
                      fontWeight: 900,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{prof.nameZh}</span>
                    {badge && (
                      <span style={{ fontSize: '0.62cqw', padding: '0.06cqw 0.3cqw', background: prof.accentColor, color: '#080912' }}>
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
              <span
                style={{
                  fontFamily: 'var(--font-tech)',
                  fontSize: '0.64cqw',
                  padding: '0.18cqw 0.4cqw',
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.18)',
                  color: '#ffd466',
                  fontWeight: 800,
                }}
              >
                [E / RB]
              </span>
            </div>

            <div
              ref={moveListRef}
              style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: '0.4cqw', paddingRight: '0.4cqw' }}
            >
              {ORDERED_MOVES.map((mid) => {
                const m = profile.moves[mid];
                const tagColor = m.isSuper ? '#ffd466' : m.isSpecial ? profile.accentColor : '#94a3b8';
                return (
                  <div
                    key={mid}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1.25fr 1.05fr 0.55fr 1.65fr',
                      alignItems: 'center',
                      gap: '0.6cqw',
                      padding: '0.48cqw 0.78cqw',
                      background: m.isSuper ? 'rgba(255, 212, 102, 0.1)' : 'rgba(255,255,255,0.04)',
                      borderLeft: `3px solid ${tagColor}`,
                      fontSize: '0.75cqw',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 900, color: m.isSuper ? '#ffd466' : '#f8fafc' }}>{m.nameZh}</div>
                      <div style={{ fontSize: '0.64cqw', color: '#94a3b8', fontFamily: 'var(--font-tech)' }}>{m.nameEn}</div>
                    </div>
                    <div style={{ fontFamily: 'var(--font-tech)', fontWeight: 700, color: '#7dd3fc', fontSize: '0.72cqw' }}>
                      {m.commandText}
                    </div>
                    <div style={{ color: '#fda4af', fontWeight: 700, fontSize: '0.71cqw' }}>
                      伤害 {m.multiHitFrames ? `${m.damage}×${m.multiHitFrames.length}` : m.damage}
                    </div>
                    <div style={{ color: '#cbd5e1', fontSize: '0.71cqw' }}>{m.descriptionZh}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Controls, Audio Sliders, Actions */}
          <div style={{ padding: '0.9cqw 1.25cqw', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.55cqw', minHeight: 0 }}>
            <div>
              <div style={{ fontSize: '0.86cqw', fontWeight: 900, color: '#ffd466', marginBottom: '0.42cqw', display: 'flex', alignItems: 'center', gap: '0.4cqw' }}>
                <Volume2 size={16} /> 音频混音控制
              </div>
              {VOLUME_ROWS.map(([key, rowFocusId, label]) => {
                const focused = focusId === rowFocusId;
                return (
                  <div
                    key={key}
                    onMouseEnter={() => setFocusId(rowFocusId)}
                    style={{
                      marginBottom: '0.32cqw',
                      padding: '0.26cqw 0.45cqw',
                      borderRadius: '2px',
                      background: focused ? 'rgba(255, 212, 102, 0.14)' : 'rgba(255, 255, 255, 0.02)',
                      border: focused ? '1.5px solid #ffd466' : '1.5px solid transparent',
                      boxShadow: focused ? '0 0 12px rgba(255, 212, 102, 0.28)' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72cqw', color: focused ? '#ffd466' : '#e2e8f0', fontWeight: focused ? 800 : 600, marginBottom: '0.12cqw' }}>
                      <span>{focused ? '▸ ' : ''}{label}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '0.35cqw' }}>
                        {focused && <span style={{ fontSize: '0.62cqw', opacity: 0.9 }}>◄ ►</span>}
                        <span>{Math.round(volumes[key] * 100)}%</span>
                      </span>
                    </div>
                    <input
                      type="range"
                      tabIndex={-1}
                      min={0}
                      max={1}
                      step={0.05}
                      value={volumes[key]}
                      onChange={(e) => {
                        setFocusId(rowFocusId);
                        updateVol(key, parseFloat(e.target.value));
                      }}
                      style={{ width: '100%', accentColor: focused ? '#ffd466' : '#ff2a5f', cursor: 'pointer', display: 'block' }}
                    />
                  </div>
                );
              })}

              <div style={{ marginTop: '0.45cqw', padding: '0.5cqw 0.65cqw', background: 'rgba(255,255,255,0.05)', fontSize: '0.67cqw', lineHeight: 1.48, color: '#cbd5e1' }}>
                <div style={{ fontWeight: 900, color: '#7dd3fc', marginBottom: '0.18cqw' }}>按键与连招技巧</div>
                <div>• 连携取消：轻(J) → 中(K) → 重(L) → 必杀(U) → 奥义(I)</div>
                <div>• 必杀轻中重：支持角色专属搓招（详见左侧）及 J+U(轻) / U(中) / L+U(重)</div>
                <div>• 按住「后方向键」防御，低段攻击需按「↓+后」蹲防</div>
                <div>• 1P: WASD + J/K/L/U/I/O · 2P: 方向键 + 1~6 / ,./;'[</div>
                <div>• 手柄：摇杆/十字键移动 · X/□轻 Y/△中 B/○重 A/×必杀 · RB/RT奥义 · LB/LT冲刺 · START暂停</div>
              </div>

              <button
                type="button"
                tabIndex={-1}
                onMouseEnter={() => setFocusId('hitbox')}
                onClick={() => {
                  audioManager.playSfx('ui_confirm', 0, 0.8);
                  onToggleHitboxDebug();
                }}
                style={{
                  marginTop: '0.5cqw',
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.48cqw 0.8cqw',
                  background:
                    focusId === 'hitbox'
                      ? hitboxDebug
                        ? 'rgba(56, 189, 248, 0.34)'
                        : 'rgba(255, 212, 102, 0.16)'
                      : hitboxDebug
                      ? 'rgba(56, 189, 248, 0.22)'
                      : 'rgba(255,255,255,0.06)',
                  border:
                    focusId === 'hitbox'
                      ? '2px solid #ffd466'
                      : `1px solid ${hitboxDebug ? '#38bdf8' : 'rgba(255,255,255,0.18)'}`,
                  boxShadow: focusId === 'hitbox' ? '0 0 18px rgba(255, 212, 102, 0.45)' : 'none',
                  color: '#fff',
                  fontSize: '0.76cqw',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45cqw' }}>
                  <Eye size={14} /> {focusId === 'hitbox' ? '▸ ' : ''}显示判定框 (Hitbox/Hurtbox)
                </span>
                <span style={{ color: hitboxDebug ? '#38bdf8' : '#94a3b8', fontWeight: 900 }}>
                  {hitboxDebug ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {isBattle && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4cqw' }}>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseEnter={() => setFocusId('resume')}
                  onClick={() => {
                    audioManager.playSfx('ui_cancel', 0, 0.8);
                    onClose();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45cqw',
                    padding: '0.52cqw',
                    background:
                      focusId === 'resume'
                        ? 'linear-gradient(90deg, rgba(56, 189, 248, 0.35), rgba(255, 212, 102, 0.25))'
                        : 'rgba(56, 189, 248, 0.14)',
                    border: focusId === 'resume' ? '2px solid #ffd466' : '1px solid rgba(56, 189, 248, 0.45)',
                    boxShadow: focusId === 'resume' ? '0 0 20px rgba(255, 212, 102, 0.5)' : 'none',
                    color: '#fff',
                    fontSize: '0.84cqw',
                    fontWeight: 900,
                    cursor: 'pointer',
                  }}
                >
                  <Play size={15} /> {focusId === 'resume' ? '▸ ' : ''}继续战斗 RESUME
                </button>

                {onRematch && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseEnter={() => setFocusId('rematch')}
                    onClick={() => {
                      audioManager.playSfx('ui_confirm', 0, 0.9);
                      onRematch();
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.45cqw',
                      padding: '0.52cqw',
                      background:
                        focusId === 'rematch'
                          ? 'linear-gradient(90deg, #ff2a5f, #e11d48)'
                          : 'rgba(255, 42, 95, 0.32)',
                      border: focusId === 'rematch' ? '2px solid #ffd466' : '1px solid rgba(255, 42, 95, 0.55)',
                      boxShadow: focusId === 'rematch' ? '0 0 20px rgba(255, 212, 102, 0.5)' : 'none',
                      color: '#fff',
                      fontSize: '0.84cqw',
                      fontWeight: 900,
                      cursor: 'pointer',
                    }}
                  >
                    <RotateCcw size={15} /> {focusId === 'rematch' ? '▸ ' : ''}重新开局 REMATCH
                  </button>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.42cqw' }}>
                  {onReturnSelect && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseEnter={() => setFocusId('select')}
                      onClick={() => {
                        audioManager.playSfx('ui_cancel', 0, 0.8);
                        onReturnSelect();
                      }}
                      style={{
                        padding: '0.48cqw',
                        background: focusId === 'select' ? 'rgba(255, 212, 102, 0.22)' : 'rgba(255,255,255,0.1)',
                        border: focusId === 'select' ? '2px solid #ffd466' : '1px solid rgba(255,255,255,0.2)',
                        boxShadow: focusId === 'select' ? '0 0 18px rgba(255, 212, 102, 0.45)' : 'none',
                        color: '#fff',
                        fontSize: '0.76cqw',
                        fontWeight: focusId === 'select' ? 900 : 700,
                        cursor: 'pointer',
                      }}
                    >
                      {focusId === 'select' ? '▸ ' : ''}返回选人
                    </button>
                  )}
                  {onReturnTitle && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseEnter={() => setFocusId('title')}
                      onClick={() => {
                        audioManager.playSfx('ui_cancel', 0, 0.8);
                        onReturnTitle();
                      }}
                      style={{
                        padding: '0.48cqw',
                        background: focusId === 'title' ? 'rgba(255, 212, 102, 0.22)' : 'rgba(255,255,255,0.08)',
                        border: focusId === 'title' ? '2px solid #ffd466' : '1px solid rgba(255,255,255,0.16)',
                        boxShadow: focusId === 'title' ? '0 0 18px rgba(255, 212, 102, 0.45)' : 'none',
                        color: focusId === 'title' ? '#fff' : '#cbd5e1',
                        fontSize: '0.76cqw',
                        fontWeight: focusId === 'title' ? 900 : 700,
                        cursor: 'pointer',
                      }}
                    >
                      {focusId === 'title' ? '▸ ' : ''}返回标题
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Keyboard Navigation Legend */}
        <div
          style={{
            padding: '0.45cqw 1.6cqw',
            borderTop: '1px solid rgba(255,255,255,0.1)',
            background: 'rgba(4, 6, 16, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'var(--font-tech)',
            fontSize: '0.72cqw',
            color: '#ffd466',
            letterSpacing: '0.1em',
          }}
        >
          W/S/↑/↓ 选择 · A/D/←/→ 调音量 · Q/E(LB/RB) 换角色 · PgUp/PgDn(LT/RT) 翻页 · J/A 确认 · ESC/B/START 继续
        </div>
      </div>
    </div>
  );
}
