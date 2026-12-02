// The user's notes about a vacancy, written on its page.

export interface Note {
  /** Made in the extension, so a note sent twice is saved once. */
  id: string;
  /** ISO time it was written; its place among the events stays when it is changed. */
  at: string;
  changedAt?: string;
  text: string;
}

const MAX_NOTE = 20_000;

/** An empty text deletes it. */
export const isNoteChange = (v: any): v is Pick<Note, 'id' | 'text'> =>
  typeof v?.id === 'string' && /^[\w-]{1,64}$/.test(v.id) && typeof v.text === 'string' && v.text.length <= MAX_NOTE;

/** Of several lists, each note once, the newest first. */
export function mergeNotes(...lists: (Note[] | undefined)[]): Note[] {
  const all = new Map(lists.flatMap((l) => l ?? []).map((n) => [n.id, n]));
  return [...all.values()].sort((a, b) => b.at.localeCompare(a.at));
}
