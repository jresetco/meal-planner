import { describe, expect, it } from 'vitest'
import { StoreSection } from '@prisma/client'
import { compareItems, OTHER_STORE_SECTIONS, orderSections, sortItems } from './section-order'
import { ALL_SECTIONS } from './types'

describe('ALL_SECTIONS', () => {
  it('matches the Prisma enum, in the same order', () => {
    expect(ALL_SECTIONS).toEqual(Object.values(StoreSection))
  })
})

describe('orderSections', () => {
  it('uses enum order with the other stores last when there is no custom order', () => {
    expect(orderSections([], ALL_SECTIONS)).toEqual([
      ...ALL_SECTIONS.filter(s => !OTHER_STORE_SECTIONS.includes(s)),
      'ASIAN_STORE',
      'COSTCO',
    ])
  })

  it('puts the custom order first, then the missing sections in enum order', () => {
    const ordered = orderSections(['PRODUCE', 'BREAD_BAKERY'], ALL_SECTIONS)
    expect(ordered.slice(0, 4)).toEqual(['PRODUCE', 'BREAD_BAKERY', 'DELI_CHEESE', 'FROZEN_FISH'])
    expect(ordered).toHaveLength(ALL_SECTIONS.length)
  })

  it('keeps the other stores last, in their custom order, even when it puts them first', () => {
    const ordered = orderSections(['COSTCO', 'ASIAN_STORE', 'PRODUCE'], ALL_SECTIONS)
    expect(ordered[0]).toBe('PRODUCE')
    expect(ordered.slice(-2)).toEqual(['COSTCO', 'ASIAN_STORE'])
  })

  it('ignores repeats and sections that are not in the full list', () => {
    expect(orderSections(['OTHER', 'OTHER', 'SPICES'], ['PRODUCE', 'OTHER'])).toEqual(['OTHER', 'PRODUCE'])
  })
})

describe('item order', () => {
  const item = (name: string, isChecked = false, section: 'PRODUCE' | 'FROZEN' = 'PRODUCE') => ({ name, isChecked, section })

  it('is A to Z regardless of case, with numbers by value and checked items at the bottom', () => {
    const items = [item('pears', true), item('Zucchini'), item('10 limes'), item('apples', true), item('basil'), item('2 limes'), item('Avocado')]
    expect(items.sort(compareItems).map(i => i.name))
      .toEqual(['2 limes', '10 limes', 'Avocado', 'basil', 'Zucchini', 'apples', 'pears'])
  })

  it('follows the section order first', () => {
    const items = [item('apples'), item('peas', true, 'FROZEN'), item('waffles', false, 'FROZEN')]
    expect(sortItems(items, ['FROZEN', 'PRODUCE']).map(i => i.name)).toEqual(['waffles', 'peas', 'apples'])
    expect(items[0].name).toBe('apples')
  })
})
