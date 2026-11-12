import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

type Transaction = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0];

// Repositories accept either the pool or an open transaction so services control atomicity.
export type Db = PostgresJsDatabase | Transaction;
