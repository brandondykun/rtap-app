/**
 * The password Sign in hands to Restore, kept in memory only: never in the route's params (they can be logged and
 * restored with the navigation state), never persisted. Restore reads it once on opening and clears it when it is done.
 */
let handed: string | null = null;

export function handOffRestorePassword(password: string): void {
  handed = password;
}

/** The handed-over password, or null when none was (or it was cleared). */
export function restorePassword(): string | null {
  return handed;
}

export function clearRestorePassword(): void {
  handed = null;
}
