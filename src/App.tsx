import { Gamepad2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { audioManager } from './engine/AudioManager';
import { STAGES } from './engine/StageData';
import type { GameMode, MatchConfig } from './engine/types';
import { BattleScreen } from './ui/BattleScreen';
import { CharacterSelect } from './ui/CharacterSelect';
import { MoveListModal } from './ui/MoveListModal';
import { TitleScreen } from './ui/TitleScreen';
import { useGamepadStatus } from './ui/useGamepad';
import { VsSplashScreen } from './ui/VsSplashScreen';

type ScreenName = 'title' | 'select' | 'vs' | 'battle';

const DEFAULT_CONFIG: MatchConfig = {
  mode: 'arcade',
  stageId: 'shrine',
  aiDifficulty: 'arcade',
  p1Char: 'rin',
  p2Char: 'lia',
  p1Palette: 1,
  p2Palette: 1,
};

export default function App() {
  const [screen, setScreen] = useState<ScreenName>('title');
  const [matchConfig, setMatchConfig] = useState<MatchConfig>(DEFAULT_CONFIG);
  const [showTitleSettings, setShowTitleSettings] = useState(false);
  const [hitboxDebug, setHitboxDebug] = useState(false);
  const [battleKey, setBattleKey] = useState(1);
  const gpStatus = useGamepadStatus();
  const [gpToast, setGpToast] = useState<{ id: number; text: string; isConn: boolean } | null>(null);

  useEffect(() => {
    const ev = gpStatus.lastEvent;
    if (!ev) return;
    const text = ev.kind === 'connected' ? `手柄已连接 · ${ev.slot}P` : `手柄已断开 · ${ev.slot}P`;
    setGpToast({ id: ev.id, text, isConn: ev.kind === 'connected' });
    const timer = window.setTimeout(() => {
      setGpToast((cur) => (cur?.id === ev.id ? null : cur));
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [gpStatus.lastEvent?.id]);

  const handleSelectMode = useCallback((mode: GameMode) => {
    setMatchConfig((prev) => ({ ...prev, mode }));
    setScreen('select');
  }, []);

  const handleConfirmCharacters = useCallback((nextConfig: MatchConfig) => {
    setMatchConfig(nextConfig);
    setScreen('vs');
  }, []);

  const handleVsComplete = useCallback(() => {
    setBattleKey((k) => k + 1);
    setScreen('battle');
    void audioManager.playBgm(STAGES[matchConfig.stageId].bgmKey, true, 0.45);
  }, [matchConfig.stageId]);

  const handleReturnToSelect = useCallback(() => {
    setHitboxDebug(false);
    setScreen('select');
    void audioManager.playBgm('bgm_menu', true, 0.5);
  }, []);

  const handleReturnToTitle = useCallback(() => {
    setHitboxDebug(false);
    setScreen('title');
    void audioManager.playBgm('bgm_menu', true, 0.5);
  }, []);

  const handleRematch = useCallback(() => {
    setBattleKey((k) => k + 1);
    void audioManager.playBgm(STAGES[matchConfig.stageId].bgmKey, true, 0.35);
  }, [matchConfig.stageId]);

  return (
    <div className="viewport-shell">
      <div className="stage-frame">
        {screen === 'title' && (
          <TitleScreen
            onSelectMode={handleSelectMode}
            onOpenSettings={() => setShowTitleSettings(true)}
            disabled={showTitleSettings}
          />
        )}

        {screen === 'select' && (
          <CharacterSelect
            initialConfig={matchConfig}
            onConfirm={handleConfirmCharacters}
            onBack={handleReturnToTitle}
          />
        )}

        {screen === 'vs' && (
          <VsSplashScreen
            config={matchConfig}
            onComplete={handleVsComplete}
          />
        )}

        {screen === 'battle' && (
          <BattleScreen
            key={battleKey}
            config={matchConfig}
            hitboxDebug={hitboxDebug}
            onToggleHitboxDebug={() => setHitboxDebug((v) => !v)}
            onRematch={handleRematch}
            onReturnSelect={handleReturnToSelect}
            onReturnTitle={handleReturnToTitle}
          />
        )}

        {showTitleSettings && (
          <MoveListModal
            isBattle={false}
            p1Char={matchConfig.p1Char}
            p2Char={matchConfig.p2Char}
            hitboxDebug={hitboxDebug}
            onToggleHitboxDebug={() => setHitboxDebug((v) => !v)}
            onClose={() => setShowTitleSettings(false)}
          />
        )}

        {gpStatus.count > 0 && (
          <div
            style={{
              position: 'absolute',
              top: '0.35cqw',
              left: '0.6cqw',
              zIndex: 45,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '0.32cqw',
              padding: '0.14cqw 0.48cqw',
              background: 'rgba(5, 7, 18, 0.62)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              fontFamily: 'var(--font-tech)',
              fontSize: '0.58cqw',
              fontWeight: 700,
              letterSpacing: '0.08em',
              color: '#7dd3fc',
            }}
          >
            <Gamepad2 size={13} />
            <span>{gpStatus.count >= 2 ? '1P · 2P' : '1P'}</span>
          </div>
        )}

        {gpToast && (
          <div
            key={gpToast.id}
            style={{
              position: 'absolute',
              top: '1.1cqw',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 60,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4cqw',
              padding: '0.35cqw 0.95cqw',
              background: 'rgba(8, 10, 24, 0.92)',
              border: `1.5px solid ${gpToast.isConn ? '#38bdf8' : '#fb7185'}`,
              boxShadow: `0 6px 24px rgba(0,0,0,0.75), 0 0 16px ${gpToast.isConn ? 'rgba(56,189,248,0.35)' : 'rgba(251,113,133,0.35)'}`,
              fontFamily: 'var(--font-tech)',
              fontSize: '0.74cqw',
              fontWeight: 800,
              letterSpacing: '0.1em',
              color: gpToast.isConn ? '#e0f2fe' : '#ffe4e6',
            }}
          >
            <Gamepad2 size={14} />
            <span>{gpToast.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}
