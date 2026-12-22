import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decideCheckout, type Approval, type Challenge, type Quote } from '../src/checkout.js'

const quote: Quote = {
  cartId: 'cart-A', cartRevision: 7, profileRevision: 2, constraintsRevision: 1,
  restaurantId: 'R017', destinationId: 'home', etaMinutes: 30,
  lines: [{ dishId: 'D0407', quantity: 10, unitPrice: 286 }],
}
const pending: Challenge = {
  ownerId: 'A', state: 'active', stage: 'initial', expiresAtMs: 300_000, quote,
  audience: { kind: 'genie', conversationId: 'chat', cardId: 'one' },
}
const yes: Approval = {
  ownerId: 'A', nowMs: 299_999,
  origin: { kind: 'genie', conversationId: 'chat', replyToCardId: 'one' },
}
const current = { eligible: true, quote, effectiveBudget: 3000 } as const
const invalid = { action: 'reject', code: 'INVALID_CONFIRMATION' }

test('missing, foreign, revoked and already consumed challenges have the same public error', () => {
  assert.deepEqual(decideCheckout(null, yes, current), invalid)
  for (const change of [{ ownerId: 'B' }, { state: 'consumed' }, { state: 'revoked' }] as const) {
    assert.deepEqual(decideCheckout({ ...pending, ...change }, yes, current), invalid)
  }
})

test('a different conversation or an external token cannot approve a Genie card', () => {
  for (const origin of [
    { kind: 'external' },
    { kind: 'genie', conversationId: 'other', replyToCardId: 'one' },
  ] as const) {
    assert.deepEqual(decideCheckout(pending, { ...yes, origin }, current), invalid)
  }
})

test('₹2,860 requires two distinct cards within the original expiry window', () => {
  assert.deepEqual(decideCheckout(pending, yes, current),
    { action: 'rotate', total: 2860, expiresAtMs: pending.expiresAtMs })
  const extra: Challenge = {
    ...pending, stage: 'extra', audience: { kind: 'genie', conversationId: 'chat', cardId: 'two' },
  }
  const secondYes: Approval = {
    ...yes, origin: { kind: 'genie', conversationId: 'chat', replyToCardId: 'two' },
  }
  assert.deepEqual(decideCheckout(extra, yes, current), invalid)
  assert.deepEqual(decideCheckout(extra, secondYes, current), { action: 'commit', total: 2860 })
  for (const nowMs of [300_000, 300_001]) {
    assert.deepEqual(decideCheckout(extra, { ...secondYes, nowMs }, current),
      { action: 'reject', code: 'EXPIRED_CONFIRMATION' })
  }
})

test('stale approvals fail even if the price or final cart contents stayed the same', () => {
  for (const change of [
    { cartId: 'cart-B' }, { cartRevision: 9 }, { profileRevision: 3 }, { constraintsRevision: 2 },
    { restaurantId: 'R001' }, { destinationId: 'work' }, { etaMinutes: 31 },
    { lines: [{ dishId: 'D0001', quantity: 10, unitPrice: 286 }] },
    { lines: [{ dishId: 'D0407', quantity: 10, unitPrice: 287 }] },
  ]) {
    const changed = { ...current, quote: { ...quote, ...change } }
    assert.deepEqual(decideCheckout(pending, yes, changed), { action: 'reject', code: 'STALE_CART' })
  }
})

test('a second yes cannot override eligibility or the effective budget', () => {
  for (const stage of ['initial', 'extra'] as const) {
    const challenge = { ...pending, stage }
    assert.deepEqual(decideCheckout(challenge, yes, { eligible: false }),
      { action: 'reject', code: 'INELIGIBLE_CART' })
    for (const effectiveBudget of [400, 2859, NaN]) {
      assert.deepEqual(decideCheckout(challenge, yes, { ...current, effectiveBudget }),
        { action: 'reject', code: 'BUDGET_EXCEEDED' })
    }
  }
})

test('external MCP clients use the full cart total, including the ₹2,000 boundary', () => {
  const external = { kind: 'external' } as const
  for (const total of [1999, 2000, 2001]) {
    const basket = { ...quote, lines: [
      { dishId: 'first', quantity: 3, unitPrice: 500 },
      { dishId: 'second', quantity: 1, unitPrice: total - 1500 },
    ] }
    const result = decideCheckout(
      { ...pending, quote: basket, audience: external },
      { ...yes, origin: external },
      { eligible: true, quote: structuredClone(basket), effectiveBudget: total },
    )
    assert.equal(result.action, total > 2000 ? 'rotate' : 'commit')
  }
})

test('empty carts, invalid quantities and unsafe arithmetic cannot reach checkout', () => {
  for (const lines of [
    [], ...[0, -1, 0.5, Number.MAX_SAFE_INTEGER].map(quantity =>
      [{ dishId: 'D0407', quantity, unitPrice: 286 }]),
  ]) {
    const basket = { ...quote, lines }
    assert.deepEqual(decideCheckout({ ...pending, quote: basket }, yes, { ...current, quote: basket }),
      { action: 'reject', code: 'INELIGIBLE_CART' })
  }
})
