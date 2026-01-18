import pathfinderPkg from 'mineflayer-pathfinder';
const { goals } = pathfinderPkg;
import type { Skill, SkillContext, SkillResult } from './index.js';
import { Vec3 } from 'vec3';

export class BuildingSkills {
  private ctx: SkillContext;

  constructor(context: SkillContext) {
    this.ctx = context;
  }

  getSkills(): Skill[] {
    return [
      this.placeBlock(),
      this.buildWall(),
      this.buildFloor(),
      this.buildShelter(),
      this.placeTorch(),
    ];
  }

  private placeBlock(): Skill {
    return {
      name: 'place',
      description: 'Place a block at specific coordinates',
      parameters: {
        blockName: { type: 'string', description: 'Block type to place', required: true },
        x: { type: 'number', description: 'X coordinate', required: true },
        y: { type: 'number', description: 'Y coordinate', required: true },
        z: { type: 'number', description: 'Z coordinate', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { blockName, x, y, z } = params as { blockName: string; x: number; y: number; z: number };

        const item = this.ctx.bot.inventory.items().find(i => i.name === blockName);
        if (!item) {
          return { success: false, message: `No ${blockName} in inventory` };
        }

        // Find a reference block to place against
        const targetPos = new Vec3(x, y, z);
        const directions = [
          new Vec3(0, -1, 0), // below
          new Vec3(0, 1, 0),  // above
          new Vec3(1, 0, 0),
          new Vec3(-1, 0, 0),
          new Vec3(0, 0, 1),
          new Vec3(0, 0, -1),
        ];

        let refBlock = null;
        let faceVector = null;

        for (const dir of directions) {
          const checkPos = targetPos.plus(dir);
          const block = this.ctx.bot.blockAt(checkPos);
          if (block && block.name !== 'air') {
            refBlock = block;
            faceVector = dir.scaled(-1);
            break;
          }
        }

        if (!refBlock) {
          return { success: false, message: 'No adjacent block to place against' };
        }

        // Navigate close enough
        const goal = new goals.GoalNear(x, y, z, 4);
        await this.ctx.bot.pathfinder.goto(goal);

        try {
          await this.ctx.bot.equip(item, 'hand');
          await this.ctx.bot.placeBlock(refBlock, faceVector!);
          return { success: true, message: `Placed ${blockName} at ${x}, ${y}, ${z}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to place ${blockName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private buildWall(): Skill {
    return {
      name: 'buildWall',
      description: 'Build a wall of blocks',
      parameters: {
        blockName: { type: 'string', description: 'Block type', required: true },
        width: { type: 'number', description: 'Wall width', required: true },
        height: { type: 'number', description: 'Wall height', required: true },
        direction: { type: 'string', description: 'Direction (north, south, east, west)', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { blockName, width, height, direction } = params as {
          blockName: string;
          width: number;
          height: number;
          direction: string;
        };

        const item = this.ctx.bot.inventory.items().find(i => i.name === blockName);
        if (!item || item.count < width * height) {
          return { success: false, message: `Not enough ${blockName} (need ${width * height})` };
        }

        const startPos = this.ctx.bot.entity.position.floored().offset(2, 0, 0);
        let placed = 0;

        const dirVec = this.getDirectionVector(direction);

        for (let h = 0; h < height; h++) {
          for (let w = 0; w < width; w++) {
            const pos = startPos.offset(dirVec.x * w, h, dirVec.z * w);
            const existingBlock = this.ctx.bot.blockAt(pos);

            if (existingBlock && existingBlock.name !== 'air') continue;

            // Find reference block
            const below = this.ctx.bot.blockAt(pos.offset(0, -1, 0));
            if (!below || below.name === 'air') continue;

            try {
              const itemNow = this.ctx.bot.inventory.items().find(i => i.name === blockName);
              if (!itemNow) break;

              await this.ctx.bot.equip(itemNow, 'hand');
              await this.ctx.bot.placeBlock(below, new Vec3(0, 1, 0));
              placed++;
            } catch {
              continue;
            }
          }
        }

        return {
          success: placed > 0,
          message: `Built wall with ${placed} blocks`,
        };
      },
    };
  }

  private buildFloor(): Skill {
    return {
      name: 'buildFloor',
      description: 'Build a floor/platform',
      parameters: {
        blockName: { type: 'string', description: 'Block type', required: true },
        width: { type: 'number', description: 'Width (X)', required: true },
        depth: { type: 'number', description: 'Depth (Z)', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { blockName, width, depth } = params as { blockName: string; width: number; depth: number };

        const startPos = this.ctx.bot.entity.position.floored();
        let placed = 0;

        for (let x = 0; x < width; x++) {
          for (let z = 0; z < depth; z++) {
            const pos = startPos.offset(x, -1, z);
            const existingBlock = this.ctx.bot.blockAt(pos);

            if (existingBlock && existingBlock.name !== 'air') continue;

            const item = this.ctx.bot.inventory.items().find(i => i.name === blockName);
            if (!item) break;

            // Need to find an adjacent block to place against
            const adjacent = this.findAdjacentSolid(pos);
            if (!adjacent) continue;

            try {
              await this.ctx.bot.equip(item, 'hand');
              await this.ctx.bot.placeBlock(adjacent.block, adjacent.face);
              placed++;
            } catch {
              continue;
            }
          }
        }

        return {
          success: placed > 0,
          message: `Built floor with ${placed} blocks`,
        };
      },
    };
  }

  private buildShelter(): Skill {
    return {
      name: 'buildShelter',
      description: 'Build a simple survival shelter',
      parameters: {
        blockName: { type: 'string', description: 'Block type (default: cobblestone or available)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { blockName } = params as { blockName?: string };

        // Find building material
        const buildingBlocks = ['cobblestone', 'stone', 'dirt', 'oak_planks', 'spruce_planks', 'birch_planks'];
        const material = blockName ||
          buildingBlocks.find(b => this.ctx.bot.inventory.items().some(i => i.name === b));

        if (!material) {
          return { success: false, message: 'No building materials available' };
        }

        const item = this.ctx.bot.inventory.items().find(i => i.name === material);
        if (!item || item.count < 20) {
          return { success: false, message: `Need at least 20 ${material} blocks` };
        }

        // Build a 3x3x3 shelter
        const startPos = this.ctx.bot.entity.position.floored().offset(2, 0, 0);
        let placed = 0;

        // Floor (3x3)
        for (let x = 0; x < 3; x++) {
          for (let z = 0; z < 3; z++) {
            try {
              const pos = startPos.offset(x, -1, z);
              const below = this.ctx.bot.blockAt(pos.offset(0, -1, 0));
              if (below && below.name !== 'air') {
                const blockItem = this.ctx.bot.inventory.items().find(i => i.name === material);
                if (blockItem) {
                  await this.ctx.bot.equip(blockItem, 'hand');
                  await this.ctx.bot.placeBlock(below, new Vec3(0, 1, 0));
                  placed++;
                }
              }
            } catch {
              continue;
            }
          }
        }

        // Walls (corners and edges, 2 blocks high)
        const wallPositions = [
          // Back wall
          [0, 0, 0], [1, 0, 0], [2, 0, 0],
          [0, 1, 0], [1, 1, 0], [2, 1, 0],
          // Side walls
          [0, 0, 1], [0, 1, 1],
          [0, 0, 2], [0, 1, 2],
          [2, 0, 1], [2, 1, 1],
          [2, 0, 2], [2, 1, 2],
          // Front corners (leave middle for door)
          [0, 0, 3], [0, 1, 3],
          [2, 0, 3], [2, 1, 3],
        ];

        for (const [x, y, z] of wallPositions) {
          try {
            const pos = startPos.offset(x, y, z);
            const adjacent = this.findAdjacentSolid(pos);
            if (adjacent) {
              const blockItem = this.ctx.bot.inventory.items().find(i => i.name === material);
              if (blockItem) {
                await this.ctx.bot.equip(blockItem, 'hand');
                await this.ctx.bot.placeBlock(adjacent.block, adjacent.face);
                placed++;
              }
            }
          } catch {
            continue;
          }
        }

        // Roof (3x3)
        for (let x = 0; x < 3; x++) {
          for (let z = 0; z < 3; z++) {
            try {
              const pos = startPos.offset(x, 2, z);
              const adjacent = this.findAdjacentSolid(pos);
              if (adjacent) {
                const blockItem = this.ctx.bot.inventory.items().find(i => i.name === material);
                if (blockItem) {
                  await this.ctx.bot.equip(blockItem, 'hand');
                  await this.ctx.bot.placeBlock(adjacent.block, adjacent.face);
                  placed++;
                }
              }
            } catch {
              continue;
            }
          }
        }

        return {
          success: placed > 10,
          message: `Built shelter with ${placed} blocks`,
          data: { location: { x: startPos.x, y: startPos.y, z: startPos.z } },
        };
      },
    };
  }

  private placeTorch(): Skill {
    return {
      name: 'placeTorch',
      description: 'Place a torch at current location or specified coordinates',
      parameters: {
        x: { type: 'number', description: 'X coordinate (optional)' },
        y: { type: 'number', description: 'Y coordinate (optional)' },
        z: { type: 'number', description: 'Z coordinate (optional)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { x, y, z } = params as { x?: number; y?: number; z?: number };

        const torch = this.ctx.bot.inventory.items().find(i => i.name === 'torch');
        if (!torch) {
          return { success: false, message: 'No torches in inventory' };
        }

        const pos = x !== undefined && y !== undefined && z !== undefined
          ? new Vec3(x, y, z)
          : this.ctx.bot.entity.position.floored().offset(0, 1, 0);

        // Find surface to place torch on
        const below = this.ctx.bot.blockAt(pos.offset(0, -1, 0));
        if (!below || below.name === 'air') {
          return { success: false, message: 'No surface to place torch on' };
        }

        try {
          await this.ctx.bot.equip(torch, 'hand');
          await this.ctx.bot.placeBlock(below, new Vec3(0, 1, 0));
          return { success: true, message: `Placed torch at ${pos.x}, ${pos.y}, ${pos.z}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to place torch: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private getDirectionVector(direction: string): Vec3 {
    switch (direction.toLowerCase()) {
      case 'north': return new Vec3(0, 0, -1);
      case 'south': return new Vec3(0, 0, 1);
      case 'east': return new Vec3(1, 0, 0);
      case 'west': return new Vec3(-1, 0, 0);
      default: return new Vec3(1, 0, 0);
    }
  }

  private findAdjacentSolid(pos: Vec3): { block: any; face: Vec3 } | null {
    const directions = [
      { offset: new Vec3(0, -1, 0), face: new Vec3(0, 1, 0) },
      { offset: new Vec3(0, 1, 0), face: new Vec3(0, -1, 0) },
      { offset: new Vec3(1, 0, 0), face: new Vec3(-1, 0, 0) },
      { offset: new Vec3(-1, 0, 0), face: new Vec3(1, 0, 0) },
      { offset: new Vec3(0, 0, 1), face: new Vec3(0, 0, -1) },
      { offset: new Vec3(0, 0, -1), face: new Vec3(0, 0, 1) },
    ];

    for (const { offset, face } of directions) {
      const block = this.ctx.bot.blockAt(pos.plus(offset));
      if (block && block.name !== 'air') {
        return { block, face };
      }
    }

    return null;
  }
}
