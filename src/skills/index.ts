import type { Bot } from 'mineflayer';
import { NavigationSkills } from './navigation.js';
import { MiningSkills } from './mining.js';
import { CraftingSkills } from './crafting.js';
import { CombatSkills } from './combat.js';
import { BuildingSkills } from './building.js';
import { InventorySkills } from './inventory.js';

export interface SkillResult {
  success: boolean;
  message: string;
  data?: Record<string, unknown>;
}

export interface Skill {
  name: string;
  description: string;
  parameters: Record<string, { type: string; description: string; required?: boolean }>;
  execute(params: Record<string, unknown>): Promise<SkillResult>;
}

export interface SkillContext {
  bot: Bot;
  movements: unknown;
}

export class SkillRegistry {
  private skills = new Map<string, Skill>();
  private context: SkillContext;

  constructor(bot: Bot, movements: unknown) {
    this.context = { bot, movements };
    this.registerAllSkills();
  }

  private registerAllSkills() {
    // Navigation skills
    const nav = new NavigationSkills(this.context);
    for (const skill of nav.getSkills()) {
      this.register(skill);
    }

    // Mining skills
    const mining = new MiningSkills(this.context);
    for (const skill of mining.getSkills()) {
      this.register(skill);
    }

    // Crafting skills
    const crafting = new CraftingSkills(this.context);
    for (const skill of crafting.getSkills()) {
      this.register(skill);
    }

    // Combat skills
    const combat = new CombatSkills(this.context);
    for (const skill of combat.getSkills()) {
      this.register(skill);
    }

    // Building skills
    const building = new BuildingSkills(this.context);
    for (const skill of building.getSkills()) {
      this.register(skill);
    }

    // Inventory skills
    const inventory = new InventorySkills(this.context);
    for (const skill of inventory.getSkills()) {
      this.register(skill);
    }
  }

  register(skill: Skill) {
    this.skills.set(skill.name, skill);
  }

  get(name: string): Skill | undefined {
    return this.skills.get(name);
  }

  async execute(name: string, params: Record<string, unknown>): Promise<SkillResult> {
    const skill = this.skills.get(name);
    if (!skill) {
      return { success: false, message: `Unknown skill: ${name}` };
    }

    try {
      return await skill.execute(params);
    } catch (error) {
      return {
        success: false,
        message: `Skill ${name} failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }

  list(): Array<{ name: string; description: string; parameters: Record<string, unknown> }> {
    return Array.from(this.skills.values()).map(skill => ({
      name: skill.name,
      description: skill.description,
      parameters: skill.parameters,
    }));
  }

  getSkillDescriptions(): string {
    const descriptions: string[] = [];
    for (const skill of this.skills.values()) {
      const params = Object.entries(skill.parameters)
        .map(([name, info]) => `${name}: ${info.type}${info.required ? ' (required)' : ''}`)
        .join(', ');
      descriptions.push(`- ${skill.name}(${params}): ${skill.description}`);
    }
    return descriptions.join('\n');
  }
}
