// A vacancy's outcome, else its phase (lib/dashboard.ts), where only an analysis's or an application's id is at hand:
// in the side panel's History and the earlier applications to the company (the user's decision, 2026-12-05).
import { useEffect, useState } from 'react';
import { type Vacancy, vacancies } from './dashboard.ts';
import { useMarksTick } from './DecisionBar.tsx';
import { userMarks } from './duplicates.ts';
import { dashboard } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { stateClass, stateLabel } from './stage.ts';

/** Finds the vacancy by any id of it; read again when the user's marks or `changed` change. */
export function useVacancyStates(changed?: unknown): (id: string | undefined) => Vacancy | undefined {
  const [list, setList] = useState<Vacancy[]>([]);
  const tick = useMarksTick();
  useEffect(() => {
    void Promise.all([dashboard(false), userMarks()])
      .then(([d, m]) => setList(vacancies({ ...d, ...m })))
      .catch((e) => void logProblem('vacancy states not read', e));
  }, [tick, changed]);
  return (id) => (id ? list.find((v) => v.ids.includes(id)) : undefined);
}

export const StateBadge = ({ v }: { v: Vacancy }) => <b className={stateClass(v)}>{stateLabel(v)}</b>;
