import type { Metadata } from 'next';
import { BRAND_NAME } from '@/lib/product-name';

export const metadata: Metadata = { title: { default: 'Demo completa', template: `%s · ${BRAND_NAME}` } };
export { default } from '@/components/shell/route-layout';
