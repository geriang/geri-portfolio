# ADR-2: Expose only the activity endpoint, through a Cloudflare Tunnel

Status: accepted

## Context
ADR-1 makes the owner's machine reachable by browsers. The same Express service already has `/chat`, `/entity`, `/static-data` and `/health`. Today it uses `cors()` with no origin limit, `helmet` is installed but not applied, and the concurrency limiter keys on `req.ip`, which is always the local proxy address behind a tunnel. The requirements flag public exposure of a locally hosted service as a security risk.

## Options considered
### Option A: Cloudflare Tunnel (outbound-only) with a path allowlist
- Pros: no inbound router ports; the home IP stays hidden; stable HTTPS hostname and TLS handled by Cloudflare; ingress rules can forward only `/activity` and return 404 for everything else; free.
- Cons: needs a domain on Cloudflare for a named, stable hostname; depends on the `cloudflared` process running; adds a third-party dependency.

### Option B: Router port forward plus dynamic DNS
- Pros: no third party.
- Cons: exposes the home IP and the whole service; owner must manage TLS certificates and hardening.

### Option C: Tailscale Funnel
- Pros: easy setup.
- Cons: `ts.net` hostname, bandwidth limits, and the ingress cannot filter by path as precisely.

## Decision
Option A. Run `cloudflared` on the owner's machine with an ingress rule that forwards only paths matching `^/activity` to the local backend; every other path returns 404 at the edge. Defence in depth inside the backend:
- The activity router uses its own CORS policy that allows only the portfolio site origin(s), and only `GET` and `OPTIONS`.
- Apply `helmet` and set `trust proxy` so rate limiting uses the real client address (`CF-Connecting-IP`).
- Per-IP rate limit on `/activity` (target in NFR-6).
- The activity routes open the usage database read-only. There is no write endpoint (see ADR-3).
- Responses carry `Cache-Control: public, max-age=300`.

## Consequences
- Positive: smallest practical public surface; the chat and scraper endpoints are not reachable from the internet through this path.
- Negative or accepted trade-offs: the owner must register a domain or use a Cloudflare-managed zone; if `cloudflared` or the machine is down the endpoint is unreachable (handled by ADR-5). The existing global `cors()` and concurrency middleware are not changed by this feature, but the allowlist depends on the tunnel rule staying in place; if the owner later wants chat reachable from the public site, that needs its own decision.

## Related
Requirements: BR-2, BR-7, risk "Public exposure of a locally hosted service". NFRs: NFR-6. Supersedes: none.
