import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Button, buttonVariants } from '../button';

// src/test/setup.ts replaces the Button, cva and cn everywhere; this file
// tests the real ones (cn's class merging is what lets a caller's class win).
jest.unmock('@/components/ui/button');
jest.unmock('class-variance-authority');
jest.unmock('@/lib/utils');
// The real Slot: it joins the button's classes with an asChild child's own.
jest.unmock('@radix-ui/react-slot');

describe('Button', () => {
  it('handles click events', () => {
    const handleClick = jest.fn();
    render(<Button onClick={handleClick}>Click me</Button>);
    
    const button = screen.getByRole('button');
    fireEvent.click(button);
    
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('can be disabled', () => {
    const handleClick = jest.fn();
    render(<Button disabled onClick={handleClick}>Disabled</Button>);
    
    const button = screen.getByRole('button');
    expect(button).toBeDisabled();
    
    fireEvent.click(button);
    expect(handleClick).not.toHaveBeenCalled();
  });

  it('renders as a child component when asChild is true', () => {
    render(
      <Button asChild>
        <a href="/test">Link Button</a>
      </Button>
    );
    
    const link = screen.getByRole('link', { name: 'Link Button' });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', '/test');
  });

  it('applies custom className', () => {
    render(<Button className="custom-class">Custom</Button>);
    
    const button = screen.getByRole('button');
    expect(button).toHaveClass('custom-class');
  });

  it('accepts and forwards HTML button attributes', () => {
    render(
      <Button
        type="submit"
        name="submit-button"
        value="submit"
        form="test-form"
      >
        Submit
      </Button>
    );
    
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveAttribute('name', 'submit-button');
    expect(button).toHaveAttribute('value', 'submit');
    expect(button).toHaveAttribute('form', 'test-form');
  });

  // The uplift (<html data-ui="uplift">) changes a size through variables whose
  // fallback is today's value. That only keeps callers working if a caller's
  // own class still replaces the variable-driven one, in both looks.
  it("lets a caller's geometry replace the size's variable-driven defaults", () => {
    render(
      <Button size="sm" className="h-7 rounded-full px-2 text-xs">
        Small
      </Button>
    );
    const classes = screen.getByRole('button').className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['h-7', 'rounded-full', 'px-2', 'text-xs']));
    expect(classes.filter((c) => /^(h|rounded|px|text|leading)-\[(length:)?var\(--btn-/.test(c))).toEqual([]);
  });

  // Classes that reach the element without tailwind-merge (an asChild child's
  // own className, joined by Radix Slot) are decided by stylesheet order, where
  // Tailwind puts `gap-[…]` after `gap-2`. So the button may not gain, in
  // classic, a class for a property today's button never set: it would beat
  // such a child's class. (A base `gap-[var(--btn-gap,normal)]` once took the
  // 8px gap out of three /subscribe/success links, and a base border width the
  // edge off a raw outline link on /docs/discord.)
  const UPLIFT_ONLY = /^(uplift:|uplift-dark:|\[:where\(\[data-ui=uplift\]_)/;
  const classicClasses = (className: string) =>
    className.split(/\s+/).filter((c) => c && !UPLIFT_ONLY.test(c));

  it("keeps an asChild child's own gap and edge in classic", () => {
    render(
      <Button asChild variant="default">
        <a href="/x" className="flex items-center gap-2 border-2">
          Go
        </a>
      </Button>
    );
    const classes = classicClasses(screen.getByRole('link').className);
    expect(classes.filter((c) => /^gap-/.test(c))).toEqual(['gap-2']);
    expect(classes.filter((c) => /^border(-\d|-\[length|$)/.test(c))).toEqual(['border-2']);
  });

  it('gives a raw buttonVariants() call what <Button> gets', () => {
    for (const variant of ['default', 'destructive', 'outline', 'secondary', 'ghost', 'link'] as const) {
      for (const size of ['default', 'sm', 'lg', 'icon'] as const) {
        const { container, unmount } = render(<Button variant={variant} size={size}>x</Button>);
        expect(buttonVariants({ variant, size })).toBe(container.querySelector('button')!.className);
        unmount();
      }
    }
    // The outline's edge is its own `border` alone: nothing else sets a width.
    const outline = classicClasses(buttonVariants({ variant: 'outline', size: 'lg' }));
    expect(outline.filter((c) => /^border(-\d|-\[length|$)/.test(c))).toEqual(['border']);
    expect(outline.filter((c) => /^gap-/.test(c))).toEqual([]);
  });
});
