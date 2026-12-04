import { revalidateTag } from 'next/cache'
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { HELP_LLMS_CACHE_TAG } from '@/utilities/helpLlms'

function triggerRevalidate(req: { context?: Record<string, unknown> }) {
  if (req.context?.disableRevalidate) return
  try {
    revalidateTag(HELP_LLMS_CACHE_TAG)
  } catch {
  }
}

export const revalidateHelpLlmsAfterChange: CollectionAfterChangeHook = ({ doc, req }) => {
  triggerRevalidate(req)
  return doc
}

export const revalidateHelpLlmsAfterDelete: CollectionAfterDeleteHook = ({ doc, req }) => {
  triggerRevalidate(req)
  return doc
}
