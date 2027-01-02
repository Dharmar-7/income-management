/**
 * Top navigation: the ⚙️ gear (top right) with Light / Dark / System and a link
 * to Settings, which no longer sits in the More menu.
 */
import '@testing-library/jest-dom';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, THEME_KEY } from '@/context/ThemeContext';
import AppNav from '@/components/AppNav';

let mockPath = '/dashboard';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));
jest.mock('@clerk/nextjs', () => ({ UserButton: () => <div data-testid="user-button" /> }));

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ThemeProvider><AppNav /></ThemeProvider></QueryClientProvider>);
}

beforeEach(() => {
  mockPath = '/dashboard';
  localStorage.clear();
  document.documentElement.classList.remove('dark');
  window.matchMedia = jest.fn().mockReturnValue({
    matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn(),
  }) as unknown as typeof window.matchMedia;
});

const gear = () => screen.getByRole('button', { name: 'Settings' });

describe('AppNav settings gear', () => {
  it('opens a menu with Light, Dark, System and All settings', () => {
    setup();
    expect(screen.queryByRole('menu', { name: 'Settings' })).not.toBeInTheDocument();
    fireEvent.click(gear());
    expect(gear()).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'Settings' });
    for (const label of ['Light', 'Dark', 'System']) {
      expect(within(menu).getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(within(menu).getByRole('menuitem', { name: /All settings/ })).toHaveAttribute('href', '/settings');
    // System is the default choice.
    expect(within(menu).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('switches theme and remembers it; System clears the saved choice', () => {
    setup();
    fireEvent.click(gear());
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');

    fireEvent.click(screen.getByRole('button', { name: 'System' }));
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    // Menu stays open while picking, so you can try each look.
    expect(screen.getByRole('menu', { name: 'Settings' })).toBeInTheDocument();
  });

  it('shows the saved choice as selected', () => {
    localStorage.setItem(THEME_KEY, 'dark');
    setup();
    fireEvent.click(gear());
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement).toHaveClass('dark');
  });

  it('closes on Escape, outside click, and after choosing All settings', () => {
    setup();
    fireEvent.click(gear());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Settings' })).not.toBeInTheDocument();

    fireEvent.click(gear());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu', { name: 'Settings' })).not.toBeInTheDocument();

    fireEvent.click(gear());
    fireEvent.click(screen.getByRole('menuitem', { name: /All settings/ }));
    expect(screen.queryByRole('menu', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('Settings is no longer in the More menu', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    const more = screen.getByRole('menu');
    expect(within(more).getByRole('menuitem', { name: /Guide/ })).toBeInTheDocument();
    expect(within(more).queryByRole('menuitem', { name: /Settings/ })).not.toBeInTheDocument();
  });
});

describe('AppNav on small screens (☰ menu)', () => {
  const burger = () => screen.getByRole('button', { name: /menu/i });

  it('opens a menu with every page link, marks the current one, and closes after a pick', () => {
    mockPath = '/budgets';
    setup();
    expect(burger()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Main menu' })).not.toBeInTheDocument();
    fireEvent.click(burger());
    expect(burger()).toHaveAttribute('aria-expanded', 'true');
    expect(burger()).toHaveAccessibleName('Close menu');
    const panel = screen.getByRole('region', { name: 'Main menu' });
    for (const [name, href] of [['Dashboard', '/dashboard'], ['Transactions', '/transactions'], ['Reports', '/reports'], ['Habits', '/habits'], ['Guide', '/guide']]) {
      expect(within(panel).getByRole('link', { name: new RegExp(name) })).toHaveAttribute('href', href);
    }
    expect(within(panel).getByRole('region', { name: 'Money' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Budgets/ })).toHaveAttribute('aria-current', 'page');
    // Focus moves into the menu.
    expect(within(panel).getAllByRole('link')[0]).toHaveFocus();
    fireEvent.click(within(panel).getByRole('link', { name: /Reports/ }));
    expect(screen.queryByRole('region', { name: 'Main menu' })).not.toBeInTheDocument();
  });

  it('closes on Escape (focus back on ☰) and on an outside click', () => {
    setup();
    fireEvent.click(burger());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Main menu' })).not.toBeInTheDocument();
    expect(burger()).toHaveFocus();

    fireEvent.click(burger());
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('region', { name: 'Main menu' })).not.toBeInTheDocument();
  });

  it('hides opt-in pages (Jobs) unless switched on', () => {
    setup();
    fireEvent.click(burger());
    expect(within(screen.getByRole('region', { name: 'Main menu' })).queryByRole('link', { name: /Jobs/ })).not.toBeInTheDocument();
  });
});

describe('AppNav desktop dropdowns', () => {
  it('a group near the right edge opens leftwards so it stays on screen', () => {
    setup();
    const more = screen.getByRole('button', { name: /More/ });
    more.parentElement!.getBoundingClientRect = () => ({ left: window.innerWidth - 100 } as DOMRect);
    fireEvent.click(more);
    expect(screen.getByRole('menu')).toHaveClass('right-0');
  });
});

describe('theme before paint', () => {
  it('keeps the dark class the inline <head> script set (no light flash while mounting)', () => {
    document.documentElement.classList.add('dark'); // what layout.tsx's script does for a dark OS
    window.matchMedia = jest.fn().mockReturnValue({
      matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn(),
    }) as unknown as typeof window.matchMedia;
    const obs = new MutationObserver(() => {});
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    setup();
    const changes = obs.takeRecords();
    obs.disconnect();
    expect(document.documentElement).toHaveClass('dark');
    expect(changes).toHaveLength(0); // never flipped to light and back
  });
});
