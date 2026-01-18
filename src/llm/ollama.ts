import { Ollama } from 'ollama';
import type { LLMProvider, Message, LLMResponse } from './index.js';
import { parseActionResponse } from './index.js';

export class OllamaProvider implements LLMProvider {
  name = 'Ollama';
  private client: Ollama;
  private model: string;
  private timeout: number;

  constructor(host: string, model: string, timeout = 120000) {
    this.client = new Ollama({ host });
    this.model = model;
    this.timeout = timeout;
  }

  async chat(messages: Message[]): Promise<string> {
    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await this.client.chat({
        model: this.model,
        messages: messages.map(m => ({
          role: m.role,
          content: m.content,
        })),
        options: {
          temperature: 0.7,
          num_predict: 500, // Limit response length for faster responses
        },
      });

      clearTimeout(timeoutId);
      return response.message.content;
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('Ollama request timed out');
      }
      throw error;
    }
  }

  async chatWithAction(messages: Message[]): Promise<LLMResponse> {
    const content = await this.chat(messages);
    return parseActionResponse(content);
  }
}
