import type { Metadata } from 'next';
import { BRAND_NAME } from '@/lib/product-name';

// A plain string here would end the root template for the producer page nested under it.
export const metadata: Metadata = { title: { default: 'Demo completa', template: `%s · ${BRAND_NAME}` } };
export { default } from '@/components/shell/route-layout';
