import type { Metadata } from 'next';
import { BRAND_NAME } from '@/lib/product-name';

// A plain string here ends the root template for the publish page nested under it.
export const metadata: Metadata = { title: { default: 'Mis vídeos', template: `%s · ${BRAND_NAME}` } };
export { default } from '@/components/shell/route-layout';
