import type { Bot } from 'mineflayer';
import { getBotState, getInventorySummary, getNearbyEntities, getNearbyBlocks } from '../bot/index.js';

export interface Location {
  name: string;
  x: number;
  y: number;
  z: number;
  type: 'home' | 'resource' | 'danger' | 'poi';
}

export interface ActionRecord {
  timestamp: number;
  action: string;
  params: Record<string, unknown>;
  result: string;
  success: boolean;
}

export interface Memory {
  locations: Location[];
  actionHistory: ActionRecord[];
  deaths: Array<{ timestamp: number; cause: string; location: { x: number; y: number; z: number } }>;
  discoveries: string[];
}

export class AgentMemory {
  private memory: Memory = {
    locations: [],
    actionHistory: [],
    deaths: [],
    discoveries: [],
  };

  private maxHistorySize = 50;

  recordAction(action: string, params: Record<string, unknown>, result: string, success: boolean) {
    this.memory.actionHistory.push({
      timestamp: Date.now(),
      action,
      params,
      result,
      success,
    });

    // Trim history if too long
    if (this.memory.actionHistory.length > this.maxHistorySize) {
      this.memory.actionHistory = this.memory.actionHistory.slice(-this.maxHistorySize);
    }
  }

  recordDeath(cause: string, location: { x: number; y: number; z: number }) {
    this.memory.deaths.push({
      timestamp: Date.now(),
      cause,
      location,
    });
  }

  saveLocation(name: string, x: number, y: number, z: number, type: Location['type']) {
    // Remove existing location with same name
    this.memory.locations = this.memory.locations.filter(l => l.name !== name);
    this.memory.locations.push({ name, x, y, z, type });
  }

  getLocation(name: string): Location | undefined {
    return this.memory.locations.find(l => l.name === name);
  }

  addDiscovery(discovery: string) {
    if (!this.memory.discoveries.includes(discovery)) {
      this.memory.discoveries.push(discovery);
    }
  }

  getRecentActions(count = 10): ActionRecord[] {
    return this.memory.actionHistory.slice(-count);
  }

  getRecentDeaths(count = 5) {
    return this.memory.deaths.slice(-count);
  }

  getSummary(): string {
    const recentActions = this.getRecentActions(5);
    const lines: string[] = [];

    if (this.memory.locations.length > 0) {
      lines.push(`Known locations: ${this.memory.locations.map(l => `${l.name} (${l.type})`).join(', ')}`);
    }

    if (recentActions.length > 0) {
      lines.push('Recent actions:');
      for (const action of recentActions) {
        const status = action.success ? '✓' : '✗';
        lines.push(`  ${status} ${action.action}: ${action.result}`);
      }
    }

    if (this.memory.deaths.length > 0) {
      const lastDeath = this.memory.deaths[this.memory.deaths.length - 1];
      const timeSinceDeath = Math.floor((Date.now() - lastDeath.timestamp) / 1000);
      lines.push(`Last death: ${lastDeath.cause} (${timeSinceDeath}s ago)`);
    }

    if (this.memory.discoveries.length > 0) {
      lines.push(`Discoveries: ${this.memory.discoveries.slice(-5).join(', ')}`);
    }

    return lines.join('\n');
  }
}

export function getWorldContext(bot: Bot): string {
  const state = getBotState(bot);
  const inventory = getInventorySummary(bot);
  const nearbyEntities = getNearbyEntities(bot, 16);
  const nearbyResources = getNearbyBlocks(bot, [
    'oak_log', 'spruce_log', 'birch_log', 'jungle_log',
    'coal_ore', 'iron_ore', 'gold_ore', 'diamond_ore',
    'stone', 'cobblestone', 'dirt', 'grass_block',
  ], 16);

  const lines: string[] = [];

  // Position and status
  if (state.position) {
    lines.push(`Position: ${state.position.x}, ${state.position.y}, ${state.position.z}`);
  }
  lines.push(`Health: ${state.health}/20, Food: ${state.food}/20`);
  lines.push(`Time: ${state.time.isDay ? 'Day' : 'Night'} (${state.time.day})`);

  if (state.weather.isRaining) {
    lines.push('Weather: Raining');
  }

  // Inventory with action hints
  if (inventory.length > 0) {
    lines.push(`Inventory: ${inventory.join(', ')}`);

    // Add explicit hints based on inventory
    const hasLogs = inventory.some(i => i.includes('_log:'));
    const hasPlanks = inventory.some(i => i.includes('planks:'));
    const hasSticks = inventory.some(i => i.includes('stick:'));
    const hasPickaxe = inventory.some(i => i.includes('pickaxe:'));

    if (hasLogs && !hasPickaxe) {
      lines.push('>>> YOU HAVE LOGS! Use autoCraft to make a pickaxe: autoCraft({"itemName":"wooden_pickaxe","count":1})');
    } else if (hasLogs && !hasPlanks) {
      lines.push('>>> YOU HAVE LOGS! Craft planks now: craft({"itemName":"oak_planks","count":4})');
    } else if (hasPlanks && !hasSticks) {
      lines.push('>>> YOU HAVE PLANKS! Craft sticks now: craft({"itemName":"stick","count":4})');
    } else if (hasPlanks && hasSticks && !hasPickaxe) {
      lines.push('>>> YOU HAVE PLANKS AND STICKS! Craft a pickaxe: autoCraft({"itemName":"wooden_pickaxe","count":1})');
    }
  } else {
    lines.push('Inventory: Empty');
    lines.push('>>> EMPTY INVENTORY! Collect wood: collect({"blockName":"oak_log","count":5})');
  }

  // Online players (from server player list)
  const onlinePlayers = Object.keys(bot.players).filter(name => name !== bot.username);
  if (onlinePlayers.length > 0) {
    lines.push(`Online players: ${onlinePlayers.join(', ')}`);
  }

  // Nearby entities
  const hostiles = nearbyEntities.filter(e =>
    ['zombie', 'skeleton', 'spider', 'creeper', 'enderman', 'witch'].includes(e.name)
  );
  const animals = nearbyEntities.filter(e =>
    ['pig', 'cow', 'chicken', 'sheep', 'rabbit'].includes(e.name)
  );
  const players = nearbyEntities.filter(e => e.type === 'player');

  if (hostiles.length > 0) {
    lines.push(`DANGER - Hostile mobs nearby: ${hostiles.map(h => `${h.name} (${h.distance}m)`).join(', ')}`);
  }
  if (animals.length > 0) {
    lines.push(`Animals nearby: ${animals.map(a => `${a.name} (${a.distance}m)`).join(', ')}`);
  }
  if (players.length > 0) {
    lines.push(`Players nearby: ${players.map(p => `${p.name} (${p.distance}m)`).join(', ')}`);
  }

  // Nearby resources
  if (nearbyResources.length > 0) {
    const resourceSummary = new Map<string, number>();
    for (const r of nearbyResources) {
      resourceSummary.set(r.name, (resourceSummary.get(r.name) || 0) + 1);
    }
    const summary = Array.from(resourceSummary.entries())
      .map(([name, count]) => `${name}: ${count}`)
      .join(', ');
    lines.push(`Nearby resources: ${summary}`);
  }

  return lines.join('\n');
}
