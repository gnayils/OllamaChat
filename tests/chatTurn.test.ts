import assert from 'node:assert/strict';
import test from 'node:test';
import { runChatTurn } from '../src/services/chatTurn.ts';
import type { ChatTurnDeps, ChatTurnParams, ChatTurnUpdate } from '../src/services/chatTurn.ts';
import type { ToolExecutionOptions } from '../src/services/toolExecutor.ts';
import { MAX_TOOL_ROUNDS } from '../src/constants/chat.ts';
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ThinkingBlock,
  Tool,
  ToolCall,
  ToolProgressBlock,
  ToolResult,
} from '../src/types/index.ts';

const webSearchTool: Tool = {
  type: 'function',
  function: {
    name: 'web_search',
    description: '',
    parameters: { type: 'object', properties: {} },
  },
};

function chunk(message: Partial<ChatMessage>, done = false): ChatResponse {
  return {
    model: 'test-model',
    created_at: '2026-01-01T00:00:00Z',
    message: { role: 'assistant', content: '', ...message },
    done,
  };
}

function toolCall(name: string, args: Record<string, unknown> = {}): ToolCall {
  return { id: `call-${name}`, function: { name, arguments: args } };
}

function params(overrides: Partial<ChatTurnParams> = {}): ChatTurnParams {
  return {
    model: 'test-model',
    conversationHistory: [{ role: 'user', content: 'hi' }],
    enableThinking: false,
    tools: undefined,
    ...overrides,
  };
}

function fakeDeps(rounds: ChatResponse[][], results: ToolResult[] = []) {
  const requests: ChatRequest[] = [];
  const executions: ToolCall[][] = [];
  const options: ToolExecutionOptions[] = [];
  let next = 0;

  const deps: ChatTurnDeps = {
    stream: (request) => {
      requests.push(request);
      const round = rounds[next++] ?? [];
      return (async function* () {
        for (const item of round) {
          await Promise.resolve();
          yield item;
        }
      })();
    },
    executeTools: async (calls, executionOptions) => {
      executions.push(calls);
      options.push(executionOptions);
      return calls.map((call) =>
        results.find((result) => result.name === call.function.name)
          ?? { name: call.function.name, content: 'ok' }
      );
    },
  };

  return { deps, requests, executions, options };
}

function collect() {
  const updates: {
    content: string;
    thinking: ThinkingBlock[];
    progress: ToolProgressBlock[];
  }[] = [];

  const onUpdate: ChatTurnUpdate = (content, thinking, progress) => {
    updates.push({ content, thinking, progress });
  };

  return { updates, onUpdate };
}

test('streams content and finalizes thinking in a turn without tools', async () => {
  const { deps, requests, executions } = fakeDeps([[
    chunk({ thinking: 'step ' }),
    chunk({ thinking: 'two', content: 'Hel' }),
    chunk({ content: 'lo' }, true),
  ]]);
  const seen = collect();

  const result = await runChatTurn(
    params({ enableThinking: true, tools: [webSearchTool] }),
    seen.onUpdate,
    deps
  );

  const last = seen.updates[seen.updates.length - 1];
  assert.equal(last.content, 'Hello');
  assert.deepEqual(result.thinkingBlocks, [{ round: 0, content: 'step two', isComplete: true }]);
  assert.deepEqual(result.toolProgressBlocks, []);

  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].messages, [{ role: 'user', content: 'hi' }]);
  assert.equal(requests[0].think, true);
  assert.deepEqual(requests[0].tools, [webSearchTool]);
  assert.deepEqual(executions, []);
});

test('runs a requested tool and streams the next round with the result in history', async () => {
  const search = toolCall('web_search', { query: 'ollama' });
  const { deps, requests, executions } = fakeDeps(
    [
      [chunk({ thinking: 'plan', content: 'Searching', tool_calls: [search] }, true)],
      [chunk({ content: 'Found it' }, true)],
    ],
    [{ name: 'web_search', content: 'result text' }]
  );
  const seen = collect();

  const result = await runChatTurn(params({ tools: [webSearchTool] }), seen.onUpdate, deps);

  assert.equal(requests.length, 2);
  assert.equal(executions.length, 1);
  assert.deepEqual(executions[0], [search]);

  assert.deepEqual(requests[1].messages.map((message) => message.role), ['user', 'assistant', 'tool']);
  assert.deepEqual(requests[1].messages[1], {
    role: 'assistant',
    content: 'Searching',
    tool_calls: [search],
  });
  assert.deepEqual(requests[1].messages[2], {
    role: 'tool',
    name: 'web_search',
    content: 'result text',
  });

  assert.deepEqual(result.thinkingBlocks, [{ round: 0, content: 'plan', isComplete: true }]);
  assert.equal(result.toolProgressBlocks.length, 1);
  assert.equal(result.toolProgressBlocks[0].round, 0);
  assert.deepEqual(result.toolProgressBlocks[0].entries.map((entry) => entry.type), ['call', 'result']);
  assert.equal(result.toolProgressBlocks[0].entries[1].result, 'result text');

  const last = seen.updates[seen.updates.length - 1];
  assert.equal(last.content, 'Found it');
  assert.deepEqual(last.progress, result.toolProgressBlocks);
});

test('reports a failed tool both to the model and in the progress block', async () => {
  const search = toolCall('web_search', { query: 'x' });
  const { deps, requests } = fakeDeps(
    [
      [chunk({ tool_calls: [search] }, true)],
      [chunk({ content: 'Sorry.' }, true)],
    ],
    [{ name: 'web_search', content: '', error: 'boom' }]
  );
  const seen = collect();

  const result = await runChatTurn(params({ tools: [webSearchTool] }), seen.onUpdate, deps);

  assert.deepEqual(requests[1].messages[2], {
    role: 'tool',
    name: 'web_search',
    content: 'Error: boom',
  });

  const entry = result.toolProgressBlocks[0].entries[1];
  assert.equal(entry.error, 'boom');
  assert.equal(entry.result, undefined);
});

test('does not run tools when the turn is cancelled after the model asks for one', async () => {
  const controller = new AbortController();
  const { deps, executions } = fakeDeps([[
    chunk({ content: 'Searching', tool_calls: [toolCall('web_search')] }, true),
  ]]);
  const seen = collect();

  await runChatTurn(
    params({ tools: [webSearchTool], signal: controller.signal }),
    (content, thinking, progress) => {
      seen.onUpdate(content, thinking, progress);
      // Stop arrives while the round is finishing, before tools would run.
      controller.abort();
    },
    deps
  );

  assert.equal(executions.length, 0);
  assert.equal(seen.updates.length, 1);
  assert.equal(seen.updates[0].content, 'Searching');
});

test('stops emitting updates when cancelled mid-stream', async () => {
  const controller = new AbortController();
  const { deps } = fakeDeps([[
    chunk({ content: 'one' }),
    chunk({ content: 'two' }),
  ]]);
  const seen = collect();

  await runChatTurn(
    params({ signal: controller.signal }),
    (content, thinking, progress) => {
      seen.onUpdate(content, thinking, progress);
      controller.abort();
    },
    deps
  );

  assert.equal(seen.updates.length, 1);
  assert.equal(seen.updates[0].content, 'one');
});

test('stops after MAX_TOOL_ROUNDS tool executions', async () => {
  const search = toolCall('web_search');
  const rounds = Array.from({ length: MAX_TOOL_ROUNDS + 1 }, () => [
    chunk({ tool_calls: [search] }, true),
  ]);
  const { deps, requests, executions } = fakeDeps(rounds, [{ name: 'web_search', content: 'ok' }]);
  const seen = collect();

  const result = await runChatTurn(params({ tools: [webSearchTool] }), seen.onUpdate, deps);

  assert.equal(requests.length, MAX_TOOL_ROUNDS + 1);
  assert.equal(executions.length, MAX_TOOL_ROUNDS);
  assert.equal(result.toolProgressBlocks.length, MAX_TOOL_ROUNDS);
});

test('propagates a stream failure to the caller', async () => {
  const deps: ChatTurnDeps = {
    stream: () => (async function* () {
      yield chunk({ content: 'partial' });
      throw new Error('network down');
    })(),
    executeTools: async () => [],
  };
  const seen = collect();

  await assert.rejects(runChatTurn(params(), seen.onUpdate, deps), /network down/);
  assert.equal(seen.updates.length, 1);
});

test('passes the page-read options to the tool executor', async () => {
  const search = toolCall('web_search', { query: 'ollama' });
  const { deps, options } = fakeDeps(
    [[chunk({ tool_calls: [search] }, true)], [chunk({ content: 'done' }, true)]],
    [{ name: 'web_search', content: 'result text' }]
  );
  const seen = collect();

  await runChatTurn(
    params({ tools: [webSearchTool], readPages: true, contextLength: 8_192 }),
    seen.onUpdate,
    deps
  );

  assert.equal(options.length, 1);
  assert.equal(options[0].readPages, true);
  assert.equal(options[0].contextLength, 8_192);
  assert.equal(options[0].maxPages, 3);
});

test('page reading stays off unless the caller asks for it', async () => {
  const search = toolCall('web_search', { query: 'ollama' });
  const { deps, options } = fakeDeps(
    [[chunk({ tool_calls: [search] }, true)], [chunk({ content: 'done' }, true)]],
    [{ name: 'web_search', content: 'result text' }]
  );
  const seen = collect();

  await runChatTurn(params({ tools: [webSearchTool] }), seen.onUpdate, deps);

  assert.equal(options[0].readPages, false);
  assert.equal(options[0].maxPages, 0);
});

test('the progress entry shows display content while the model sees the full content', async () => {
  const search = toolCall('web_search', { query: 'ollama' });
  const { deps, requests } = fakeDeps(
    [[chunk({ tool_calls: [search] }, true)], [chunk({ content: 'done' }, true)]],
    [{ name: 'web_search', content: 'full extracts', displayContent: 'snippet summary' }]
  );
  const seen = collect();

  const result = await runChatTurn(params({ tools: [webSearchTool] }), seen.onUpdate, deps);

  assert.equal(result.toolProgressBlocks[0].entries[1].result, 'snippet summary');
  assert.deepEqual(requests[1].messages[2], {
    role: 'tool',
    name: 'web_search',
    content: 'full extracts',
  });
});

test('the six-page turn cap stops page reads on later rounds', async () => {
  const search = toolCall('web_search');
  const rounds = Array.from({ length: MAX_TOOL_ROUNDS + 1 }, () => [
    chunk({ tool_calls: [search] }, true),
  ]);
  const { deps, options } = fakeDeps(rounds, [
    { name: 'web_search', content: 'ok', pagesRead: 3 },
  ]);
  const seen = collect();

  await runChatTurn(params({ tools: [webSearchTool], readPages: true }), seen.onUpdate, deps);

  assert.deepEqual(options.map((option) => option.maxPages), [3, 3, 0]);
  assert.equal(options.every((option) => option.readPages === true), true);
});
