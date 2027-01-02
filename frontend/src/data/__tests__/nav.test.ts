import { NAV, NavItem } from '../content';

test('NAV lists Home, About and Logs in order', () => {
  expect(NAV.map(n => [n.label, n.href])).toEqual([
    ['Home', '/'],
    ['About', '/about'],
    ['Logs', '/logs'],
  ]);
});

test('old entries are gone', () => {
  const labels = NAV.map(n => n.label);
  for (const old of ['Technical Skill', 'Framework', 'Resume', 'Portfolio']) {
    expect(labels).not.toContain(old);
  }
});

test('an entry may carry optional children', () => {
  const sample: NavItem = { href: '/logs', label: 'Logs', children: [{ href: '/logs/a', label: 'A' }] };
  expect(sample.children).toHaveLength(1);
  expect(NAV.every(n => n.children === undefined)).toBe(true);
});
