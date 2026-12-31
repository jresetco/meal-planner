/**
 * Who is signed in, as the page was made for: `accountId` of the server, put on
 * the page by the layout. What is kept on the device belongs to one account.
 */
let account: string | null | undefined

/** Null where the page doesn't say. Nothing is then kept. */
export function currentAccount(): string | null {
  // Remembered, because a change can still be on its way while the page is being left.
  account ||= document.querySelector<HTMLElement>('[data-account]')?.dataset.account || null
  return account
}

const DEVICE = 'meal-planner-device'
let device: string | undefined

/** An id this browser gave itself, so that the server can tell its changes from those of other phones. */
export function deviceId(): string {
  if (device) return device
  const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('')
  try {
    device = localStorage.getItem(DEVICE) ?? fresh
    localStorage.setItem(DEVICE, device)
  } catch {
    device = fresh
  }
  return device
}
