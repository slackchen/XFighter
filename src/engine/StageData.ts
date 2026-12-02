import type { BgmKey } from './AudioManager';
import type { StageId } from './types';

export interface StageConfig {
  id: StageId;
  nameZh: string;
  nameEn: string;
  subtitleZh: string;
  accentColor: string;
  skyUrl: string;
  midgroundUrl: string;
  floorUrl: string;
  bgmKey: BgmKey;
  particleTheme: 'sakura' | 'cyber';
}

export const STAGES: Record<StageId, StageConfig> = {
  shrine: {
    id: 'shrine',
    nameZh: '绯月星穹神社',
    nameEn: 'CRIMSON MOON SHRINE',
    subtitleZh: '樱落天台',
    accentColor: '#ff4270',
    skyUrl: '/assets/images/stage_sky.png',
    midgroundUrl: '/assets/images/stage_midground.png',
    floorUrl: '/assets/images/stage_floor.png',
    bgmKey: 'bgm_battle',
    particleTheme: 'sakura',
  },
  skybridge: {
    id: 'skybridge',
    nameZh: '苍穹星港天桥',
    nameEn: 'CELESTIAL NEO-SKYBRIDGE',
    subtitleZh: '浮空霓虹穹顶',
    accentColor: '#38bdf8',
    skyUrl: '/assets/images/stage2_sky.png',
    midgroundUrl: '/assets/images/stage2_midground.png',
    floorUrl: '/assets/images/stage2_floor.png',
    bgmKey: 'bgm_battle_2',
    particleTheme: 'cyber',
  },
};

export const STAGE_ORDER: StageId[] = ['shrine', 'skybridge'];
