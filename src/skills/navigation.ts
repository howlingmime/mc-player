import pathfinderPkg from 'mineflayer-pathfinder';
const { goals } = pathfinderPkg;
import type { Skill, SkillContext, SkillResult } from './index.js';
import { Vec3 } from 'vec3';

export class NavigationSkills {
  private ctx: SkillContext;

  constructor(context: SkillContext) {
    this.ctx = context;
  }

  getSkills(): Skill[] {
    return [
      this.gotoPosition(),
      this.gotoPlayer(),
      this.followPlayer(),
      this.stopFollowing(),
      this.wander(),
      this.flee(),
    ];
  }

  private gotoPosition(): Skill {
    return {
      name: 'goto',
      description: 'Navigate to specific coordinates',
      parameters: {
        x: { type: 'number', description: 'X coordinate', required: true },
        y: { type: 'number', description: 'Y coordinate', required: true },
        z: { type: 'number', description: 'Z coordinate', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { x, y, z } = params as { x: number; y: number; z: number };
        const goal = new goals.GoalBlock(x, y, z);

        try {
          await this.ctx.bot.pathfinder.goto(goal);
          return { success: true, message: `Arrived at ${x}, ${y}, ${z}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to reach ${x}, ${y}, ${z}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private gotoPlayer(): Skill {
    return {
      name: 'gotoPlayer',
      description: 'Navigate to a player',
      parameters: {
        username: { type: 'string', description: 'Player username', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { username } = params as { username: string };
        const player = this.ctx.bot.players[username];

        if (!player?.entity) {
          return { success: false, message: `Player ${username} not found or too far away` };
        }

        const goal = new goals.GoalNear(
          player.entity.position.x,
          player.entity.position.y,
          player.entity.position.z,
          2
        );

        try {
          await this.ctx.bot.pathfinder.goto(goal);
          return { success: true, message: `Arrived near ${username}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to reach ${username}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private followPlayer(): Skill {
    return {
      name: 'follow',
      description: 'Follow a player continuously',
      parameters: {
        username: { type: 'string', description: 'Player username', required: true },
        distance: { type: 'number', description: 'Distance to maintain (default: 2)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { username, distance = 2 } = params as { username: string; distance?: number };
        const player = this.ctx.bot.players[username];

        if (!player?.entity) {
          return { success: false, message: `Player ${username} not found` };
        }

        const goal = new goals.GoalFollow(player.entity, distance);
        this.ctx.bot.pathfinder.setGoal(goal, true); // true = dynamic, keeps following

        return { success: true, message: `Now following ${username}` };
      },
    };
  }

  private stopFollowing(): Skill {
    return {
      name: 'stop',
      description: 'Stop current movement or following',
      parameters: {},
      execute: async (): Promise<SkillResult> => {
        this.ctx.bot.pathfinder.stop();
        return { success: true, message: 'Stopped movement' };
      },
    };
  }

  private wander(): Skill {
    return {
      name: 'wander',
      description: 'Wander randomly within a radius',
      parameters: {
        radius: { type: 'number', description: 'Maximum distance to wander (default: 16)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { radius = 16 } = params as { radius?: number };
        const pos = this.ctx.bot.entity.position;

        // Pick a random position within radius
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.random() * radius;
        const x = Math.floor(pos.x + Math.cos(angle) * dist);
        const z = Math.floor(pos.z + Math.sin(angle) * dist);

        // Find the ground level at that position
        const block = this.ctx.bot.blockAt(new Vec3(x, pos.y, z));
        const y = block ? Math.floor(pos.y) : Math.floor(pos.y);

        const goal = new goals.GoalNear(x, y, z, 1);

        try {
          await this.ctx.bot.pathfinder.goto(goal);
          return { success: true, message: `Wandered to ${x}, ${y}, ${z}` };
        } catch {
          return { success: true, message: 'Finished wandering' };
        }
      },
    };
  }

  private flee(): Skill {
    return {
      name: 'flee',
      description: 'Run away from current position or entity',
      parameters: {
        distance: { type: 'number', description: 'Distance to flee (default: 16)' },
        fromEntity: { type: 'string', description: 'Entity name to flee from' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { distance = 16, fromEntity } = params as { distance?: number; fromEntity?: string };
        const pos = this.ctx.bot.entity.position;

        let fleeFrom = pos;
        if (fromEntity) {
          const entity = Object.values(this.ctx.bot.entities).find(e => e.name === fromEntity);
          if (entity) {
            fleeFrom = entity.position;
          }
        }

        // Calculate position away from threat
        const direction = pos.minus(fleeFrom).normalize();
        const targetX = Math.floor(pos.x + direction.x * distance);
        const targetZ = Math.floor(pos.z + direction.z * distance);

        const goal = new goals.GoalXZ(targetX, targetZ);

        try {
          await this.ctx.bot.pathfinder.goto(goal);
          return { success: true, message: `Fled to safety` };
        } catch {
          return { success: false, message: 'Could not find escape route' };
        }
      },
    };
  }
}
