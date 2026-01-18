import type { Bot } from 'mineflayer';
import type { Movements } from 'mineflayer-pathfinder';
import type { Config } from '../config/index.js';
import type { LLMProvider } from '../llm/index.js';
import { SkillRegistry } from '../skills/index.js';
import { AgentMemory, getWorldContext } from './memory.js';
import { GoalManager, createSurvivalGoals } from './goals.js';
import { Prompter } from './prompter.js';
import { SelfLoop } from './self-loop.js';

export interface Agent {
  start(): void;
  stop(): void;
  handleChat(username: string, message: string): Promise<void>;
  isRunning(): boolean;
  getSkills(): SkillRegistry;
}

export function createAgent(
  bot: Bot,
  movements: Movements,
  llm: LLMProvider,
  config: Config
): Agent {
  const skills = new SkillRegistry(bot, movements);
  const memory = new AgentMemory();
  const goals = new GoalManager();
  const prompter = new Prompter(config.profile, skills, memory, goals);

  let selfLoop: SelfLoop | null = null;
  let running = false;

  // Initialize with survival goals
  for (const goal of createSurvivalGoals()) {
    goals.addGoal(goal.description, goal.priority);
  }

  const agent: Agent = {
    start() {
      if (running) return;
      running = true;

      console.log(`[Agent] Starting ${config.profile.name}`);

      selfLoop = new SelfLoop(bot, llm, skills, memory, goals, prompter, config);
      selfLoop.start();
    },

    stop() {
      if (!running) return;
      running = false;

      console.log('[Agent] Stopping');

      if (selfLoop) {
        selfLoop.stop();
        selfLoop = null;
      }
    },

    async handleChat(username: string, message: string) {
      console.log(`[Agent] Chat from ${username}: ${message}`);

      const worldContext = getWorldContext(bot);
      const messages = prompter.buildChatResponsePrompt(username, message, worldContext);

      try {
        const response = await llm.chatWithAction(messages);

        // Send chat response if any
        if (response.content) {
          // Extract message from JSON response
          try {
            const parsed = JSON.parse(
              response.content.match(/```json\n?([\s\S]*?)\n?```/)?.[1] || '{}'
            );
            if (parsed.message) {
              bot.chat(parsed.message);
            }
          } catch {
            // If not JSON, just use content directly (first 256 chars)
            const chatMsg = response.content.slice(0, 256);
            if (chatMsg && !chatMsg.includes('{')) {
              bot.chat(chatMsg);
            }
          }
        }

        // Execute action if any
        if (response.action) {
          console.log(`[Agent] Executing action: ${response.action.skill}`);
          const result = await skills.execute(response.action.skill, response.action.params);

          memory.recordAction(
            response.action.skill,
            response.action.params,
            result.message,
            result.success
          );

          if (config.agent.debug) {
            console.log(`[Agent] Action result: ${result.message}`);
          }
        }
      } catch (error) {
        console.error('[Agent] Error handling chat:', error);
      }
    },

    isRunning() {
      return running;
    },

    getSkills() {
      return skills;
    },
  };

  // Setup event handlers
  bot.on('death', () => {
    const pos = bot.entity?.position;
    memory.recordDeath('unknown', pos ? { x: pos.x, y: pos.y, z: pos.z } : { x: 0, y: 0, z: 0 });
  });

  bot.on('health', () => {
    // Emergency actions for low health
    if (bot.health < 5 && running) {
      console.log('[Agent] LOW HEALTH! Taking emergency action');
      // This will be handled by the self-loop's priority system
    }
  });

  return agent;
}
