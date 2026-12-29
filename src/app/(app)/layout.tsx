import { BottomNav } from '@/components/layout/bottom-nav'
import { Sidebar } from '@/components/layout/sidebar'

// Every page under (app) calls auth() which hits Prisma. They must render per-request,
// not be prerendered at build time — otherwise `next build` fails when DATABASE_URL
// isn't present during the build phase.
export const dynamic = 'force-dynamic'

// The safe-area insets keep the content clear of an iPhone's notch and home
// indicator. Everywhere else they are 0.
export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex h-dvh flex-col bg-gray-50 pt-[env(safe-area-inset-top)] md:h-screen md:flex-row print:block print:h-auto">
      <Sidebar />
      <main className="min-h-0 flex-1 overflow-auto bg-gray-50 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:pb-[env(safe-area-inset-bottom)] md:pl-0 print:overflow-visible print:bg-white">
        <div className="container mx-auto p-4 md:p-6 print:m-0 print:max-w-none print:p-0">
          {children}
        </div>
      </main>
      <BottomNav />
    </div>
  )
}
