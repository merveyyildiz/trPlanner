import { Component, useEffect, useState, type ReactNode } from 'react';
import { SQLiteProvider, useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';

import { useAuth } from '@/features/auth/AuthProvider';
import { DocumentStoreProvider } from '@/features/documents/DocumentStoreProvider';
import { ensureDatabaseOwner } from '@/features/trips/sync-meta-repository';
import { ErrorState, Skeleton } from '@/ui';

import { initializeDatabase } from './schema';

class DatabaseErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <ErrorState title="Veritabanı başlatılamadı" message={this.state.error.message} />;
    }
    return this.props.children;
  }
}

export function useDb(): SQLiteDatabase {
  return useSQLiteContext();
}

// The device database is shared by whoever signs in. Before any screen reads it, make sure the
// rows belong to the current user; otherwise the previous account's trips would be visible.
function OwnerGate({ children }: { children: ReactNode }) {
  const db = useDb();
  const auth = useAuth();
  const userId = auth.status === 'authenticated' ? auth.user.id : null;
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (userId === null) {
      return;
    }
    let cancelled = false;
    ensureDatabaseOwner(db, userId)
      .then(() => {
        if (!cancelled) {
          setReadyFor(userId);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [db, userId]);

  if (failed) {
    return (
      <ErrorState
        title="Veriler açılamadı"
        message="Cihazdaki seyahat verileri hazırlanırken bir sorun oluştu. Uygulamayı yeniden başlatmayı dene."
      />
    );
  }
  if (userId === null || readyFor !== userId) {
    return <Skeleton shape="rect" height={120} />;
  }
  return <>{children}</>;
}

export function DatabaseProvider({ children }: { children: ReactNode }) {
  return (
    <DatabaseErrorBoundary>
      <SQLiteProvider databaseName="trplanner.db" onInit={initializeDatabase}>
        <OwnerGate>
          <DocumentStoreProvider>{children}</DocumentStoreProvider>
        </OwnerGate>
      </SQLiteProvider>
    </DatabaseErrorBoundary>
  );
}
