import type { Bot } from 'mineflayer';
import type { Movements } from 'mineflayer-pathfinder';
import type { Config } from '../config/index.js';
import type { LLMProvider } from '../llm/index.js';
import { SkillRegistry } from '../skills/index.js';
import { AgentMemory, getWorldContext } from './memory.js';
import { GoalManager, createSurvivalGoals } from './goals.js';
import { Prompter } from './prompter.js';
import { SelfLoop } from './self-loop.js';
import { IdleBehaviors } from './behaviors.js';
import { Personality } from './personality.js';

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

  // Lifelike systems
  const idleBehaviors = new IdleBehaviors(bot);
  const personality = new Personality(bot, llm, config.profile);

  // Wire personality into prompter for mood/social context
  prompter.setPersonality(personality);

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

      // Start lifelike systems
      idleBehaviors.start();
      personality.start();
      console.log('[Agent] Idle behaviors and personality active');

      selfLoop = new SelfLoop(bot, llm, skills, memory, goals, prompter, config);
      selfLoop.setIdleBehaviors(idleBehaviors);
      selfLoop.setPersonality(personality);
      selfLoop.start();
    },

    stop() {
      if (!running) return;
      running = false;

      console.log('[Agent] Stopping');

      idleBehaviors.stop();
      personality.stop();

      if (selfLoop) {
        selfLoop.stop();
        selfLoop = null;
      }
    },

    async handleChat(username: string, message: string) {
      console.log(`[Agent] Chat from ${username}: ${message}`);

      // Record this interaction in personality system
      personality.recordInteraction(username, message, 0.1); // Default slightly positive

      // Update mood - someone is talking to us!
      const rel = personality.getRelationship(username);
      if (rel && rel.interactions > 3) {
        personality.updateMood('happy', 0.6, `chatting with friend ${username}`);
      } else {
        personality.updateMood('curious', 0.5, `${username} is talking to me`);
      }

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
            // Save player note if provided
            if (parsed.playerNote && typeof parsed.playerNote === 'string') {
              personality.addPlayerNote(username, parsed.playerNote);
              if (config.agent.debug) {
                console.log(`[Agent] Noted about ${username}: ${parsed.playerNote}`);
              }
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
        // Even on error, try to respond naturally
        bot.chat("Hmm, give me a sec... I got distracted");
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
    personality.updateMood('frustrated', 0.9, 'just died');
  });

  bot.on('health', () => {
    if (bot.health < 5 && running) {
      console.log('[Agent] LOW HEALTH! Taking emergency action');
    }
  });

  // Log personality events
  personality.onGreet((username, msg) => {
    if (config.agent.debug) {
      console.log(`[Personality] Greeted ${username}: ${msg}`);
    }
  });

  personality.onAmbientChat((msg) => {
    console.log(`[Personality] Ambient: ${msg}`);
  });

  return agent;
}
