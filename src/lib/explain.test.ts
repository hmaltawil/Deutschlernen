import { expect, it } from 'vitest';
import { pieces } from './explain';

it('marks German and the key ending', () => {
  expect(pieces('*mit de**m** Hund* is dative')).toEqual([
    { text: 'mit de', style: 'de' },
    { text: 'm', style: 'key' },
    { text: ' Hund', style: 'de' },
    { text: ' is dative', style: undefined },
  ]);
});
