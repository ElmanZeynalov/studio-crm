import { isAuthenticated } from '@/lib/auth';
import { AppShell } from '@/components/AppShell';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const authed = await isAuthenticated();
  return <AppShell initialAuthenticated={authed} />;
}
