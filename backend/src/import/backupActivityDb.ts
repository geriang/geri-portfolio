import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

/**
 * US-21 (FR-12, NFR-13): the verified-copy step for `activity.db`.
 *
 * One step per successful import run, called by the import CLI's entry layer
 * AFTER `runImport` has committed and closed its Unit of Work — never from
 * inside it. The live database is opened READ-ONLY and copied through
 * SQLite's own online-backup API (`db.backup()`, the `sqlite3_backup_init`
 * route), never with a raw file copy of a live WAL database. The copy then
 * has to open read-only and answer `PRAGMA integrity_check` with exactly
 * `ok` before it counts towards retention; a copy that fails the gate is
 * unlinked, so retention only ever holds verified copies.
 *
 * Retention: at most `BACKUP_RETENTION` copies the STEP ITSELF created — the
 * names matching `BACKUP_NAME_PATTERN` under the destination. Foreign names
 * are never deleted, listed for pruning, or counted. Pruning deletes oldest
 * first and never removes the newest copy while the count is ≤ 7.
 *
 * Failure contract (NFR-5, NFR-12): the step NEVER throws and never creates
 * the destination directory. Its outcome names the destination VARIABLE and
 * the failure KIND only — never a path, never a path component, never the
 * reason string the operating system supplied.
 */

/** Process-side destination variable (the override for tests and host runs). */
export const BACKUP_DESTINATION_ENV = 'ACTIVITY_BACKUP_DIR';

/**
 * The fixed compose contract mount: the importer's in-container destination,
 * which exists precisely when compose has mounted the owner's host directory
 * (named in the git-ignored env file) there.
 */
export const COMPOSE_BACKUP_MOUNT_PATH = '/backup';

/** Copy name parts — together they are what the step recognises as its own. */
export const BACKUP_FILE_PREFIX = 'activity-';
export const BACKUP_FILE_SUFFIX = '.db';

/** NFR-13: at most the seven newest copies the step created itself. */
export const BACKUP_RETENTION = 7;

/**
 * Own-file pattern: `activity-<UTC-stamp>-<run id>.db`. The stamp is
 * fixed-width zero-padded UTC digits, so plain lexicographic name order IS
 * chronological order; the width-6 zero-padded run id breaks same-second
 * ties (and the pattern tolerates ids beyond that width).
 */
export const BACKUP_NAME_PATTERN = /^activity-\d{8}T\d{6}Z-\d{6,}\.db$/;

/** The run-id pad width inside the settled name (a same-second tie-breaker). */
const RUN_ID_PAD_WIDTH = 6;

/** How the copy failed, as a fixed enum: the outcome carries this, nothing else. */
export type BackupFailureKind =
  | 'destination_missing'
  | 'destination_unwritable'
  | 'integrity_failed'
  | 'backup_error';

export type BackupOutcome =
  | { ok: true; fileName: string }
  | { ok: false; kind: BackupFailureKind };

export interface ResolveBackupDestinationOptions {
  /** Highest precedence: an explicit destination (tests, direct callers). */
  destinationDir?: string;
  /** Default: `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Default: exists and is a directory. Probes the compose contract mount. */
  mountProbe?: (candidate: string) => boolean;
}

/** The compose-mount probe: the mount exists exactly when it was mounted. */
function mountIsPresent(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Where the verified copies go. Precedence: explicit `destinationDir` option >
 * a non-empty `ACTIVITY_BACKUP_DIR` > the compose contract mount when it is
 * present as a directory > `undefined` — the feature is NOT CONFIGURED (a host,
 * dev or test run without a destination), which is not a failure: the caller
 * then does nothing and the summary line stays byte-identical. An empty string
 * counts as unset at both env levels.
 */
export function resolveBackupDestination(
  options: ResolveBackupDestinationOptions = {},
): string | undefined {
  const explicit = options.destinationDir;
  if (explicit !== undefined && explicit !== '') {
    return explicit;
  }
  const env = options.env ?? process.env;
  const fromEnv = env[BACKUP_DESTINATION_ENV];
  if (fromEnv !== undefined && fromEnv !== '') {
    return fromEnv;
  }
  const probe = options.mountProbe ?? mountIsPresent;
  if (probe(COMPOSE_BACKUP_MOUNT_PATH)) {
    return COMPOSE_BACKUP_MOUNT_PATH;
  }
  return undefined;
}

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

/**
 * The settled copy name: `activity-YYYYMMDDTHHmmssZ-<run id>.db`, stamped from
 * the caller's instant rendered in UTC (fixed width, so name order equals
 * chronological order) and the strictly increasing `import_run.id`.
 */
export function backupCopyName(runId: number, when: Date): string {
  const stamp =
    `${pad(when.getUTCFullYear(), 4)}${pad(when.getUTCMonth() + 1, 2)}${pad(when.getUTCDate(), 2)}` +
    `T${pad(when.getUTCHours(), 2)}${pad(when.getUTCMinutes(), 2)}${pad(when.getUTCSeconds(), 2)}Z`;
  return `${BACKUP_FILE_PREFIX}${stamp}-${String(runId).padStart(RUN_ID_PAD_WIDTH, '0')}${BACKUP_FILE_SUFFIX}`;
}

export interface BackupStepOptions {
  /** The committed live database — always opened READ-ONLY. */
  activityDbPath: string;
  /** Precedence into `resolveBackupDestination`; `undefined` means "not configured". */
  destinationDir?: string;
  /** The `import_run.id` of the just-committed run (unique, strictly increasing). */
  runId: number;
  /** Name stamp only; the import CLI passes the run's `finishedAt`. */
  now?: () => Date;
  /** Documented seam at the commit↔backup boundary (the AC-4(i) fault injection). */
  beforeBackup?: () => void;
}

/** Map a destination-probe errno onto the fixed kind enum (NFR-5: kinds, not paths). */
function kindOfProbeError(err: unknown): BackupFailureKind {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOENT') {
    return 'destination_missing';
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS' || code === 'ENOTDIR') {
    return 'destination_unwritable';
  }
  return 'backup_error';
}

/** Remove a file the step owns, quietly: cleanup must never create a failure. */
function removeQuietly(target: string): void {
  try {
    fs.rmSync(target, { force: true });
  } catch {
    // nothing to report: the outcome is the only channel, and it carries kinds.
  }
}

/**
 * Remove a copy AND the `-wal`/`-shm` sidecars that opening it created (a
 * read-only connection cannot delete them on close). Only ever called with
 * the step's own copy name, so the three files are all files the step itself
 * created under the destination: this is not pruning, it keeps the
 * destination holding exactly the dated copies, one file each.
 */
function removeCopyQuietly(copyPath: string): void {
  if (!BACKUP_NAME_PATTERN.test(path.basename(copyPath))) {
    return; // never touch a name the step did not create
  }
  for (const target of [copyPath, `${copyPath}-wal`, `${copyPath}-shm`]) {
    removeQuietly(target);
  }
}

/** Keep only the copy itself: the read-only opens leave sidecars behind. */
function removeSidecarsQuietly(copyPath: string): void {
  if (!BACKUP_NAME_PATTERN.test(path.basename(copyPath))) {
    return;
  }
  for (const target of [`${copyPath}-wal`, `${copyPath}-shm`]) {
    removeQuietly(target);
  }
}

function isRegularFile(target: string): boolean {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

/** The step's own copies under `destination`, oldest (lexicographically) first. */
function ownCopies(destination: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(destination);
  } catch {
    return [];
  }
  return names
    .filter((name) => BACKUP_NAME_PATTERN.test(name))
    .filter((name) => isRegularFile(path.join(destination, name)))
    .sort();
}

/**
 * Keep the newest `BACKUP_RETENTION` own copies: unlink from the front of the
 * ascending name list while the count exceeds retention. Foreign names are not
 * in the list, so they are never deleted nor counted; at ≤ 7 nothing goes, so
 * the newest copy can never be pruned away.
 */
function pruneToRetention(destination: string): void {
  const copies = ownCopies(destination);
  const excess = copies.length - BACKUP_RETENTION;
  for (const name of copies.slice(0, excess > 0 ? excess : 0)) {
    removeQuietly(path.join(destination, name));
  }
}

/**
 * The gate a copy must pass to count: it opens read-only AND `integrity_check`
 * answers exactly `ok`. A copy that will not open failed the gate too.
 * `undefined` = passed.
 */
function integrityGate(copyPath: string): BackupFailureKind | undefined {
  let copy: Database.Database | undefined;
  try {
    copy = new Database(copyPath, { readonly: true });
    const verdict = copy.pragma('integrity_check', { simple: true });
    return verdict === 'ok' ? undefined : 'integrity_failed';
  } catch {
    return 'integrity_failed';
  } finally {
    if (copy !== undefined) {
      try {
        copy.close();
      } catch {
        // an already-closed handle has nothing left to report.
      }
    }
  }
}

/**
 * Write one verified copy of `activityDbPath` under the configured destination
 * and apply retention. Returns `undefined` when no destination is configured
 * (the feature is off: no copy, no signal), otherwise the outcome.
 *
 * NEVER throws: every arm, including an unexpected one after a partial copy
 * exists, returns a `BackupOutcome` naming the kind only.
 */
export async function runBackupStep(
  options: BackupStepOptions,
): Promise<BackupOutcome | undefined> {
  const destination = resolveBackupDestination({ destinationDir: options.destinationDir });
  if (destination === undefined) {
    return undefined; // not configured: no copy, no signal, line unchanged
  }
  const now = options.now ?? (() => new Date());
  const stamp = now();
  const fileName = backupCopyName(options.runId, stamp);
  const copyPath = path.join(destination, fileName);
  try {
    // The documented commit↔backup seam: a fault injected here is a
    // destination that went away after the import committed.
    if (options.beforeBackup !== undefined) {
      options.beforeBackup();
    }
    // The destination must already exist and be writable; the step never
    // creates it, so a missing root is a reported kind and never a mkdir.
    fs.accessSync(destination, fs.constants.W_OK);

    const source = new Database(options.activityDbPath, { readonly: true });
    try {
      await source.backup(copyPath);
    } finally {
      source.close();
    }

    const gate = integrityGate(copyPath);
    if (gate !== undefined) {
      // Retention keeps verified copies only.
      removeCopyQuietly(copyPath);
      return { ok: false, kind: gate };
    }
    // The verified copy stays as ONE file: the sidecars the gate's own
    // read-only open created go back the way they came.
    removeSidecarsQuietly(copyPath);
    pruneToRetention(destination);
    return { ok: true, fileName };
  } catch (err) {
    if (isRegularFile(copyPath)) {
      removeCopyQuietly(copyPath); // a partial copy is the step's own name
    }
    const probeKind = kindOfProbeError(err);
    return { ok: false, kind: probeKind };
  }
}
