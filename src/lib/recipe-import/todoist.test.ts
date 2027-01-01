import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { running } from './import-gate'
import { AI_FAILED, PaprikaImportError, type ImportResult } from './import-video'
import { importTask, isTaskId, queueDone, queueTask, todoistClient, TodoistError, type TaskImportDeps, type TodoistTask } from './todoist'

const result = (over: Partial<ImportResult> = {}) =>
  ({ status: 'imported', paprika: { verified: true }, reviewTask: null, reviewReasons: [], warnings: [], ...over }) as ImportResult
const review = { title: 'Check recipe: Dal', description: 'Check the amounts' }

function setup(task: Partial<TodoistTask> = {}, ...results: (ImportResult | Error)[]) {
  const calls: string[] = []
  const deps: TaskImportDeps = {
    todoist: {
      getTask: async () => ({ content: '[Dal](https://youtu.be/abcdefghijk?si=x)', description: '', labels: ['recipe'], checked: false, ...task }),
      addReviewTask: async (t) => void calls.push(`review ${t.title}`),
      comment: async (id, text) => void calls.push(`comment ${id} ${text}`),
      complete: async (id) => void calls.push(`complete ${id}`),
    },
    importVideo: async (videoId) => {
      calls.push(`import ${videoId}`)
      const next = results.shift() ?? result()
      if (next instanceof Error) throw next
      return next
    },
    sleep: async (ms) => void calls.push(`sleep ${ms / 1000}`),
  }
  return { calls, deps }
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => {
  running.clear()
  vi.restoreAllMocks()
})

describe('importTask', () => {
  it('completes the task once the recipe is confirmed', async () => {
    const { calls, deps } = setup()
    await importTask('t1', deps)
    expect(calls).toEqual(['import abcdefghijk', 'complete t1'])
  })

  it('finds a link in the description', async () => {
    const { calls, deps } = setup({ content: 'Dal', description: 'https://www.youtube.com/shorts/abcdefghijk' })
    await importTask('t1', deps)
    expect(calls).toContain('complete t1')
  })

  it('adds the review task before completing the original', async () => {
    const { calls, deps } = setup({}, result({ reviewTask: review }))
    await importTask('t1', deps)
    expect(calls).toEqual(['import abcdefghijk', 'review Check recipe: Dal', 'complete t1'])
  })

  it('leaves the original open, with the review text, when the review task cannot be added', async () => {
    const { calls, deps } = setup({}, result({ reviewTask: review }))
    deps.todoist.addReviewTask = async () => { throw new TodoistError(500) }
    await importTask('t1', deps)
    expect(calls).toHaveLength(2)
    expect(calls[1]).toMatch(/^comment t1 .*could not be added[^]*Check recipe: Dal[^]*Check the amounts/)
  })

  it('does not add a second review task for a video imported before', async () => {
    const { calls, deps } = setup({}, result({ status: 'already_imported', reviewTask: review }))
    await importTask('t1', deps)
    expect(calls).toEqual(['import abcdefghijk', 'complete t1'])
  })

  it.each(['https://www.youtube.com/playlist?list=PL123', 'https://www.youtube.com/@chef', 'https://www.youtube.com/clip/Ugkx123'])(
    'says so when %s is not a single video',
    async (content) => {
      const { calls, deps } = setup({ content })
      await importTask('t1', deps)
      expect(calls).toHaveLength(1)
      expect(calls[0]).toContain('comment t1 YouTube import: no link to a single video')
    },
  )

  it('imports nothing when the task has two videos', async () => {
    const { calls, deps } = setup({ description: 'and https://youtu.be/zzzzzzzzzzz' })
    await importTask('t1', deps)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('more than one video')
  })

  it('accepts the same video linked twice', async () => {
    const { calls, deps } = setup({ content: '[https://youtube.com/shorts/abcdefghijk?is=x](https://youtube.com/shorts/abcdefghijk?is=x)' })
    await importTask('t1', deps)
    expect(calls).toContain('complete t1')
  })

  it.each([
    ['completed', { checked: true }],
    ['without the recipe label', { labels: ['epic:recipe-import'] }],
  ])('ignores a task %s', async (_, task) => {
    const { calls, deps } = setup(task)
    await importTask('t1', deps)
    expect(calls).toEqual([])
  })

  it.each([
    ['not confirmed', result({ paprika: { verified: false } as never }), 'could not be confirmed'],
    ['in the trash', result({ status: 'previously_trashed' }), 'Paprika trash'],
    ['without a recipe', result({ status: 'no_recipe', reviewReasons: ['Nothing found.'] }), 'Nothing found.'],
    ['failed', new PaprikaImportError('Paprika is busy'), 'Paprika is busy'],
  ])('keeps the task open and says why when the recipe is %s', async (_, outcome, text) => {
    const { calls, deps } = setup({}, outcome)
    await importTask('t1', deps)
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('comment t1')
    expect(calls[1]).toContain(text)
  })

  it('hides the details of an unexpected error', async () => {
    const { calls, deps } = setup({}, new Error('secret detail'))
    await importTask('t1', deps)
    expect(calls.join()).not.toContain('secret detail')
    expect(calls[1]).toContain('The import failed')
  })

  it('tries once more when an AI step failed', async () => {
    const failed = result({ status: 'no_recipe', reviewReasons: [AI_FAILED], reviewTask: review })
    const first = setup({}, failed)
    await importTask('t1', first.deps)
    expect(first.calls).toEqual(['import abcdefghijk', 'sleep 180', 'import abcdefghijk', 'complete t1'])

    const twice = setup({}, failed, failed)
    await importTask('t1', twice.deps)
    expect(twice.calls.filter((c) => c.startsWith('import'))).toHaveLength(2)
    expect(twice.calls.filter((c) => c.startsWith('review'))).toHaveLength(1)
    expect(twice.calls.join()).not.toContain('complete')
  })

  it('does not try again when there was simply no recipe', async () => {
    const { calls, deps } = setup({}, result({ status: 'no_recipe', warnings: ['No Gemini key is set'], reviewReasons: ['No recipe was found.'] }))
    await importTask('t1', deps)
    expect(calls.filter((c) => c.startsWith('import'))).toHaveLength(1)
  })

  it('waits for a running import, and gives up with a comment', async () => {
    running.add('other')
    const { calls, deps } = setup()
    await importTask('t1', deps)
    expect(calls.filter((c) => c === 'sleep 60')).toHaveLength(10)
    expect(calls.at(-1)).toContain('did not finish in time')
  })
})

describe('queueTask', () => {
  it('runs one task at a time with a pause, skips repeats, and survives a failure', async () => {
    const { calls, deps } = setup()
    const getTask = deps.todoist.getTask
    deps.todoist.getTask = async (id) => {
      if (id === 'bad') throw new TypeError('Bearer test-token is not valid')
      return getTask(id)
    }
    expect([queueTask('bad', deps), queueTask('t2', deps), queueTask('t2', deps)]).toEqual(['queued', 'queued', 'already_queued'])
    await queueDone()
    expect(calls).toEqual(['sleep 60', 'import abcdefghijk', 'complete t2', 'sleep 60'])
    expect(vi.mocked(console.error).mock.calls).toEqual([['YouTube import for Todoist task bad failed: TypeError']])
    expect(queueTask('t2', deps)).toBe('queued')
    await queueDone()
  })

  it('refuses more than 100 waiting tasks', async () => {
    const { deps } = setup()
    const answers = Array.from({ length: 101 }, (_, i) => queueTask(`n${i}`, deps))
    expect(answers.filter((a) => a === 'full')).toHaveLength(1)
    await queueDone()
  })
})

describe('todoistClient', () => {
  it('sends the expected requests and never quotes the token in an error', async () => {
    const sent: [string, string, unknown][] = []
    const client = todoistClient('test-token', (async (url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-token')
      sent.push([init.method!, url.replace('https://api.todoist.com/api/v1', ''), init.body ? JSON.parse(init.body as string) : null])
      return Response.json({ content: 'Dal', labels: ['recipe'] })
    }) as never)
    expect(await client.getTask('t1')).toEqual({ content: 'Dal', description: '', labels: ['recipe'], checked: false })
    await client.addReviewTask(review)
    await client.comment('t1', 'Why')
    await client.complete('t1')
    expect(sent).toEqual([
      ['GET', '/tasks/t1', null],
      ['POST', '/tasks', { content: review.title, description: review.description, project_id: expect.any(String), section_id: expect.any(String), labels: ['epic:recipe-import'] }],
      ['POST', '/comments', { task_id: 't1', content: 'Why' }],
      ['POST', '/tasks/t1/close', {}],
    ])
    const refused = todoistClient('test-token', (async () => new Response('no', { status: 403 })) as never)
    await expect(refused.getTask('t1')).rejects.toThrow(/^Todoist returned HTTP 403$/)
  })

  it.each([
    ['getTask', [500, 0, 200], 3],
    ['getTask', [404], 1],
    ['getTask', [429, 429, 429], 3],
    ['complete', [503, 204], 2],
    // These could have been carried out, so only a clear refusal is sent again
    ['addReviewTask', [500], 1],
    ['addReviewTask', [429, 200], 2],
    ['comment', [0], 1],
  ] as const)('%s with answers %j sends %i requests', async (method, answers, requests) => {
    let sent = 0
    const client = todoistClient('test-token', (async () => {
      const status = answers[sent++]
      if (!status) throw new TypeError('fetch failed')
      return new Response(status === 204 ? null : '{}', { status })
    }) as never, async () => {})
    const call = { getTask: () => client.getTask('t1'), complete: () => client.complete('t1'), comment: () => client.comment('t1', 'x'), addReviewTask: () => client.addReviewTask(review) }
    const last = answers[answers.length - 1]
    if (last === 200 || last === 204) await call[method]()
    else await expect(call[method]()).rejects.toThrow()
    expect(sent).toBe(requests)
  })

  it.each([['6h4xfHHjHJchQgQR', true], ['', false], ['../projects', false], [12, false], ['a'.repeat(41), false]])('checks the id %j', (id, ok) => {
    expect(isTaskId(id)).toBe(ok)
  })
})
