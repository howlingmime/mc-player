import OpenAI from 'openai';
import type { LLMProvider, Message, LLMResponse } from './index.js';
import { parseActionResponse } from './index.js';

export class OpenAIProvider implements LLMProvider {
  name = 'OpenAI';
  private client: OpenAI;
  private model: string;

  constructor(apiKey: string, model: string) {
    this.client = new OpenAI({ apiKey });
    this.model = model;
  }

  async chat(messages: Message[]): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: messages.map(m => ({
        role: m.role,
        content: m.content,
      })),
      temperature: 0.7,
      max_tokens: 1024,
    });

    return response.choices[0]?.message?.content || '';
  }

  async chatWithAction(messages: Message[]): Promise<LLMResponse> {
    const content = await this.chat(messages);
    return parseActionResponse(content);
  }
}
