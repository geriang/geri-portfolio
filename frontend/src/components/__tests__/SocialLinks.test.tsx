import { render, screen } from '@testing-library/react';
import { SocialLinks } from '@/components/SocialLinks';
import { SITE } from '@/data/content';

test.each(['hero', 'footer'] as const)('%s variant has LinkedIn and GitHub links', variant => {
  render(<SocialLinks variant={variant} />);
  expect(screen.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', SITE.linkedin);
  expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', SITE.github);
});

test('footer variant uses on-accent text on the accent fill', () => {
  render(<SocialLinks variant="footer" />);
  const cls = screen.getByRole('link', { name: 'LinkedIn' }).className;
  expect(cls).toContain('bg-accent');
  expect(cls).toContain('text-on-accent');
  expect(cls).not.toContain('text-black');
});
