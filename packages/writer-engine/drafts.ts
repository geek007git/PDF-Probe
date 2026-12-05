import { z } from 'zod'

const draftSchema = z.object({ title: z.string().max(180), html: z.string() })
export type Draft = z.infer<typeof draftSchema>
const storeName = 'drafts'

async function access(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('pdf-probe-writer', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode)
      const request = operation(transaction.objectStore(storeName))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
    })
  } finally { db.close() }
}

export async function readDraft() {
  const entry = await access('readonly', store => store.get('working'))
  if (!entry) return undefined
  return draftSchema.parse(entry)
}

export function saveDraft(draft: Draft) {
  return access('readwrite', store => store.put(draft, 'working'))
}

export function removeDraft() {
  return access('readwrite', store => store.delete('working'))
}
