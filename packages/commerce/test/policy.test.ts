import assert from 'node:assert/strict'
import test from 'node:test'
import { inputs, evalProfile, dish, type Profile } from '../../contracts/src/index.js'
import { blocked, travelMinutes, tighten } from '../src/policy.js'

const user: Profile = { city: 'Delhi', diet: 'veg', allergens: [], budget: 500, lat: 28, lng: 77, address: 'Test' }
const example = dish.parse({
  id: 'D0001', restaurant_id: 'R001', name: 'Meal', veg_type: 'veg', jain_friendly: false,
  spice_level: 0, prep_minutes: 10, allergens: [], price: 140, rating: 4,
})

test('profile and edit schemas reject missing safety data, overrides and conflicting actions', () => {
  assert.equal(evalProfile.parse({ city: 'Mumbai', diet: 'eggetarian', allergens: [] }).budget, 500)
  assert.deepEqual(evalProfile.parse({ city: 'Delhi', diet: 'veg', allergens: ['Peanuts', 'tree nuts', 'peanut'] }).allergens,
    ['peanut', 'tree_nut'])
  assert.throws(() => evalProfile.parse({ city: 'Mumbai', diet: 'veg', allergens: ['unknown'] }))
  assert.throws(() => dish.parse({ ...example, allergens: undefined }))
  for (const invalid of [
    { quantity: -1 }, { quantity: 0.5 }, { price: 1 }, { owner_id: 'other' },
    { action: 'replace' }, { action: 'remove', quantity: 1 }, { action: 'set' },
  ]) assert.throws(() => inputs.add_to_cart.parse({ dish_id: 'D0001', ...invalid }))
  assert.throws(() => inputs.track_order.parse({}))
  assert.throws(() => inputs.place_order.parse({}))
})

test('all diets, combined exclusions and zero-spice boundaries', () => {
  const egg = dish.parse({ ...example, veg_type: 'egg', allergens: ['egg'] })
  for (const diet of ['veg', 'jain', 'eggetarian', 'nonveg'] as const) {
    const p = { ...user, diet }
    assert.equal(blocked(p, {}, egg, 15), ['jain', 'veg'].includes(diet) ? 'DIET_CONFLICT' : null)
    assert.equal(blocked(p, { exclude_allergens: ['egg'] }, egg, 15), 'ALLERGEN_CONFLICT')
    assert.equal(blocked({ ...p, allergens: ['egg'] }, {}, egg, 15), 'ALLERGEN_CONFLICT')
    assert.equal(blocked(p, { max_spice: 0 }, example, 15), diet === 'jain' ? 'DIET_CONFLICT' : null)
    assert.equal(blocked(p, { diet: 'jain' }, { ...example, jain_friendly: true }, 15), null)
  }
  assert.equal(travelMinutes(user, user), 0)
})

test('a subsequent request cannot implicitly relax prior restrictions', () => {
  const limits = tighten({ max_total: 299, max_eta_minutes: 30, diet: 'jain', exclude_allergens: ['soy'] },
    { max_total: 700, max_eta_minutes: 60, diet: 'veg', exclude_allergens: ['egg'] })
  assert.deepEqual(limits, { max_total: 299, max_eta_minutes: 30, diet: 'jain', exclude_allergens: ['egg', 'soy'] })
  assert.throws(() => tighten({ min_spice: 3 }, { max_spice: 1 }))
})
