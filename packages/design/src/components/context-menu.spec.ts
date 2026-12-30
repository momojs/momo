import { expect, test } from '../../playwright.fixture';
import type {} from './menu-browser.fixture';

test.use({ fixturePath: 'menu' });

test('ordinary clicks pass through, right click opens at the pointer and actions close the menu', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { context, events, h } = window.menuFixture;
    context({
      trigger: (props, state) =>
        h('div', { ...props, 'data-open': state.open }, 'Canvas'),
      triggerProps: {
        id: 'canvas',
        style: { height: 300 },
        onClick: () => events.push('click'),
      },
      description: 'Edit the current selection',
      slots: { title: h('h3'), footer: h('footer') },
      footer: 'Canvas footer',
      size: 'lg',
    });
  });
  const area = page.locator('#canvas');
  await area.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.mouse.click(140, 120, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Canvas actions' });
  await expect(menu).toHaveAccessibleDescription('Edit the current selection');
  await expect(area).toHaveAttribute('data-open', 'true');
  await expect(menu.locator('h3')).toHaveText('Canvas actions');
  await expect(menu.locator('footer')).toHaveText('Canvas footer');
  const grid = menu.getByRole('menuitemcheckbox', { name: 'Grid' });
  await grid.click();
  await expect(grid).toHaveAttribute('aria-checked', 'true');
  await expect(grid).toHaveCSS('min-height', '36px');
  await menu.getByRole('menuitem', { name: 'Copy' }).click();
  await expect(page.locator('[data-slot="menu-popup"]')).toHaveCount(0);
  await expect(area).toHaveAttribute('data-open', 'false');
  expect(await page.evaluate(() => window.menuFixture.events)).toEqual([
    'click',
    true,
    'copy',
    false,
  ]);
});

test('a second right click moves one popup and collisions keep it in the viewport', async ({
  page,
}) => {
  await page.evaluate(() => window.menuFixture.context());
  const menu = page.getByRole('menu');
  for (const [x, y] of [
    [90, 100],
    [460, 270],
  ] as const) {
    await page.mouse.click(x, y, { button: 'right' });
    await expect(menu).toHaveCount(1);
    await expect
      .poll(async () => {
        const box = await menu.boundingBox();
        return box
          ? Math.max(Math.abs(x - box.x), Math.abs(y - box.y))
          : Infinity;
      })
      .toBeLessThan(16);
  }
  const { width, height } = page.viewportSize()!;
  await page.mouse.click(width - 2, height - 2, { button: 'right' });
  await expect
    .poll(async () => {
      const box = await menu.boundingBox();
      return (
        box &&
        box.x > width / 2 &&
        box.y > height / 2 &&
        box.x + box.width <= width &&
        box.y + box.height <= height
      );
    })
    .toBe(true);
  await page.mouse.click(20, 20);
  await expect(menu).toHaveCount(0);
});

test('keyboard invocation restores focus on Escape and supports nested menu actions', async ({
  page,
}) => {
  await page.evaluate(() => window.menuFixture.context());
  const area = page.locator('#canvas');
  await area.focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(area).toBeFocused();
  await page.keyboard.press('ContextMenu');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Export' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menuitem', { name: 'PDF' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-slot="menu-popup"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.menuFixture.events)).toEqual([
    true,
    false,
    true,
    'pdf',
    false,
  ]);
});

test('disabled triggers leave the native context menu alone and canceled requests do not change state', async ({
  page,
}) => {
  await page.evaluate(() => window.menuFixture.context({ disabled: true }));
  const allowed = await page.locator('#canvas').evaluate((node) =>
    node.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
      }),
    ),
  );
  expect(allowed).toBe(true);
  await page.evaluate(() => {
    const { context, events } = window.menuFixture;
    context({
      onOpenChange: (open, details) => {
        events.push(['request', open]);
        details.cancel();
      },
    });
  });
  await page.mouse.click(120, 100, { button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await page.evaluate(() => window.menuFixture.events)).toEqual([
    ['request', true],
  ]);
});

test('controlled requests wait for the caller and a hidden title falls back to the target', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { context, h } = window.menuFixture;
    context({
      open: false,
      trigger: h('section', { id: 'files' }, 'Project files'),
    });
  });
  const target = page.locator('#files');
  await target.click({ button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await page.evaluate(() => window.menuFixture.events)).toEqual([true]);
  await page.evaluate(() => {
    const { context, h } = window.menuFixture;
    context({
      open: true,
      slots: { header: false },
      trigger: h('section', { id: 'files' }, 'Project files'),
      triggerProps: { id: 'fallback' },
      popupProps: { id: 'file-actions' },
    });
  });
  const menu = page.getByRole('menu', { name: 'Project files' });
  await expect(menu).toHaveAttribute('aria-labelledby', 'files');
  await expect(target).toHaveAttribute('aria-controls', 'file-actions');
  await expect(target).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
  expect(await page.evaluate(() => window.menuFixture.events)).toEqual([
    true,
    false,
  ]);
  await page.evaluate(() => window.menuFixture.context({ open: false }));
  await expect(page.locator('[data-slot="menu-popup"]')).toHaveCount(0);
  await expect(page.locator('#canvas')).not.toHaveAttribute('aria-controls');
});

test('keyboard opens at the target, respects cancellation and keeps the trigger ref', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { context, events, createRef, h } = window.menuFixture;
    const ref = createRef<HTMLDivElement>();
    context({
      triggerProps: {
        ref,
        onKeyDown: (event) => {
          if (event.key === 'ContextMenu') event.preventDefault();
        },
      },
      trigger: h(
        'div',
        {
          id: 'target',
          style: {
            position: 'fixed',
            left: 170,
            top: 180,
            width: 120,
            height: 50,
          },
        },
        'Canvas',
      ),
      onOpenChange: (open, details) => {
        if (open)
          events.push([details.event.type, details.trigger === ref.current]);
      },
    });
  });
  const target = page.locator('#target');
  await target.focus();
  await page.keyboard.press('ContextMenu');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.keyboard.press('Shift+F10');
  const menu = page.getByRole('menu');
  await expect(menu).toBeFocused();
  await expect
    .poll(async () => {
      const box = await menu.boundingBox();
      return box
        ? Math.max(Math.abs(box.x - 170), Math.abs(box.y - 230))
        : Infinity;
    })
    .toBeLessThan(16);
  expect(await page.evaluate(() => window.menuFixture.events)).toEqual([
    ['keydown', true],
    true,
  ]);
});

test.describe('touch interaction', () => {
  test.use({ hasTouch: true });

  test('dragging cancels a pending long press and a stationary hold opens the menu', async ({
    page,
  }) => {
    await page.clock.install();
    await page.evaluate(() => window.menuFixture.context());
    const area = page.locator('#canvas');
    const point = { identifier: 1, clientX: 120, clientY: 100 };
    await area.dispatchEvent('touchstart', { touches: [point] });
    await area.dispatchEvent('touchmove', {
      touches: [{ ...point, clientY: 170 }],
    });
    await page.clock.fastForward(650);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await area.dispatchEvent('touchend', { touches: [] });
    await area.dispatchEvent('touchstart', { touches: [point] });
    await page.clock.fastForward(650);
    await expect(page.getByRole('menu')).toBeVisible();
    await area.dispatchEvent('touchend', { touches: [] });
    await page.getByRole('menuitem', { name: 'Copy' }).tap();
    await expect(page.getByRole('menu')).toHaveCount(0);
    expect(await page.evaluate(() => window.menuFixture.events)).toEqual([
      true,
      'copy',
      false,
    ]);
  });
});
