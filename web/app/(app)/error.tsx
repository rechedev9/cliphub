'use client';

import type { ReactElement } from 'react';
import { RouteError, type RouteErrorProps } from '@/components/errors/route-error';

export default function AppError(props: RouteErrorProps): ReactElement {
  return <RouteError {...props} />;
}
