import { expect, test } from '../../playwright.fixture';

test('matches whole utility names and escapes CSS identifiers', async ({
  page,
}) => {
  await page.addStyleTag({
    content: [
      '.cv-p-1 { padding-top: 1px }',
      '.cv-p-10 { padding-top: 10px }',
      '.cv-p-1\\.5 { padding-top: 15px }',
      '.cv-p-1-extra { margin-top: 5px }',
      '.cv-p-1宽 { margin-bottom: 8px }',
      '.cv-w-1\\/2 { width: 50% }',
      '.cv\\:h-\\[8px\\] { height: 8px }',
    ].join('\n'),
  });
  const target = await page.evaluate(() =>
    window.designFixture.toVariant('cv-p-1 cv-w-1/2\tcv:h-[8px]'),
  );
  expect(target).toEqual({ paddingTop: '1px', width: '50%', height: '8px' });
});

test('reads inherited values while the probe is attached and then removes it', async ({
  page,
}) => {
  await page.addStyleTag({
    content: '.cv-measure { padding-left: var(--inset); opacity: 0.5 }',
  });
  const result = await page.evaluate(() => {
    const parent = document.createElement('section');
    parent.style.setProperty('--inset', '14px');
    document.body.append(parent);
    const target = window.designFixture.toVariant(
      'cv-measure',
      { opacity: 1 },
      { parent },
    );
    return { target, remaining: parent.childElementCount };
  });
  expect(result).toEqual({
    target: { paddingLeft: '14px', opacity: 1 },
    remaining: 0,
  });
});
