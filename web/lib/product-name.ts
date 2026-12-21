import { currentEdition, type Edition } from './edition-routes.ts';

export const PRODUCT_NAME = 'Fragor Studio';

export function brandName(edition: Edition = currentEdition()): string {
  return edition === 'web' ? 'ClipHub' : PRODUCT_NAME;
}

export const BRAND_NAME = brandName();
