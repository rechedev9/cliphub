import { redirect } from 'next/navigation';
import { RETIRED_ROUTES } from '@/lib/nav';

export default function IdeasPage(): never {
  redirect(RETIRED_ROUTES['/ideas']);
}
