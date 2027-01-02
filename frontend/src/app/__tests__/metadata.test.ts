import { metadata } from '../layout';
import { SITE } from '../../data/content';

test('metadata title and description', () => {
  expect(metadata.title).toBe('Traverser');
  expect(metadata.description).toBe('A personal outlet for thinking out loud about open-source AI.');
  expect(SITE.title).toBe('Traverser');
});
