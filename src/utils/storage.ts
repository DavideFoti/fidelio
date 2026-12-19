export type PersistenceStatus = 'persistent' | 'bestEffort' | 'unknown';

export async function persistenceStatus(): Promise<PersistenceStatus> {
  try {
    if (!navigator.storage?.persisted) return 'unknown';
    return (await navigator.storage.persisted()) ? 'persistent' : 'bestEffort';
  } catch {
    return 'unknown';
  }
}

export async function requestPersistence(): Promise<PersistenceStatus> {
  try {
    if (!navigator.storage?.persist) return 'unknown';
    return (await navigator.storage.persist()) ? 'persistent' : 'bestEffort';
  } catch {
    return 'unknown';
  }
}
