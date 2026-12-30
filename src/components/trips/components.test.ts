import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CheckAll, IngredientChecklist } from './ingredient-checklist'
import { SegmentedControl } from './segmented-control'
import { ServingsStepper, YIELD_UNKNOWN } from './servings-stepper'

/** The opening tag that carries a test id. */
const tag = (html: string, testId: string) => html.match(new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? ''
const noop = () => {}

describe('ServingsStepper', () => {
  const render = (servings: number | null, writtenYield: number | null) =>
    renderToStaticMarkup(createElement(ServingsStepper, { index: 2, servings, writtenYield, onChange: noop }))

  it('starts from the written yield', () => {
    expect(render(null, 4)).toMatch(/data-testid="servings-val-2"[^>]*>4</)
    expect(render(6, 4)).toMatch(/data-testid="servings-val-2"[^>]*>6</)
  })

  it('stops at one', () => {
    expect(tag(render(1, 4), 'servings-dec-2')).toContain('disabled=""')
    expect(tag(render(1, 4), 'servings-inc-2')).not.toContain('disabled=""')
  })

  it('is disabled and says why when the yield is unknown', () => {
    const html = render(null, null)
    expect(html).toMatch(/data-testid="servings-val-2"[^>]*>\?</)
    expect(tag(html, 'servings-dec-2')).toContain('disabled=""')
    expect(tag(html, 'servings-inc-2')).toContain('disabled=""')
    expect(html).toContain(YIELD_UNKNOWN)
  })
})

describe('IngredientChecklist', () => {
  const items = [
    { name: 'Rice <b>', quantity: 1.5, unit: 'cup', optional: false, included: true },
    { name: 'Salt', quantity: 1, unit: 'tsp', optional: true, included: false },
  ]
  const marks = (change: object) => ({
    markOf: (name: string) => ({
      isPantry: false, isRecurring: false, isTicked: false, canUndoPantry: false, canUndoRecurring: false,
      ...(name === 'Salt' && change),
    }),
    onPantry: noop,
    onRecurring: noop,
  })

  it('shows which ingredients are pantry staples and recurring buys', () => {
    const render = (change: object) =>
      renderToStaticMarkup(createElement(IngredientChecklist, { index: 0, items, marks: marks(change), onToggle: noop }))
    const html = render({ isPantry: true })
    expect(tag(html, 'ing-pantry-0-1')).toMatch(/aria-label="Add to pantry".*aria-pressed="true"/)
    expect(tag(html, 'ing-pantry-0-0')).toContain('aria-pressed="false"')
    expect(tag(html, 'ing-recurring-0-1')).toMatch(/aria-label="Add to recurring buys".*aria-pressed="false"/)
    expect(html).toContain('>pantry staple<')
    // The user wants it on this trip as a recurring buy, so it is on the list with its amount.
    expect(render({ isPantry: true, isRecurring: true, isTicked: true })).toContain('>1 tsp<')
  })

  it('names the box for all after what it will do', () => {
    const render = (...included: boolean[]) =>
      renderToStaticMarkup(createElement(CheckAll, { index: 0, items: included.map(i => ({ included: i })), onChange: noop }))
    expect(render(true, true)).toMatch(/checked="".*Uncheck all/)
    for (const html of [render(true, false), render(false, false)]) {
      expect(html).toContain('>Check all')
      expect(tag(html, 'ing-all-0')).not.toContain('checked=""')
    }
    expect(render()).toBe('')
  })

  it('numbers its controls and shows amounts as text', () => {
    const html = renderToStaticMarkup(createElement(IngredientChecklist, {
      index: 0, items, marks: marks({ isPantry: true }), firstIndex: 3, removeIdPrefix: 'extra-remove', onToggle: noop, onRemove: noop, onAdd: async () => true,
    }))
    expect(tag(html, 'ing-check-0-3')).toContain('checked=""')
    expect(tag(html, 'ing-check-0-4')).not.toContain('checked=""')
    expect(tag(html, 'extra-remove-0-1')).toContain('aria-label="Remove Salt"')
    expect(tag(html, 'ing-add-btn-0')).not.toBe('')
    expect(html).toContain('1½ cups')
    expect(tag(html, 'ing-pantry-0-4')).toContain('aria-pressed="true"')
    expect(html).toContain('Rice &lt;b&gt;')
  })

  it('leaves out controls without a handler', () => {
    const html = renderToStaticMarkup(createElement(IngredientChecklist, { index: 0, items, onToggle: noop }))
    expect(html).not.toMatch(/ing-(pantry|recurring)/)
    expect(html).not.toContain('ing-remove')
    expect(html).not.toContain('ing-add')
  })
})

it('SegmentedControl marks the chosen option', () => {
  const html = renderToStaticMarkup(createElement(SegmentedControl<'a' | 'b'>, {
    label: 'Kind', value: 'b', onChange: noop,
    options: [{ value: 'a', label: 'A', testId: 'kind-a' }, { value: 'b', label: 'B', testId: 'kind-b' }],
  }))
  expect(tag(html, 'kind-a')).toContain('aria-pressed="false"')
  expect(tag(html, 'kind-b')).toContain('aria-pressed="true"')
})
