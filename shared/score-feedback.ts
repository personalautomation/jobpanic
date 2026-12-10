/**
 * The user's disagreement with how the model scored a vacancy (the user's decision, 2026-12-10): text he selected in the
 * score's card and his comment. Kept in the browser until "Разобрать фидбек" on the dashboard sends them all to the
 * companion, which opens a Claude session to correct the score's rules and other prompts.
 */
export interface ScoreFeedback {
  /** The analysis: its clientId, else its session id (the companion resolves a clientId). */
  id: string;
  title: string;
  company?: string;
  value: number;
  /** The text selected in the card. */
  quote: string;
  comment: string;
  at: string;
}
