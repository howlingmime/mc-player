import pathfinderPkg from 'mineflayer-pathfinder';
const { goals } = pathfinderPkg;
import type { Skill, SkillContext, SkillResult } from './index.js';
import { Vec3 } from 'vec3';

export class MiningSkills {
  private ctx: SkillContext;

  constructor(context: SkillContext) {
    this.ctx = context;
  }

  getSkills(): Skill[] {
    return [
      this.mineBlock(),
      this.collectBlock(),
      this.findAndMine(),
      this.digDown(),
      this.digArea(),
    ];
  }

  private mineBlock(): Skill {
    return {
      name: 'mine',
      description: 'Mine a block at specific coordinates',
      parameters: {
        x: { type: 'number', description: 'X coordinate', required: true },
        y: { type: 'number', description: 'Y coordinate', required: true },
        z: { type: 'number', description: 'Z coordinate', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { x, y, z } = params as { x: number; y: number; z: number };
        const block = this.ctx.bot.blockAt(new Vec3(x, y, z));

        if (!block || block.name === 'air') {
          return { success: false, message: 'No block at that position' };
        }

        // Equip best tool for the block
        await this.equipBestTool(block);

        // Navigate close enough to mine
        if (this.ctx.bot.entity.position.distanceTo(block.position) > 4) {
          const goal = new goals.GoalNear(x, y, z, 3);
          await this.ctx.bot.pathfinder.goto(goal);
        }

        try {
          await this.ctx.bot.dig(block);
          return { success: true, message: `Mined ${block.name} at ${x}, ${y}, ${z}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to mine ${block.name}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private collectBlock(): Skill {
    return {
      name: 'collect',
      description: 'Find and collect a specific block type',
      parameters: {
        blockName: { type: 'string', description: 'Block name (e.g., oak_log, stone)', required: true },
        count: { type: 'number', description: 'Number to collect (default: 1)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { blockName, count = 1 } = params as { blockName: string; count?: number };

        // Check if we need a pickaxe for this block type
        const needsPickaxe = blockName.includes('stone') || blockName.includes('ore') ||
                            blockName.includes('cobble') || blockName.includes('deepslate') ||
                            blockName.includes('brick') || blockName.includes('concrete');

        if (needsPickaxe) {
          const hasPickaxe = this.ctx.bot.inventory.items().some(i => i.name.includes('pickaxe'));
          if (!hasPickaxe) {
            return { success: false, message: `Need a pickaxe to mine ${blockName}! Craft one first with autoCraft.` };
          }
        }

        // Check if we need an axe for wood
        const needsAxe = blockName.includes('log') || blockName.includes('wood');
        // Note: can mine wood without axe, just slower - no requirement check

        const blocks = this.ctx.bot.findBlocks({
          matching: (block) => block.name === blockName,
          maxDistance: 64,
          count: count * 2, // Find more than needed in case some fail
        });

        if (blocks.length === 0) {
          return { success: false, message: `No ${blockName} found nearby` };
        }

        let collected = 0;
        for (const pos of blocks) {
          if (collected >= count) break;

          const block = this.ctx.bot.blockAt(pos);
          if (!block) continue;

          try {
            await this.equipBestTool(block);

            // Navigate to block
            const goal = new goals.GoalNear(pos.x, pos.y, pos.z, 3);
            await this.ctx.bot.pathfinder.goto(goal);

            // Mine it
            await this.ctx.bot.dig(block);
            collected++;
          } catch {
            // Skip this block, try next
            continue;
          }
        }

        if (collected > 0) {
          return { success: true, message: `Collected ${collected} ${blockName}` };
        }
        return { success: false, message: `Failed to collect any ${blockName}` };
      },
    };
  }

  private findAndMine(): Skill {
    return {
      name: 'findAndMine',
      description: 'Search for and mine a specific ore or resource',
      parameters: {
        oreName: { type: 'string', description: 'Ore name (e.g., coal_ore, iron_ore)', required: true },
        maxCount: { type: 'number', description: 'Maximum to mine (default: 10)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { oreName, maxCount = 10 } = params as { oreName: string; maxCount?: number };

        const ores = this.ctx.bot.findBlocks({
          matching: (block) => block.name.includes(oreName) || block.name === oreName,
          maxDistance: 64,
          count: maxCount * 2,
        });

        if (ores.length === 0) {
          return { success: false, message: `No ${oreName} found within range` };
        }

        let mined = 0;
        for (const pos of ores) {
          if (mined >= maxCount) break;

          const block = this.ctx.bot.blockAt(pos);
          if (!block) continue;

          try {
            await this.equipBestTool(block);

            const goal = new goals.GoalNear(pos.x, pos.y, pos.z, 3);
            await this.ctx.bot.pathfinder.goto(goal);

            await this.ctx.bot.dig(block);
            mined++;
          } catch {
            continue;
          }
        }

        return {
          success: mined > 0,
          message: mined > 0 ? `Mined ${mined} ${oreName}` : `Failed to mine any ${oreName}`,
        };
      },
    };
  }

  private digDown(): Skill {
    return {
      name: 'digDown',
      description: 'Dig straight down (with safety checks)',
      parameters: {
        depth: { type: 'number', description: 'Depth to dig (default: 3)', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { depth = 3 } = params as { depth?: number };
        let dug = 0;

        for (let i = 0; i < depth; i++) {
          const pos = this.ctx.bot.entity.position.offset(0, -1, 0).floored();
          const block = this.ctx.bot.blockAt(pos);

          if (!block || block.name === 'air') {
            // Safe to drop
            continue;
          }

          // Check for lava below
          const belowBlock = this.ctx.bot.blockAt(pos.offset(0, -1, 0));
          if (belowBlock?.name === 'lava') {
            return { success: true, message: `Stopped at depth ${dug}: lava detected below` };
          }

          try {
            await this.equipBestTool(block);
            await this.ctx.bot.dig(block);
            dug++;

            // Wait to fall
            await new Promise(resolve => setTimeout(resolve, 500));
          } catch (error) {
            return { success: false, message: `Failed at depth ${dug}: ${error}` };
          }
        }

        return { success: true, message: `Dug down ${dug} blocks` };
      },
    };
  }

  private digArea(): Skill {
    return {
      name: 'digArea',
      description: 'Clear an area of blocks',
      parameters: {
        width: { type: 'number', description: 'Width (X)', required: true },
        height: { type: 'number', description: 'Height (Y)', required: true },
        depth: { type: 'number', description: 'Depth (Z)', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { width, height, depth } = params as { width: number; height: number; depth: number };
        const startPos = this.ctx.bot.entity.position.floored();
        let blocksDug = 0;

        for (let y = height - 1; y >= 0; y--) {
          for (let x = 0; x < width; x++) {
            for (let z = 0; z < depth; z++) {
              const pos = startPos.offset(x, y, z);
              const block = this.ctx.bot.blockAt(pos);

              if (!block || block.name === 'air') continue;

              try {
                await this.equipBestTool(block);

                const goal = new goals.GoalNear(pos.x, pos.y, pos.z, 3);
                await this.ctx.bot.pathfinder.goto(goal);

                await this.ctx.bot.dig(block);
                blocksDug++;
              } catch {
                continue;
              }
            }
          }
        }

        return { success: true, message: `Cleared ${blocksDug} blocks in ${width}x${height}x${depth} area` };
      },
    };
  }

  private async equipBestTool(block: { name: string }) {
    const tools = this.ctx.bot.inventory.items().filter(item => {
      const name = item.name;
      return name.includes('pickaxe') || name.includes('axe') || name.includes('shovel');
    });

    // Simple tool selection based on block type
    let bestTool = null;
    const blockName = block.name.toLowerCase();

    if (blockName.includes('stone') || blockName.includes('ore') || blockName.includes('cobble')) {
      bestTool = tools.find(t => t.name.includes('pickaxe'));
    } else if (blockName.includes('log') || blockName.includes('wood') || blockName.includes('planks')) {
      bestTool = tools.find(t => t.name.includes('axe') && !t.name.includes('pickaxe'));
    } else if (blockName.includes('dirt') || blockName.includes('grass') || blockName.includes('sand') || blockName.includes('gravel')) {
      bestTool = tools.find(t => t.name.includes('shovel'));
    }

    if (bestTool) {
      await this.ctx.bot.equip(bestTool, 'hand');
    }
  }
}
