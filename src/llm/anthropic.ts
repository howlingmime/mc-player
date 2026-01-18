import Anthropic from '@anthropic-ai/sdk';
import type { LLMProvider, Message, LLMResponse } from './index.js';
import { parseActionResponse } from './index.js';

export class AnthropicProvider implements LLMProvider {
  name = 'Anthropic';
  private client: Anthropic;
  private model: string;

  constructor(apiKey: string, model: string) {
    this.client = new Anthropic({ apiKey });
    this.model = model;
  }

  async chat(messages: Message[]): Promise<string> {
    // Anthropic requires system message to be separate
    const systemMessage = messages.find(m => m.role === 'system');
    const otherMessages = messages.filter(m => m.role !== 'system');

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 1024,
      system: systemMessage?.content,
      messages: otherMessages.map(m => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      })),
    });

    const textBlock = response.content.find(block => block.type === 'text');
    return textBlock?.type === 'text' ? textBlock.text : '';
  }

  async chatWithAction(messages: Message[]): Promise<LLMResponse> {
    const content = await this.chat(messages);
    return parseActionResponse(content);
  }
}
