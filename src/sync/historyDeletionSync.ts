/** True when a history row must stay gone after local deletion or a remote tombstone. */
export function shouldDropSyncedHistory(
  id: string,
  locallyDeleted: string[],
  remoteDeletedAt?: string | null,
): boolean {
  return locallyDeleted.includes(id) || !!remoteDeletedAt;
}
