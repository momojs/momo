import { expect, test } from '../../playwright.fixture';

test('a completed thumb tap calls onTap and an outside release calls onTapCancel', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { h, mount, Switch } = window.designFixture;
    const events: string[] = [];
    function record(event: string) {
      events.push(event);
      document.body.dataset.gestures = events.join(',');
    }
    mount(
      h(Switch, {
        onTap: () => record('tap'),
        onTapCancel: () => record('cancel'),
      }),
    );
  });
  const thumb = page.locator('[data-slot="switch-thumb"]');
  await thumb.click();
  await expect(page.getByRole('switch')).toBeChecked();
  await expect(page.locator('body')).toHaveAttribute('data-gestures', 'tap');
  await thumb.hover();
  await page.mouse.down();
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await expect(page.locator('body')).toHaveAttribute(
    'data-gestures',
    'tap,cancel',
  );
});
