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
  particleTheme: 'sakura' | 'cyber' | 'golden';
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
  sanctum: {
    id: 'sanctum',
    nameZh: '圣辉穹顶圣殿',
    nameEn: 'GOLDEN ASTRAL SANCTUM',
    subtitleZh: '极光彩窗穹顶',
    accentColor: '#f59e0b',
    skyUrl: '/assets/images/stage3_sky.png',
    midgroundUrl: '/assets/images/stage3_midground.png',
    floorUrl: '/assets/images/stage3_floor.png',
    bgmKey: 'bgm_battle_3',
    particleTheme: 'golden',
  },
};

export const STAGE_ORDER: StageId[] = ['shrine', 'skybridge', 'sanctum'];
