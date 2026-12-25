import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { Request, Response } from 'express'
import { inputs, outputs, type Tool } from '../../../../packages/contracts/src/index.js'
import type { Commerce } from '../../../../packages/commerce/src/service.js'
import { CommerceError } from '../../../../packages/commerce/src/policy.js'

const descriptions: Record<Tool, string> = {
  search_restaurants: 'Search open restaurants by city, dish, cuisine, rating, INR price, spice (0–5) and ETA. Optional preference ranks by meal time or restricts to delivered dishes. Returns up to three picks per restaurant, or one per dish_queries entry in order.',
  get_menu: 'List compatible dishes for a restaurant with INR prices, allergens and ETA in minutes. Check availability before choosing.',
  add_to_cart: 'Add a dish (default quantity 1) with optional additional_items atomically at one restaurant, set quantity, remove, or replace replace_dish_id with dish_id. Pass expected_revision and active constraints including max_total in INR.',
  view_cart: 'Read the current cart, revision, restrictions and total in INR.',
  preview_order: 'Get a five-minute quote. Show the entire cart, total, ETA and destination to the user and wait for explicit approval.',
  place_order: 'Only after explicit approval of the preview. If NEEDS_SECOND_CONFIRMATION, show the total again and wait for a new yes before using approval.confirmation_id.',
  track_order: 'Get status and history by order_id, or recover a receipt by preview_ref after an uncertain response.',
  cancel_order: 'Cancel the specified order only at the user’s request. Allowed while PLACED or ACCEPTED.',
}

export async function handleMcp(req: Request, res: Response, owner: string, run: Commerce) {
  if (req.method !== 'POST') {
    res.set('Allow', 'POST').sendStatus(405)
    return
  }
  const server = new McpServer({ name: 'cravepilot-twiggy', version: '0.1.0' })
  for (const name of Object.keys(inputs) as Tool[]) {
    server.registerTool(name, {
      description: descriptions[name], inputSchema: inputs[name], outputSchema: outputs[name],
    }, async (args: unknown): Promise<CallToolResult> => {
      try {
        const data = await run(owner, name, args)
        return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
      } catch (err) {
        const message = err instanceof CommerceError ? `${err.code}: ${err.message}` : 'Request failed. Check your cart before retrying.'
        return { isError: true, content: [{ type: 'text', text: message }] }
      }
    })
  }
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true })
  res.once('close', () => { void server.close() })
  await server.connect(transport)
  await transport.handleRequest(req, res, req.body)
}
