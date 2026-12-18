// Covers: Anthropic structured-output reprompt answers the tool_use turn with a matching tool_result.
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';

const toolTurn = (id: string, input: unknown) => ({
  content: [{ type: 'tool_use', id, name: 'Out', input }],
  usage: { input_tokens: 10, output_tokens: 5 },
});

describe('AnthropicProvider.completeStructured reprompt', () => {
  it('sends a tool_result for the rejected tool_use, then returns the valid retry', async () => {
    const provider = new AnthropicProvider('test-key');
    const create = vi
      .fn()
      .mockResolvedValueOnce(toolTurn('toolu_1', { n: 'not-a-number' }))
      .mockResolvedValueOnce(toolTurn('toolu_2', { n: 42 }));
    (provider as unknown as { client: unknown }).client = { messages: { create } };

    const res = await provider.completeStructured({
      model: 'claude-sonnet-4-6',
      schema: z.object({ n: z.number() }),
      schemaName: 'Out',
      messages: [{ role: 'user', content: 'go' }],
    });

    expect(res.data).toEqual({ n: 42 });
    expect(create).toHaveBeenCalledTimes(2);
    const retryMessages = create.mock.calls[1]![0].messages;
    // assistant tool_use turn is answered by a user tool_result with the same id
    expect(retryMessages.at(-2)).toMatchObject({ role: 'assistant' });
    expect(retryMessages.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_1', is_error: true }],
    });
  });
});
