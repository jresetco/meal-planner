import { describe, expect, it, vi } from 'vitest'
import { extractLinks, fetchVideoInfo, parseVideoId, VideoUnavailableError } from './youtube'

const ID = 'abcDEF12_-x'

describe('parseVideoId', () => {
  it.each([
    `https://youtube.com/shorts/${ID}`,
    `https://www.youtube.com/shorts/${ID}?si=abc123`,
    `https://youtube.com/shorts/${ID}?is=abc&feature=share`,
    `https://www.youtube.com/watch?v=${ID}&lc=Ugx123`,
    `https://www.youtube.com/watch?app=desktop&v=${ID}`,
    `https://youtu.be/${ID}?si=zz`,
    `https://www.youtube.com/embed/${ID}`,
    `https://youtube.com/live/${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `youtube.com/shorts/${ID}`,
    `youtu.be/${ID}.`,
    `Make this [https://youtube.com/shorts/${ID}?si=x](https://youtube.com/shorts/${ID}?si=x)`,
    `try (youtu.be/${ID}), tonight`,
    `**https://youtu.be/${ID}**`,
    `Recipe:https://youtu.be/${ID}`,
  ])('reads %s', (input) => expect(parseVideoId(input)).toBe(ID))

  it.each([
    `https://youtube.com.evil.com/shorts/${ID}`,
    `https://notyoutube.com/shorts/${ID}`,
    `https://evil.com/youtube.com/shorts/${ID}`,
    `youtube.com@evil.com/shorts/${ID}`,
    `ftp://youtube.com/shorts/${ID}`,
    `https://youtube.com/shorts/${ID}extra`,
    'https://youtube.com/shorts/short',
    'https://youtube.com/@somechannel',
    ID,
    '',
  ])('rejects %s', (input) => expect(parseVideoId(input)).toBeNull())
})

describe('extractLinks', () => {
  it('finds links and bare domains in order, trimmed and deduplicated', () => {
    const text = [
      'Full recipe: https://cook.example/soup.',
      'also mysite.example/crispy-rice, and (https://cook.example/a_(b))',
      'again https://cook.example/soup!',
      '[the blog](https://blog.example/x?y=1)',
    ].join('\n')
    expect(extractLinks(text)).toEqual([
      'https://cook.example/soup',
      'https://mysite.example/crispy-rice',
      'https://cook.example/a_(b)',
      'https://blog.example/x?y=1',
    ])
  })

  it('unwraps YouTube redirect links', () => {
    const link = 'https://www.youtube.com/redirect?event=x&q=https%3A%2F%2Fcook.example%2Fdal%2F'
    expect(extractLinks(link)).toEqual(['https://cook.example/dal/'])
  })

  it('ignores things that are not links', () => {
    expect(extractLinks('and/or 1.5/2 cups, me@mail.example/x, example.com alone, 24/7')).toEqual([])
  })

  it('stays fast on hostile input', () => {
    const started = Date.now()
    extractLinks(`${'a.'.repeat(100_000)}! ${'a-'.repeat(100_000)} ${'.'.repeat(100_000)}`)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

// ------------------------------------------------------------ fetchVideoInfo

interface Fake {
  page?: unknown
  comments?: unknown
  oembed?: number
  videos?: unknown
  threads?: unknown
  frames?: string[]
}

function fakeFetch(fake: Fake) {
  const calls: { url: string; init: RequestInit }[] = []
  const json = (value: unknown) =>
    value === undefined ? new Response('no', { status: 500 }) : Response.json(value)
  const fetchImpl = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    calls.push({ url, init })
    if (init.method === 'HEAD') {
      const name = url.split('/').pop()!.replace('.jpg', '')
      return new Response(null, { status: (fake.frames ?? ['hqdefault']).includes(name) ? 200 : 404 })
    }
    if (url.includes('/youtube/v3/videos')) return json(fake.videos)
    if (url.includes('/youtube/v3/commentThreads')) return json(fake.threads)
    if (url.includes('/oembed')) {
      const status = fake.oembed ?? 200
      return status === 200 ? Response.json({ title: 'Embed title', author_name: 'Embed cook' }) : new Response('', { status })
    }
    return json(String(init.body).includes('continuation') ? fake.comments : fake.page)
  })
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls }
}

const redirect = 'https://www.youtube.com/redirect?q=https%3A%2F%2Fcook.example%2Ffull-noodle-recipe'
const run = (content: string, label: string) => ({
  content,
  commandRuns: [
    { startIndex: content.indexOf(label), length: label.length, onTap: { innertubeCommand: { urlEndpoint: { url: redirect } } } },
  ],
})

const page = {
  primary: { videoPrimaryInfoRenderer: { title: { runs: [{ text: 'Noodles ' }, { text: '#quick' }] } } },
  owner: {
    videoOwnerRenderer: {
      title: { runs: [{ text: 'A Cook' }] },
      navigationEndpoint: { browseEndpoint: { browseId: 'UCcook' } },
    },
  },
  body: {
    expandableVideoDescriptionBodyRenderer: {
      attributedDescriptionBodyText: run('More: https://cook.example/full... yum', 'https://cook.example/full...'),
    },
  },
  section: {
    itemSectionRenderer: {
      sectionIdentifier: 'comment-item-section',
      contents: [{ continuationCommand: { token: 'TOKEN' } }],
    },
  },
}

const webCommentsReply = {
  updates: [
    {
      commentEntityPayload: {
        author: { displayName: '@cook', isCreator: true },
        toolbar: { likeCountNotliked: '1.2K' },
        properties: { content: run('Recipe https://cook.exa... here', 'https://cook.exa...') },
      },
    },
    {
      commentEntityPayload: {
        author: { displayName: '@fan', isCreator: false },
        toolbar: { likeCountNotliked: '' },
        properties: { content: { content: 'yum' } },
      },
    },
  ],
}

const videos = {
  items: [{ snippet: { title: 'API title', channelTitle: 'A Cook', channelId: 'UCcook', description: 'API description' } }],
}
const thread = (author: string, channel: string) => ({
  snippet: {
    topLevelComment: {
      snippet: { textDisplay: `hi from ${author}`, authorDisplayName: author, authorChannelId: { value: channel }, likeCount: 3 },
    },
  },
})

describe('fetchVideoInfo without a key', () => {
  it('reads metadata, full link targets, comments and frames from the web', async () => {
    const { fetchImpl, calls } = fakeFetch({ page, comments: webCommentsReply, frames: ['oardefault', 'oar2', 'hqdefault'] })
    const info = await fetchVideoInfo(ID, { fetchImpl })
    expect(info).toMatchObject({
      url: `https://www.youtube.com/shorts/${ID}`,
      title: 'Noodles #quick',
      channel: 'A Cook',
      channelId: 'UCcook',
      description: 'More: https://cook.example/full-noodle-recipe yum',
      commentsSource: 'web',
      warnings: [],
    })
    expect(info.comments).toEqual([
      { text: 'Recipe https://cook.example/full-noodle-recipe here', author: '@cook', isCreator: true, likes: 1200 },
      { text: 'yum', author: '@fan', isCreator: false, likes: 0 },
    ])
    expect(info.frames).toEqual(
      ['oardefault', 'oar2', 'hqdefault'].map((name) => `https://i.ytimg.com/vi/${ID}/${name}.jpg`),
    )
    expect(calls.every((call) => call.init.signal)).toBe(true)
  })

  it('warns when comments are disabled', async () => {
    const { fetchImpl } = fakeFetch({ page: { ...page, section: {} } })
    const info = await fetchVideoInfo(ID, { fetchImpl })
    expect(info).toMatchObject({ comments: [], commentsSource: 'none', url: `https://www.youtube.com/watch?v=${ID}` })
    expect(info.warnings).toHaveLength(1)
  })

  it('warns when the comment request fails', async () => {
    const { fetchImpl } = fakeFetch({ page })
    await expect(fetchVideoInfo(ID, { fetchImpl })).resolves.toMatchObject({ commentsSource: 'none' })
  })

  it('falls back to oembed for the title', async () => {
    const { fetchImpl } = fakeFetch({})
    const info = await fetchVideoInfo(ID, { fetchImpl })
    expect(info).toMatchObject({ title: 'Embed title', channel: 'Embed cook', description: '' })
    expect(info.warnings.length).toBeGreaterThan(0)
  })

  it.each([400, 401, 403, 404])('throws VideoUnavailableError when there is no video and oembed says %i', async (oembed) => {
    const { fetchImpl } = fakeFetch({ page: { contents: {} }, oembed })
    await expect(fetchVideoInfo(ID, { fetchImpl })).rejects.toBeInstanceOf(VideoUnavailableError)
  })

  it('does not call a video unavailable during an outage', async () => {
    const { fetchImpl } = fakeFetch({ oembed: 503 })
    const error = await fetchVideoInfo(ID, { fetchImpl }).catch((e) => e)
    expect(error).not.toBeInstanceOf(VideoUnavailableError)
    expect(error.name).toBe('FetchFailedError')
  })
})

describe('fetchVideoInfo with a key', () => {
  const KEY = 'test-key'

  it('uses only the Data API, with the key in a header', async () => {
    const { fetchImpl, calls } = fakeFetch({ videos, threads: { items: [thread('cook', 'UCcook'), thread('fan', 'UCfan')] } })
    const info = await fetchVideoInfo(ID, { apiKey: KEY, fetchImpl })
    expect(info).toMatchObject({ title: 'API title', commentsSource: 'data-api', warnings: [] })
    expect(info.comments.map((c) => [c.author, c.isCreator, c.likes])).toEqual([['cook', true, 3], ['fan', false, 3]])
    expect(calls.some((call) => call.url.includes('youtubei'))).toBe(false)
    expect(calls.some((call) => call.url.includes(KEY))).toBe(false)
    const api = calls.filter((call) => call.url.includes('googleapis'))
    expect(api).toHaveLength(2)
    for (const call of api) expect(call.init).toMatchObject({ headers: { 'X-goog-api-key': KEY }, redirect: 'error' })
  })

  it('falls back to web comments only', async () => {
    const { fetchImpl } = fakeFetch({ videos, page, comments: webCommentsReply })
    const info = await fetchVideoInfo(ID, { apiKey: KEY, fetchImpl })
    expect(info).toMatchObject({ title: 'API title', commentsSource: 'web' })
    expect(info.warnings).toHaveLength(1)
    expect(info.warnings.join()).not.toContain(KEY)
  })

  it('falls back to web metadata and still marks creator comments', async () => {
    const { fetchImpl } = fakeFetch({ page, threads: { items: [thread('cook', 'UCcook')] } })
    const info = await fetchVideoInfo(ID, { apiKey: KEY, fetchImpl })
    expect(info).toMatchObject({ title: 'Noodles #quick', commentsSource: 'data-api' })
    expect(info.comments[0].isCreator).toBe(true)
  })

  it('throws VideoUnavailableError when the API has no such video', async () => {
    const { fetchImpl } = fakeFetch({ videos: { items: [] } })
    await expect(fetchVideoInfo(ID, { apiKey: KEY, fetchImpl })).rejects.toBeInstanceOf(VideoUnavailableError)
  })
})
