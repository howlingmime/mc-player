import { createRequire } from 'module';
const require = createRequire(import.meta.url);

import mineflayer, { Bot } from 'mineflayer';
import pathfinderPkg from 'mineflayer-pathfinder';
const { pathfinder, Movements, goals } = pathfinderPkg;
import armorManager from 'mineflayer-armor-manager';
const autoEat = require('mineflayer-auto-eat').loader;
const pvp = require('mineflayer-pvp').plugin;
const collectBlock = require('mineflayer-collectblock').plugin;
import type { Config } from '../config/index.js';

export interface BotController {
  bot: Bot;
  movements: InstanceType<typeof Movements>;
  goals: typeof goals;
  isReady: boolean;
  connect(): Promise<void>;
  disconnect(): void;
}

export interface BotEvents {
  onSpawn?: () => void;
  onDeath?: () => void;
  onChat?: (username: string, message: string) => void;
  onHealth?: () => void;
  onError?: (error: Error) => void;
  onKicked?: (reason: string) => void;
}

export function createBot(config: Config, events: BotEvents = {}): BotController {
  let bot: Bot;
  let movements: InstanceType<typeof Movements>;
  let isReady = false;

  const controller: BotController = {
    get bot() {
      return bot;
    },
    get movements() {
      return movements;
    },
    goals,
    get isReady() {
      return isReady;
    },

    async connect(): Promise<void> {
      return new Promise((resolve, reject) => {
        console.log(`[Bot] Connecting to ${config.minecraft.host}:${config.minecraft.port}...`);

        bot = mineflayer.createBot({
          host: config.minecraft.host,
          port: config.minecraft.port,
          username: config.minecraft.username,
          version: config.minecraft.version,
          hideErrors: false,
        });

        // Load plugins
        bot.loadPlugin(pathfinder);
        bot.loadPlugin(armorManager);
        bot.loadPlugin(autoEat);
        bot.loadPlugin(pvp);
        bot.loadPlugin(collectBlock);

        // Setup event handlers
        bot.once('spawn', () => {
          console.log('[Bot] Spawned in world');

          // Initialize pathfinder movements
          const mcData = require('minecraft-data')(bot.version);
          movements = new Movements(bot);
          movements.allowSprinting = true;
          movements.canDig = false; // Don't dig to reach destinations - prevents digging random holes
          movements.allow1by1towers = true; // Can build up to reach places
          movements.scafoldingBlocks = []; // Don't use blocks for scaffolding while navigating
          bot.pathfinder.setMovements(movements);

          // Configure auto-eat (disable auto for manual control)
          bot.autoEat.disableAuto();

          isReady = true;
          events.onSpawn?.();
          resolve();
        });

        bot.on('death', () => {
          console.log('[Bot] Died');
          events.onDeath?.();
        });

        bot.on('chat', (username, message) => {
          if (username === bot.username) return;
          events.onChat?.(username, message);
        });

        bot.on('health', () => {
          events.onHealth?.();
        });

        bot.on('kicked', (reason) => {
          console.log(`[Bot] Kicked: ${reason}`);
          isReady = false;
          events.onKicked?.(reason);
        });

        bot.on('error', (err) => {
          console.error('[Bot] Error:', err);
          events.onError?.(err);
          reject(err);
        });

        bot.on('end', () => {
          console.log('[Bot] Disconnected');
          isReady = false;
        });
      });
    },

    disconnect(): void {
      if (bot) {
        bot.quit();
        isReady = false;
      }
    },
  };

  return controller;
}

// Utility functions for bot state
export function getBotState(bot: Bot) {
  return {
    position: bot.entity?.position ? {
      x: Math.floor(bot.entity.position.x),
      y: Math.floor(bot.entity.position.y),
      z: Math.floor(bot.entity.position.z),
    } : null,
    health: bot.health,
    food: bot.food,
    saturation: bot.foodSaturation,
    experience: {
      level: bot.experience?.level ?? 0,
      points: bot.experience?.points ?? 0,
    },
    gameMode: bot.game?.gameMode,
    time: {
      day: bot.time?.day ?? 0,
      isDay: bot.time?.isDay ?? true,
    },
    weather: {
      isRaining: bot.isRaining,
      thunderState: bot.thunderState,
    },
  };
}

export function getInventorySummary(bot: Bot): string[] {
  const items: string[] = [];
  const counts = new Map<string, number>();

  for (const item of bot.inventory.items()) {
    const current = counts.get(item.name) || 0;
    counts.set(item.name, current + item.count);
  }

  for (const [name, count] of counts.entries()) {
    items.push(`${name}: ${count}`);
  }

  return items;
}

export function getNearbyEntities(bot: Bot, maxDistance = 16) {
  const entities: Array<{ type: string; name: string; distance: number }> = [];

  for (const entity of Object.values(bot.entities)) {
    if (entity === bot.entity) continue;

    const distance = bot.entity.position.distanceTo(entity.position);
    if (distance > maxDistance) continue;

    entities.push({
      type: entity.type,
      name: entity.name || entity.type,
      distance: Math.round(distance * 10) / 10,
    });
  }

  return entities.sort((a, b) => a.distance - b.distance);
}

export function getNearbyBlocks(bot: Bot, blockNames: string[], maxDistance = 32) {
  const blocks: Array<{ name: string; position: { x: number; y: number; z: number }; distance: number }> = [];

  for (const name of blockNames) {
    const found = bot.findBlocks({
      matching: (block) => block.name === name,
      maxDistance,
      count: 10,
    });

    for (const pos of found) {
      const block = bot.blockAt(pos);
      if (block) {
        blocks.push({
          name: block.name,
          position: { x: pos.x, y: pos.y, z: pos.z },
          distance: Math.round(bot.entity.position.distanceTo(pos) * 10) / 10,
        });
      }
    }
  }

  return blocks.sort((a, b) => a.distance - b.distance);
}
