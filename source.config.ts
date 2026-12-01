import { defineConfig, defineDocs } from 'fumadocs-mdx/config';
import { pageSchema } from 'fumadocs-core/source/schema';
import { z } from 'zod';

const newsFrontmatterSchema = pageSchema.extend({
  title: z.string(),
  description: z.string(),
  date: z.string(),
  category: z.string(),
  tags: z.array(z.string()),
  readingTime: z.string(),
  sourceUrl: z.string().url(),
  sourceName: z.string(),
  featured: z.boolean().optional().default(false),
});

export const news = defineDocs({
  dir: 'content/news',
  docs: {
    schema: newsFrontmatterSchema,
    postprocess: {
      includeProcessedMarkdown: true,
    },
  },
});

export default defineConfig();
