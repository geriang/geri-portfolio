import { render, screen } from '@testing-library/react';
import Layout from '@/components/Layout';

function renderLayout() {
  return render(
    <Layout>
      <div>Test content</div>
    </Layout>
  );
}

test('renders layout with header and footer', () => {
  renderLayout();
  expect(screen.getByRole('link', { name: 'Traverser' })).toHaveAttribute('href', '/');
  expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
  expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute('href', '/logs');
  for (const old of ['Technical Skill', 'Framework', 'Resume', 'Portfolio']) {
    expect(screen.queryByText(old)).toBeNull();
  }
  expect(screen.getByText('Test content')).toBeInTheDocument();
});

test('footer shows the current year and brand after load', () => {
  renderLayout();
  const footer = screen.getByRole('contentinfo');
  const text = (footer.textContent ?? '').replace(/\s+/g, ' ');
  expect(text).toContain(`Copyright ${new Date().getFullYear()} Traverser`);
  expect(text).not.toContain('Personal All Rights Reserved');
  expect(text).not.toContain('Personal');
});

test('footer keeps social links', () => {
  renderLayout();
  const footer = screen.getByRole('contentinfo');
  expect(footer.querySelector('a[aria-label="LinkedIn"]')).not.toBeNull();
  expect(footer.querySelector('a[aria-label="GitHub"]')).not.toBeNull();
});

test('scroll-to-top and chat button are present', () => {
  renderLayout();
  expect(screen.getByRole('link', { name: 'Scroll to top' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /chat/i })).toBeInTheDocument();
});
