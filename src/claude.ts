import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { Image } from './assistant.ts'
import type { Question } from './responder.ts'

async function* withImages(text: string, images: Image[]): AsyncGenerator<SDKUserMessage> {
  yield {
    type: 'user', parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'text', text }, ...images.flatMap(({ mime, data }, i) => [
      { type: 'text' as const, text: `Image ${i + 1}:` },
      { type: 'image' as const, source: { type: 'base64' as const, media_type: mime, data } },
    ])] },
  }
}

export async function askClaude({ model, system, prompt, images, schema, cwd, abort, spent }: Question): Promise<unknown> {
  for await (const m of query({
    prompt: images.length ? withImages(prompt, images) : prompt,
    options: {
      model,
      systemPrompt: system,
      outputFormat: { type: 'json_schema', schema },
      // The sender is a stranger: no tools, none of this machine's settings.
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      permissionMode: 'dontAsk',
      persistSession: false,
      cwd,
      env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
      abortController: abort,
    },
  })) {
    if (m.type !== 'result') continue
    const models = Object.values(m.modelUsage)
    spent({
      cost: m.total_cost_usd,
      input: models.reduce((n, u) => n + u.inputTokens + u.cacheReadInputTokens + u.cacheCreationInputTokens, 0),
      output: models.reduce((n, u) => n + u.outputTokens, 0),
    })
    if (m.subtype !== 'success' || m.is_error) {
      throw new Error(`Claude: ${m.subtype === 'success' ? m.result : m.errors.join('; ') || m.subtype}`)
    }
    return m.structured_output
  }
  throw new Error('Claude finished without a reply')
}
