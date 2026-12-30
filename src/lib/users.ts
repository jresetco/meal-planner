// The one household and the people in it.

import type { User } from '@prisma/client'
import prisma from '@/lib/db'

export const DEFAULT_HOUSEHOLD_ID = 'default-household'
/** Everyone was this user before people had records of their own. */
export const DEFAULT_USER_ID = 'default-user'

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

let defaultsVerified = false

export async function ensureDefaultUserAndHousehold(): Promise<void> {
  if (defaultsVerified) return

  let household = await prisma.household.findUnique({
    where: { id: DEFAULT_HOUSEHOLD_ID },
  })

  if (!household) {
    household = await prisma.household.create({
      data: {
        id: DEFAULT_HOUSEHOLD_ID,
        name: 'My Household',
        mealSettings: {
          create: {
            breakfastEnabled: true,
            lunchEnabled: true,
            dinnerEnabled: true,
            defaultServings: 2,
            defaultMaxRepeats: 2,
          },
        },
      },
    })
  }

  const user = await prisma.user.findUnique({
    where: { id: DEFAULT_USER_ID },
  })

  if (!user) {
    await prisma.user.create({
      data: {
        id: DEFAULT_USER_ID,
        email: 'user@mealplanner.local',
        name: 'Default User',
        householdId: DEFAULT_HOUSEHOLD_ID,
      },
    })
  }

  defaultsVerified = true
}

export const findUserByEmail = (email: string): Promise<User | null> =>
  prisma.user.findUnique({ where: { email: normalizeEmail(email) } })

/** The record of the person who signs in with this address, created the first time. */
export async function signInUser(email: string): Promise<User> {
  await ensureDefaultUserAndHousehold()
  const address = normalizeEmail(email)
  // One statement in the database, so two sign-ins at once can't both create it.
  return prisma.user.upsert({
    where: { email: address },
    create: { email: address, householdId: DEFAULT_HOUSEHOLD_ID },
    update: { householdId: DEFAULT_HOUSEHOLD_ID },
  })
}

/** What others see: the name, else the first part of the address. Null for the default user, who could be anyone. */
export function userName(user: Pick<User, 'id' | 'name' | 'email'>): string | null {
  if (user.id === DEFAULT_USER_ID) return null
  return user.name?.trim() || user.email?.split('@')[0] || null
}
