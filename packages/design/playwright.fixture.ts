import type { Locator } from '@playwright/test';
import { test as base, expect } from '@playwright/test';

import type {} from './src/components.fixture';

type FixtureOptions = {
  fixturePath: string;
  readySelector: string;
};

/** Load a browser entry in Playwright's isolated page for each existing case. */
export const test = base.extend<FixtureOptions>({
  fixturePath: ['components', { option: true }],
  readySelector: ['[data-fixture-ready]', { option: true }],
  page: async ({ page, fixturePath, readySelector }, use) => {
    await page.goto(`/${fixturePath}`);
    await page.locator(readySelector).waitFor({ state: 'attached' });
    await use(page);
  },
});

/** Hover a list item with the movement Base UI uses to distinguish scrolling. */
export async function hoverListItem(item: Locator) {
  await item.hover();
  if (test.info().project.use.browserName === 'webkit') {
    // Playwright WebKit reports zero deltas even when the mouse moved.
    await item.dispatchEvent('pointermove', {
      pointerType: 'mouse',
      movementX: 1,
    });
    await item.dispatchEvent('mousemove', { movementX: 1 });
  }
}

export { expect };
