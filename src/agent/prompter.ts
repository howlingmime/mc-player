import type { BotProfile } from '../config/index.js';
import type { SkillRegistry } from '../skills/index.js';
import type { AgentMemory } from './memory.js';
import type { GoalManager } from './goals.js';
import type { Message } from '../llm/index.js';

export class Prompter {
  private profile: BotProfile;
  private skills: SkillRegistry;
  private memory: AgentMemory;
  private goals: GoalManager;

  constructor(profile: BotProfile, skills: SkillRegistry, memory: AgentMemory, goals: GoalManager) {
    this.profile = profile;
    this.skills = skills;
    this.memory = memory;
    this.goals = goals;
  }

  buildSystemPrompt(): string {
    return `You are ${this.profile.name}, an AI player in Minecraft.

PERSONALITY:
${this.profile.personality}

YOUR GOALS:
${this.profile.goals.map((g, i) => `${i + 1}. ${g}`).join('\n')}

BEHAVIOR PARAMETERS:
- Survival Priority: ${this.profile.survivalPriority * 100}% (prioritize staying alive)
- Exploration Drive: ${this.profile.explorationDrive * 100}% (desire to explore new areas)
- Aggressiveness: ${this.profile.aggressiveness * 100}% (willingness to fight)

AVAILABLE SKILLS:
${this.skills.getSkillDescriptions()}

RESPONSE FORMAT:
You must respond with a JSON block containing your reasoning, chosen action, and next goal:

\`\`\`json
{
  "reasoning": "Brief explanation of why this action makes sense given the current situation",
  "action": {
    "skill": "skillName",
    "params": { "param1": "value1" }
  },
  "nextGoal": "What to do after this action"
}
\`\`\`

IMPORTANT RULES:
1. Check your inventory FIRST before deciding what to do
2. If you have 5+ logs → craft planks (use craft with itemName="oak_planks")
3. If you have 4+ planks → craft sticks OR use makeCraftingTable
4. Use "autoCraft" for tools - it handles all prerequisites automatically!
   - autoCraft({"itemName":"wooden_pickaxe","count":1}) - makes planks, sticks, table, then pickaxe
   - autoCraft({"itemName":"stone_pickaxe","count":1}) - same for stone tools
5. If you have NO logs → collect oak_log, spruce_log, or birch_log
6. If no logs found nearby → use "wander" to find trees
7. NEVER dig straight down
8. If hungry (food < 10) → hunt animals
9. For any tool: just use autoCraft - it figures out what's needed!
10. Use EXACT player usernames from "Online players" list`;
  }

  buildContextPrompt(worldContext: string): string {
    const lines: string[] = [];

    lines.push('=== CURRENT WORLD STATE ===');
    lines.push(worldContext);

    const memorySummary = this.memory.getSummary();
    if (memorySummary) {
      lines.push('\n=== MEMORY ===');
      lines.push(memorySummary);
    }

    const goalSummary = this.goals.getSummary();
    if (goalSummary) {
      lines.push('\n=== GOALS ===');
      lines.push(goalSummary);
    }

    lines.push('\n=== DECISION ===');
    lines.push('Choose ONE action to take RIGHT NOW. Be specific with parameters. Respond with JSON only.');

    return lines.join('\n');
  }

  buildMessages(worldContext: string, conversationHistory: Message[] = []): Message[] {
    const messages: Message[] = [
      { role: 'system', content: this.buildSystemPrompt() },
      ...conversationHistory.slice(-10), // Keep last 10 messages for context
      { role: 'user', content: this.buildContextPrompt(worldContext) },
    ];

    return messages;
  }

  buildChatResponsePrompt(username: string, message: string, worldContext: string): Message[] {
    return [
      { role: 'system', content: this.buildSystemPrompt() },
      {
        role: 'user',
        content: `${worldContext}

A player named "${username}" said: "${message}"

Respond naturally and helpfully. If they're asking you to do something, include an action in your response.
If it's just conversation, you can respond without an action.

Response format (JSON):
\`\`\`json
{
  "reasoning": "Why you're responding this way",
  "message": "Your chat response to the player",
  "action": {
    "skill": "skillName",
    "params": {}
  }
}
\`\`\`

The action field is optional - only include it if you need to do something.`
      },
    ];
  }

  buildErrorRecoveryPrompt(error: string, lastAction: string, worldContext: string): Message[] {
    return [
      { role: 'system', content: this.buildSystemPrompt() },
      {
        role: 'user',
        content: `${worldContext}

=== ERROR ===
The last action "${lastAction}" failed with error: ${error}

Please choose a different approach or alternative action to achieve your current goal.

Response format (JSON):
\`\`\`json
{
  "reasoning": "Analysis of what went wrong and alternative approach",
  "action": {
    "skill": "alternativeSkillName",
    "params": {}
  },
  "nextGoal": "Updated goal if needed"
}
\`\`\``
      },
    ];
  }
}
