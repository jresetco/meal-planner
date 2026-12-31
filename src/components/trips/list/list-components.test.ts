import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Line, TripItem } from '../data/types'
import type { ItemActions } from './item-actions'
import { ItemToolbar, type RowIcons } from './item-toolbar'
import { TripRecipes } from './trip-recipes'

const noop = () => {}
/** The opening tag that carries a test id. */
const tag = (html: string, testId: string) => html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? ''

describe('ItemToolbar', () => {
  const actions: ItemActions = {
    onMenu: noop, onEdit: noop, onMove: noop, onKeep: noop, onHide: noop, onAlwaysHide: noop,
    isRecurring: false, canUndoRecurring: false, onRecurring: noop,
  }
  const render = (origin: TripItem['origin'], change: Partial<ItemActions> = {}, rowIcons?: RowIcons) =>
    renderToStaticMarkup(createElement(ItemToolbar, {
      focusId: 'menu-1', item: { id: '1', name: 'Rice', origin, section: 'PRODUCE' } as TripItem,
      sections: ['PRODUCE', 'FROZEN'], actions: { ...actions, ...change }, rowIcons,
    }))
  const namesIn = (html: string) => [...html.matchAll(/data-testid="item-([a-z-]+)-1"/g)].map(match => match[1]).slice(1)

  it('has the actions that fit the item, and merging only when it is supplied', () => {
    expect(namesIn(render('RECIPE'))).toEqual(['edit', 'move', 'hide', 'hide-always', 'recurring'])
    expect(namesIn(render('MANUAL'))).toEqual(['keep', 'edit', 'move', 'hide', 'hide-always', 'recurring'])
    expect(namesIn(render('UNIVERSAL', { onMerge: noop }))).toEqual(['merge', 'edit', 'move', 'hide'])
    expect(tag(render('RECIPE', { onMerge: noop }), 'item-merge-1')).toContain('aria-label="Merge with another item: Rice"')
  })

  it('is one Tab stop, which has the focus id of the row', () => {
    const html = render('MANUAL', { onMerge: noop })
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    expect(html.match(/data-focus-id/g)).toHaveLength(1)
    expect(tag(html, 'item-edit-1')).toMatch(/tabindex="0".*data-focus-id="menu-1"|data-focus-id="menu-1".*tabindex="0"/)
  })

  it('shows a recurring buy as switched on, and says whether it can be undone here', () => {
    expect(tag(render('RECIPE'), 'item-recurring-1')).toMatch(/title="Add to recurring buys".*aria-pressed="false"/)
    const isOn = (canUndoRecurring: boolean) => tag(render('RECIPE', { isRecurring: true, canUndoRecurring }), 'item-recurring-1')
    expect(isOn(true)).toMatch(/title="A recurring buy. Press again to undo.".*aria-pressed="true"/)
    expect(isOn(false)).toContain('Change it in Settings.')
  })

  it('hides the icons only when that is asked for', () => {
    expect(render('RECIPE')).not.toContain('opacity-0')
    expect(render('RECIPE', {}, 'pointed')).toContain('opacity-0')
  })
})

describe('TripRecipes', () => {
  const line = (id: string, isReady: boolean) =>
    ({ id, isReady, sourceLine: `Meal ${id}`, title: `Meal ${id}`, ingredients: [], extraItems: [], servings: 4, matches: [] }) as unknown as Line
  const render = (ready: boolean[], canChoose = true) => renderToStaticMarkup(createElement(TripRecipes, {
    tripId: 't', lines: ready.map((isReady, i) => line(String(i), isReady)), ...(canChoose && { onResolve: noop }),
  }))

  it('starts folded and counts the recipes', () => {
    const html = render([true, true])
    expect(tag(html, 'recipes-toggle')).toContain('aria-expanded="false"')
    expect(html).toContain('2 recipes')
    expect(html).toMatch(/<ul[^>]*class="[^"]*print:flex[^"]*hidden"/)
    expect(tag(html, 'recipes-pick')).toBe('')
    expect(render([])).toBe('')
  })

  it('says how many need a pick, as a button only when one can be chosen', () => {
    expect(render([true, false])).toContain('>1 needs your pick<')
    expect(render([false, false])).toContain('>2 need your pick<')
    expect(tag(render([false]), 'recipes-pick')).toMatch(/^<button/)
    expect(tag(render([false], false), 'recipes-pick')).toMatch(/^<span/)
  })
})
