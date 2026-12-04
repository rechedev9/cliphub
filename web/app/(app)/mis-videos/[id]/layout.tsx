import type { Metadata } from 'next';
import { BRAND_NAME } from '@/lib/product-name';

// Re-declare the suffix: a string title here would end the template for the publish page.
export const metadata: Metadata = { title: { default: 'Vídeo', template: `%s · ${BRAND_NAME}` } };
export { default } from '@/components/shell/route-layout';
