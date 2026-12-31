import { expect, test } from '../../playwright.fixture';

test('keyboard increments start at min and never overshoot the endpoints', async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const { h, mount, Slider, slot, key } = window.designFixture;
    const changes: number[] = [];
    mount(
      h(Slider, {
        label: 'Count',
        min: 1,
        max: 5,
        step: 2,
        onValueChange: (value) => changes.push(value),
      }),
    );
    const track = slot('elastic-slider-track');
    for (const name of ['ArrowRight', 'Home', 'ArrowLeft', 'End', 'ArrowUp'])
      key(track, name);
    return { changes, current: track.getAttribute('aria-valuenow') };
  });
  expect(result).toEqual({ changes: [3, 1, 5], current: '5' });
});

test('preserves fractional offsets and the shorter final step', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { h, mount, Slider } = window.designFixture;
    mount(h(Slider, { label: 'Offset', min: -0.05, max: 0.26, step: 0.1 }));
  });
  const slider = page.getByRole('slider');
  await expect(
    slider.locator('[data-slot="elastic-slider-hash-marks"] > div'),
  ).toHaveCount(3);
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '0.05');
  await slider.press('Shift+ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '0.26');
  await slider.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuenow', '0.25');
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '0.26');
});

test('clicks and drags use the same offset steps and clamp to the range', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { h, mount, Slider } = window.designFixture;
    mount(h(Slider, { label: 'Count', min: 1, max: 5, step: 2 }));
  });
  const slider = page.getByRole('slider');
  await slider.click();
  await expect(slider).toHaveAttribute('aria-valuenow', '3');
  const { x, y, width, height } = (await slider.boundingBox())!;
  const center = y + height / 2;
  await page.mouse.down();
  await page.mouse.move(x - 8, center);
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  await page.mouse.move(x + width / 2, center);
  await expect(slider).toHaveAttribute('aria-valuenow', '3');
  await page.mouse.move(x + width + 8, center);
  await page.mouse.up();
  await expect(slider).toHaveAttribute('aria-valuenow', '5');
});
