import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import type { Bot } from 'mineflayer';
import type { SkillRegistry } from '../skills/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface UIServer {
  start(port: number): void;
  stop(): void;
  setBot(bot: Bot): void;
  setSkills(skills: SkillRegistry): void;
  log(message: string, level?: 'info' | 'warn' | 'error' | 'action'): void;
  updateStatus(): void;
}

export function createUIServer(): UIServer {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer);

  let bot: Bot | null = null;
  let skills: SkillRegistry | null = null;
  const logs: Array<{ time: string; message: string; level: string }> = [];

  // Serve static files
  app.use(express.static(join(__dirname, 'public')));

  // API endpoints
  app.get('/api/status', (req, res) => {
    if (!bot) {
      return res.json({ connected: false });
    }

    res.json(getStatus());
  });

  app.get('/api/logs', (req, res) => {
    res.json(logs.slice(-100));
  });

  app.get('/api/inventory', (req, res) => {
    if (!bot) {
      return res.json([]);
    }

    const items = bot.inventory.items().map(item => ({
      name: item.name,
      count: item.count,
      displayName: item.displayName,
    }));

    res.json(items);
  });

  // Socket.IO for real-time updates
  io.on('connection', (socket) => {
    console.log('[UI] Client connected');

    // Send current state
    socket.emit('status', bot ? getStatus() : { connected: false });
    socket.emit('logs', logs.slice(-50));

    // Handle commands from UI
    socket.on('command', (cmd: string) => {
      if (!bot) return;

      if (cmd === 'stop') {
        bot.pathfinder?.stop();
        log('Bot stopped by user', 'warn');
      } else if (cmd.startsWith('chat:')) {
        const message = cmd.slice(5);
        bot.chat(message);
        log(`Chat: ${message}`, 'info');
      } else if (cmd.startsWith('goto:')) {
        const [x, y, z] = cmd.slice(5).split(',').map(Number);
        log(`Going to ${x}, ${y}, ${z}`, 'action');
        // Will be handled by agent
      } else if (cmd === 'autonomous:toggle') {
        // Emit event for main to handle
        io.emit('autonomous:toggle');
        log('Toggling autonomous mode', 'action');
      }
    });

    // Handle skill execution from UI
    socket.on('skill', async (data: { skill: string; params: Record<string, unknown> }) => {
      if (!bot || !skills) {
        log('Bot or skills not ready', 'error');
        return;
      }

      const { skill: skillName, params } = data;
      log(`Executing skill: ${skillName}`, 'action');

      try {
        const result = await skills.execute(skillName, params);
        log(`${skillName}: ${result.message}`, result.success ? 'info' : 'error');
      } catch (error) {
        log(`${skillName} failed: ${error}`, 'error');
      }
    });

    socket.on('disconnect', () => {
      console.log('[UI] Client disconnected');
    });
  });

  function getStatus() {
    if (!bot) return { connected: false };

    return {
      connected: true,
      username: bot.username,
      health: bot.health,
      food: bot.food,
      position: bot.entity?.position ? {
        x: Math.floor(bot.entity.position.x),
        y: Math.floor(bot.entity.position.y),
        z: Math.floor(bot.entity.position.z),
      } : null,
      gameMode: bot.game?.gameMode,
      time: {
        isDay: bot.time?.isDay ?? true,
        day: bot.time?.day ?? 0,
      },
      experience: bot.experience?.level ?? 0,
    };
  }

  function log(message: string, level: 'info' | 'warn' | 'error' | 'action' = 'info') {
    const entry = {
      time: new Date().toLocaleTimeString(),
      message,
      level,
    };
    logs.push(entry);

    // Keep only last 500 logs
    if (logs.length > 500) {
      logs.shift();
    }

    io.emit('log', entry);
  }

  function updateStatus() {
    io.emit('status', bot ? getStatus() : { connected: false });
  }

  // Update status every second
  let statusInterval: NodeJS.Timeout | null = null;

  return {
    start(port: number) {
      httpServer.listen(port, () => {
        console.log(`[UI] Dashboard running at http://localhost:${port}`);
      });

      statusInterval = setInterval(updateStatus, 1000);
    },

    stop() {
      if (statusInterval) {
        clearInterval(statusInterval);
      }
      httpServer.close();
    },

    setSkills(registry: SkillRegistry) {
      skills = registry;
    },

    setBot(newBot: Bot) {
      bot = newBot;

      // Listen for bot events
      bot.on('health', updateStatus);
      bot.on('spawn', () => {
        log('Bot spawned in world', 'info');
        updateStatus();
      });
      bot.on('death', () => {
        log('Bot died!', 'error');
        updateStatus();
      });
      bot.on('chat', (username, message) => {
        if (username !== bot?.username) {
          log(`[Chat] ${username}: ${message}`, 'info');
        }
      });
    },

    log,
    updateStatus,
  };
}
