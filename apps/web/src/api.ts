import type { ChatEvent, Turn } from '../../../packages/contracts/src/chat'

export async function api<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const res = await fetch('/api/' + path, { method, headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
  const data = res.status === 204 ? null : await res.json()
  if (!res.ok) throw new Error(data?.message ?? 'Request failed. Try again.')
  return data
}
export async function stream(turn: Turn, handle: (e: ChatEvent) => void) {
  const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(turn) })
  if (!res.ok || !res.body) throw new Error('Chat unavailable. Refresh to check your cart.')
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let done = false
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    buffer += chunk.value
    const events = buffer.split('\n')
    buffer = events.pop()!
    for (const line of events) {
      const event: ChatEvent = JSON.parse(line)
      handle(event)
      if (event.type === 'done') done = true
    }
  }
  if (!done) throw new Error('Connection lost. Check order history before retrying.')
}
