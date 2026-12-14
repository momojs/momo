import { createFileRoute } from '@tanstack/react-router';

import { optional } from '@momots/core/cast/optional';

import { DocsContent, loadDocs } from '@/components/docs-page';

export const Route = createFileRoute('/$lang/docs/$')({
  component: DocsContent,
  loader: ({ params: { _splat, lang } }) =>
    loadDocs(optional({ lang, splat: _splat })),
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.title ?? 'Documentation'} · momo` },
      { name: 'description', content: loaderData?.description },
    ],
  }),
});
