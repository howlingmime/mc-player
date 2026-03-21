import type { Bot } from 'mineflayer';
import type { LLMProvider, Message } from '../llm/index.js';
import type { BotProfile } from '../config/index.js';
import { getWorldContext } from './memory.js';

/** Emotional states the bot can experience */
export type Mood = 'happy' | 'curious' | 'nervous' | 'excited' | 'bored' | 'scared' | 'proud' | 'frustrated' | 'content' | 'lonely';

export interface PlayerRelationship {
  username: string;
  /** How many times they've chatted */
  interactions: number;
  /** Sentiment from -1 (hostile) to 1 (friendly) */
  sentiment: number;
  /** Last message they sent */
  lastMessage: string;
  /** When we last interacted */
  lastInteraction: number;
  /** Nicknames or notes about this player */
  notes: string[];
}

export interface EmotionalState {
  mood: Mood;
  intensity: number; // 0-1
  since: number; // timestamp
  cause: string;
}

/**
 * Tracks the bot's emotional state, social relationships, and generates
 * ambient behaviors like unprompted chat messages.
 */
export class Personality {
  private bot: Bot;
  private llm: LLMProvider;
  private profile: BotProfile;
  private state: EmotionalState;
  private relationships = new Map<string, PlayerRelationship>();
  private knownPlayers = new Set<string>(); // Players we've seen before
  private lastAmbientChat = 0;
  private ambientChatTimer: NodeJS.Timeout | null = null;
  private enabled = false;

  // Events that other systems can hook into
  private onGreetCallbacks: Array<(username: string, message: string) => void> = [];
  private onAmbientChatCallbacks: Array<(message: string) => void> = [];

  // Timing
  private readonly AMBIENT_CHAT_MIN = 45000;  // Min 45s between ambient chats
  private readonly AMBIENT_CHAT_MAX = 180000; // Max 3min between ambient chats
  private readonly AMBIENT_CHAT_CHANCE = 0.4; // 40% chance each interval

  constructor(bot: Bot, llm: LLMProvider, profile: BotProfile) {
    this.bot = bot;
    this.llm = llm;
    this.profile = profile;
    this.state = {
      mood: 'content',
      intensity: 0.5,
      since: Date.now(),
      cause: 'just spawned',
    };
  }

  start() {
    this.enabled = true;
    this.setupEventListeners();
    this.scheduleAmbientChat();
  }

  stop() {
    this.enabled = false;
    if (this.ambientChatTimer) {
      clearTimeout(this.ambientChatTimer);
      this.ambientChatTimer = null;
    }
  }

  /** Register callback for when bot greets a player */
  onGreet(cb: (username: string, message: string) => void) {
    this.onGreetCallbacks.push(cb);
  }

  /** Register callback for ambient chat */
  onAmbientChat(cb: (message: string) => void) {
    this.onAmbientChatCallbacks.push(cb);
  }

  /** Get current emotional state */
  getState(): EmotionalState {
    return { ...this.state };
  }

  /** Get mood as a descriptive string for LLM context */
  getMoodContext(): string {
    const moodDuration = Math.floor((Date.now() - this.state.since) / 1000);
    const lines: string[] = [];

    lines.push(`Current mood: ${this.state.mood} (intensity: ${Math.round(this.state.intensity * 100)}%)`);
    lines.push(`Feeling this way for: ${moodDuration}s (because: ${this.state.cause})`);

    // Describe what the mood means for behavior
    const moodDescriptions: Record<Mood, string> = {
      happy: 'You feel cheerful and sociable. You want to share your good mood.',
      curious: 'Something has caught your attention. You want to investigate and comment on things.',
      nervous: 'You feel uneasy. You\'re more cautious and might express worry.',
      excited: 'You\'re thrilled about something! You\'re energetic and talkative.',
      bored: 'Nothing interesting is happening. You might sigh, make observations, or seek stimulation.',
      scared: 'You\'re frightened! You want to seek safety and might cry out.',
      proud: 'You accomplished something great! You want to show off or celebrate.',
      frustrated: 'Things aren\'t going well. You might complain or express determination to try harder.',
      content: 'You\'re at peace. Calm and relaxed, enjoying the moment.',
      lonely: 'No one is around. You might talk to yourself or express a wish for company.',
    };

    lines.push(`Mood guide: ${moodDescriptions[this.state.mood]}`);

    return lines.join('\n');
  }

  /** Get social context for LLM prompts */
  getSocialContext(): string {
    const lines: string[] = [];

    if (this.relationships.size > 0) {
      lines.push('Player relationships:');
      for (const [username, rel] of this.relationships) {
        const sentiment = rel.sentiment > 0.3 ? 'friendly' : rel.sentiment < -0.3 ? 'wary' : 'neutral';
        const timeSince = Math.floor((Date.now() - rel.lastInteraction) / 1000);
        lines.push(`  ${username}: ${sentiment} (${rel.interactions} interactions, last ${timeSince}s ago)`);
        if (rel.notes.length > 0) {
          lines.push(`    Notes: ${rel.notes.slice(-3).join('; ')}`);
        }
      }
    }

    // Check who's nearby
    const nearbyPlayers = Object.values(this.bot.entities)
      .filter(e => e.type === 'player' && e !== this.bot.entity)
      .map(e => ({
        name: e.username || e.name || 'unknown',
        distance: Math.round(this.bot.entity.position.distanceTo(e.position)),
      }));

    if (nearbyPlayers.length === 0 && this.relationships.size > 0) {
      lines.push('You are alone right now.');
    }

    return lines.join('\n');
  }

  /** Update mood based on an event */
  updateMood(mood: Mood, intensity: number, cause: string) {
    // Don't downgrade high-intensity moods with low-intensity ones
    if (this.state.mood === mood && intensity < this.state.intensity) return;

    this.state = {
      mood,
      intensity: Math.min(1, Math.max(0, intensity)),
      since: Date.now(),
      cause,
    };
  }

  /** Record a chat interaction with a player */
  recordInteraction(username: string, message: string, sentiment: number = 0) {
    let rel = this.relationships.get(username);
    if (!rel) {
      rel = {
        username,
        interactions: 0,
        sentiment: 0,
        lastMessage: '',
        lastInteraction: 0,
        notes: [],
      };
      this.relationships.set(username, rel);
    }

    rel.interactions++;
    rel.lastMessage = message;
    rel.lastInteraction = Date.now();
    // Nudge sentiment towards the new value
    rel.sentiment = rel.sentiment * 0.8 + sentiment * 0.2;
  }

  /** Add a note about a player */
  addPlayerNote(username: string, note: string) {
    const rel = this.relationships.get(username);
    if (rel) {
      rel.notes.push(note);
      if (rel.notes.length > 10) rel.notes.shift();
    }
  }

  /** Get relationship with a player */
  getRelationship(username: string): PlayerRelationship | undefined {
    return this.relationships.get(username);
  }

  private setupEventListeners() {
    // Detect new players joining/approaching
    this.bot.on('playerJoined', (player) => {
      if (player.username === this.bot.username) return;
      this.handlePlayerJoined(player.username);
    });

    this.bot.on('playerLeft', (player) => {
      if (player.username === this.bot.username) return;
      this.handlePlayerLeft(player.username);
    });

    // React to damage
    this.bot.on('health', () => {
      if (this.bot.health < 8) {
        this.updateMood('scared', 0.8, 'low health');
      }
    });

    // React to death
    this.bot.on('death', () => {
      this.updateMood('frustrated', 0.9, 'just died');
    });

    // React to entity proximity changes
    this.bot.on('entityMoved', (entity) => {
      if (!this.enabled) return;
      if (entity.type !== 'player' || entity === this.bot.entity) return;

      const distance = this.bot.entity.position.distanceTo(entity.position);
      const username = entity.username || entity.name || '';

      // Player approaching
      if (distance < 6 && !this.knownPlayers.has(username + '_nearby')) {
        this.knownPlayers.add(username + '_nearby');
        this.greetPlayer(username, 'approach');
      }

      // Player leaving
      if (distance > 20) {
        this.knownPlayers.delete(username + '_nearby');
      }
    });
  }

  private async handlePlayerJoined(username: string) {
    if (!this.enabled) return;

    const isNew = !this.knownPlayers.has(username);
    this.knownPlayers.add(username);

    if (isNew) {
      this.updateMood('curious', 0.6, `new player ${username} joined`);
    } else {
      this.updateMood('happy', 0.5, `${username} is back`);
    }

    // Don't immediately greet on join - wait until they're nearby
  }

  private handlePlayerLeft(username: string) {
    if (!this.enabled) return;
    this.knownPlayers.delete(username + '_nearby');

    const rel = this.relationships.get(username);
    if (rel && rel.interactions > 2) {
      this.updateMood('lonely', 0.4, `${username} left`);
      this.bot.chat(`See you later, ${username}!`);
    }
  }

  private async greetPlayer(username: string, context: 'approach' | 'join') {
    if (!this.enabled) return;

    const rel = this.relationships.get(username);
    const isKnown = rel && rel.interactions > 0;

    try {
      const messages: Message[] = [
        {
          role: 'system',
          content: `You are ${this.profile.name} in Minecraft. ${this.profile.personality}
Your current mood: ${this.state.mood}.
Respond with ONLY a short greeting message (1 sentence max, under 100 chars).
Be natural and in-character. No JSON, no actions - just the greeting text.`,
        },
        {
          role: 'user',
          content: isKnown
            ? `Your friend ${username} (you've talked ${rel!.interactions} times before) just ${context === 'approach' ? 'walked up to you' : 'joined the server'}. Greet them warmly like an old friend.`
            : `A player named ${username} just ${context === 'approach' ? 'walked up to you' : 'joined the server'}. Greet them casually.`,
        },
      ];

      const response = await this.llm.chat(messages);
      const greeting = response.slice(0, 100).replace(/[`"{}]/g, '').trim();

      if (greeting) {
        this.bot.chat(greeting);
        for (const cb of this.onGreetCallbacks) cb(username, greeting);
      }
    } catch {
      // Fallback greetings
      const greetings = isKnown
        ? [`Hey ${username}!`, `${username}! Good to see you again!`, `What's up, ${username}?`]
        : [`Hey there, ${username}!`, `Hi ${username}!`, `Welcome, ${username}!`];
      const msg = greetings[Math.floor(Math.random() * greetings.length)];
      this.bot.chat(msg);
    }
  }

  private scheduleAmbientChat() {
    if (!this.enabled) return;

    const delay = this.AMBIENT_CHAT_MIN + Math.random() * (this.AMBIENT_CHAT_MAX - this.AMBIENT_CHAT_MIN);
    this.ambientChatTimer = setTimeout(() => this.maybeAmbientChat(), delay);
  }

  private async maybeAmbientChat() {
    if (!this.enabled) {
      return;
    }

    // Rate limit
    if (Date.now() - this.lastAmbientChat < this.AMBIENT_CHAT_MIN) {
      this.scheduleAmbientChat();
      return;
    }

    // Random chance
    if (Math.random() > this.AMBIENT_CHAT_CHANCE) {
      this.scheduleAmbientChat();
      return;
    }

    // More likely to chat when players are nearby
    const nearbyPlayers = Object.values(this.bot.entities)
      .filter(e => e.type === 'player' && e !== this.bot.entity);
    if (nearbyPlayers.length === 0 && Math.random() > 0.2) {
      // Only 20% chance of talking to yourself
      this.scheduleAmbientChat();
      return;
    }

    try {
      const worldContext = getWorldContext(this.bot);
      const messages: Message[] = [
        {
          role: 'system',
          content: `You are ${this.profile.name}, a Minecraft player with this personality: ${this.profile.personality}
Your current mood: ${this.state.mood} (${this.state.cause}).

You are going to say something in chat UNPROMPTED - like a real player would.
This should be a natural, in-character observation, thought, or comment.

Rules:
- Keep it SHORT (under 80 chars)
- Be natural and casual like a real Minecraft player
- Comment on what you see, what you're doing, how you feel, or the environment
- Sometimes be funny, sometimes thoughtful, sometimes just make small talk
- Don't be robotic or overly formal
- No JSON, no actions - just the chat message text
- Respond with ONLY the message, nothing else`,
        },
        {
          role: 'user',
          content: `World state:\n${worldContext}\n\n${this.getMoodContext()}\n\nSay something natural in chat. Just the message, nothing else.`,
        },
      ];

      const response = await this.llm.chat(messages);
      const msg = response.slice(0, 120).replace(/[`"{}]/g, '').trim();

      if (msg && msg.length > 2 && !msg.includes('```')) {
        this.bot.chat(msg);
        this.lastAmbientChat = Date.now();
        for (const cb of this.onAmbientChatCallbacks) cb(msg);
      }
    } catch {
      // Silent fail for ambient chat
    }

    this.scheduleAmbientChat();
  }

  /** Update mood based on game events - call this from the self-loop */
  reactToGameState() {
    const health = this.bot.health;
    const food = this.bot.food;
    const isDay = this.bot.time?.isDay ?? true;

    // Check for nearby players
    const nearbyPlayers = Object.values(this.bot.entities)
      .filter(e => e.type === 'player' && e !== this.bot.entity);

    // Mood transitions based on game state
    const timeSinceMood = Date.now() - this.state.since;

    // Don't change mood too rapidly
    if (timeSinceMood < 15000) return;

    // Health-based moods
    if (health < 5) {
      this.updateMood('scared', 0.9, 'dangerously low health');
      return;
    }

    // Hostile nearby
    const hostileNames = ['zombie', 'skeleton', 'spider', 'creeper', 'enderman', 'witch'];
    const nearbyHostiles = Object.values(this.bot.entities)
      .filter(e => hostileNames.includes(e.name || '') &&
        this.bot.entity.position.distanceTo(e.position) < 10);

    if (nearbyHostiles.length > 0) {
      this.updateMood('nervous', 0.7, `${nearbyHostiles[0].name} nearby`);
      return;
    }

    // Night time
    if (!isDay && this.state.mood !== 'scared') {
      if (Math.random() < 0.3) {
        this.updateMood('nervous', 0.4, 'nighttime');
        return;
      }
    }

    // Social moods
    if (nearbyPlayers.length > 0) {
      if (this.state.mood === 'lonely') {
        this.updateMood('happy', 0.6, 'not alone anymore');
        return;
      }
    } else if (nearbyPlayers.length === 0 && timeSinceMood > 60000) {
      if (Math.random() < 0.2) {
        this.updateMood('lonely', 0.3, 'nobody around');
        return;
      }
    }

    // Boredom from inactivity
    if (timeSinceMood > 120000 && this.state.mood === 'content') {
      this.updateMood('bored', 0.4, 'nothing exciting happening');
      return;
    }

    // Default: slowly drift towards content
    if (timeSinceMood > 60000 && this.state.intensity > 0.3) {
      this.updateMood('content', 0.4, 'calming down');
    }
  }
}
