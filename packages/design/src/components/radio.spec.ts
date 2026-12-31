import { expect, test } from '../../playwright.fixture';

test('radio options expose their labels and disabled options cannot be submitted', async ({
  page,
}) => {
  await page.evaluate(() => {
    const { h, mount, RadioGroup } = window.designFixture;
    mount(
      h(
        'form',
        null,
        h(RadioGroup<string>, {
          name: 'plan',
          options: [
            { value: 'free', label: 'Free' },
            { value: 'pro', label: h('strong', null, 'Pro'), disabled: true },
            { value: 'team', label: 'T', textValue: 'Team' },
          ],
        }),
      ),
    );
  });
  const free = page.getByRole('radio', { name: 'Free' });
  const pro = page.getByRole('radio', { name: 'Pro' });
  const team = page.getByRole('radio', { name: 'Team' });
  await expect(pro).toBeDisabled();
  await expect(page.locator('input[value="pro"]')).toBeDisabled();
  await free.click();
  await pro.evaluate((node: HTMLButtonElement) => node.click());
  await expect(free).toBeChecked();
  await expect(pro).not.toBeChecked();
  await expect(team).toBeEnabled();
  expect(
    await page.evaluate(() =>
      new FormData(document.querySelector('form')!).get('plan'),
    ),
  ).toBe('free');
});
