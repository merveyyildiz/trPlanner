import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { UserDto } from '@trplanner/shared';

const ACCESS_KEY = 'auth.accessToken';
const REFRESH_KEY = 'auth.refreshToken';
const USER_KEY = 'auth.user';

// expo-secure-store has no web implementation; the in-memory map keeps web dev usable.
// Production targets are native only, where the Keychain/Keystore is always used.
const memory = new Map<string, string>();

async function read(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return memory.get(key) ?? null;
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function write(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    memory.set(key, value);
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    // A failed write means the session will not survive a restart; the in-session flow still works.
  }
}

async function remove(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    memory.delete(key);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Nothing useful to do; the key is either absent or the keystore is unavailable.
  }
}

export function getAccessToken(): Promise<string | null> {
  return read(ACCESS_KEY);
}

export function setAccessToken(token: string): Promise<void> {
  return write(ACCESS_KEY, token);
}

export function getRefreshToken(): Promise<string | null> {
  return read(REFRESH_KEY);
}

export function setRefreshToken(token: string): Promise<void> {
  return write(REFRESH_KEY, token);
}

export async function getCachedUser(): Promise<UserDto | null> {
  const raw = await read(USER_KEY);
  if (raw === null) {
    return null;
  }
  try {
    const parsed = UserDto.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function setCachedUser(user: UserDto): Promise<void> {
  return write(USER_KEY, JSON.stringify(user));
}

export async function clearAll(): Promise<void> {
  await Promise.all([remove(ACCESS_KEY), remove(REFRESH_KEY), remove(USER_KEY)]);
}
