import { Redirect } from 'expo-router';

import { useAuth } from '@/features/auth/AuthProvider';

export default function Index() {
  const auth = useAuth();

  if (auth.status === 'loading') {
    return null;
  }
  return <Redirect href={auth.status === 'authenticated' ? '/trips' : '/login'} />;
}
