import { isDeepStrictEqual } from 'node:util'

// Internal values only. The adapter must resolve the bearer principal and lock
// the challenge found by the supplied confirmation ID before calling this policy.
export type Quote = Readonly<{
  cartId: string
  cartRevision: number
  profileRevision: number
  constraintsRevision: number
  restaurantId: string
  destinationId: string
  etaMinutes: number
  lines: readonly Readonly<{
    dishId: string
    quantity: number
    unitPrice: number
  }>[]
}>

export type Challenge = Readonly<{
  ownerId: string
  state: 'active' | 'consumed' | 'revoked'
  stage: 'initial' | 'extra'
  expiresAtMs: number
  quote: Quote
  // Public reference for a rendered Genie card. Never the secret confirmation ID.
  audience: { kind: 'external' } | {
    kind: 'genie'
    conversationId: string
    cardId: string
  }
}>

export type Approval = Readonly<{
  ownerId: string
  nowMs: number
  // Set by the authenticated adapter, never supplied by the model.
  origin: { kind: 'external' } | {
    kind: 'genie'
    conversationId: string
    replyToCardId: string
  }
}>

// Recompute eligibility from fresh, locked rows on every approval, even the second.
export type CurrentCart =
  | { eligible: false }
  | { eligible: true, quote: Quote, effectiveBudget: number }

type Rejection =
  | 'INVALID_CONFIRMATION' | 'EXPIRED_CONFIRMATION' | 'STALE_CART'
  | 'INELIGIBLE_CART' | 'BUDGET_EXCEEDED'

export type CheckoutDecision =
  | { action: 'reject', code: Rejection }
  | { action: 'rotate', total: number, expiresAtMs: number }
  | { action: 'commit', total: number }

function matchesAudience(expected: Challenge['audience'], actual: Approval['origin']): boolean {
  if (expected.kind === 'external') return actual.kind === 'external'
  return actual.kind === 'genie'
    && expected.conversationId.length > 0 && expected.conversationId === actual.conversationId
    && expected.cardId.length > 0 && expected.cardId === actual.replyToCardId
}

function subtotal(lines: Quote['lines']): number | null {
  if (!lines.length) return null
  let sum = 0
  for (const { quantity, unitPrice } of lines) {
    if (!Number.isSafeInteger(quantity) || quantity < 1
      || !Number.isSafeInteger(unitPrice) || unitPrice < 1) return null
    sum += quantity * unitPrice
    if (!Number.isSafeInteger(sum)) return null
  }
  return sum
}

// This function makes no writes. Applying rotate/commit requires an atomic
// active -> consumed update in the same transaction as the resulting effect.
export function decideCheckout(
  challenge: Challenge | null,
  approval: Approval,
  current: CurrentCart,
): CheckoutDecision {
  if (!challenge || challenge.state !== 'active'
    || !approval.ownerId || approval.ownerId !== challenge.ownerId
    || !matchesAudience(challenge.audience, approval.origin)
    || !Number.isSafeInteger(approval.nowMs) || !Number.isSafeInteger(challenge.expiresAtMs)) {
    return { action: 'reject', code: 'INVALID_CONFIRMATION' }
  }
  if (approval.nowMs >= challenge.expiresAtMs) {
    return { action: 'reject', code: 'EXPIRED_CONFIRMATION' }
  }
  if (!current.eligible) return { action: 'reject', code: 'INELIGIBLE_CART' }
  if (!isDeepStrictEqual(challenge.quote, current.quote)) {
    return { action: 'reject', code: 'STALE_CART' }
  }

  const total = subtotal(current.quote.lines)
  if (total === null) return { action: 'reject', code: 'INELIGIBLE_CART' }
  if (!Number.isSafeInteger(current.effectiveBudget) || total > current.effectiveBudget) {
    return { action: 'reject', code: 'BUDGET_EXCEEDED' }
  }
  if (challenge.stage === 'initial') {
    if (total > 2000) return { action: 'rotate', total, expiresAtMs: challenge.expiresAtMs }
  } else if (challenge.stage !== 'extra' || total <= 2000) {
    return { action: 'reject', code: 'INVALID_CONFIRMATION' }
  }
  return { action: 'commit', total }
}
