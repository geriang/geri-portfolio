import fs from 'fs';
import path from 'path';
import { load } from 'js-yaml';

/**
 * US-16 AC-1/AC-5: extended forbidden-literal scan over the frontend build
 * config and every file the production-profile story edits or depends on.
 * Extends US-13's deploy-artifact scan (dockerCompose.test.ts stays
 * byte-identical, AC-5): the same absolute-host-path, credential-shape and
 * hostname-allowlist scans plus two new guards - no bare IPv4 literal
 * outside 127.0.0.1, and structural pins over deploy/cloudflared/,
 * frontend/package.json and .gitignore so a filled private tunnel copy or
 * a baked-in production origin can never be committed. No Docker, no
 * network: the live stack is proven on the owner's host (Manual halves).
 */

const repoRoot = path.join(__dirname, '../..');
const read = (relative: string): string =>
  fs.readFileSync(path.join(repoRoot, relative), 'utf8');

/* ------------------------------------------------------------------ *
 * The scanned set: frontend build config plus every deploy artifact
 * this story touches (US-13's scan covers the Dockerfile, .dockerignore
 * and the compose file; the compose file is re-scanned here because the
 * production profile files feed it).
 * ------------------------------------------------------------------ */

const scannedArtifacts: Array<[string, string]> = [
  ['frontend/package.json', read('frontend/package.json')],
  ['frontend/next.config.js', read('frontend/next.config.js')],
  ['frontend/.env.example', read('frontend/.env.example')],
  ['deploy/.env.example', read('deploy/.env.example')],
  ['deploy/RUNBOOK.md', read('deploy/RUNBOOK.md')],
  ['deploy/docker-compose.yml', read('deploy/docker-compose.yml')],
];

/** hostnames accepted beyond ${...} placeholders: RFC 2606 + loopback. */
const DOC_DOMAINS = ['example.com', 'example.org', 'example.net', 'invalid'];

function placeholderOnlyHost(token: string): boolean {
  const host = token
    .replace(/^https?:\/\//, '')
    .split(/[/?#\s]/)[0]
    .replace(/:\d+$/, '');
  return (
    host.includes('${') ||
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host.startsWith('127.0.0.1:') ||
    host.startsWith('localhost:') ||
    DOC_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))
  );
}

describe('production config: forbidden-literal scan (AC-1)', () => {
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
        expect({ _name, token, ok: placeholderOnlyHost(token) }).toEqual({
          _name,
          token,
          ok: true,
        });
      }
    }
  );

  it.each(scannedArtifacts)(
    '%s carries no bare IPv4 literal outside the loopback address',
    (_name, text) => {
      const ips = text.match(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(?::\d{1,5})?/g) ?? [];
      for (const ip of ips) {
        const ok = ip === '127.0.0.1' || /^127\.0\.0\.1:\d{1,5}$/.test(ip);
        expect({ _name, ip, ok }).toEqual({ _name, ip, ok: true });
      }
    }
  );
});

/* ------------------------------------------------------------------ *
 * Structural pin: deploy/cloudflared/ holds exactly one committed
 * *.yml - the placeholder example - so a filled private copy can never
 * land in the repository.
 * ------------------------------------------------------------------ */

const tunnelDir = path.join(repoRoot, 'deploy/cloudflared');

describe('tunnel directory: one committed placeholder-only artifact (AC-1)', () => {
  it('holds exactly one *.yml - activity-tunnel.example.yml', () => {
    expect(fs.readdirSync(tunnelDir).filter((n) => n.endsWith('.yml')).sort()).toEqual(
      ['activity-tunnel.example.yml']
    );
  });

  it('keeps ${ACTIVITY_TUNNEL_HOSTNAME} the only hostname token and the http_status:404 catch-all', () => {
    const yml = read(path.join('deploy/cloudflared', 'activity-tunnel.example.yml'));
    const hostnameTokens = [...yml.matchAll(/hostname:\s*(\S+)/g)].map((m) => m[1]);
    expect(hostnameTokens).toEqual(['${ACTIVITY_TUNNEL_HOSTNAME}']);
    expect(yml).toContain('http_status:404');
    const doc = load(yml) as { ingress?: Array<{ hostname?: string; service?: string }> };
    const ingress = doc.ingress ?? [];
    expect(ingress[0]?.hostname).toBe('${ACTIVITY_TUNNEL_HOSTNAME}');
    expect(ingress[ingress.length - 1]?.service).toBe('http_status:404');
  });
});

/* ------------------------------------------------------------------ *
 * Structural pin: the production size-report script carries the
 * profile-file guard and no baked value; the committed loopback-prefixed
 * scripts stay exactly as US-6 shipped them.
 * ------------------------------------------------------------------ */

interface FrontendPackage {
  scripts: Record<string, string>;
}

const frontendScripts = (JSON.parse(read('frontend/package.json')) as FrontendPackage)
  .scripts;

describe('frontend build config: production profile guard (AC-1)', () => {
  it('carries size-report:production as the guarded profile-file build chain', () => {
    expect(frontendScripts['size-report:production']).toBe(
      "test -f .env.production && grep -q '^NEXT_PUBLIC_API_URL=' .env.production " +
        '&& next build && node scripts/sizeReport.js'
    );
  });

  it('holds no NEXT_PUBLIC_API_URL assignment with a value and no URL literal in the script', () => {
    const script = frontendScripts['size-report:production'];
    expect(typeof script).toBe('string');
    // the guard greps for the variable NAME; a value baked next to the
    // assignment sign would defeat the git-ignored production profile
    expect(/NEXT_PUBLIC_API_URL=[^\s'"]/.test(script)).toBe(false);
    expect(script.match(/https?:\/\//g) ?? []).toEqual([]);
  });

  it('keeps the committed loopback-prefixed scripts intact (internal profile)', () => {
    expect(frontendScripts['size-report']).toBe(
      'NEXT_PUBLIC_API_URL=http://localhost:8080 next build && node scripts/sizeReport.js'
    );
    expect(frontendScripts['test:e2e']).toBe(
      'NEXT_PUBLIC_API_URL=http://localhost:8080 npm run build && npx serve -s out ' +
        '-l 3000 & SERVER_PID=$! && npx wait-on http://localhost:3000 && playwright ' +
        'test && kill $SERVER_PID'
    );
  });

  it('documents the production profile and the .env.local outranking pitfall in the example file', () => {
    expect(read('frontend/.env.example')).toContain('frontend/.env.production');
    expect(read('frontend/.env.example')).toContain('.env.local');
  });
});

/* ------------------------------------------------------------------ *
 * Structural pin: .gitignore carries the tunnel-copy ignore lines, so
 * the filled private copy of the recipe is un-committable by rule as
 * well as by the directory pin above.
 * ------------------------------------------------------------------ */

describe('gitignore: filled tunnel copies are ignored (AC-1)', () => {
  const gitignore = read('.gitignore');

  it('ignores every deploy/cloudflared/*.yml copy except the committed example', () => {
    expect(gitignore).toContain('\ndeploy/cloudflared/*.yml\n');
    expect(gitignore).toContain('\n!deploy/cloudflared/activity-tunnel.example.yml\n');
  });
});
