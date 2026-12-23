import { randomBytes } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { inputs, outputs, type Tool, type Input } from '../../../../packages/contracts/src/index.js'
import type { ChatEvent, Trace } from '../../../../packages/contracts/src/chat.js'
import type { GenieContext } from '../../../../packages/commerce/src/orders.js'

export type Emit = (event: ChatEvent) => void
type Binding = { owner: string, ctx: GenieContext, expires: number }
export class ToolError extends Error {}

// One loopback-only capability per request. No browser cookies or model credentials cross this boundary.
export function createBridge() {
  const active = new Map<string, Binding>()
  return {
    resolve(header?: string) {
      const binding = header && active.get(header)
      if (binding && binding.expires > Date.now()) return binding
      return undefined
    },
    async withClient<T>(port: number, owner: string, ctx: GenieContext, emit: Emit, fn: (call: Call) => Promise<T>) {
      const authorization = 'Bearer ' + randomBytes(32).toString('base64url')
      active.set(authorization, { owner, ctx, expires: Date.now() + 45000 })
      const client = new Client({ name: 'twiggy-genie', version: '1.0.0' })
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
          requestInit: { headers: { authorization }, redirect: 'error' },
        }))
        const { tools } = await client.listTools()
        if (!Object.keys(inputs).every(n => tools.some(t => t.name === n))) throw new Error('Incomplete MCP server')
        let calls = 0
        const call: Call = async <K extends Tool>(name: K, args: Input<K>) => {
          if (++calls > 12) throw new Error('Tool limit reached')
          const started = performance.now()
          emit({ type: 'tool', name })
          const result = await client.callTool({ name, arguments: inputs[name].parse(args) }, undefined, { timeout: 5000 })
          const content = result.content as { text?: string }[]
          const error = result.isError ? content[0]?.text ?? 'Tool failed' : null
          const trace: Trace = { name, ms: Math.round(performance.now() - started), detail: error?.split(':')[0] ?? 'OK' }
          emit({ type: 'trace', call: trace })
          if (error) throw new ToolError(error)
          const output: typeof outputs[K]['_output'] = outputs[name].parse(result.structuredContent)
          return output
        }
        return await fn(call)
      } finally {
        active.delete(authorization)
        await client.close()
      }
    },
  }
}
export type Call = <K extends Tool>(name: K, args: Input<K>) => Promise<typeof outputs[K]['_output']>
