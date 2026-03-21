import type { Bot } from 'mineflayer';
import type { Config } from '../config/index.js';
import type { LLMProvider } from '../llm/index.js';
import type { SkillRegistry } from '../skills/index.js';
import type { AgentMemory } from './memory.js';
import type { GoalManager } from './goals.js';
import type { Prompter } from './prompter.js';
import type { IdleBehaviors } from './behaviors.js';
import type { Personality } from './personality.js';
import { getWorldContext } from './memory.js';
import type { Message } from '../llm/index.js';

export class SelfLoop {
  private bot: Bot;
  private llm: LLMProvider;
  private skills: SkillRegistry;
  private memory: AgentMemory;
  private goals: GoalManager;
  private prompter: Prompter;
  private config: Config;
  private idleBehaviors: IdleBehaviors | null = null;
  private personality: Personality | null = null;

  private running = false;
  private loopInterval: NodeJS.Timeout | null = null;
  private conversationHistory: Message[] = [];
  private consecutiveErrors = 0;
  private lastActionTime = 0;
  private lastActions: string[] = [];

  // Timing configuration
  private readonly LOOP_INTERVAL = 2000; // 2 seconds between decisions
  private readonly MIN_ACTION_INTERVAL = 500; // Minimum 0.5 second between actions
  private readonly MAX_ERRORS_BEFORE_PAUSE = 5;
  private readonly ERROR_PAUSE_DURATION = 10000; // 10 second pause after too many errors

  constructor(
    bot: Bot,
    llm: LLMProvider,
    skills: SkillRegistry,
    memory: AgentMemory,
    goals: GoalManager,
    prompter: Prompter,
    config: Config
  ) {
    this.bot = bot;
    this.llm = llm;
    this.skills = skills;
    this.memory = memory;
    this.goals = goals;
    this.prompter = prompter;
    this.config = config;
  }

  setIdleBehaviors(idle: IdleBehaviors) {
    this.idleBehaviors = idle;
  }

  setPersonality(personality: Personality) {
    this.personality = personality;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.consecutiveErrors = 0;

    console.log('[SelfLoop] Starting autonomous behavior');

    // Start the main loop
    this.loopInterval = setInterval(() => this.tick(), this.LOOP_INTERVAL);

    // Also do an immediate tick
    this.tick();
  }

  stop() {
    this.running = false;
    if (this.loopInterval) {
      clearInterval(this.loopInterval);
      this.loopInterval = null;
    }
    console.log('[SelfLoop] Stopped');
  }

  private async tick() {
    if (!this.running) return;

    // Check if we're in a pause state due to errors
    if (this.consecutiveErrors >= this.MAX_ERRORS_BEFORE_PAUSE) {
      console.log('[SelfLoop] Pausing due to consecutive errors');
      await this.sleep(this.ERROR_PAUSE_DURATION);
      this.consecutiveErrors = 0;
      return;
    }

    // Rate limit actions
    const timeSinceLastAction = Date.now() - this.lastActionTime;
    if (timeSinceLastAction < this.MIN_ACTION_INTERVAL) {
      return;
    }

    try {
      await this.makeDecision();
      this.consecutiveErrors = 0;
    } catch (error) {
      this.consecutiveErrors++;
      console.error('[SelfLoop] Error in tick:', error);

      if (this.config.agent.debug) {
        console.error(error);
      }

      // Fallback action when LLM fails - do something useful
      await this.fallbackAction();
    }
  }

  private async fallbackAction() {
    console.log('[SelfLoop] Using fallback action due to LLM error');

    // Choose a simple fallback based on current state - follow Minecraft progression
    const inventory = this.bot.inventory.items();
    const logCount = inventory.filter(i => i.name.includes('_log')).reduce((sum, i) => sum + i.count, 0);
    const plankCount = inventory.filter(i => i.name.includes('planks')).reduce((sum, i) => sum + i.count, 0);
    const stickCount = inventory.filter(i => i.name === 'stick').reduce((sum, i) => sum + i.count, 0);
    const hasWoodPickaxe = inventory.some(i => i.name === 'wooden_pickaxe');
    const hasStonePickaxe = inventory.some(i => i.name === 'stone_pickaxe');
    const cobbleCount = inventory.filter(i => i.name === 'cobblestone').reduce((sum, i) => sum + i.count, 0);

    try {
      // Priority 1: No wood? Get wood
      if (logCount < 3 && plankCount < 8) {
        console.log('[SelfLoop] Fallback: collecting wood (need logs)');
        await this.skills.execute('collect', { blockName: 'oak_log', count: 5 });
        return;
      }

      // Priority 2: Have logs but no pickaxe? Make wooden pickaxe
      if (!hasWoodPickaxe && !hasStonePickaxe) {
        console.log('[SelfLoop] Fallback: crafting wooden pickaxe');
        await this.skills.execute('autoCraft', { itemName: 'wooden_pickaxe', count: 1 });
        return;
      }

      // Priority 3: Have wooden pickaxe but no stone? Get cobblestone
      if (hasWoodPickaxe && !hasStonePickaxe && cobbleCount < 3) {
        console.log('[SelfLoop] Fallback: collecting cobblestone');
        await this.skills.execute('collect', { blockName: 'stone', count: 10 });
        return;
      }

      // Priority 4: Have cobblestone? Make stone pickaxe
      if (hasWoodPickaxe && !hasStonePickaxe && cobbleCount >= 3) {
        console.log('[SelfLoop] Fallback: crafting stone pickaxe');
        await this.skills.execute('autoCraft', { itemName: 'stone_pickaxe', count: 1 });
        return;
      }

      // Priority 5: Have stone pickaxe? Look for iron
      if (hasStonePickaxe) {
        console.log('[SelfLoop] Fallback: searching for iron ore');
        const result = await this.skills.execute('findAndMine', { oreName: 'iron_ore', maxCount: 5 });
        if (!result.success) {
          // No iron nearby, wander
          console.log('[SelfLoop] Fallback: no iron found, wandering');
          await this.skills.execute('wander', { radius: 30 });
        }
        return;
      }

      // Default: wander to find resources
      console.log('[SelfLoop] Fallback: wandering');
      await this.skills.execute('wander', { radius: 20 });
    } catch (e) {
      console.log('[SelfLoop] Fallback action also failed:', e);
    }
  }

  private async makeDecision() {
    // Update emotional state based on game events
    if (this.personality) {
      this.personality.reactToGameState();
    }

    // Check for emergency situations first
    const emergency = this.checkEmergency();
    if (emergency) {
      // React emotionally to emergencies
      if (this.personality) {
        if (emergency === 'low_health') this.personality.updateMood('scared', 0.9, 'very low health!');
        else if (emergency === 'hostile_nearby') this.personality.updateMood('nervous', 0.8, 'hostile mob approaching');
        else if (emergency === 'drowning') this.personality.updateMood('scared', 1.0, 'drowning!');
      }
      await this.handleEmergency(emergency);
      return;
    }

    // Get current world state
    let worldContext = getWorldContext(this.bot);

    // Check for repetitive actions and add warning
    if (this.lastActions.length >= 3) {
      const lastThree = this.lastActions.slice(-3);
      if (lastThree.every(a => a === lastThree[0])) {
        worldContext += `\n\nWARNING: You have done "${lastThree[0]}" 3 times in a row. DO SOMETHING DIFFERENT! Try: collect, wander, hunt, craft, or inventory.`;
      }
    }

    // Build messages for the LLM
    const messages = this.prompter.buildMessages(worldContext, this.conversationHistory);

    if (this.config.agent.debug) {
      console.log('[SelfLoop] Requesting decision from LLM...');
    }

    // Get decision from LLM
    const response = await this.llm.chatWithAction(messages);

    if (this.config.agent.debug) {
      console.log('[SelfLoop] LLM reasoning:', response.reasoning);
    }

    // Add to conversation history
    this.conversationHistory.push({
      role: 'assistant',
      content: response.content,
    });

    // Keep conversation history manageable
    if (this.conversationHistory.length > 20) {
      this.conversationHistory = this.conversationHistory.slice(-20);
    }

    // Execute the chosen action
    if (response.action) {
      console.log(`[SelfLoop] Action: ${response.action.skill}(${JSON.stringify(response.action.params)})`);

      // Track action for repetition detection
      this.lastActions.push(response.action.skill);
      if (this.lastActions.length > 5) {
        this.lastActions.shift();
      }

      // Suppress idle behaviors while executing an action
      if (this.idleBehaviors) this.idleBehaviors.setBusy(true);

      this.lastActionTime = Date.now();
      const result = await this.skills.execute(response.action.skill, response.action.params);

      // Resume idle behaviors
      if (this.idleBehaviors) this.idleBehaviors.setBusy(false);

      // Record the action
      this.memory.recordAction(
        response.action.skill,
        response.action.params,
        result.message,
        result.success
      );

      console.log(`[SelfLoop] Result: ${result.message}`);

      // Update mood based on action results
      if (this.personality) {
        if (result.success) {
          // Successful crafting or building → pride
          if (['autoCraft', 'craft', 'build'].includes(response.action.skill)) {
            this.personality.updateMood('proud', 0.7, `successfully ${response.action.skill}: ${result.message}`);
          } else if (['collect', 'findAndMine'].includes(response.action.skill)) {
            this.personality.updateMood('happy', 0.5, `gathered resources`);
          } else if (response.action.skill === 'hunt') {
            this.personality.updateMood('excited', 0.6, `successful hunt`);
          }
        } else {
          this.personality.updateMood('frustrated', 0.5, `failed: ${result.message}`);
        }
      }

      // Add result to conversation history
      this.conversationHistory.push({
        role: 'user',
        content: `Action result: ${result.message}`,
      });

      // Handle failure - might need error recovery
      if (!result.success) {
        await this.handleActionFailure(response.action.skill, result.message, worldContext);
      }
    }

    // Update goals based on nextGoal suggestion
    if (response.nextGoal) {
      const currentGoal = this.goals.getCurrentGoal();
      if (!currentGoal || currentGoal.description !== response.nextGoal) {
        const newGoal = this.goals.addGoal(response.nextGoal, 5);
        this.goals.setCurrentGoal(newGoal);
      }
    }
  }

  private checkEmergency(): 'low_health' | 'starving' | 'hostile_nearby' | 'drowning' | null {
    // Check health
    if (this.bot.health < 5) {
      return 'low_health';
    }

    // Check hunger
    if (this.bot.food < 3) {
      return 'starving';
    }

    // Check for nearby hostile mobs
    const hostileMobs = ['zombie', 'skeleton', 'spider', 'creeper', 'enderman', 'witch', 'drowned'];
    for (const entity of Object.values(this.bot.entities)) {
      if (hostileMobs.includes(entity.name || '')) {
        const distance = this.bot.entity.position.distanceTo(entity.position);
        if (distance < 5) {
          return 'hostile_nearby';
        }
      }
    }

    // Check for drowning (only if actually in water - oxygenLevel is 0-300, low when drowning)
    if (this.bot.oxygenLevel !== undefined && this.bot.oxygenLevel > 0 && this.bot.oxygenLevel < 150) {
      // Double-check we're actually in water by checking block at head
      const headPos = this.bot.entity.position.offset(0, 1.6, 0);
      const blockAtHead = this.bot.blockAt(headPos.floored());
      if (blockAtHead && blockAtHead.name === 'water') {
        return 'drowning';
      }
    }

    return null;
  }

  private async handleEmergency(emergency: string) {
    console.log(`[SelfLoop] EMERGENCY: ${emergency}`);

    switch (emergency) {
      case 'low_health':
        // Try to eat food
        await this.skills.execute('eat', {});
        break;

      case 'starving':
        // Try to eat, or hunt for food
        const eatResult = await this.skills.execute('eat', {});
        if (!eatResult.success) {
          await this.skills.execute('hunt', { count: 2 });
        }
        break;

      case 'hostile_nearby':
        // Fight or flee based on aggressiveness
        if (this.config.profile.aggressiveness > 0.5) {
          console.log('[SelfLoop] Fighting hostiles!');
          await this.skills.execute('defend', { duration: 10 });
        } else {
          console.log('[SelfLoop] Fleeing from hostiles!');
          await this.skills.execute('flee', { distance: 30 });
          // Wait after fleeing to avoid immediate re-trigger
          await this.sleep(3000);
        }
        break;

      case 'drowning':
        // Swim up aggressively
        console.log('[SelfLoop] Swimming to surface!');
        this.bot.setControlState('jump', true);
        this.bot.setControlState('forward', true);
        await this.sleep(5000);
        this.bot.setControlState('jump', false);
        this.bot.setControlState('forward', false);
        break;
    }

    this.lastActionTime = Date.now();
  }

  private async handleActionFailure(action: string, errorMessage: string, worldContext: string) {
    console.log(`[SelfLoop] Handling failure of ${action}: ${errorMessage}`);

    // Get recovery suggestion from LLM
    const messages = this.prompter.buildErrorRecoveryPrompt(errorMessage, action, worldContext);
    const response = await this.llm.chatWithAction(messages);

    if (response.action && response.action.skill !== action) {
      console.log(`[SelfLoop] Recovery action: ${response.action.skill}`);
      const result = await this.skills.execute(response.action.skill, response.action.params);

      this.memory.recordAction(
        response.action.skill,
        response.action.params,
        result.message,
        result.success
      );
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
