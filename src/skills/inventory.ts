import { createRequire } from 'module';
const require = createRequire(import.meta.url);

import pathfinderPkg from 'mineflayer-pathfinder';
const { goals } = pathfinderPkg;
import type { Skill, SkillContext, SkillResult } from './index.js';
import type { Item } from 'prismarine-item';

export class InventorySkills {
  private ctx: SkillContext;

  constructor(context: SkillContext) {
    this.ctx = context;
  }

  getSkills(): Skill[] {
    return [
      this.listInventory(),
      this.equipItem(),
      this.dropItem(),
      this.storeInChest(),
      this.takeFromChest(),
      this.eatFood(),
      this.tossItem(),
    ];
  }

  private listInventory(): Skill {
    return {
      name: 'inventory',
      description: 'List all items in inventory',
      parameters: {},
      execute: async (): Promise<SkillResult> => {
        const items = this.ctx.bot.inventory.items();
        const counts = new Map<string, number>();

        for (const item of items) {
          const current = counts.get(item.name) || 0;
          counts.set(item.name, current + item.count);
        }

        const itemList = Array.from(counts.entries())
          .map(([name, count]) => `${name}: ${count}`)
          .join(', ');

        return {
          success: true,
          message: items.length > 0 ? `Inventory: ${itemList}` : 'Inventory is empty',
          data: { items: Object.fromEntries(counts) },
        };
      },
    };
  }

  private equipItem(): Skill {
    return {
      name: 'equip',
      description: 'Equip an item to hand or armor slot',
      parameters: {
        itemName: { type: 'string', description: 'Item name to equip', required: true },
        slot: { type: 'string', description: 'Slot (hand, off-hand, head, torso, legs, feet)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, slot = 'hand' } = params as { itemName: string; slot?: string };

        const item = this.ctx.bot.inventory.items().find(i => i.name === itemName);
        if (!item) {
          return { success: false, message: `No ${itemName} in inventory` };
        }

        const slotMap: Record<string, 'hand' | 'off-hand' | 'head' | 'torso' | 'legs' | 'feet'> = {
          'hand': 'hand',
          'off-hand': 'off-hand',
          'offhand': 'off-hand',
          'head': 'head',
          'helmet': 'head',
          'torso': 'torso',
          'chest': 'torso',
          'chestplate': 'torso',
          'legs': 'legs',
          'leggings': 'legs',
          'feet': 'feet',
          'boots': 'feet',
        };

        const targetSlot = slotMap[slot.toLowerCase()] || 'hand';

        try {
          await this.ctx.bot.equip(item, targetSlot);
          return { success: true, message: `Equipped ${itemName} to ${targetSlot}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to equip ${itemName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private dropItem(): Skill {
    return {
      name: 'drop',
      description: 'Drop items from inventory',
      parameters: {
        itemName: { type: 'string', description: 'Item name to drop', required: true },
        count: { type: 'number', description: 'Number to drop (default: all)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, count } = params as { itemName: string; count?: number };

        const item = this.ctx.bot.inventory.items().find(i => i.name === itemName);
        if (!item) {
          return { success: false, message: `No ${itemName} in inventory` };
        }

        const dropCount = count ?? item.count;

        try {
          await this.ctx.bot.toss(item.type, null, Math.min(dropCount, item.count));
          return { success: true, message: `Dropped ${Math.min(dropCount, item.count)} ${itemName}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to drop ${itemName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private storeInChest(): Skill {
    return {
      name: 'storeChest',
      description: 'Store items in a nearby chest',
      parameters: {
        itemName: { type: 'string', description: 'Item name to store', required: true },
        count: { type: 'number', description: 'Number to store (default: all)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, count } = params as { itemName: string; count?: number };

        const item = this.ctx.bot.inventory.items().find(i => i.name === itemName);
        if (!item) {
          return { success: false, message: `No ${itemName} in inventory` };
        }

        const mcData = require('minecraft-data')(this.ctx.bot.version);
        const chest = this.ctx.bot.findBlock({
          matching: mcData.blocksByName.chest.id,
          maxDistance: 32,
        });

        if (!chest) {
          return { success: false, message: 'No chest found nearby' };
        }

        // Navigate to chest
        const goal = new goals.GoalNear(chest.position.x, chest.position.y, chest.position.z, 3);
        await this.ctx.bot.pathfinder.goto(goal);

        try {
          const chestContainer = await this.ctx.bot.openChest(chest);
          const storeCount = count ?? item.count;

          await chestContainer.deposit(item.type, null, Math.min(storeCount, item.count));
          chestContainer.close();

          return { success: true, message: `Stored ${Math.min(storeCount, item.count)} ${itemName} in chest` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to store ${itemName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private takeFromChest(): Skill {
    return {
      name: 'takeChest',
      description: 'Take items from a nearby chest',
      parameters: {
        itemName: { type: 'string', description: 'Item name to take', required: true },
        count: { type: 'number', description: 'Number to take (default: all available)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, count } = params as { itemName: string; count?: number };

        const mcData = require('minecraft-data')(this.ctx.bot.version);
        const chest = this.ctx.bot.findBlock({
          matching: mcData.blocksByName.chest.id,
          maxDistance: 32,
        });

        if (!chest) {
          return { success: false, message: 'No chest found nearby' };
        }

        // Navigate to chest
        const goal = new goals.GoalNear(chest.position.x, chest.position.y, chest.position.z, 3);
        await this.ctx.bot.pathfinder.goto(goal);

        try {
          const chestContainer = await this.ctx.bot.openChest(chest);
          const chestItem = chestContainer.items().find((i: Item) => i.name === itemName);

          if (!chestItem) {
            chestContainer.close();
            return { success: false, message: `No ${itemName} in chest` };
          }

          const takeCount = count ?? chestItem.count;
          await chestContainer.withdraw(chestItem.type, null, Math.min(takeCount, chestItem.count));
          chestContainer.close();

          return { success: true, message: `Took ${Math.min(takeCount, chestItem.count)} ${itemName} from chest` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to take ${itemName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private eatFood(): Skill {
    return {
      name: 'eat',
      description: 'Eat food to restore hunger',
      parameters: {
        foodName: { type: 'string', description: 'Specific food to eat (optional)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { foodName } = params as { foodName?: string };

        const foods = [
          'cooked_beef', 'cooked_porkchop', 'cooked_chicken', 'cooked_mutton',
          'cooked_rabbit', 'cooked_salmon', 'cooked_cod', 'bread', 'apple',
          'golden_apple', 'golden_carrot', 'baked_potato', 'pumpkin_pie',
          'cake', 'cookie', 'melon_slice', 'sweet_berries', 'carrot',
          'potato', 'beef', 'porkchop', 'chicken', 'mutton', 'rabbit',
        ];

        let food;
        if (foodName) {
          food = this.ctx.bot.inventory.items().find(i => i.name === foodName);
        } else {
          // Find best available food
          for (const f of foods) {
            food = this.ctx.bot.inventory.items().find(i => i.name === f);
            if (food) break;
          }
        }

        if (!food) {
          return { success: false, message: 'No food available' };
        }

        try {
          await this.ctx.bot.equip(food, 'hand');
          await this.ctx.bot.consume();
          return { success: true, message: `Ate ${food.name}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to eat: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private tossItem(): Skill {
    return {
      name: 'toss',
      description: 'Toss an item to a player',
      parameters: {
        itemName: { type: 'string', description: 'Item to toss', required: true },
        playerName: { type: 'string', description: 'Player to toss to', required: true },
        count: { type: 'number', description: 'Amount to toss (default: 1)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, playerName, count = 1 } = params as {
          itemName: string;
          playerName: string;
          count?: number;
        };

        const player = this.ctx.bot.players[playerName];
        if (!player?.entity) {
          return { success: false, message: `Player ${playerName} not found` };
        }

        const item = this.ctx.bot.inventory.items().find(i => i.name === itemName);
        if (!item) {
          return { success: false, message: `No ${itemName} in inventory` };
        }

        // Navigate close to player
        const goal = new goals.GoalNear(
          player.entity.position.x,
          player.entity.position.y,
          player.entity.position.z,
          2
        );
        await this.ctx.bot.pathfinder.goto(goal);

        // Look at player and toss
        await this.ctx.bot.lookAt(player.entity.position.offset(0, 1.6, 0));

        try {
          await this.ctx.bot.toss(item.type, null, Math.min(count, item.count));
          return { success: true, message: `Tossed ${Math.min(count, item.count)} ${itemName} to ${playerName}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to toss ${itemName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }
}
