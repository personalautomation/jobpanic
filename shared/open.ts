/** What the companion opens for the page of a vacancy; `letter`: the id of the letter. */
export interface OpenTarget {
  what: 'folder' | 'resume' | 'changes' | 'vacancy' | 'letter' | 'analysis';
  letter?: string;
}
