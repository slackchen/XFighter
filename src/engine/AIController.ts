import { GROUND_Y, MAX_TENSION, STAGE_LEFT, STAGE_RIGHT } from './constants';
import type { Fighter } from './Fighter';
import type { AIDifficulty, MoveId, PlayerInputState, Projectile, SpecialTier } from './types';

function emptyInput(): PlayerInputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    lightPressed: false,
    mediumPressed: false,
    heavyPressed: false,
    lightHeld: false,
    mediumHeld: false,
    heavyHeld: false,
    specialPressed: false,
    superPressed: false,
    dashPressed: false,
    forward: false,
    back: false,
    motion236: false,
    motion623: false,
    motion214: false,
    motion22: false,
    motion46Charge: false,
    motion41236: false,
    motionRapidAttack: false,
    motion66: false,
    motion44: false,
    motion28Charge: false,
    motion28: false,
    motion46: false,
    motion64: false,
    motion63214: false,
    doubleForward: false,
    doubleBack: false,
  };
}

type AITactic = 'footsies' | 'zoning' | 'pressure' | 'disengage' | 'defensive';
type MoveGoal = 'approach' | 'retreat' | 'idle' | 'crouch';

interface QueuedStep {
  move: MoveId;
  tier?: SpecialTier;
}

export class AIController {
  private difficulty: AIDifficulty;
  private tactic: AITactic = 'footsies';
  private tacticTimer = 40;
  private decisionCooldown = 14;
  private moveGoal: MoveGoal = 'idle';
  private moveGoalTimer = 18;
  private blockTimer = 0;
  private blockLow = false;
  private closeRangeTicks = 0;
  private threatSeenFrames = 0;
  private queuedCombo: QueuedStep[] = [];
  private comboStepCooldown = 0;
  private okiGoal: MoveGoal = 'idle';
  private okiGoalTimer = 0;
  private wasOpponentDowned = false;
  private lastLoco: MoveGoal = 'idle';
  private locoHoldFrames = 0;

  constructor(difficulty: AIDifficulty) {
    this.difficulty = difficulty;
  }

  setDifficulty(diff: AIDifficulty): void {
    this.difficulty = diff;
  }

  reset(): void {
    this.tactic = 'footsies';
    this.tacticTimer = 36;
    this.decisionCooldown = 16;
    this.moveGoal = 'idle';
    this.moveGoalTimer = 18;
    this.blockTimer = 0;
    this.blockLow = false;
    this.closeRangeTicks = 0;
    this.threatSeenFrames = 0;
    this.queuedCombo = [];
    this.comboStepCooldown = 0;
    this.okiGoal = 'idle';
    this.okiGoalTimer = 0;
    this.wasOpponentDowned = false;
    this.lastLoco = 'idle';
    this.locoHoldFrames = 0;
  }

  private clearLocoHold(): void {
    this.lastLoco = 'idle';
    this.locoHoldFrames = 0;
  }

  private nextDecisionCooldown(): number {
    if (this.difficulty === 'master') return 10 + Math.floor(Math.random() * 8);
    if (this.difficulty === 'arcade') return 16 + Math.floor(Math.random() * 11);
    return 28 + Math.floor(Math.random() * 15);
  }

  decide(self: Fighter, opponent: Fighter, projectiles: Projectile[]): PlayerInputState {
    const input = emptyInput();
    const dx = opponent.x - self.x;
    const dist = Math.abs(dx);
    const facing: 1 | -1 = dx >= 0 ? 1 : -1;
    const corneredBack =
      (facing === 1 && self.x <= STAGE_LEFT + 30) || (facing === -1 && self.x >= STAGE_RIGHT - 30);
    const nearWallBack =
      (facing === 1 && self.x <= STAGE_LEFT + 120) || (facing === -1 && self.x >= STAGE_RIGHT - 120);

    if (this.locoHoldFrames > 0) this.locoHoldFrames--;
    if (!self.canAct()) {
      this.clearLocoHold();
    }

    const reactionScale = this.difficulty === 'master' ? 1.0 : this.difficulty === 'arcade' ? 0.65 : 0.34;
    const aiCfg = self.profile.aiProfile;
    const prefMin = aiCfg.preferredMin;
    const prefMax = aiCfg.preferredMax;
    const selfHasProj = projectiles.some((p) => p.ownerSlot === self.slot && p.hitsRemaining > 0);
    const canCast = (moveId: MoveId): boolean => self.canUseMove(moveId, selfHasProj);

    // 1. Track crowding inside preferred neutral band so AI avoids smothering the player
    if (dist < prefMin - 20 && !corneredBack) {
      this.closeRangeTicks++;
    } else {
      this.closeRangeTicks = Math.max(0, this.closeRangeTicks - 2);
    }
    if (self.state !== 'attack') {
      this.queuedCombo = [];
    }

    // 2. Hit-confirmed combo chain (Master/Arcade only advance on actual hit connect)
    if (this.queuedCombo.length > 0 && self.state === 'attack' && self.moveCanCancel) {
      const canConfirm = self.moveHitConnected && (this.difficulty !== 'casual' || Math.random() < 0.45);
      if (canConfirm && this.comboStepCooldown <= 0) {
        const nextStep = this.queuedCombo.shift()!;
        if (canCast(nextStep.move)) {
          this.applyMoveButton(input, nextStep.move, facing, nextStep.tier ?? 'medium');
          this.comboStepCooldown = 4;
          this.clearLocoHold();
          return input;
        }
        this.queuedCombo = [];
      }
    }
    if (this.comboStepCooldown > 0) this.comboStepCooldown--;

    // 3. Human-like visual reaction delay for incoming attacks / projectiles
    const threatProj = projectiles.some((p) => {
      if (p.ownerSlot === self.slot) return false;
      if (p.behavior === 'trap_orb' || p.behavior === 'pillar' || p.behavior === 'sky_drop') {
        return Math.abs(p.x - self.x) < 170;
      }
      const movingTowardSelf = (self.x - p.x) * p.vx > 0;
      return movingTowardSelf && Math.abs(p.x - self.x) < 340;
    });
    const oppAttackingNear =
      opponent.state === 'attack' &&
      dist < 350 &&
      opponent.moveFrame <= (opponent.currentMove?.startup ?? 8) + 6;

    if (threatProj || oppAttackingNear) {
      this.threatSeenFrames++;
    } else {
      this.threatSeenFrames = Math.max(0, this.threatSeenFrames - 2);
    }

    const needFrames = this.difficulty === 'master' ? 4 : this.difficulty === 'arcade' ? 8 : 13;
    const blockProb = this.difficulty === 'master' ? 0.82 : this.difficulty === 'arcade' ? 0.58 : 0.32;
    if (
      this.blockTimer <= 0 &&
      self.canAct() &&
      (this.threatSeenFrames === needFrames || (this.threatSeenFrames > needFrames && this.threatSeenFrames % 10 === 0))
    ) {
      if (Math.random() < blockProb) {
        this.blockTimer = 14 + Math.floor(Math.random() * 9);
        this.blockLow = opponent.currentMove?.hitHeight === 'low';
      }
    }

    if (this.blockTimer > 0) {
      this.blockTimer--;
      this.setBack(input, facing);
      if (this.blockLow) input.down = true;
      this.lastLoco = this.blockLow ? 'crouch' : corneredBack ? 'idle' : 'retreat';
      this.locoHoldFrames = 0;
      return input;
    }

    // 4. Anti-air vs jumping opponent
    if (
      !opponent.isGrounded &&
      opponent.y < GROUND_Y - 120 &&
      dist < 290 &&
      self.isGrounded &&
      self.canAct() &&
      this.decisionCooldown <= 0
    ) {
      const antiAirProb = this.difficulty === 'master' ? 0.72 : this.difficulty === 'arcade' ? 0.45 : 0.20;
      if (Math.random() < antiAirProb) {
        const tier: SpecialTier = opponent.y < GROUND_Y - 310 ? 'heavy' : 'medium';
        if (aiCfg.antiAirMove !== '2H' && canCast(aiCfg.antiAirMove)) {
          this.applyMoveButton(input, Math.random() < 0.65 ? aiCfg.antiAirMove : '2H', facing, tier);
        } else {
          this.applyMoveButton(input, '2H', facing, tier);
        }
        this.decisionCooldown = this.difficulty === 'master' ? 14 : this.difficulty === 'arcade' ? 22 : 34;
        this.clearLocoHold();
        return input;
      }
    }

    // 5. Whiff punish if opponent misses a heavy/medium swing nearby
    if (
      opponent.state === 'attack' &&
      opponent.currentMove &&
      opponent.moveFrame >= opponent.currentMove.startup + opponent.currentMove.active + 3 &&
      dist < 380 &&
      self.isGrounded &&
      self.canAct() &&
      this.decisionCooldown <= 0
    ) {
      const whiffProb = this.difficulty === 'master' ? 0.65 : this.difficulty === 'arcade' ? 0.38 : 0.14;
      if (Math.random() < whiffProb) {
        const roll = Math.random();
        if (roll < 0.45 || !canCast('special_3')) {
          this.applyMoveButton(input, '5M', facing);
          if (this.difficulty !== 'casual') {
            this.queuedCombo = canCast('special_3') ? [{ move: '5H' }, { move: 'special_3', tier: 'medium' }] : [{ move: '5H' }];
          }
        } else if (roll < 0.75) {
          this.applyMoveButton(input, '2M', facing);
          if (this.difficulty !== 'casual') {
            this.queuedCombo = canCast('special_2') ? [{ move: '2H' }, { move: 'special_2', tier: 'medium' }] : [{ move: '2H' }];
          }
        } else {
          this.applyMoveButton(input, 'special_3', facing, 'medium');
        }
        this.decisionCooldown = this.nextDecisionCooldown();
        this.clearLocoHold();
        return input;
      }
    }

    // 6. Respect downed / waking opponent with committed, hysteresis-protected oki spacing
    if (opponent.state === 'knockdown' || opponent.state === 'wakeup') {
      if (this.decisionCooldown > 0) this.decisionCooldown--;
      const justDowned = !this.wasOpponentDowned;
      this.wasOpponentDowned = true;
      if (this.okiGoalTimer > 0) this.okiGoalTimer--;

      if (justDowned || this.okiGoalTimer <= 0) {
        if (dist < 285 && !nearWallBack) {
          if (dist < 200 && self.isGrounded && self.canAct() && this.decisionCooldown <= 0 && Math.random() < 0.35) {
            input.dashPressed = true;
            this.setBack(input, facing);
            this.decisionCooldown = this.nextDecisionCooldown();
            this.okiGoal = 'idle';
            this.okiGoalTimer = 24;
            this.clearLocoHold();
            return input;
          }
          this.okiGoal = 'retreat';
          this.okiGoalTimer = 22 + Math.floor(Math.random() * 14);
        } else if (dist > 540) {
          this.okiGoal = 'approach';
          this.okiGoalTimer = 22 + Math.floor(Math.random() * 14);
        } else {
          this.okiGoal = Math.random() < 0.35 ? 'crouch' : 'idle';
          this.okiGoalTimer = 26 + Math.floor(Math.random() * 18);
        }
      }

      if (this.okiGoal === 'retreat' && (dist >= 340 || corneredBack)) {
        this.okiGoal = Math.random() < 0.35 ? 'crouch' : 'idle';
        this.okiGoalTimer = 24 + Math.floor(Math.random() * 16);
      } else if (this.okiGoal === 'approach' && dist <= 430) {
        this.okiGoal = 'idle';
        this.okiGoalTimer = 24 + Math.floor(Math.random() * 14);
      }

      if (
        dist >= 300 &&
        dist <= 470 &&
        self.isGrounded &&
        self.canAct() &&
        this.decisionCooldown <= 0 &&
        canCast('special_1')
      ) {
        this.decisionCooldown = this.nextDecisionCooldown();
        if (Math.random() < 0.36 * reactionScale) {
          this.applyMoveButton(input, 'special_1', facing, 'light');
          this.okiGoalTimer = 20;
          this.clearLocoHold();
          return input;
        }
      }

      this.applyLocomotion(input, this.okiGoal, facing, dist, corneredBack, self.canAct());
      return input;
    }

    this.wasOpponentDowned = false;
    this.okiGoalTimer = 0;

    // 7. Update tactical state (Anti-crowding disengage -> neutral footsies / zoning / pressure)
    if (this.closeRangeTicks > 42 && !nearWallBack && this.tactic !== 'disengage' && this.tactic !== 'pressure') {
      this.tactic = 'disengage';
      this.tacticTimer = 42 + Math.floor(Math.random() * 26);
      this.moveGoal = 'retreat';
      this.moveGoalTimer = 26;
    } else if (this.tacticTimer > 0) {
      this.tacticTimer--;
    } else {
      this.chooseNextTactic(dist, prefMin, prefMax, self, nearWallBack);
    }

    // Disengage mode: explicitly step/backdash out to comfortable neutral spacing
    if (this.tactic === 'disengage') {
      if (dist >= prefMin + 35 || corneredBack) {
        this.tactic = 'footsies';
        this.tacticTimer = 48;
        this.closeRangeTicks = 0;
        this.moveGoal = 'idle';
        this.moveGoalTimer = 18;
      } else {
        if (this.decisionCooldown > 0) this.decisionCooldown--;
        if (dist < 280 && self.isGrounded && self.canAct() && this.decisionCooldown <= 0) {
          this.decisionCooldown = this.nextDecisionCooldown();
          if (Math.random() < 0.30) {
            input.dashPressed = true;
            this.setBack(input, facing);
            this.clearLocoHold();
            return input;
          }
        }
        this.applyLocomotion(input, 'retreat', facing, dist, corneredBack, self.canAct());
        return input;
      }
    }

    // 8. Micro-step shimmy locomotion around preferred spacing band
    if (this.moveGoalTimer > 0) {
      this.moveGoalTimer--;
    } else {
      this.moveGoalTimer = 20 + Math.floor(Math.random() * 16);
      this.pickMicroMoveGoal(dist, prefMin, prefMax, nearWallBack);
    }

    // 9. Paced decision tick for pokes, specials, and air-checks
    if (this.decisionCooldown > 0) {
      this.decisionCooldown--;
    } else if (self.isGrounded && self.canAct()) {
      this.decisionCooldown = this.nextDecisionCooldown();
      const roll = Math.random();

      if (self.tension >= MAX_TENSION && dist < 440 && roll < 0.34 * reactionScale) {
        input.superPressed = true;
        this.clearLocoHold();
        return input;
      }

      if (dist > prefMax + 40) {
        // Long / zoning range: maintain composure with projectiles & patient footsies
        if (roll < 0.44 * (0.55 + reactionScale * 0.45) && canCast('special_1')) {
          const projTier: SpecialTier = dist > 640 ? 'heavy' : 'medium';
          this.applyMoveButton(input, 'special_1', facing, projTier);
          this.clearLocoHold();
          return input;
        } else if (
          aiCfg.zoningBias > 0.35 &&
          dist < 720 &&
          this.tactic === 'pressure' &&
          roll < 0.56 &&
          canCast(aiCfg.pokeSpecial)
        ) {
          this.applyMoveButton(input, aiCfg.pokeSpecial, facing, 'heavy');
          this.clearLocoHold();
          return input;
        } else if (dist > 840 && roll < 0.72) {
          input.dashPressed = true;
          this.setForward(input, facing);
          this.clearLocoHold();
          return input;
        } else if (roll < 0.82) {
          this.moveGoal = 'approach';
        } else {
          this.moveGoal = 'idle';
        }
      } else if (dist >= prefMin - 50) {
        // Sweet-spot neutral footsies band
        if (roll < 0.28 && canCast('special_1')) {
          this.applyMoveButton(input, 'special_1', facing, dist > prefMin + 60 ? 'medium' : 'light');
          this.clearLocoHold();
          return input;
        } else if (roll < 0.46) {
          this.applyMoveButton(input, '5M', facing);
          if (this.difficulty !== 'casual') {
            this.queuedCombo = canCast(aiCfg.pokeSpecial)
              ? [{ move: '5H' }, { move: aiCfg.pokeSpecial, tier: 'medium' }]
              : [{ move: '5H' }];
          }
          this.clearLocoHold();
          return input;
        } else if (roll < 0.58) {
          this.applyMoveButton(input, '2M', facing);
          if (this.difficulty !== 'casual') {
            this.queuedCombo = canCast('special_1')
              ? [{ move: '2H' }, { move: 'special_1', tier: 'heavy' }]
              : [{ move: '2H' }];
          }
          this.clearLocoHold();
          return input;
        } else if (this.tactic === 'pressure' && roll < 0.72 && canCast(aiCfg.midSpecial)) {
          this.applyMoveButton(input, aiCfg.midSpecial, facing, 'medium');
          this.clearLocoHold();
          return input;
        } else if (this.tactic === 'pressure' && roll < 0.80) {
          input.up = true;
          this.setForward(input, facing);
          this.clearLocoHold();
          return input;
        } else {
          this.pickMicroMoveGoal(dist, prefMin, prefMax, nearWallBack);
        }
      } else if (dist >= 255) {
        // Slightly inside comfortable spacing: mostly disengage back to neutral OR throw defensive poke
        if (roll < 0.46 && !nearWallBack) {
          this.tactic = 'disengage';
          this.tacticTimer = 38;
          this.applyLocomotion(input, 'retreat', facing, dist, corneredBack, self.canAct());
          return input;
        } else if (roll < 0.66) {
          this.applyMoveButton(input, '5M', facing);
          this.clearLocoHold();
          return input;
        } else if (roll < 0.82 || !canCast('special_1')) {
          this.applyMoveButton(input, '2M', facing);
          this.clearLocoHold();
          return input;
        } else {
          this.applyMoveButton(input, 'special_1', facing, 'light');
          this.clearLocoHold();
          return input;
        }
      } else {
        // Close skirmish (< 255px): disengage / backdash OR fast check
        if (roll < 0.44 && !nearWallBack) {
          this.tactic = 'disengage';
          this.tacticTimer = 38;
          if (Math.random() < 0.45) {
            input.dashPressed = true;
            this.setBack(input, facing);
            this.clearLocoHold();
          } else {
            this.applyLocomotion(input, 'retreat', facing, dist, corneredBack, self.canAct());
          }
          return input;
        } else if (roll < 0.64) {
          this.applyMoveButton(input, '5L', facing);
          if (this.difficulty === 'master') {
            this.queuedCombo =
              self.tension >= MAX_TENSION
                ? [{ move: '5M' }, { move: '5H' }, { move: 'super' }]
                : canCast('special_3')
                ? [{ move: '5M' }, { move: '5H' }, { move: 'special_3', tier: 'light' }]
                : [{ move: '5M' }, { move: '5H' }];
          } else if (this.difficulty === 'arcade') {
            this.queuedCombo = canCast('special_1')
              ? [{ move: '5M' }, { move: 'special_1', tier: 'light' }]
              : [{ move: '5M' }, { move: '5H' }];
          }
          this.clearLocoHold();
          return input;
        } else if (roll < 0.80) {
          this.applyMoveButton(input, '2L', facing);
          if (this.difficulty !== 'casual') {
            this.queuedCombo = canCast('special_2')
              ? [{ move: '2M' }, { move: 'special_2', tier: 'light' }]
              : [{ move: '2M' }, { move: '2H' }];
          }
          this.clearLocoHold();
          return input;
        } else if (roll < 0.90 || !canCast('special_2')) {
          this.applyMoveButton(input, '5H', facing);
          this.clearLocoHold();
          return input;
        } else {
          this.applyMoveButton(input, 'special_2', facing, 'light');
          this.clearLocoHold();
          return input;
        }
      }
    }

    // Air attack if currently airborne near opponent
    if (!self.isGrounded && self.vy > -140 && dist < 260 && Math.random() < 0.22) {
      if (Math.random() < 0.5) input.mediumPressed = true;
      else input.heavyPressed = true;
      this.clearLocoHold();
      return input;
    }

    // Apply micro locomotion goal — commit idle once threshold is reached so walk/idle never chatters
    if (this.moveGoal === 'approach' && this.tactic !== 'pressure' && dist <= prefMin - 15) {
      this.moveGoal = 'idle';
      this.moveGoalTimer = Math.max(this.moveGoalTimer, 18);
    }
    if (this.moveGoal === 'retreat' && corneredBack) {
      this.moveGoal = 'idle';
      this.moveGoalTimer = Math.max(this.moveGoalTimer, 18);
    }
    this.applyLocomotion(input, this.moveGoal, facing, dist, corneredBack, self.canAct());

    return input;
  }

  private applyLocomotion(
    input: PlayerInputState,
    desired: MoveGoal,
    facing: 1 | -1,
    dist: number,
    corneredBack: boolean,
    canAct: boolean
  ): void {
    let goal = desired;
    if (goal === 'retreat' && corneredBack) {
      goal = 'idle';
    }
    if (goal === 'approach' && dist < 120) {
      goal = 'idle';
    }

    if (canAct) {
      if (goal !== this.lastLoco) {
        const lastForcedStop =
          (this.lastLoco === 'retreat' && corneredBack) ||
          (this.lastLoco === 'approach' && dist < 120);
        if (this.locoHoldFrames > 0 && !lastForcedStop) {
          goal = this.lastLoco;
        } else {
          this.lastLoco = goal;
          this.locoHoldFrames = 10;
        }
      }
    }

    if (goal === 'approach') {
      this.setForward(input, facing);
    } else if (goal === 'retreat') {
      this.setBack(input, facing);
    } else if (goal === 'crouch') {
      input.down = true;
    }
  }

  private chooseNextTactic(
    dist: number,
    prefMin: number,
    prefMax: number,
    self: Fighter,
    corneredBack: boolean
  ): void {
    const r = Math.random();
    const { zoningBias, rushdownBias } = self.profile.aiProfile;
    if (dist < prefMin - 40) {
      const disProb = corneredBack ? 0 : rushdownBias > 0.65 ? 0.34 : 0.55;
      this.tactic = r < disProb ? 'disengage' : r < 0.75 ? 'footsies' : 'pressure';
      this.tacticTimer = 34 + Math.floor(Math.random() * 24);
    } else if (dist > prefMax + 100) {
      this.tactic = r < zoningBias ? 'zoning' : r < 0.78 ? 'footsies' : 'pressure';
      this.tacticTimer = 42 + Math.floor(Math.random() * 28);
    } else {
      if (r < 0.52) {
        this.tactic = 'footsies';
        this.tacticTimer = 45 + Math.floor(Math.random() * 30);
      } else if (r < 0.52 + zoningBias * 0.45) {
        this.tactic = 'zoning';
        this.tacticTimer = 40 + Math.floor(Math.random() * 25);
      } else if (r < 0.88) {
        this.tactic = 'pressure';
        this.tacticTimer = 36 + Math.floor(Math.random() * 20);
      } else {
        this.tactic = corneredBack ? 'footsies' : 'disengage';
        this.tacticTimer = 32 + Math.floor(Math.random() * 18);
      }
    }
  }

  private pickMicroMoveGoal(dist: number, prefMin: number, prefMax: number, corneredBack: boolean): void {
    const r = Math.random();
    if (dist < prefMin - 30) {
      if (corneredBack) {
        this.moveGoal = r < 0.72 ? 'idle' : 'crouch';
      } else {
        this.moveGoal = r < 0.65 ? 'retreat' : r < 0.90 ? 'idle' : 'crouch';
      }
    } else if (dist > prefMax + 40) {
      this.moveGoal = r < 0.68 ? 'approach' : 'idle';
    } else {
      const allowApproach = dist > prefMin + 25 || (this.tactic === 'pressure' && dist > 165);
      if (r < 0.34) {
        this.moveGoal = 'idle';
      } else if (r < 0.62) {
        this.moveGoal = corneredBack ? 'idle' : 'retreat';
      } else if (r < 0.86) {
        this.moveGoal = allowApproach ? 'approach' : 'idle';
      } else {
        this.moveGoal = 'crouch';
      }
    }
  }

  private setForward(input: PlayerInputState, facing: 1 | -1): void {
    input.forward = true;
    if (facing === 1) input.right = true;
    else input.left = true;
  }

  private setBack(input: PlayerInputState, facing: 1 | -1): void {
    input.back = true;
    if (facing === 1) input.left = true;
    else input.right = true;
  }

  private applyMoveButton(
    input: PlayerInputState,
    move: MoveId,
    facing: 1 | -1,
    tier: SpecialTier = 'medium'
  ): void {
    switch (move) {
      case '5L':
        input.lightPressed = true;
        break;
      case '5M':
        input.mediumPressed = true;
        break;
      case '5H':
        input.heavyPressed = true;
        break;
      case '2L':
        input.down = true;
        input.lightPressed = true;
        break;
      case '2M':
        input.down = true;
        input.mediumPressed = true;
        break;
      case '2H':
        input.down = true;
        input.heavyPressed = true;
        break;
      case 'jL':
        input.lightPressed = true;
        break;
      case 'jM':
        input.mediumPressed = true;
        break;
      case 'jH':
        input.heavyPressed = true;
        break;
      case 'special_1':
        input.specialPressed = true;
        if (tier === 'light') input.lightHeld = true;
        else if (tier === 'heavy') input.heavyHeld = true;
        break;
      case 'special_2':
        input.specialPressed = true;
        if (tier === 'light') input.lightHeld = true;
        else if (tier === 'heavy') input.heavyHeld = true;
        this.setForward(input, facing);
        break;
      case 'special_3':
        input.specialPressed = true;
        if (tier === 'light') input.lightHeld = true;
        else if (tier === 'heavy') input.heavyHeld = true;
        input.down = true;
        break;
      case 'super':
        input.superPressed = true;
        break;
    }
  }
}
