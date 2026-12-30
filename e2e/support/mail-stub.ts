/**
 * A local stand-in for the Resend API (`POST {RESEND_BASE_URL}/emails`). It keeps
 * the emails for the tests to read and sends nothing.
 */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Email {
  to: string
  subject: string
  text: string
}

export interface MailStub {
  url: string
  close: () => Promise<void>
}

/** Start the stub on a free port. Tests read it through `mailStubClient`. */
export async function startMailStub(): Promise<MailStub> {
  const emails: Email[] = []
  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    const route = `${request.method} ${request.url}`
    if (route === 'GET /__stub/emails') return send(200, emails)
    if (route !== 'POST /emails') return send(404, { name: 'not_found', message: `The mail stub has no ${route}` })
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    emails.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Email)
    send(200, { id: `email-${emails.length}` })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise(resolve => {
      server.close(() => resolve())
      server.closeAllConnections()
    }),
  }
}

/** Reads the emails of a running stub from a test. */
export function mailStubClient(url: string) {
  return {
    /** The emails to one address, oldest first. */
    to: async (address: string): Promise<Email[]> => {
      const emails = await (await fetch(`${url}/__stub/emails`)).json() as Email[]
      return emails.filter(email => email.to === address)
    },
  }
}

export type MailStubClient = ReturnType<typeof mailStubClient>
