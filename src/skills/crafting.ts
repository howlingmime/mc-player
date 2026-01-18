import { createRequire } from 'module';
const require = createRequire(import.meta.url);

import pathfinderPkg from 'mineflayer-pathfinder';
const { goals } = pathfinderPkg;
import type { Skill, SkillContext, SkillResult } from './index.js';

export class CraftingSkills {
  private ctx: SkillContext;

  constructor(context: SkillContext) {
    this.ctx = context;
  }

  getSkills(): Skill[] {
    return [
      this.craftItem(),
      this.craftWithTable(),
      this.makeCraftingTable(),
      this.autoCraft(),
      this.smelt(),
      this.listCraftable(),
    ];
  }

  private craftItem(): Skill {
    return {
      name: 'craft',
      description: 'Craft an item (2x2 crafting grid)',
      parameters: {
        itemName: { type: 'string', description: 'Item to craft (e.g., oak_planks, stick)', required: true },
        count: { type: 'number', description: 'Number to craft (default: 1)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, count = 1 } = params as { itemName: string; count?: number };

        const mcData = require('minecraft-data')(this.ctx.bot.version);
        const item = mcData.itemsByName[itemName];

        if (!item) {
          return { success: false, message: `Unknown item: ${itemName}` };
        }

        const recipes = this.ctx.bot.recipesFor(item.id, null, 1, null);
        const handRecipe = recipes.find((r) => !r.requiresTable);

        if (!handRecipe) {
          return { success: false, message: `Cannot craft ${itemName} without a crafting table` };
        }

        try {
          await this.ctx.bot.craft(handRecipe, count);
          return { success: true, message: `Crafted ${count} ${itemName}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to craft ${itemName}: ${error instanceof Error ? error.message : 'Missing materials'}`,
          };
        }
      },
    };
  }

  private craftWithTable(): Skill {
    return {
      name: 'craftTable',
      description: 'Craft an item using a crafting table (3x3 grid)',
      parameters: {
        itemName: { type: 'string', description: 'Item to craft', required: true },
        count: { type: 'number', description: 'Number to craft (default: 1)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, count = 1 } = params as { itemName: string; count?: number };

        const mcData = require('minecraft-data')(this.ctx.bot.version);
        const item = mcData.itemsByName[itemName];

        if (!item) {
          return { success: false, message: `Unknown item: ${itemName}` };
        }

        // Find a crafting table
        const tableBlock = this.ctx.bot.findBlock({
          matching: mcData.blocksByName.crafting_table.id,
          maxDistance: 32,
        });

        if (!tableBlock) {
          // Try to craft and place one
          const craftingTableItem = this.ctx.bot.inventory.items().find(i => i.name === 'crafting_table');
          if (!craftingTableItem) {
            return { success: false, message: 'No crafting table found or in inventory' };
          }

          // Place the crafting table
          const pos = this.ctx.bot.entity.position.offset(1, 0, 0).floored();
          const refBlock = this.ctx.bot.blockAt(pos.offset(0, -1, 0));
          if (refBlock) {
            await this.ctx.bot.equip(craftingTableItem, 'hand');
            await this.ctx.bot.placeBlock(refBlock, new (require('vec3'))(0, 1, 0));
          }
        }

        // Navigate to crafting table
        const table = tableBlock || this.ctx.bot.findBlock({
          matching: mcData.blocksByName.crafting_table.id,
          maxDistance: 32,
        });

        if (!table) {
          return { success: false, message: 'Could not find or place crafting table' };
        }

        const goal = new goals.GoalNear(table.position.x, table.position.y, table.position.z, 3);
        await this.ctx.bot.pathfinder.goto(goal);

        // Get recipes that require a table
        const recipes = this.ctx.bot.recipesFor(item.id, null, 1, table);

        if (recipes.length === 0) {
          return { success: false, message: `No recipe found for ${itemName} or missing materials` };
        }

        try {
          await this.ctx.bot.craft(recipes[0], count, table);
          return { success: true, message: `Crafted ${count} ${itemName}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to craft ${itemName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private makeCraftingTable(): Skill {
    return {
      name: 'makeCraftingTable',
      description: 'Craft a crafting table from planks (will craft planks from logs if needed)',
      parameters: {},
      execute: async (): Promise<SkillResult> => {
        const mcData = require('minecraft-data')(this.ctx.bot.version);

        // Check if we already have a crafting table
        const hasCraftingTable = this.ctx.bot.inventory.items().some(i => i.name === 'crafting_table');
        if (hasCraftingTable) {
          return { success: true, message: 'Already have a crafting table' };
        }

        // Check for planks (need 4)
        const planks = this.ctx.bot.inventory.items().find(i => i.name.includes('planks'));

        if (!planks || planks.count < 4) {
          // Need to craft planks from logs
          const logs = this.ctx.bot.inventory.items().find(i =>
            i.name.includes('_log') || i.name.includes('_wood')
          );

          if (!logs) {
            return { success: false, message: 'No logs or planks to make crafting table' };
          }

          // Determine plank type from log type
          const logType = logs.name;
          let plankType = 'oak_planks';
          if (logType.includes('spruce')) plankType = 'spruce_planks';
          else if (logType.includes('birch')) plankType = 'birch_planks';
          else if (logType.includes('jungle')) plankType = 'jungle_planks';
          else if (logType.includes('acacia')) plankType = 'acacia_planks';
          else if (logType.includes('dark_oak')) plankType = 'dark_oak_planks';
          else if (logType.includes('mangrove')) plankType = 'mangrove_planks';
          else if (logType.includes('cherry')) plankType = 'cherry_planks';

          const plankItem = mcData.itemsByName[plankType];
          if (!plankItem) {
            return { success: false, message: `Unknown plank type: ${plankType}` };
          }

          // Craft planks (1 log = 4 planks, we need at least 4 for crafting table)
          const recipes = this.ctx.bot.recipesFor(plankItem.id, null, 1, null);
          const handRecipe = recipes.find((r) => !r.requiresTable);

          if (!handRecipe) {
            return { success: false, message: 'Cannot find recipe for planks' };
          }

          try {
            await this.ctx.bot.craft(handRecipe, 1); // 1 craft = 4 planks
          } catch (error) {
            return { success: false, message: `Failed to craft planks: ${error}` };
          }
        }

        // Now craft the crafting table
        const craftingTableItem = mcData.itemsByName['crafting_table'];
        const recipes = this.ctx.bot.recipesFor(craftingTableItem.id, null, 1, null);
        const handRecipe = recipes.find((r) => !r.requiresTable);

        if (!handRecipe) {
          return { success: false, message: 'Cannot find recipe for crafting table' };
        }

        try {
          await this.ctx.bot.craft(handRecipe, 1);
          return { success: true, message: 'Crafted a crafting table' };
        } catch (error) {
          return { success: false, message: `Failed to craft crafting table: ${error}` };
        }
      },
    };
  }

  private autoCraft(): Skill {
    return {
      name: 'autoCraft',
      description: 'Automatically craft an item, handling all prerequisites (planks, sticks, crafting table)',
      parameters: {
        itemName: { type: 'string', description: 'Item to craft', required: true },
        count: { type: 'number', description: 'Number to craft (default: 1)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, count = 1 } = params as { itemName: string; count?: number };
        const mcData = require('minecraft-data')(this.ctx.bot.version);
        const item = mcData.itemsByName[itemName];

        if (!item) {
          return { success: false, message: `Unknown item: ${itemName}` };
        }

        // Check if we can craft without table first
        let recipes = this.ctx.bot.recipesFor(item.id, null, 1, null);
        let handRecipe = recipes.find((r) => !r.requiresTable);

        if (handRecipe) {
          // Simple 2x2 recipe
          try {
            await this.ctx.bot.craft(handRecipe, count);
            return { success: true, message: `Crafted ${count} ${itemName}` };
          } catch (error) {
            // Fall through to try with prerequisites
          }
        }

        // Need crafting table - ensure we have one
        const hasCraftingTable = this.ctx.bot.inventory.items().some(i => i.name === 'crafting_table');
        let tableBlock = this.ctx.bot.findBlock({
          matching: mcData.blocksByName.crafting_table.id,
          maxDistance: 32,
        });

        if (!hasCraftingTable && !tableBlock) {
          // Try to make a crafting table
          const makeResult = await this.makeCraftingTable().execute({});
          if (!makeResult.success) {
            return { success: false, message: `Need crafting table but: ${makeResult.message}` };
          }
        }

        // Place crafting table if needed
        if (!tableBlock) {
          const craftingTableItem = this.ctx.bot.inventory.items().find(i => i.name === 'crafting_table');
          if (craftingTableItem) {
            const pos = this.ctx.bot.entity.position.offset(1, 0, 0).floored();
            const refBlock = this.ctx.bot.blockAt(pos.offset(0, -1, 0));
            if (refBlock && refBlock.name !== 'air') {
              try {
                await this.ctx.bot.equip(craftingTableItem, 'hand');
                await this.ctx.bot.placeBlock(refBlock, new (require('vec3'))(0, 1, 0));
                tableBlock = this.ctx.bot.findBlock({
                  matching: mcData.blocksByName.crafting_table.id,
                  maxDistance: 32,
                });
              } catch (e) {
                // Try another position
              }
            }
          }
        }

        if (!tableBlock) {
          return { success: false, message: 'Could not find or place crafting table' };
        }

        // Navigate to table
        const goal = new goals.GoalNear(tableBlock.position.x, tableBlock.position.y, tableBlock.position.z, 3);
        await this.ctx.bot.pathfinder.goto(goal);

        // Check what prerequisites we might need
        recipes = this.ctx.bot.recipesFor(item.id, null, 1, tableBlock);

        if (recipes.length === 0) {
          // Check if we need sticks
          if (itemName.includes('pickaxe') || itemName.includes('axe') || itemName.includes('sword') ||
              itemName.includes('shovel') || itemName.includes('hoe')) {
            const hasSticks = this.ctx.bot.inventory.items().some(i => i.name === 'stick' && i.count >= 2);
            if (!hasSticks) {
              // Try to craft sticks
              const stickItem = mcData.itemsByName['stick'];
              const stickRecipes = this.ctx.bot.recipesFor(stickItem.id, null, 1, null);
              const stickHandRecipe = stickRecipes.find((r) => !r.requiresTable);

              if (stickHandRecipe) {
                try {
                  await this.ctx.bot.craft(stickHandRecipe, 1);
                } catch (e) {
                  // Check if we need planks first
                  const hasPlanks = this.ctx.bot.inventory.items().some(i => i.name.includes('planks') && i.count >= 2);
                  if (!hasPlanks) {
                    const logs = this.ctx.bot.inventory.items().find(i => i.name.includes('_log'));
                    if (logs) {
                      // Craft planks first
                      const plankType = logs.name.replace('_log', '_planks').replace('stripped_', '');
                      const plankItem = mcData.itemsByName[plankType] || mcData.itemsByName['oak_planks'];
                      const plankRecipes = this.ctx.bot.recipesFor(plankItem.id, null, 1, null);
                      const plankRecipe = plankRecipes.find((r) => !r.requiresTable);
                      if (plankRecipe) {
                        await this.ctx.bot.craft(plankRecipe, 2);
                        // Now try sticks again
                        const newStickRecipes = this.ctx.bot.recipesFor(stickItem.id, null, 1, null);
                        const newStickRecipe = newStickRecipes.find((r) => !r.requiresTable);
                        if (newStickRecipe) {
                          await this.ctx.bot.craft(newStickRecipe, 1);
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          // Try recipe again
          recipes = this.ctx.bot.recipesFor(item.id, null, 1, tableBlock);
        }

        if (recipes.length === 0) {
          return { success: false, message: `No recipe found for ${itemName} or missing materials` };
        }

        try {
          await this.ctx.bot.craft(recipes[0], count, tableBlock);
          return { success: true, message: `Crafted ${count} ${itemName}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to craft ${itemName}: ${error instanceof Error ? error.message : 'Missing materials'}`,
          };
        }
      },
    };
  }

  private smelt(): Skill {
    return {
      name: 'smelt',
      description: 'Smelt items in a furnace',
      parameters: {
        itemName: { type: 'string', description: 'Item to smelt (e.g., raw_iron)', required: true },
        count: { type: 'number', description: 'Number to smelt (default: 1)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { itemName, count = 1 } = params as { itemName: string; count?: number };

        const mcData = require('minecraft-data')(this.ctx.bot.version);

        // Find a furnace
        const furnace = this.ctx.bot.findBlock({
          matching: (block) => block.name === 'furnace' || block.name === 'blast_furnace',
          maxDistance: 32,
        });

        if (!furnace) {
          return { success: false, message: 'No furnace found nearby' };
        }

        // Navigate to furnace
        const goal = new goals.GoalNear(furnace.position.x, furnace.position.y, furnace.position.z, 3);
        await this.ctx.bot.pathfinder.goto(goal);

        // Get the item to smelt
        const itemToSmelt = this.ctx.bot.inventory.items().find(i => i.name === itemName);
        if (!itemToSmelt) {
          return { success: false, message: `No ${itemName} in inventory` };
        }

        // Find fuel
        const fuel = this.ctx.bot.inventory.items().find(i =>
          i.name === 'coal' || i.name === 'charcoal' || i.name.includes('log') || i.name.includes('planks')
        );

        if (!fuel) {
          return { success: false, message: 'No fuel available' };
        }

        try {
          const furnaceBlock = await this.ctx.bot.openFurnace(furnace);

          // Add fuel if needed
          if (!furnaceBlock.fuelItem()) {
            await furnaceBlock.putFuel(fuel.type, null, Math.min(fuel.count, 8));
          }

          // Add items to smelt
          await furnaceBlock.putInput(itemToSmelt.type, null, Math.min(itemToSmelt.count, count));

          // Wait for smelting (rough estimate: 10 seconds per item)
          const smeltTime = Math.min(count, itemToSmelt.count) * 10000;
          await new Promise(resolve => setTimeout(resolve, Math.min(smeltTime, 30000)));

          // Take output
          const output = furnaceBlock.outputItem();
          if (output) {
            await furnaceBlock.takeOutput();
          }

          furnaceBlock.close();
          return { success: true, message: `Smelted ${itemName}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to smelt: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private listCraftable(): Skill {
    return {
      name: 'listCraftable',
      description: 'List items that can be crafted with current inventory',
      parameters: {},
      execute: async (): Promise<SkillResult> => {
        const mcData = require('minecraft-data')(this.ctx.bot.version);
        const craftable: string[] = [];

        // Check common useful items
        const itemsToCheck = [
          'oak_planks', 'spruce_planks', 'birch_planks',
          'stick', 'crafting_table', 'chest', 'furnace',
          'wooden_pickaxe', 'wooden_axe', 'wooden_sword', 'wooden_shovel',
          'stone_pickaxe', 'stone_axe', 'stone_sword', 'stone_shovel',
          'iron_pickaxe', 'iron_axe', 'iron_sword', 'iron_shovel',
          'torch', 'ladder', 'fence', 'door',
          'bread', 'cake', 'bowl', 'bucket',
        ];

        for (const itemName of itemsToCheck) {
          const item = mcData.itemsByName[itemName];
          if (!item) continue;

          const recipes = this.ctx.bot.recipesFor(item.id, null, 1, null);
          if (recipes.length > 0) {
            craftable.push(itemName);
          }
        }

        return {
          success: true,
          message: craftable.length > 0
            ? `Can craft: ${craftable.join(', ')}`
            : 'Cannot craft anything with current materials',
          data: { craftable },
        };
      },
    };
  }
}
