import type { Page } from '@playwright/test'

interface FakePhone {
  /** Refuse every request, as iOS does without a touch or with a low battery. */
  refuses: boolean
  requests: number
  held: number
  /** Go to the background, which takes the wake lock away, or come back. */
  show(isShown: boolean): void
  /** Take the wake lock back while the page is in front. */
  takeBack(): void
}

/** Replaces the browser's wake lock by one that the test controls. Call it before the page is opened. */
export async function fakeWakeLock(page: Page, { refuses = false } = {}) {
  await page.addInitScript(startsRefusing => {
    const held = new Set<{ release(): Promise<void> }>()
    let isHidden = false
    const phone = {
      refuses: startsRefusing,
      requests: 0,
      get held() {
        return held.size
      },
      takeBack() {
        for (const sentinel of [...held]) void sentinel.release()
      },
      show(isShown: boolean) {
        isHidden = !isShown
        if (isHidden) phone.takeBack()
        document.dispatchEvent(new Event('visibilitychange'))
      },
    }
    const request = async () => {
      phone.requests++
      if (phone.refuses) throw new DOMException('Refused', 'NotAllowedError')
      const sentinel = Object.assign(new EventTarget(), {
        async release() {
          if (held.delete(sentinel)) sentinel.dispatchEvent(new Event('release'))
        },
      })
      held.add(sentinel)
      return sentinel
    }
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
    Object.defineProperty(document, 'hidden', { get: () => isHidden, configurable: true })
    Object.assign(window, { fakePhone: phone })
  }, refuses)

  const phone = <T>(act: (phone: FakePhone) => T) =>
    page.evaluate(`(${act.toString()})(window.fakePhone)`) as Promise<T>
  return {
    held: () => phone(fake => fake.held),
    requests: () => phone(fake => fake.requests),
    refuse: (isRefusing: boolean) =>
      page.evaluate(value => { (window as unknown as { fakePhone: FakePhone }).fakePhone.refuses = value }, isRefusing),
    show: (isShown: boolean) =>
      page.evaluate(value => (window as unknown as { fakePhone: FakePhone }).fakePhone.show(value), isShown),
    takeBack: () => phone(fake => fake.takeBack()),
  }
}

/** A browser without a wake lock, as Safari before iOS 16.4. */
export const withoutWakeLock = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true })
  })
