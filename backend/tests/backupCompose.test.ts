import fs from 'fs';
import path from 'path';
import { load } from 'js-yaml';

/**
 * US-21 AC-5 (config half): the new deploy surface this story added, pinned in
 * a NEW file (no merged test is edited). The compose mount the verified copies
 * are written through, the `api` service's untouched mount list, the
 * `.env.example` placeholder, an AC-3-style forbidden-literal re-scan over the
 * three deploy artifacts this story touched, and the runbook's backup content —
 * retention, the integrity check and the restore sequence.
 *
 * The merged `dockerCompose.test.ts` (deep-equal `importer.environment`, the
 * `:/tool-data` `:ro` loop) and `importWrapperScript.test.ts` pass untouched
 * beside this file.
 */

const deployDir = path.join(__dirname, '../../deploy');
const composePath = path.join(deployDir, 'docker-compose.yml');
const envExamplePath = path.join(deployDir, '.env.example');
const runbookPath = path.join(deployDir, 'RUNBOOK.md');

interface ComposeDoc {
  services: Record<string, { volumes?: string[]; environment?: Record<string, string> }>;
}

const doc = load(fs.readFileSync(composePath, 'utf8')) as ComposeDoc;
const api = doc.services.api;
const importer = doc.services.importer;
const composeText = fs.readFileSync(composePath, 'utf8');
const envExample = fs.readFileSync(envExamplePath, 'utf8');
const runbook = fs.readFileSync(runbookPath, 'utf8');

/** The variable the compose side names its host directory with. */
const HOST_VAR = 'ACTIVITY_BACKUP_DIR_HOST';
/** The variable the backup step reads its destination from. */
const PROCESS_VAR = 'ACTIVITY_BACKUP_DIR';
/** The fixed compose contract mount the step writes. */
const MOUNT = '/backup';
/** The step's own copy-name shape, as documented. */
const COPY_NAME = /^activity-\d{8}T\d{6}Z-\d{6,}\.db$/;

/* ------------------------------------------------------------------ *
 * The mount (Design decision 3): rw, importer-only, placeholder source.
 * ------------------------------------------------------------------ */

describe('compose: the importer carries the backup destination mount (AC-5)', () => {
  const backupMounts = (importer.volumes ?? []).filter((mount) => mount.endsWith(`:${MOUNT}`));

  it('mounts the host backup directory at the fixed container path', () => {
    expect(backupMounts).toEqual([`\${${HOST_VAR}}:${MOUNT}`]);
  });

  it('keeps that mount read-write: the step writes it', () => {
    for (const mount of backupMounts) {
      expect(mount.endsWith(':ro')).toBe(false);
      expect(mount).not.toContain(':ro');
    }
  });

  it('names the source purely through the env placeholder mechanism (no host path)', () => {
    for (const mount of backupMounts) {
      const source = mount.slice(0, mount.indexOf(':'));
      expect(/^\$\{[A-Z][A-Z0-9_]*\}$/.test(source)).toBe(true);
      expect(source).toBe(`\${${HOST_VAR}}`);
    }
  });

  it('leaves the api service blind to it - its mount list is the data volume alone', () => {
    expect(api.volumes).toEqual(['activity-data:/data']);
  });

  it('adds no compose environment key: the mount presence is the in-container enable', () => {
    for (const service of [api, importer]) {
      expect(Object.keys(service.environment ?? {})).not.toContain(PROCESS_VAR);
    }
    expect(importer.environment).toEqual({
      ACTIVITY_DB_PATH: '${ACTIVITY_DB_PATH:-/data/activity.db}',
      TASK_RULES_CONFIG_PATH: '${TASK_RULES_CONFIG_PATH:-/app/config/task-rules.json}',
      TZ: '${TZ:-Asia/Singapore}',
    });
  });

  it('declares the mount in the committed compose text too', () => {
    expect(composeText).toContain(`- \${${HOST_VAR}}:${MOUNT}`);
  });
});

/* ------------------------------------------------------------------ *
 * .env.example: required host directory, documented process-side override.
 * ------------------------------------------------------------------ */

describe('.env.example: the new variables (AC-5)', () => {
  it('carries the host backup directory as a fake-but-obvious placeholder', () => {
    const match = envExample.match(new RegExp(`^${HOST_VAR}=(\\S*)$`, 'm'));
    expect(match).not.toBeNull();
    expect(match?.[1].toLowerCase()).toContain('replace-me');
  });

  it('documents the process-side destination override as NOT a compose value', () => {
    expect(envExample).toMatch(new RegExp(`^#.*${PROCESS_VAR}`, 'm'));
    expect(envExample).toMatch(/not a compose value/i);
    // ...while the compose side stays a real, required entry.
    expect(envExample).toMatch(new RegExp(`^${HOST_VAR}=`, 'm'));
  });

  it('names the fixed container path it mounts at, and the outside-the-volume rule', () => {
    expect(envExample).toContain(MOUNT);
    expect(envExample.toLowerCase()).toContain('outside');
    expect(envExample.toLowerCase()).toContain('activity-data');
  });
});

/* ------------------------------------------------------------------ *
 * AC-3-style forbidden-literal re-scan over the artifacts this story touched.
 * ------------------------------------------------------------------ */

const scannedArtifacts: Array<[string, string]> = [
  ['docker-compose.yml', composeText],
  ['.env.example', envExample],
  ['RUNBOOK.md', runbook],
];

/** Hostnames accepted beyond ${...} placeholders: RFC 2606 + loopback. */
const DOC_DOMAINS = ['example.com', 'example.org', 'example.net', 'invalid'];

describe('deploy artifacts: forbidden-literal re-scan (AC-3 rule, AC-5)', () => {
  it.each(scannedArtifacts)('%s contains no absolute host path', (_name, text) => {
    for (const pattern of [
      '/home/',
      '/root/',
      '/Users/',
      '/var/lib/docker',
      '/opt/',
      '/mnt/',
      '/srv/',
      '/private/',
    ]) {
      expect({ _name, pattern, found: text.includes(pattern) }).toEqual({
        _name,
        pattern,
        found: false,
      });
    }
  });

  it.each(scannedArtifacts)('%s contains nothing credential-shaped', (_name, text) => {
    expect(
      /\b(token|secret|passwor[dt]|api[_-]?key|bearer)\b\s*[:=]\s*[^\s$]/i.test(text),
    ).toBe(false);
    expect(/BEGIN [A-Z ]*PRIVATE KEY/.test(text)).toBe(false);
    expect(/[A-Za-z0-9+/]{40,}={0,2}/.test(text)).toBe(false);
  });

  it.each(scannedArtifacts)(
    '%s uses only placeholder, loopback or RFC 2606 hostnames in URLs',
    (_name, text) => {
      const urlTokens = text.match(/https?:\/\/[^\s`'"]+/g) ?? [];
      for (const token of urlTokens) {
        const host = token
          .replace(/^https?:\/\//, '')
          .split(/[/?#\s]/)[0]
          .replace(/:\d+$/, '');
        const ok =
          host.includes('${') ||
          host === '127.0.0.1' ||
          host === 'localhost' ||
          host.startsWith('127.0.0.1:') ||
          host.startsWith('localhost:') ||
          DOC_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
        expect({ _name, token, ok }).toEqual({ _name, token, ok: true });
      }
    },
  );

  it('names the tool vendors nowhere (the aliased-name rule)', () => {
    const vendorNames = [
      'claude',
      'gemini',
      'copilot',
      'chatgpt',
      'cursor',
      'windsurf',
      'aider',
      'cline',
      'continue',
      'codex',
      'anthropic',
      'openai',
    ];
    for (const [name, text] of scannedArtifacts) {
      for (const vendor of vendorNames) {
        expect({ name, vendor, hit: new RegExp(`\\b${vendor}\\b`, 'i').test(text) }).toEqual({
          name,
          vendor,
          hit: false,
        });
      }
    }
  });
});

/* ------------------------------------------------------------------ *
 * Runbook content pins (AC-5's documented half).
 * ------------------------------------------------------------------ */

describe('RUNBOOK: the activity database backups section (AC-5)', () => {
  it('documents both destination variables and the outside-the-volume rule', () => {
    expect(runbook).toContain(HOST_VAR);
    expect(runbook).toContain(PROCESS_VAR);
    expect(runbook).toContain(MOUNT);
    expect(runbook.toLowerCase()).toContain('outside');
    expect(runbook.toLowerCase()).toContain('activity-data');
    // The host directory arrives via the owner's variable, never a literal.
    expect(runbook).toContain(`$${HOST_VAR}`);
  });

  it('states the seven-copy retention and the own-files-only pruning rule', () => {
    expect(runbook).toContain('seven');
    expect(runbook).toMatch(/retention/i);
    expect(runbook).toMatch(/seven newest/i);
    // Pruning scope: only the step's own names.
    expect(runbook).toMatch(/never deleted/i);
    expect(runbook).toMatch(/activity-<UTC date-time>-<run id>\.db/);
    // A worked example copy name, in the step's own name shape.
    const example = runbook.match(/activity-\d{8}T\d{6}Z-\d{6}\.db/)?.[0] ?? '';
    expect(example).not.toBe('');
    expect(example).toMatch(COPY_NAME);
  });

  it('documents the integrity check the copy was written and verified with', () => {
    expect(runbook).toMatch(/PRAGMA integrity_check;/);
    expect(runbook).toMatch(/sqlite3 /);
    expect(runbook).toMatch(/\bok\b/);
  });

  it('documents the restore step in order: stop, restore over the live file, restart api, verify', () => {
    // Scoped to the section this story added, so an earlier mention of
    // GET /activity elsewhere in the runbook cannot satisfy the order.
    const start = runbook.indexOf('## Activity database backups');
    expect(start).toBeGreaterThan(-1);
    const rest = runbook.slice(start);
    const end = rest.indexOf('\n## Environment variables');
    expect(end).toBeGreaterThan(-1);
    const section = rest.slice(0, end);

    const stopAt = section.search(/docker compose run --rm importer/);
    const restoreAt = section.search(/cp \/backup\/<chosen>\.db \/data\/activity\.db/);
    const sidecarsAt = section.search(/rm -f \/data\/activity\.db-wal \/data\/activity\.db-shm/);
    const restartAt = section.search(/docker compose restart api/);
    const verifyAt = section.search(/GET \/activity/);
    const tailAt = section.search(/SELECT id, started_at, status FROM import_run ORDER BY id DESC LIMIT 5/);
    for (const [label, index] of [
      ['stop the importer', stopAt],
      ['restore over the live file', restoreAt],
      ['clear the sidecars', sidecarsAt],
      ['restart the api', restartAt],
      ['verify GET /activity', verifyAt],
      ['the import_run tail', tailAt],
    ] as Array<[string, number]>) {
      expect({ label, present: index > -1 }).toEqual({ label, present: true });
    }
    expect(restoreAt).toBeGreaterThan(stopAt);
    expect(sidecarsAt).toBeGreaterThan(restoreAt);
    expect(restartAt).toBeGreaterThan(sidecarsAt);
    expect(verifyAt).toBeGreaterThan(restartAt);
    expect(tailAt).toBeGreaterThan(verifyAt);
  });

  it('pins the failure-signal surface it documents: the counter and the kind enum', () => {
    expect(runbook).toContain('backups_failed=<n>');
    expect(runbook).toContain(`backup_failure=${PROCESS_VAR}:<kind>`);
    for (const kind of [
      'destination_missing',
      'destination_unwritable',
      'integrity_failed',
      'backup_error',
    ]) {
      expect(runbook).toContain(kind);
    }
  });

  it('carries the env-table rows for both new variables', () => {
    const tableRows = runbook.split('\n').filter((line) => /^\|\s*`?(ACTIVITY_BACKUP_DIR_HOST|ACTIVITY_BACKUP_DIR)`?\s*\|/.test(line));
    expect(tableRows.some((line) => line.includes(HOST_VAR))).toBe(true);
    expect(tableRows.some((line) => line.includes(PROCESS_VAR))).toBe(true);
    expect(tableRows).toHaveLength(2);
  });
});
