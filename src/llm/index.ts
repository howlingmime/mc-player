import type { Config } from '../config/index.js';
import { OpenAIProvider } from './openai.js';
import { AnthropicProvider } from './anthropic.js';
import { OllamaProvider } from './ollama.js';

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMResponse {
  content: string;
  reasoning?: string;
  action?: {
    skill: string;
    params: Record<string, unknown>;
  };
  nextGoal?: string;
}

export interface LLMProvider {
  name: string;
  chat(messages: Message[]): Promise<string>;
  chatWithAction(messages: Message[]): Promise<LLMResponse>;
}

export function createLLMProvider(config: Config): LLMProvider {
  const { provider } = config.llm;

  switch (provider) {
    case 'openai':
      if (!config.llm.openaiKey) {
        throw new Error('OpenAI API key required. Set OPENAI_API_KEY in .env');
      }
      return new OpenAIProvider(config.llm.openaiKey, config.llm.openaiModel);

    case 'anthropic':
      if (!config.llm.anthropicKey) {
        throw new Error('Anthropic API key required. Set ANTHROPIC_API_KEY in .env');
      }
      return new AnthropicProvider(config.llm.anthropicKey, config.llm.anthropicModel);

    case 'ollama':
      return new OllamaProvider(config.llm.ollamaHost, config.llm.ollamaModel);

    default:
      throw new Error(`Unknown LLM provider: ${provider}`);
  }
}

export function parseActionResponse(content: string): LLMResponse {
  const response: LLMResponse = { content };

  // Try to extract JSON action block
  const jsonMatch = content.match(/```json\n?([\s\S]*?)\n?```/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1]);
      if (parsed.action) {
        response.action = {
          skill: parsed.action.skill || parsed.action,
          params: parsed.action.params || parsed.params || {},
        };
      }
      if (parsed.reasoning) {
        response.reasoning = parsed.reasoning;
      }
      if (parsed.nextGoal) {
        response.nextGoal = parsed.nextGoal;
      }
    } catch {
      // JSON parsing failed, continue with content only
    }
  }

  // Fallback: try to find action in plain text format
  if (!response.action) {
    const actionMatch = content.match(/ACTION:\s*(\w+)\s*(?:\((.*?)\))?/i);
    if (actionMatch) {
      response.action = {
        skill: actionMatch[1],
        params: actionMatch[2] ? parseParams(actionMatch[2]) : {},
      };
    }
  }

  // Extract reasoning
  if (!response.reasoning) {
    const reasoningMatch = content.match(/REASONING:\s*(.*?)(?=ACTION:|NEXT GOAL:|$)/is);
    if (reasoningMatch) {
      response.reasoning = reasoningMatch[1].trim();
    }
  }

  // Extract next goal
  if (!response.nextGoal) {
    const goalMatch = content.match(/NEXT GOAL:\s*(.*?)$/im);
    if (goalMatch) {
      response.nextGoal = goalMatch[1].trim();
    }
  }

  return response;
}

function parseParams(paramStr: string): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  const pairs = paramStr.split(',').map(s => s.trim());

  for (const pair of pairs) {
    const [key, value] = pair.split('=').map(s => s.trim());
    if (key && value) {
      // Try to parse as number or boolean
      if (value === 'true') params[key] = true;
      else if (value === 'false') params[key] = false;
      else if (!isNaN(Number(value))) params[key] = Number(value);
      else params[key] = value.replace(/^["']|["']$/g, '');
    }
  }

  return params;
}
