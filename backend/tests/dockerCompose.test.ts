import fs from 'fs';
import path from 'path';
import { load } from 'js-yaml';

/**
 * US-13 AC-1/AC-2/AC-3 (+ config halves of AC-4/AC-6): static contract test
 * for the deploy artifacts. Parses deploy/docker-compose.yml with a
 * dev-dependency YAML parser and scans the Dockerfile and deploy/.env.example
 * for forbidden literal material. No Docker, no network: the image itself is
 * proven by the owner's host run (AC-8).
 */

const composePath = path.join(__dirname, '../../deploy/docker-compose.yml');
const dockerfilePath = path.join(__dirname, '../Dockerfile');
const envExamplePath = path.join(__dirname, '../../deploy/.env.example');
const gitignorePath = path.join(__dirname, '../../.gitignore');

/* ------------------------------------------------------------------ *
 * The compose schema the deploy artifacts must satisfy (design
 * §Interfaces; js-yaml keeps the ${...} interpolations unsubstituted).
 * ------------------------------------------------------------------ */

interface ComposeDoc {
  name?: string;
  services: Record<string, ComposeService>;
  volumes?: Record<string, { name?: string; external?: boolean }>;
}

interface ComposeService {
  image?: string;
  build?: { context: string };
  profiles?: string[];
  restart?: string;
  ports?: string[];
  environment?: Record<string, string>;
  command?: string[];
  volumes?: string[];
}

function loadComposeDoc(): ComposeDoc {
  return load(fs.readFileSync(composePath, 'utf8')) as ComposeDoc;
}

function serviceNames(doc: ComposeDoc): string[] {
  return Object.keys(doc.services).sort();
}

const doc = loadComposeDoc();
const api = doc.services.api;
const importer = doc.services.importer;
const dockerfile = fs.readFileSync(dockerfilePath, 'utf8');
const envExample = fs.readFileSync(envExamplePath, 'utf8');
const composeText = fs.readFileSync(composePath, 'utf8');

/** The runtime user shipped by node:22-slim (uid 1000, non-root). */
const RUNTIME_USER = 'node';

/* ------------------------------------------------------------------ *
 * AC-1: one image, exactly the two core services, entry points baked in.
 * ------------------------------------------------------------------ */

describe('compose contract: service set and entry points (AC-1)', () => {
  it('defines exactly the two core services api and importer', () => {
    expect(serviceNames(doc)).toEqual(['api', 'importer']);
  });

  it('tolerates only a profile-gated, port-less extra service (future cloudflared per ADR-2)', () => {
    for (const [name, service] of Object.entries(doc.services)) {
      if (name === 'api' || name === 'importer') continue;
      expect({ name, profiles: service.profiles ?? [] }).not.toEqual({
        name,
        profiles: [],
      });
      expect(service.ports).toBeUndefined();
    }
  });

  it('builds one image from backend/ - only api carries build, both share the image key', () => {
    expect(api.build?.context).toBe('../backend');
    expect(importer.build).toBeUndefined();
    expect(api.image).toBe('activity-heatmap-api:${IMAGE_TAG:-latest}');
    expect(importer.image).toBe(api.image);
  });

  it('keeps the image CMD on the API entry point and bakes config/ into the image', () => {
    expect(dockerfile).toContain('CMD ["node", "dist/index.js"]');
    expect(dockerfile).toMatch(/^COPY .*\/app\/config \.\/config$/m);
    expect(dockerfile).toContain('ENV NODE_ENV=production');
    expect(dockerfile).toContain('EXPOSE 8080');
  });

  it('runs the importer as the CLI entry point, on demand only (profile-gated, never restarted)', () => {
    expect(importer.command?.slice(0, 2)).toEqual([
      'node',
      'dist/import/cli.js',
    ]);
    expect(importer.command).toContain('--tool');
    expect(importer.command).toContain('--db');
    expect(importer.profiles).toEqual(
      expect.arrayContaining([expect.any(String)])
    );
    expect(importer.profiles?.length).toBeGreaterThan(0);
    expect(importer.restart).toBeUndefined();
    expect(importer.ports).toBeUndefined();
  });

  it('keeps api long-running on a loopback-only published port', () => {
    expect(api.restart).toBe('unless-stopped');
    expect(api.ports).toEqual(['127.0.0.1:${API_PORT:-8080}:8080']);
  });
});

/* ------------------------------------------------------------------ *
 * AC-2: privilege split - shared data volume, read-only tool mounts,
 * api blind to tool data.
 * ------------------------------------------------------------------ */

describe('compose contract: privilege split (AC-2)', () => {
  const toolMounts = (importer.volumes ?? []).filter((m) =>
    m.includes(':/tool-data')
  );

  it('mounts one shared activity-data volume into both services', () => {
    expect(api.volumes).toContain('activity-data:/data');
    expect(importer.volumes).toContain('activity-data:/data');
    expect(doc.volumes?.['activity-data']).toEqual({ name: 'activity-data' });
  });

  it('declares no tool-data mount at all on api - its mount list is the data volume alone', () => {
    expect(api.volumes).toEqual(['activity-data:/data']);
  });

  it('mounts every tool data directory read-only (:ro) into importer', () => {
    expect(toolMounts.length).toBeGreaterThanOrEqual(3);
    for (const mount of toolMounts) {
      expect(mount.endsWith(':ro')).toBe(true);
    }
    const targets = toolMounts.map((m) => m.split(':')[1]);
    expect(targets).toEqual(
      expect.arrayContaining([
        '/tool-data/opencode',
        '/tool-data/agent',
        '/tool-data/chat',
      ])
    );
  });

  it('references tool mount sources only via ${...} env placeholders or the external chat volume', () => {
    for (const mount of toolMounts) {
      const source = mount.slice(0, mount.indexOf(':'));
      const ok =
        /^\$\{[A-Z][A-Z0-9_]*\}$/.test(source) || source === 'chat-tool-data';
      expect({ mount, ok }).toEqual({ mount, ok: true });
    }
    // the Chat-tool named volume: external, its real name only from env
    expect(doc.volumes?.['chat-tool-data']).toEqual({
      external: true,
      name: '${CHAT_TOOL_DATA_VOLUME}',
    });
  });
});

/* ------------------------------------------------------------------ *
 * AC-3: every machine-specific value from env, placeholders committed.
 * ------------------------------------------------------------------ */

describe('compose contract: env-var configuration (AC-3)', () => {
  it('feeds both services their database path, origins/time zone/rules path from env with defaults', () => {
    expect(api.environment).toEqual({
      ACTIVITY_DB_PATH: '${ACTIVITY_DB_PATH:-/data/activity.db}',
      ACTIVITY_ALLOWED_ORIGINS: '${ACTIVITY_ALLOWED_ORIGINS:-}',
      TZ: '${TZ:-Asia/Singapore}',
    });
    expect(importer.environment).toEqual({
      ACTIVITY_DB_PATH: '${ACTIVITY_DB_PATH:-/data/activity.db}',
      TASK_RULES_CONFIG_PATH:
        '${TASK_RULES_CONFIG_PATH:-/app/config/task-rules.json}',
      TZ: '${TZ:-Asia/Singapore}',
    });
  });

  it('documents every contract variable in .env.example', () => {
    for (const name of [
      'ACTIVITY_DB_PATH',
      'ACTIVITY_ALLOWED_ORIGINS',
      'TZ',
      'TASK_RULES_CONFIG_PATH',
      'API_PORT',
      'IMAGE_TAG',
      'OPENCODE_DATA_DIR_HOST',
      'OPENCODE_DB_FILENAME',
      'AGENT_TOOL_DATA_DIR_HOST',
      'AGENT_TOOL_DB_FILENAME',
      'CHAT_TOOL_DATA_VOLUME',
    ]) {
      expect(envExample).toMatch(new RegExp(`^${name}=`, 'm'));
    }
  });

  it('keeps the host-local .env.example values fake-but-obvious placeholders', () => {
    for (const name of [
      'OPENCODE_DATA_DIR_HOST',
      'AGENT_TOOL_DATA_DIR_HOST',
      'AGENT_TOOL_DB_FILENAME',
      'CHAT_TOOL_DATA_VOLUME',
    ]) {
      const match = envExample.match(new RegExp(`^${name}=(\\S*)$`, 'm'));
      expect(match?.[1]?.toLowerCase()).toContain('replace-me');
    }
  });

  it('carries the gitignore exception so the example file exists on a fresh checkout', () => {
    const gitignore = fs.readFileSync(gitignorePath, 'utf8');
    expect(gitignore).toContain('\n.env*\n');
    expect(gitignore).toContain('!deploy/.env.example');
  });
});

/* ------------------------------------------------------------------ *
 * AC-3/AC-6: forbidden-literal scan over every committed deploy artifact.
 * ------------------------------------------------------------------ */

const scannedArtifacts: Array<[string, string]> = [
  ['Dockerfile', dockerfile],
  ['docker-compose.yml', composeText],
  ['.env.example', envExample],
  // the build-context guard is a committed deploy artifact too
  ['.dockerignore', fs.readFileSync(path.join(__dirname, '../.dockerignore'), 'utf8')],
];

/** hostnames accepted beyond ${...} placeholders: RFC 2606 + loopback. */
const DOC_DOMAINS = ['example.com', 'example.org', 'example.net', 'invalid'];

describe('deploy artifacts: forbidden-literal scan (AC-3)', () => {
  it.each(scannedArtifacts)(
    '%s contains no absolute host path',
    (_name, text) => {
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
    }
  );

  it.each(scannedArtifacts)(
    '%s contains nothing credential-shaped',
    (_name, text) => {
      expect(
        /\b(token|secret|passwor[dt]|api[_-]?key|bearer)\b\s*[:=]\s*[^\s$]/i.test(
          text
        )
      ).toBe(false);
      expect(/BEGIN [A-Z ]*PRIVATE KEY/.test(text)).toBe(false);
      expect(/[A-Za-z0-9+/]{40,}={0,2}/.test(text)).toBe(false);
    }
  );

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
          DOC_DOMAINS.some(
            (domain) => host === domain || host.endsWith(`.${domain}`)
          );
        expect({ _name, token, ok }).toEqual({ _name, token, ok: true });
      }
    }
  );
});

/* ------------------------------------------------------------------ *
 * AC-4 (Dockerfile half): non-root runtime user, USER after the final FROM.
 * ------------------------------------------------------------------ */

describe('Dockerfile: non-root runtime (AC-4)', () => {
  it('drops to the non-root runtime user after the final FROM, exactly once', () => {
    const lines = dockerfile.split('\n');
    const lastFrom = lines.map((l) => /^FROM /.test(l)).lastIndexOf(true);
    expect(lastFrom).toBeGreaterThan(-1);
    const userLines = lines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /^USER /.test(line));
    expect(userLines.map(({ line }) => line)).toEqual([`USER ${RUNTIME_USER}`]);
    expect(userLines[0].index).toBeGreaterThan(lastFrom);
    expect(RUNTIME_USER).not.toBe('root');
  });

  it('prepares the /data volume seed owned by the runtime user', () => {
    expect(dockerfile).toMatch(/RUN mkdir -p \/data && chown node:node \/data/);
    expect(dockerfile).toMatch(/COPY --chown=node:node/);
  });
});

/* ------------------------------------------------------------------ *
 * AC-6 (compose half): the importer opens no listener-shaped surface.
 * ------------------------------------------------------------------ */

describe('compose contract: importer stays listener-free (AC-6)', () => {
  it('gives importer no ports, no exposed ports and no restart policy', () => {
    expect(importer.ports).toBeUndefined();
    expect((importer as { expose?: unknown }).expose).toBeUndefined();
    expect(
      (importer as { network_mode?: unknown }).network_mode
    ).toBeUndefined();
    expect(importer.restart).toBeUndefined();
  });
});
