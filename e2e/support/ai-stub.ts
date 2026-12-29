/**
 * A local stand-in for the OpenAI Responses API, which is what the installed AI
 * SDK calls (`POST {OPENAI_BASE_URL}/responses`). It accepts only requests the
 * trip code makes, so a changed or unexpected call shows up as an error.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { answer, identifyCall, type AiCall } from './ai-answers'

/** `no_key` refuses every call, as the provider does without a valid key. `silent` never answers one. */
export type AiMode = 'ok' | 'no_key' | 'silent'

export interface AiRequest {
  call: AiCall
  model: string
  prompt: string
  /** HTTP status of the answer; 0 when there was none. */
  status: number
}

interface ResponsesBody {
  model?: string
  input?: { role: string; content: string | { type: string; text?: string }[] }[]
  text?: { format?: { type?: string; strict?: boolean; schema?: Parameters<typeof identifyCall>[0] } }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

const apiError = (message: string, type: string, code: string) => ({ error: { message, type, param: null, code } })

const promptOf = (body: ResponsesBody): string =>
  (body.input ?? [])
    .filter(message => message.role === 'user')
    .flatMap(({ content }) => (typeof content === 'string' ? content : content.map(part => part.text ?? '')))
    .join('\n')

function completion(id: number, model: string, text: string) {
  return {
    id: `resp_${id}`,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status: 'completed',
    error: null,
    incomplete_details: null,
    model,
    output: [{
      type: 'message', id: `msg_${id}`, role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text, annotations: [] }],
    }],
    usage: {
      input_tokens: 1, input_tokens_details: { cached_tokens: 0 },
      output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 2,
    },
  }
}

export interface AiStub {
  url: string
  close: () => Promise<void>
}

/** Start the stub. Port 0 picks a free one. Tests talk to it through `aiStubClient`. */
export async function startAiStub(port: number): Promise<AiStub> {
  let mode: AiMode = 'ok'
  let requests: AiRequest[] = []
  let count = 0

  async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const route = `${request.method} ${request.url}`
    if (route === 'GET /__stub/requests') return send(response, 200, requests)
    if (route === 'POST /__stub/reset') {
      mode = 'ok'
      requests = []
      return send(response, 200, {})
    }
    if (route === 'POST /__stub/mode') {
      mode = ((await readJson(request)) as { mode: AiMode }).mode
      return send(response, 200, {})
    }

    const body = (await readJson(request)) as ResponsesBody
    const format = body.text?.format
    const isKnownFormat = route === 'POST /v1/responses' && format?.type === 'json_schema' && format.strict === true
    const call = isKnownFormat ? identifyCall(format.schema) : 'unknown'
    const record: AiRequest = { call, model: body.model ?? '', prompt: promptOf(body), status: 200 }
    requests.push(record)

    if (mode === 'silent') {
      record.status = 0
      return
    }
    const hasKey = /^Bearer \S+$/.test(request.headers.authorization ?? '')
    if (mode === 'no_key' || !hasKey) {
      record.status = 401
      return send(response, 401, apiError('Incorrect API key provided', 'invalid_request_error', 'invalid_api_key'))
    }
    if (call === 'unknown') {
      record.status = 400
      return send(response, 400, apiError(`The AI stub has no answer for ${route}`, 'invalid_request_error', 'stub'))
    }
    send(response, 200, completion(++count, record.model, JSON.stringify(answer(call, record.prompt))))
  }

  const server = createServer((request, response) => {
    respond(request, response).catch(error => {
      console.error('AI stub failed:', error)
      // Not 5xx, which the AI SDK would retry.
      if (!response.headersSent) send(response, 400, apiError(String(error), 'invalid_request_error', 'stub'))
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise(resolve => {
      server.close(() => resolve())
      server.closeAllConnections()
    }),
  }
}

/** Controls a running stub from a test. */
export function aiStubClient(url: string) {
  const post = async (path: string, body: object = {}) => {
    await fetch(`${url}/__stub/${path}`, { method: 'POST', body: JSON.stringify(body) })
  }
  return {
    /** The calls received since the last reset, oldest first. */
    requests: async (): Promise<AiRequest[]> => (await fetch(`${url}/__stub/requests`)).json(),
    setMode: (mode: AiMode) => post('mode', { mode }),
    /** Forget the calls and answer normally again. */
    reset: () => post('reset'),
  }
}

export type AiStubClient = ReturnType<typeof aiStubClient>
