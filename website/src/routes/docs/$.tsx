import { createFileRoute } from '@tanstack/react-router';

import { optional } from '@momots/core/cast/optional';

import { DocsContent, loadDocs } from '@/components/docs-page';

export const Route = createFileRoute('/docs/$')({
  component: DocsContent,
  loader: ({ params: { _splat } }) => loadDocs(optional({ splat: _splat })),
});
