import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '../theme';
import { Text } from './Text';

export type ToastOptions = {
  message: string;
  /** Label and handler of one optional action, e.g. `Geri al`. */
  action?: { label: string; onPress: () => void };
  /** Milliseconds on screen. Defaults to 3 s, or 5 s when there is an action to reach. */
  durationMs?: number;
};

type ToastApi = {
  show: (options: ToastOptions) => void;
  dismiss: () => void;
};

const ToastContext = createContext<ToastApi | null>(null);

const DEFAULT_MS = 3000;
const ACTION_MS = 5000;
const SCREEN_READER_ACTION_MS = 10000;
// Sits above the tab bar so it never covers the primary navigation.
const BOTTOM_OFFSET = 96;

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (api === null) {
    throw new Error('useToast must be used inside <ToastProvider>');
  }
  return api;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const show = useCallback(
    (options: ToastOptions) => {
      clearTimer();
      setToast(options);
      // Screen readers do not re-read a changed text node on their own.
      void AccessibilityInfo.announceForAccessibility(options.message);
      const baseMs = options.durationMs ?? (options.action !== undefined ? ACTION_MS : DEFAULT_MS);
      const start = (ms: number): void => {
        timer.current = setTimeout(() => setToast(null), ms);
      };
      start(baseMs);
      if (options.action !== undefined && options.durationMs === undefined) {
        // A screen-reader user needs longer to find and activate the action.
        const handle = timer.current;
        void Promise.resolve(AccessibilityInfo.isScreenReaderEnabled?.())
          .then((enabled) => {
            if (enabled === true && timer.current === handle) {
              clearTimer();
              start(SCREEN_READER_ACTION_MS);
            }
          })
          .catch(() => undefined);
      }
    },
    [clearTimer],
  );

  useEffect(() => clearTimer, [clearTimer]);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast !== null ? (
        <View pointerEvents="box-none" style={[styles.host, { bottom: BOTTOM_OFFSET }]}>
          <View
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[
              styles.toast,
              {
                backgroundColor: theme.color.text,
                borderRadius: theme.radius.lg,
                paddingLeft: theme.space.lg,
                gap: theme.space.sm,
                ...theme.elevation.lg,
              },
            ]}
          >
            <Text variant="bodyMedium" style={[styles.message, { color: theme.color.bg }]}>
              {toast.message}
            </Text>
            {toast.action !== undefined ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={toast.action.label}
                hitSlop={4}
                onPress={() => {
                  const handler = toast.action?.onPress;
                  dismiss();
                  handler?.();
                }}
                style={[styles.action, { minHeight: theme.minTouchTarget }]}
              >
                <Text variant="labelLarge" style={{ color: theme.color.accentDecor }}>
                  {toast.action.label}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 1000,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    maxWidth: 480,
  },
  message: {
    flexShrink: 1,
    paddingVertical: 12,
  },
  action: {
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
});
