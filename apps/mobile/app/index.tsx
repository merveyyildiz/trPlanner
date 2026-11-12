import { Redirect } from 'expo-router';

// Auth is not implemented yet (later phase); everyone lands in the app stack.
export default function Index() {
  return <Redirect href="/trips" />;
}
