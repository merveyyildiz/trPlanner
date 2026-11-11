import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, ActivityIndicator } from 'react-native';
import { APP_NAME, API_VERSION } from '@trplanner/shared';

type HealthStatus = 'loading' | 'ok' | 'error';

export default function HomeScreen() {
  const [health, setHealth] = useState<HealthStatus>('loading');
  const [detail, setDetail] = useState('');

  useEffect(() => {
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3000';

    fetch(`${API_URL}/${API_VERSION}/health`)
      .then((res) => res.json())
      .then((data: { status: string; db: string }) => {
        setHealth(data.status === 'ok' ? 'ok' : 'error');
        setDetail(`API: ${data.status}, DB: ${data.db}`);
      })
      .catch((err: Error) => {
        setHealth('error');
        setDetail(err.message);
      });
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{APP_NAME}</Text>
      <Text style={styles.subtitle}>Phase 0 — Placeholder</Text>
      <View style={styles.statusRow}>
        {health === 'loading' ? (
          <ActivityIndicator />
        ) : (
          <View style={[styles.dot, health === 'ok' ? styles.dotOk : styles.dotError]} />
        )}
        <Text style={styles.statusText}>{health === 'loading' ? 'Checking API...' : detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#fff',
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#666',
    marginBottom: 32,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  dotOk: {
    backgroundColor: '#22c55e',
  },
  dotError: {
    backgroundColor: '#ef4444',
  },
  statusText: {
    fontSize: 14,
    color: '#333',
  },
});
