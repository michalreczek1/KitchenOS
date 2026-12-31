import { describe, expect, it } from 'vitest'
import type { Recipe } from '../lib/api'
import { decideSync, planFromEntries, planSignature, toPlanEntries, unknownIds } from '../lib/plan-sync'

const plan = (id: number, ...assignedDays: string[]) => planSignature([{ id, assignedDays }])
const empty = planSignature([])

describe('decideSync', () => {
  it('sends an existing browser plan to an empty server', () => {
    expect(decideSync(plan(1, 'Wtorek'), empty, null)).toBe('push')
  })

  it('does not let a new or outdated device overwrite the server', () => {
    expect(decideSync(empty, plan(1, 'Wtorek'), null)).toBe('pull')
    expect(decideSync(plan(2, 'Środa'), plan(1, 'Wtorek'), null)).toBe('pull')
    expect(decideSync(plan(2, 'Środa'), plan(1, 'Wtorek'), plan(2, 'Środa'))).toBe('pull')
  })

  it('sends local changes, also an emptied plan', () => {
    expect(decideSync(plan(1, 'Piątek'), plan(1, 'Wtorek'), plan(1, 'Wtorek'))).toBe('push')
    expect(decideSync(empty, plan(1, 'Wtorek'), plan(1, 'Wtorek'))).toBe('push')
  })

  it('accepts a plan emptied on another device and skips equal plans', () => {
    expect(decideSync(plan(1, 'Wtorek'), empty, plan(1, 'Wtorek'))).toBe('pull')
    expect(decideSync(empty, empty, null)).toBe('same')
  })
})

describe('plan entries', () => {
  it('keeps only what the server needs, in a stable order', () => {
    expect(
      toPlanEntries([
        { id: 2, title: 'B', assignedDays: ['Środa', 'Piątek', 'Środa'], shopping_multiplier: 2 },
        { id: 1, title: 'A', assignedDay: 'Wtorek' },
        { title: 'bez numeru' },
        null,
      ])
    ).toEqual([
      { id: 1, assignedDays: ['Wtorek'], shopping_multiplier: 1 },
      { id: 2, assignedDays: ['Piątek', 'Środa'], shopping_multiplier: 2 },
    ])
    expect(toPlanEntries('zepsute')).toEqual([])
  })

  it('finds planned recipes that the page does not know yet', () => {
    const recipes = [{ id: 1 }] as Recipe[]
    expect(unknownIds(toPlanEntries([{ id: 1 }, { id: 9 }]), recipes)).toEqual([9])
  })

  it('rebuilds the planner from current recipes and skips deleted ones', () => {
    const recipes = [{ id: 1, title: 'Zupa', base_portions: 4 }] as Recipe[]
    const planner = planFromEntries(toPlanEntries([{ id: 1, assignedDays: ['Wtorek'] }, { id: 9 }]), recipes)
    expect(planner).toHaveLength(1)
    expect(planner[0]).toMatchObject({ title: 'Zupa', portions: 4, shopping_multiplier: 1, assignedDays: ['Wtorek'] })
  })
})
