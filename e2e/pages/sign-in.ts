/** Signing in by email, the way a person does. */
import type { Page } from '@playwright/test'
import type { MailStubClient } from '../support/mail-stub'
import { expect } from './test'

export const codeField = (page: Page) => page.getByLabel('Code from the email')

/** Ask for an email on the sign-in page and read it. */
export async function requestEmail(
  page: Page, mail: MailStubClient, email: string, path = '/auth/login'
): Promise<{ link: string; code: string }> {
  await page.goto(path)
  return requestEmailHere(page, mail, email)
}

/** The same with the sign-in page already open. */
export async function requestEmailHere(page: Page, mail: MailStubClient, email: string): Promise<{ link: string; code: string }> {
  const before = (await mail.to(email)).length
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: 'Email me a link and code' }).click()
  await expect(codeField(page)).toBeVisible()
  return readEmail(mail, email, before)
}

/** The next email to an address that had `before` of them. */
export async function readEmail(mail: MailStubClient, email: string, before: number): Promise<{ link: string; code: string }> {
  await expect.poll(async () => (await mail.to(email)).length).toBe(before + 1)
  const { text } = (await mail.to(email)).at(-1)!
  return { link: /http\S+/.exec(text)![0], code: /^\d{8}$/m.exec(text)![0] }
}

export async function enterCode(page: Page, code: string): Promise<void> {
  await codeField(page).fill(code)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Open the link and press its button, which is what uses it. */
export async function openLink(page: Page, link: string): Promise<void> {
  await page.goto(link)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Sign in from start to end, which also gives the person a user record. */
export async function signInByCode(page: Page, mail: MailStubClient, email: string): Promise<void> {
  await enterCode(page, (await requestEmail(page, mail, email)).code)
  await expect(page).toHaveURL(/\/$/)
}
