import type { Metadata } from 'next';
import { BRAND_NAME } from '@/lib/product-name';

export const metadata: Metadata = { title: { default: 'Jugadores', template: `%s · ${BRAND_NAME}` } };
export { default } from '@/components/shell/route-layout';
