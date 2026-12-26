import { Component, type ErrorInfo, type ReactNode } from 'react';
import { tr } from '../../shared/i18n.ts';
import { errorText, withLog } from '../../shared/problems.ts';
import { ErrorBanner } from './CopyForClaude.tsx';
import { watchPage } from './perf.ts';
import { logProblem, withDetails } from './problems.ts';

/** An error while drawing would leave the page empty: it is logged with the components it was in, and said instead. */
export class PageGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError = () => ({ broken: true });

  override componentDidMount = () => watchPage();

  override componentDidCatch(e: unknown, { componentStack }: ErrorInfo) {
    const within = [...(componentStack ?? '').matchAll(/^\s+at (\w+)/gm)].slice(0, 6).map((m) => m[1]).join(' < ');
    const error = e instanceof Error ? e : new Error('not an error');
    void logProblem('page not drawn', withDetails(withLog(error, `${errorText(e)} in ${within}`), {}));
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return <ErrorBanner reload message={tr('Страница сломалась: ошибка записана в журнал. Обновите расширение.', 'The page broke: the error is in the log. Reload the extension.')} />;
  }
}
