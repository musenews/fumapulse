import { source } from '@/lib/source';
import { createFromSource } from 'fumadocs-core/search/server';

export const revalidate = false;

export const { staticGET: GET } = createFromSource(source, {
  language: 'multilingual',
  buildIndex(page) {
    const category = page.data.category;
    const tags = page.data.tags ?? [];
    const metadataText = [
      page.data.description,
      category,
      page.data.sourceName,
      ...tags,
    ]
      .filter(Boolean)
      .join(' ');

    const baseStructured = page.data.structuredData;
    const structuredData = {
      ...baseStructured,
      contents: [
        ...baseStructured.contents,
        ...(metadataText
          ? [
              {
                heading: undefined,
                content: metadataText,
              },
            ]
          : []),
      ],
    };

    return {
      id: page.url,
      url: page.url,
      title: page.data.title,
      description: page.data.description,
      structuredData,
      tag: Array.from(new Set([category, ...tags])),
    };
  },
});
