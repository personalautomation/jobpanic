import { describe, expect, it } from 'vitest';
import { highlight } from './highlight.ts';

describe('highlight', () => {
  it('marks quotes whatever their case and spaces, red over green', () => {
    const text = 'Fully remote; hiring in the UK.\nWe use  Power BI daily.';
    const pieces = highlight(text, [
      { quote: 'we use power bi', tone: 'good' },
      { quote: 'hiring in the UK', tone: 'bad' },
      { quote: 'Fully remote; hiring', tone: 'good' },
    ]);
    expect(pieces).toEqual([
      { text: 'Fully remote; ', tone: 'good' },
      { text: 'hiring in the UK', tone: 'bad' },
      { text: '.\n' },
      { text: 'We use  Power BI', tone: 'good' },
      { text: ' daily.' },
    ]);
  });
});
