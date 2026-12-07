import { AsyncLocalStorage } from "node:async_hooks";
import type { Db } from "./types";

/**
 * While a transaction is open, `getDb()` must return the transaction's handle
 * rather than the pool, otherwise helpers called from inside a transaction
 * (audit, notify, ledger) would write outside it — and on libSQL would fight the
 * open write transaction for the lock.
 */
export const dbScope = new AsyncLocalStorage<Db>();
