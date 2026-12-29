// Checks of the test setup itself, so that a failing spec points at the app.
import { IS_AI_OFF } from './env'
import { MEAL_PLAN, RECIPES } from './seed-data'
import { expect, test } from './test'

const paste = (text: string) => ({ data: { text } })

// The second round finds the trip of the first if the reset doesn't work.
for (const round of [1, 2]) {
  test(`starts with the seed data and no trips (${round})`, async ({ request, db }) => {
    expect(await (await request.get('/api/trips')).json()).toEqual({ active: null, review: null, history: [] })
    expect(await (await request.get('/api/recipes')).json()).toHaveLength(RECIPES.length)
    expect(await (await request.get('/api/plans')).json()).toMatchObject([{ name: MEAL_PLAN.name }])

    const trip = await (await request.post('/api/trips', paste('Baked Ziti'))).json()
    expect((await request.post(`/api/trips/${trip.id}/build`, { data: {} })).status()).toBe(200)
    expect(await db.shoppingTrip.count({ where: { status: 'ACTIVE' } })).toBe(1)
  })
}

test('the app gets its AI answers from the stub', async ({ request, ai }) => {
  test.skip(IS_AI_OFF, 'needs the stub to answer')
  const trip = await (await request.post('/api/trips', paste('Taco night'))).json()
  expect(trip.lines).toMatchObject([{ kind: 'SIMPLE_MEAL', draftSimpleMeal: { name: 'Taco Night' } }])
  expect((await ai.requests()).map(({ call, status }) => [call, status])).toEqual([['structure', 200], ['classify', 200]])
})

test('without a usable key the app works without the AI', async ({ request, ai }) => {
  if (!IS_AI_OFF) await ai.setMode('no_key')
  const response = await request.post('/api/trips', paste('Taco night\nBaked Ziti'))
  expect(response.status()).toBe(201)
  expect((await response.json()).lines).toMatchObject([{ kind: 'UNRESOLVED' }, { recipe: { name: 'Baked Ziti' } }])
  expect((await ai.requests()).map(r => r.status)).toEqual([401, 401])
})

test('two shoppers have separate sessions and share the trip', async ({ page, secondShopper, signedOutPage }) => {
  const trip = await (await page.request.post('/api/trips', paste('Baked Ziti'))).json()
  expect(await (await secondShopper.request.get('/api/trips')).json()).toMatchObject({ review: { id: trip.id } })
  const [mine, theirs] = await Promise.all([page.context().cookies(), secondShopper.context().cookies()])
  expect(mine[0].value).not.toBe(theirs[0].value)
  expect((await signedOutPage.request.get('/api/trips')).status()).toBe(401)
})
