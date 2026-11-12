import { PlaceholderScreen } from '@/features/shell/PlaceholderScreen';

export default function LoginScreen() {
  return (
    <PlaceholderScreen
      name="Log in"
      links={[
        { label: 'Create account', href: '/register' },
        { label: 'Forgot password', href: '/forgot-password' },
      ]}
    />
  );
}
