'use client'

import { useState } from 'react'
import { request, showMessage, showUndo, type useTrip } from '../data'
import type { Trip, TripItem } from '../data/types'
import type { MergeChoice } from '../merged-items'
import { listItems } from '../trip-view'
import { nextQuestion } from './merge-questions'

interface MergeRequest {
  itemId: string
  intoItemId?: string
  staple?: string
  name?: string
  isAlways?: boolean
  keepApart?: boolean
  source?: 'HAND' | 'QUESTION'
}

const mergesPath = (tripId: string, ...rest: string[]) =>
  `/api/trips/${[tripId, 'merges', ...rest].map(encodeURIComponent).join('/')}`

/**
 * Merging two items of the list: choosing the other one, the dialog, the
 * question "are these the same thing?", and taking any of it back.
 */
export function useMerge(trip: Trip, { mutate }: ReturnType<typeof useTrip>, onLeave: (item: TripItem) => void) {
  const [fromId, setFromId] = useState<string | null>(null)
  const [intoId, setIntoId] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const find = (id: string | null) => (id === null ? null : listItems(trip).find(item => item.id === id) ?? null)
  // Someone else may have removed either of them meanwhile.
  const from = find(fromId)
  const into = from && find(intoId)

  const send = async (method: 'POST' | 'DELETE', path: string, body?: MergeRequest) => {
    setIsBusy(true)
    const result = await mutate<Trip>({ send: () => request<Trip>(method, path, body), commit: (_, stored) => stored })
    setIsBusy(false)
    return result
  }
  const undo = (choiceId: string) => send('DELETE', mergesPath(trip.id, choiceId))
  const save = async (body: MergeRequest, text: string) => {
    const result = await send('POST', mergesPath(trip.id), body)
    if (!result.ok) return false
    const choice = result.data.mergeChoices.at(-1)
    if (choice) showUndo(text, () => void undo(choice.id))
    return true
  }
  const stop = () => {
    setFromId(null)
    setIntoId(null)
  }
  const question = nextQuestion(trip)

  return {
    /** The item being merged, while the other one is chosen. */
    from,
    into,
    isBusy,
    question,
    start: (item: TripItem) => {
      setIntoId(null)
      setFromId(item.id)
    },
    choose: (item: TripItem) => setIntoId(item.id),
    back: () => setIntoId(null),
    stop,
    merge: async (name: string, isAlways: boolean) => {
      if (!from || !into) return
      if (await save({ itemId: from.id, intoItemId: into.id, name, isAlways }, `${from.name} and ${into.name} merged.`)) {
        onLeave(into)
        stop()
      }
    },
    answer: (isSame: boolean) => {
      if (!question) return
      const { item, other } = question
      const otherName = other.item?.name ?? other.staple
      void save(
        {
          itemId: item.id, source: 'QUESTION', ...(!isSame && { keepApart: true }),
          ...(other.item ? { intoItemId: other.item.id } : { staple: other.staple }),
        },
        isSame ? `${item.name} and ${otherName} merged.` : `${item.name} and ${otherName} stay apart.`
      )
    },
    separate: async (choice: MergeChoice) => {
      if ((await undo(choice.id)).ok) showMessage(`${choice.fromName} is an item of its own again.`)
    },
  }
}

export type Merging = ReturnType<typeof useMerge>
