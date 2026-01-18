import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, existsSync } from 'fs';

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface BotProfile {
  name: string;
  personality: string;
  goals: string[];
  survivalPriority: number;
  explorationDrive: number;
  aggressiveness: number;
}

export interface Config {
  llm: {
    provider: 'openai' | 'anthropic' | 'ollama';
    openaiKey?: string;
    openaiModel: string;
    anthropicKey?: string;
    anthropicModel: string;
    ollamaHost: string;
    ollamaModel: string;
  };
  minecraft: {
    host: string;
    port: number;
    username: string;
    version: string;
  };
  agent: {
    autonomousMode: boolean;
    debug: boolean;
  };
  profile: BotProfile;
}

const defaultProfile: BotProfile = {
  name: 'AIPlayer',
  personality: 'A curious and resourceful Minecraft player focused on survival and exploration.',
  goals: [
    'Stay alive by maintaining health and hunger',
    'Gather resources and craft tools',
    'Build a safe shelter before nightfall',
    'Explore and discover new areas',
    'Progress through the tech tree'
  ],
  survivalPriority: 0.8,
  explorationDrive: 0.6,
  aggressiveness: 0.3
};

export function loadProfile(profileName: string): BotProfile {
  const profilePath = join(__dirname, 'profiles', `${profileName}.json`);

  if (existsSync(profilePath)) {
    try {
      const content = readFileSync(profilePath, 'utf-8');
      return { ...defaultProfile, ...JSON.parse(content) };
    } catch (e) {
      console.warn(`Failed to load profile ${profileName}, using default`);
    }
  }

  return defaultProfile;
}

export function loadConfig(profileName = 'default'): Config {
  const profile = loadProfile(profileName);

  return {
    llm: {
      provider: (process.env.LLM_PROVIDER as Config['llm']['provider']) || 'ollama',
      openaiKey: process.env.OPENAI_API_KEY,
      openaiModel: process.env.OPENAI_MODEL || 'gpt-4o',
      anthropicKey: process.env.ANTHROPIC_API_KEY,
      anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
      ollamaHost: process.env.OLLAMA_HOST || 'http://localhost:11434',
      ollamaModel: process.env.OLLAMA_MODEL || 'gpt-oss:20b',
    },
    minecraft: {
      host: process.env.MC_HOST || 'localhost',
      port: parseInt(process.env.MC_PORT || '25565', 10),
      username: process.env.MC_USERNAME || profile.name,
      version: process.env.MC_VERSION || '1.20.4',
    },
    agent: {
      autonomousMode: process.env.AUTONOMOUS_MODE !== 'false',
      debug: process.env.DEBUG === 'true',
    },
    profile,
  };
}
