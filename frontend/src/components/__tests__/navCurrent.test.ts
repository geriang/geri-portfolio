import { isCurrent } from '../navCurrent';

test('home is current only on /', () => {
  expect(isCurrent('/', '/')).toBe(true);
  expect(isCurrent('/about', '/')).toBe(false);
});

test('/about is not current on /about-x', () => {
  expect(isCurrent('/about-x', '/about')).toBe(false);
  expect(isCurrent('/about', '/about')).toBe(true);
});

test('Logs is current on /logs/x', () => {
  expect(isCurrent('/logs/x', '/logs')).toBe(true);
});

test('null pathname is never current', () => {
  expect(isCurrent(null, '/')).toBe(false);
  expect(isCurrent(null, '/logs')).toBe(false);
});
