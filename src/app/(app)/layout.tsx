import { BottomNav } from '@/components/layout/bottom-nav'
import { Sidebar } from '@/components/layout/sidebar'
import { EARLY_LOCK_SCRIPT } from '@/components/trips/list/early-lock'
import { OfflineSupport } from '@/components/trips/offline-support'
import { accountId } from '@/lib/account-id'
import { auth } from '@/lib/auth'

// Every page under (app) calls auth() which hits Prisma. They must render per-request,
// not be prerendered at build time — otherwise `next build` fails when DATABASE_URL
// isn't present during the build phase.
export const dynamic = 'force-dynamic'

// The safe-area insets keep the content clear of an iPhone's notch and home
// indicator. Everywhere else they are 0.
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await auth()
  // "off" takes the service worker off all devices; see src/components/trips/README.md.
  const hasWorker = process.env.NODE_ENV === 'production' && process.env.OFFLINE_WORKER !== 'off'
  return (
    <div
      // Whose list changes and trip this device keeps. Read by the client code.
      data-account={session ? accountId(session) : undefined}
      className="flex h-dvh flex-col bg-gray-50 pt-[max(env(safe-area-inset-top),0.75rem)] md:h-screen md:pt-[env(safe-area-inset-top)] md:flex-row print:block print:h-auto print:pt-0"
    >
      {/* First, so that a locked list is locked from the start. */}
      <script dangerouslySetInnerHTML={{ __html: EARLY_LOCK_SCRIPT }} />
      <OfflineSupport hasWorker={hasWorker} />
      {/* On the Home Screen, iOS 26 and later blur the top of the page unless something fixed, opaque,
          more than 10 pixels high and as wide as the screen is there. */}
      <div
        aria-hidden
        data-testid="top-edge"
        className="fixed inset-x-0 top-0 z-20 h-[max(env(safe-area-inset-top),0.75rem)] bg-gray-50 md:hidden print:hidden"
      />
      <Sidebar />
      {/* While the grocery list is locked for the pocket it only scrolls: no zoom, no pulling to reload. */}
      <main className="min-h-0 flex-1 overflow-auto bg-gray-50 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] in-[body:has([data-pocket-lock])]:touch-pan-y in-[body:has([data-pocket-lock])]:overscroll-contain md:pb-[env(safe-area-inset-bottom)] md:pl-0 md:in-[body:has([data-pocket-lock])]:pb-[calc(3.5rem+env(safe-area-inset-bottom))] print:overflow-visible print:bg-white">
        <div className="container mx-auto p-4 md:p-6 print:m-0 print:max-w-none print:p-0">
          {children}
        </div>
      </main>
      <BottomNav />
    </div>
  )
}
