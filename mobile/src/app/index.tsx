import { Redirect, type Href } from 'expo-router';

import { useAuthStore } from '@/store/useAuthStore';

export default function IndexGate() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);

  if (!token || !user) {
    return <Redirect href={'/landing' as Href} />;
  }

  if (user.role === 'patient') {
    return <Redirect href="/(patient)" />;
  }

  return <Redirect href="/(supervisor)" />;
}
