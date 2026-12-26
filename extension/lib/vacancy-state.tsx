// A vacancy's outcome, else its phase (lib/dashboard.ts), where only an analysis's or an application's id is at hand:
// the vacancy's page, the side panel's History and the earlier applications to the company (the user's decision, 2026-12-05).
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { type Vacancy, vacanciesOf } from './dashboard.ts';
import { useDataTick } from './changes.ts';
import { userMarks } from './duplicates.ts';
import { dashboard } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { stateClass, stateLabel } from './stage.ts';

/**
 * Finds the vacancy by any of the ids given: undefined while the browser's copy is not read yet, null when it has no row
 * of it. Read again when the vacancies, the user's marks or any of `changed` change (a call site always gives the same number of them).
 */
export function useVacancyStates(...changed: unknown[]): (...ids: (string | undefined)[]) => Vacancy | null | undefined {
  const [list, setList] = useState<Vacancy[]>();
  const tick = useDataTick();
  useEffect(() => {
    void Promise.all([dashboard(false), userMarks()])
      .then(([d, m]) => setList(vacanciesOf(d, m)))
      .catch((e) => void logProblem('vacancy states not read', e));
  }, [tick, ...changed]);
  // The first row of an id wins, as a search of the list would find it.
  const byId = useMemo(() => new Map(list?.flatMap((v) => v.ids.map((id) => [id, v] as const)).reverse()), [list]);
  return (...ids) => (list ? (ids.map((id) => id && byId.get(id)).find((v) => !!v) ?? null) : undefined);
}

export const StateBadge = ({ v }: { v: Vacancy }) => <b className={stateClass(v)}>{stateLabel(v)}</b>;

/** The badge after `before` when the browser has the vacancy's row; else what was shown before outcomes (`children`). */
export const StateOr = ({ v, before = '', children }: { v: Vacancy | null | undefined; before?: ReactNode; children?: ReactNode }) =>
  v ? <>{before}<StateBadge v={v} /></> : <>{children}</>;
