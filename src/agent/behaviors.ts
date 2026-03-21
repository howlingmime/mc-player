import type { Bot } from 'mineflayer';
import { Vec3 } from 'vec3';

/**
 * Idle behaviors that make the bot feel more lifelike.
 * These are small physical actions performed between decisions.
 */
export class IdleBehaviors {
  private bot: Bot;
  private enabled = true;
  private idleTimer: NodeJS.Timeout | null = null;
  private busy = false;

  // Timing
  private readonly MIN_IDLE_INTERVAL = 3000;
  private readonly MAX_IDLE_INTERVAL = 12000;

  constructor(bot: Bot) {
    this.bot = bot;
  }

  start() {
    this.enabled = true;
    this.scheduleNext();
  }

  stop() {
    this.enabled = false;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  /** Mark the bot as busy (suppress idle behaviors during actions) */
  setBusy(busy: boolean) {
    this.busy = busy;
  }

  private scheduleNext() {
    if (!this.enabled) return;
    const delay = this.MIN_IDLE_INTERVAL + Math.random() * (this.MAX_IDLE_INTERVAL - this.MIN_IDLE_INTERVAL);
    this.idleTimer = setTimeout(() => this.performIdleAction(), delay);
  }

  private async performIdleAction() {
    if (!this.enabled || this.busy) {
      this.scheduleNext();
      return;
    }

    try {
      const action = this.pickIdleAction();
      await action();
    } catch {
      // Idle actions are non-critical, ignore errors
    }

    this.scheduleNext();
  }

  private pickIdleAction(): () => Promise<void> {
    const actions = [
      () => this.lookAround(),
      () => this.lookAround(),
      () => this.lookAtNearbyEntity(),
      () => this.lookAtNearbyEntity(),
      () => this.smallHeadMovement(),
      () => this.smallHeadMovement(),
      () => this.randomJump(),
      () => this.sneakPeek(),
      () => this.lookAtInterestingBlock(),
      () => this.swingArm(),
    ];

    // Weight some actions higher based on context
    const nearbyEntities = Object.values(this.bot.entities).filter(
      e => e !== this.bot.entity && this.bot.entity.position.distanceTo(e.position) < 10
    );

    // If entities are nearby, much more likely to look at them
    if (nearbyEntities.length > 0 && Math.random() < 0.6) {
      return () => this.lookAtNearbyEntity();
    }

    return actions[Math.floor(Math.random() * actions.length)];
  }

  /** Smoothly look in a random direction */
  private async lookAround(): Promise<void> {
    const yaw = this.bot.entity.yaw + (Math.random() - 0.5) * Math.PI;
    const pitch = (Math.random() - 0.5) * 0.8; // Mostly horizontal
    await this.bot.look(yaw, pitch, false); // false = not instant, smooth movement
  }

  /** Look at the nearest entity (player, animal, mob) */
  private async lookAtNearbyEntity(): Promise<void> {
    const entities = Object.values(this.bot.entities)
      .filter(e => e !== this.bot.entity)
      .sort((a, b) =>
        this.bot.entity.position.distanceTo(a.position) -
        this.bot.entity.position.distanceTo(b.position)
      );

    if (entities.length === 0) return;

    // Prefer players over other entities
    const players = entities.filter(e => e.type === 'player');
    const target = players.length > 0 ? players[0] : entities[0];

    const headPos = target.position.offset(0, target.height || 1.6, 0);
    await this.bot.lookAt(headPos, false);
  }

  /** Small subtle head movement (like breathing/fidgeting) */
  private async smallHeadMovement(): Promise<void> {
    const yaw = this.bot.entity.yaw + (Math.random() - 0.5) * 0.3;
    const pitch = this.bot.entity.pitch + (Math.random() - 0.5) * 0.2;
    await this.bot.look(yaw, pitch, false);
  }

  /** Occasional jump (like being excited or restless) */
  private async randomJump(): Promise<void> {
    if (this.bot.entity.onGround) {
      this.bot.setControlState('jump', true);
      await this.sleep(100);
      this.bot.setControlState('jump', false);
    }
  }

  /** Quick sneak/unsneak (peeking gesture) */
  private async sneakPeek(): Promise<void> {
    this.bot.setControlState('sneak', true);
    await this.sleep(200 + Math.random() * 300);
    this.bot.setControlState('sneak', false);
  }

  /** Look at an interesting nearby block (ores, chests, etc.) */
  private async lookAtInterestingBlock(): Promise<void> {
    const interestingBlocks = [
      'chest', 'diamond_ore', 'gold_ore', 'iron_ore', 'coal_ore',
      'crafting_table', 'furnace', 'enchanting_table', 'bookshelf',
      'spawner', 'lava', 'water', 'flower',
    ];

    const found = this.bot.findBlocks({
      matching: (block) => interestingBlocks.some(name => block.name.includes(name)),
      maxDistance: 12,
      count: 5,
    });

    if (found.length === 0) return;

    const target = found[Math.floor(Math.random() * found.length)];
    await this.bot.lookAt(new Vec3(target.x + 0.5, target.y + 0.5, target.z + 0.5), false);
  }

  /** Swing arm (like waving or being fidgety) */
  private async swingArm(): Promise<void> {
    this.bot.swingArm('right');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
