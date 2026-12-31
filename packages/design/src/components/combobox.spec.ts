import { expect, hoverListItem, test } from '../../playwright.fixture';
import type {} from './combobox.fixture';

test.use({ fixturePath: 'combobox', readySelector: '#fruit' });

test('filters JSX labels, keeps focus on input and selects with the keyboard', async ({
  page,
}) => {
  const input = page.getByRole('combobox', { name: 'Fruit' });
  await input.fill('che');
  await expect(page.getByRole('option')).toHaveCount(1);
  await expect(page.getByRole('option')).toHaveText('Cherry');
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(input).toHaveValue('Cherry');
  await expect(page.locator('#value')).toHaveText('"cherry"');
  await expect(page.locator('[data-slot=combobox-popup]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.locator('#submitted')).toHaveText('["cherry"]');
});

test('announces an empty result and clears to null, preserving numeric values', async ({
  page,
}) => {
  const input = page.getByRole('combobox');
  await input.fill('not found');
  await expect(page.locator('[data-slot=combobox-empty]')).toHaveText(
    'No results found.',
  );
  await expect(page.getByRole('option')).toHaveCount(0);
  await input.fill('Zero');
  await page.getByRole('option', { name: 'Zero', exact: true }).click();
  await expect(page.locator('#value')).toHaveText('0');
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(input).toHaveValue('');
  await expect(page.locator('#value')).toHaveText('null');
  await input.fill('String');
  await page.getByRole('option', { name: 'String zero', exact: true }).click();
  await expect(page.locator('#value')).toHaveText('"0"');
});

test('disabled items cannot be selected and indicators only mark selected values', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Show options' }).click();
  await expect(page.getByRole('option', { name: 'Banana' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  const input = page.getByRole('combobox');
  await input.press('ArrowDown');
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(page.locator('#value')).toHaveText('null');
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(input).toHaveValue('Cherry');
  await input.click();
  await expect(page.getByRole('option', { name: 'Cherry' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page
      .getByRole('option', { name: 'Apple' })
      .locator('[data-slot=combobox-item-indicator]'),
  ).toBeHidden();
  await expect(
    page
      .getByRole('option', { name: 'Cherry' })
      .locator('[data-slot=combobox-item-indicator]'),
  ).toBeVisible();
});

test('multiple selection renders removable chips and submits each value', async ({
  page,
}) => {
  await page.goto('/combobox?case=multiple');
  const input = page.getByRole('combobox');
  await expect(page.locator('[data-slot=combobox-chip]')).toHaveText(['Apple']);
  await input.fill('che');
  await page.getByRole('option', { name: 'Cherry' }).click();
  await expect(page.locator('[data-slot=combobox-chip]')).toHaveText([
    'Apple',
    'Cherry',
  ]);
  await input.press('Escape');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.locator('#submitted')).toHaveText('["apple","cherry"]');
  await page.getByRole('button', { name: 'Remove Apple' }).click();
  await expect(page.locator('#value')).toHaveText('["cherry"]');
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(page.locator('#value')).toHaveText('[]');
});

test('canceled selection and opening do not update state or simplified callbacks', async ({
  page,
}) => {
  await page.evaluate(() =>
    window.comboboxFixture.configure({ cancelValue: true }),
  );
  await page.getByRole('combobox').fill('app');
  await page.getByRole('option', { name: 'Apple' }).click();
  expect(await page.evaluate(() => window.comboboxFixture.changes)).toEqual([]);
  expect(await page.evaluate(() => window.comboboxFixture.requests)).toContain(
    'apple',
  );
  await page.getByRole('combobox').press('Escape');
  await expect(page.locator('[data-slot=combobox-popup]')).toHaveCount(0);
  await page.evaluate(() =>
    window.comboboxFixture.configure({ cancelOpen: true }),
  );
  await page.getByRole('button', { name: 'Show options' }).click();
  await expect(page.getByRole('combobox')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('controlled selection waits for the caller; defaultValue works without a controller', async ({
  page,
}) => {
  await page.goto('/combobox?case=fixed');
  await page.getByRole('combobox').fill('app');
  await page.getByRole('option', { name: 'Apple' }).click();
  expect(await page.evaluate(() => window.comboboxFixture.changes)).toEqual([
    'apple',
  ]);
  await expect(page.locator('#value')).toHaveText('null');
  await page.goto('/combobox?case=default');
  await expect(page.getByRole('combobox')).toHaveValue('Zero');
  await page.getByRole('combobox').fill('che');
  await page.getByRole('option', { name: 'Cherry' }).click();
  await expect(page.getByRole('combobox')).toHaveValue('Cherry');
});

test('disabled and readonly controls reject edits', async ({ page }) => {
  const input = page.getByRole('combobox');
  await page.evaluate(() =>
    window.comboboxFixture.configure({ disabled: true }),
  );
  await expect(input).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Show options' }),
  ).toBeDisabled();
  await page.evaluate(() =>
    window.comboboxFixture.configure({ disabled: false, readOnly: true }),
  );
  await expect(input).toHaveAttribute('readonly', '');
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('listbox')).toHaveAttribute(
    'aria-readonly',
    'true',
  );
  await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
  await input.press('Enter');
  await page.getByRole('option', { name: 'Cherry' }).click();
  await expect(input).toHaveValue('');
  await expect(page.locator('#value')).toHaveText('null');
  expect(await page.evaluate(() => window.comboboxFixture.requests)).toEqual(
    [],
  );
  expect(await page.evaluate(() => window.comboboxFixture.changes)).toEqual([]);
  await input.press('Escape');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
});

test('controlled query and external filtering are independent of selection', async ({
  page,
}) => {
  await page.goto('/combobox?case=query');
  await expect(page.getByRole('combobox')).toHaveValue('che');
  await expect(page.locator('#value')).toHaveText('null');
  await page.getByRole('combobox').fill('apple');
  await expect(page.getByRole('combobox')).toHaveValue('che');
  await page.goto('/combobox?case=filtered');
  await page.getByRole('combobox').fill('apple');
  await expect(page.getByRole('option')).toHaveCount(1);
  await expect(page.getByRole('option')).toHaveText('Cherry');
});

test('Escape retains the exiting surface before unmount and reduced motion disables scaling', async ({
  page,
}) => {
  const input = page.getByRole('combobox');
  await input.fill('app');
  const popup = page.locator('[data-slot=combobox-popup]');
  await expect(popup).toBeVisible();
  await expect(popup).toHaveCSS('opacity', '1');
  await input.press('Escape');
  await expect(input).toBeFocused();
  await expect(popup).toHaveAttribute('data-closed', '');
  await expect(popup).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await input.fill('che');
  await expect(popup).toBeVisible();
  await expect(popup).toHaveCSS('transform', 'none');
});

test('popup follows the full input group width and forwards slot props', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Show options' }).click();
  const control = await page
    .locator('[data-slot=combobox-control]')
    .boundingBox();
  const popup = page.locator('[data-slot=combobox-popup]');
  await expect(popup).toHaveCSS('opacity', '1');
  const box = await popup.boundingBox();
  expect(Math.abs(box!.width - control!.width)).toBeLessThan(2);
  await expect(page.getByRole('combobox')).toHaveAttribute('data-open', 'true');
  await expect(page.getByRole('option').first()).toHaveClass(/custom-item/);
});

test('keyboard and pointer highlights move the shared highlight layer', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Show options' }).click();
  const highlight = page.locator(
    '[data-slot=combobox-list] > [data-slot=highlight]',
  );
  // Measure both boxes per poll; the popup itself is still settling.
  const offset = (name: string) => async () => {
    const target = await page.getByRole('option', { name }).boundingBox();
    const layer = await highlight.boundingBox();
    return target && layer ? Math.abs(target.y - layer.y) : Infinity;
  };
  await expect(highlight).toHaveCount(0);
  await page.getByRole('combobox').press('ArrowDown');
  await expect(highlight).toHaveCount(1);
  await expect.poll(offset('Apple')).toBeLessThan(1);
  await hoverListItem(page.getByRole('option', { name: 'Cherry' }));
  await expect.poll(offset('Cherry')).toBeLessThan(1);
  await expect(page.getByRole('option', { name: 'Apple' })).not.toHaveClass(
    /bg-momo-bg-surface-muted/,
  );
});

test('the suffix shows the open-state arrow and empty text keeps a mounted region', async ({
  page,
}) => {
  const suffix = page.locator('[data-slot=combobox-suffix]');
  // The open popup hides outside nodes from the accessibility tree.
  const trigger = page.locator('[data-slot=combobox-trigger]');
  await trigger.click();
  await expect(trigger).toHaveAttribute('data-popup-open', '');
  await expect(suffix).toHaveAttribute('data-action', 'trigger');
  await expect(suffix.locator('[data-slot=icon]')).toHaveCount(1);
  await page.getByRole('combobox').fill('not found');
  await expect(page.locator('[data-slot=combobox-empty]')).toHaveClass(
    /text-momo-fg-muted/,
  );
});

test('the single suffix becomes clear only while a valued control is hovered or focused', async ({
  page,
}) => {
  await page.goto('/combobox?case=default');
  const control = page.locator('[data-slot=combobox-control]');
  const suffix = page.locator('[data-slot=combobox-suffix]');
  const clear = page.getByRole('button', { name: 'Clear selection' });
  const trigger = page.getByRole('button', { name: 'Show options' });
  await expect(suffix).toHaveCount(1);
  await expect(suffix).toHaveAttribute('data-action', 'trigger');
  await expect(clear).toHaveCount(0);

  // The icon node survives the switch, so Icon can morph between shapes.
  await suffix
    .locator('[data-slot=icon]')
    .evaluate((node) => node.setAttribute('data-probe', ''));
  await control.hover();
  await expect(suffix).toHaveAttribute('data-action', 'clear');
  await expect(clear).toBeVisible();
  // Base UI's default "x" text must not render beside the shared icon.
  await expect(clear).toHaveText('');
  await expect(trigger).toHaveCount(0);
  await expect(suffix.locator('[data-slot=icon][data-probe]')).toHaveCount(1);

  await page.mouse.move(0, 0);
  await expect(suffix).toHaveAttribute('data-action', 'trigger');
  await page.getByRole('combobox').focus();
  await expect(suffix).toHaveAttribute('data-action', 'clear');
  await clear.click();
  await expect(page.locator('#value')).toHaveText('null');
  await expect(page.getByRole('combobox')).toBeFocused();
  // Without a value the suffix returns to the arrow even while focused.
  await expect(suffix).toHaveAttribute('data-action', 'trigger');
  await page.getByRole('button', { name: 'Outside' }).click();
  await expect(suffix).toHaveAttribute('data-action', 'trigger');
});

test('readonly and disabled controls keep the arrow even with a value', async ({
  page,
}) => {
  await page.goto('/combobox?case=default');
  const suffix = page.locator('[data-slot=combobox-suffix]');
  await page.evaluate(() =>
    window.comboboxFixture.configure({ readOnly: true }),
  );
  await page.locator('[data-slot=combobox-control]').hover();
  await page.getByRole('combobox').focus();
  await expect(suffix).toHaveAttribute('data-action', 'trigger');
  await page.evaluate(() =>
    window.comboboxFixture.configure({ readOnly: false, disabled: true }),
  );
  await expect(suffix).toHaveAttribute('data-action', 'trigger');
  await expect(
    page.getByRole('button', { name: 'Clear selection' }),
  ).toHaveCount(0);
});

for (const direction of ['ltr', 'rtl'] as const) {
  test(`keeps option columns and font weight stable across selection and hidden indicators in ${direction}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/combobox?case=layout&direction=${direction}`);
    await page.getByRole('button', { name: 'Show options' }).click();
    await expect(page.locator('[data-slot=combobox-popup]')).toHaveCSS(
      'direction',
      direction,
    );
    const measure = () =>
      page.getByRole('option').evaluateAll((nodes) =>
        nodes.map((node) => {
          const item = node.getBoundingClientRect();
          const text = node.querySelector('[data-slot=combobox-item-text]')!;
          const box = text.getBoundingClientRect();
          return {
            left: box.left - item.left,
            right: item.right - box.right,
            width: box.width,
            height: item.height,
            fontWeight: getComputedStyle(text).fontWeight,
          };
        }),
      );
    const before = await measure();
    const start = direction === 'ltr' ? 'left' : 'right';
    for (const box of before)
      expect(box[start]).toBeCloseTo(before[0]![start], 1);
    const team = page.getByRole('option', { name: 'Team workspace Pro' });
    const personal = page.getByRole('option', { name: 'Personal workspace 0' });
    await expect(team).toHaveAttribute('aria-selected', 'false');
    await expect(
      team.locator('[data-slot=combobox-item-icon]'),
    ).toHaveAttribute('aria-hidden', 'true');
    await expect(
      personal.locator('[data-slot=combobox-item-icon]'),
    ).toHaveCount(0);
    await expect(
      personal.locator('[data-slot=combobox-item-extra]'),
    ).toHaveText('0');
    await team.click();
    await expect(team).toHaveAttribute('aria-selected', 'true');
    await expect(
      team.locator('[data-slot=combobox-item-indicator]'),
    ).toBeVisible();
    expect(await measure()).toEqual(before);
    const ordered = await team.evaluate((node, direction) => {
      const boxes = ['icon', 'text', 'extra', 'indicator'].map((name) =>
        node
          .querySelector(`[data-slot=combobox-item-${name}]`)!
          .getBoundingClientRect(),
      );
      return boxes.every(
        (box, index) =>
          index === 0 ||
          (direction === 'ltr'
            ? box.left > boxes[index - 1]!.right
            : box.right < boxes[index - 1]!.left),
      );
    }, direction);
    expect(ordered).toBe(true);
    await team.click();
    await expect(team).toHaveAttribute('aria-selected', 'false');
    expect(await measure()).toEqual(before);
    await page.evaluate(() =>
      window.comboboxFixture.configure({ hideIndicator: true }),
    );
    await expect(
      page.locator('[data-slot=combobox-item-indicator]'),
    ).toHaveCount(0);
    expect(await measure()).toEqual(before);
    await personal.click();
    await expect(personal).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#value')).toHaveText('["personal"]');
    expect(await measure()).toEqual(before);
  });

  test(`truncates long labels and auxiliary content within the viewport in ${direction}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/combobox?case=long&direction=${direction}`);
    await page.getByRole('button', { name: 'Show options' }).click();
    const option = page.getByRole('option');
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expect(
      option.locator('[data-slot=combobox-item-indicator]'),
    ).toBeVisible();
    const result = await option.evaluate((node) => {
      const text = node.querySelector('[data-slot=combobox-item-text]')!;
      const extra = node.querySelector('[data-slot=combobox-item-extra]')!;
      const indicator = node.querySelector(
        '[data-slot=combobox-item-indicator]',
      )!;
      const itemBox = node.getBoundingClientRect();
      const indicatorBox = indicator.getBoundingClientRect();
      const style = getComputedStyle(node);
      const contentWidth =
        itemBox.width -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      return {
        fits: node.scrollWidth <= node.clientWidth,
        textTruncated: text.scrollWidth > text.clientWidth,
        extraTruncated: extra.scrollWidth > extra.clientWidth,
        textOverflow: getComputedStyle(text).textOverflow,
        extraOverflow: getComputedStyle(extra).textOverflow,
        extraRatio: extra.getBoundingClientRect().width / contentWidth,
        indicatorFits:
          indicatorBox.left >= itemBox.left &&
          indicatorBox.right <= itemBox.right,
      };
    });
    expect(result).toMatchObject({
      fits: true,
      textTruncated: true,
      extraTruncated: true,
      textOverflow: 'ellipsis',
      extraOverflow: 'ellipsis',
      indicatorFits: true,
    });
    expect(result.extraRatio).toBeLessThanOrEqual(0.405);
    const popup = await page
      .locator('[data-slot=combobox-popup]')
      .boundingBox();
    expect(popup!.x).toBeGreaterThanOrEqual(0);
    expect(popup!.x + popup!.width).toBeLessThanOrEqual(320);
  });
}

test('custom option content replaces the default cells and retains selection', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/combobox?case=custom');
  await page.getByRole('button', { name: 'Show options' }).click();
  const option = page.getByRole('option', {
    name: 'Custom Team workspace Additional custom content',
  });
  await expect(option.getByTestId('custom-option')).toHaveText(
    'Custom Team workspace Additional custom content',
  );
  for (const name of ['icon', 'text', 'extra'])
    await expect(
      option.locator(`[data-slot=combobox-item-${name}]`),
    ).toHaveCount(0);
  await option.click();
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(
    option.locator('[data-slot=combobox-item-indicator]'),
  ).toBeVisible();
  await expect(page.locator('#value')).toHaveText('["team"]');
  const layout = await option.evaluate((node) => {
    const item = node.getBoundingClientRect();
    const content = node
      .querySelector('[data-testid=custom-option]')!
      .getBoundingClientRect();
    const indicator = node
      .querySelector('[data-slot=combobox-item-indicator]')!
      .getBoundingClientRect();
    return {
      startsBeforeSecondColumn: content.left - item.left < indicator.width,
      endsBeforeIndicator: content.right <= indicator.left,
      sharesRow:
        content.top < indicator.bottom && indicator.top < content.bottom,
      fits: node.scrollWidth <= node.clientWidth,
    };
  });
  expect(layout).toEqual({
    startsBeforeSecondColumn: true,
    endsBeforeIndicator: true,
    sharesRow: true,
    fits: true,
  });
});
