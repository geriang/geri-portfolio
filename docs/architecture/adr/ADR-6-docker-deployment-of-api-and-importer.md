# ADR-6: Run the API and the importer as Docker containers on the owner's host, sharing a data volume

Status: proposed

## Context
The owner wants the importer to run in Docker. The first tools are opencode, the Hermes agent and Open WebUI, which mostly keep their logs in SQLite files on the owner's machine (owner's answer). The existing backend Dockerfile builds only the API and ships `dist/`; it has no access to tool logs and no persistent volume for data. ADR-3 defines the importer and the separate `activity.db`; this ADR decides how they are packaged and run. ADR-3 is not changed: the importer is still a local command that writes `activity.db`, and the Hermes agent still only triggers it.

Technical points that affect the choice:
- The tool databases are live SQLite files, likely in WAL mode, written by running applications. Reading one while it is being written is safe only through SQLite's own read path. A read-only bind mount can make a WAL database unreadable, because SQLite needs write access to the `-shm` file or its directory.
- The API opens `activity.db` read-only (ADR-2). A read-only handle on a WAL database has the same `-shm` requirement.

## Options considered
### Option A: One image, two roles. A long-running `api` container and a short-lived `importer` container, both mounting the same `activity` data volume; tool data mounted read-only into the importer only
- Pros: reuses the existing build; the API container never sees tool logs, so a compromise of the public-facing process cannot read them; the importer has no network listener; the daily job is one `docker compose run --rm importer` command.
- Cons: two roles to keep in step; the Hermes agent needs permission to run Docker commands, which is a powerful privilege on a host.

### Option B: One container that runs both the API and a built-in scheduler
- Pros: no agent dependency; one process to manage.
- Cons: the public-facing process can read the tool logs; it replaces the owner's chosen Hermes cron; it is harder to test and to restart independently.

### Option C: API in Docker, importer on the host
- Pros: no Docker permission for the agent; the host reads tool files with no mount issues.
- Cons: not what the owner chose; two runtimes (Node on the host and Docker) to maintain.

## Decision
Option A.
- **Image and services:** build from the existing `backend/` Dockerfile (extended to include the importer and the task rules config). A compose file defines `api` (long-running) and `importer` (run on demand, not started by default). The `cloudflared` daemon runs on the host or as a third service and forwards only to `api` (ADR-2).
- **Volumes:** a named or bind volume `activity-data` holds `activity.db` and its backups. The `api` container mounts it, the `importer` mounts it read-write. Tool data directories are bind-mounted into `importer` only.
- **Where the tool data lives:** opencode's database is on the host. The Hermes agent and Open WebUI keep theirs inside their own Docker containers (owner's answer). The importer can reach those only in one of two ways:
  1. **Shared volume (preferred):** if each tool's data directory is a named volume or bind mount, the importer mounts the same volume read-only. No Docker API access is needed. Check this first with `docker inspect` on each container.
  2. **Docker API (fallback):** if the data sits in the container's own writable layer, the importer has to copy the file out (`docker cp`), which needs access to the Docker socket. That is close to root on the host, so it is only acceptable behind a narrow wrapper script that can copy only the named database files, and it is better to first move the data onto a volume (a one-time change to those containers' configuration, made by the owner).
- **Reading live tool databases:** the importer copies each source database (with its `-wal` file) into a temporary directory inside the container and reads the copy, or uses SQLite's backup API, rather than opening the live file in place. This works with read-only mounts and avoids interfering with the running tool. If a tool's data is not a SQLite file, its adapter reads the files it needs in the same read-only way.
- **Read-only API handle:** the `api` container opens `activity.db` read-only. The data volume directory must be writable for SQLite's `-shm` file, so the volume is mounted read-write and read-only access is enforced by opening the connection read-only and by having no write code in the router (NFR-6). The importer commits with a checkpoint at the end of each run so the file is consistent.
- **Trigger:** the Hermes cron job runs `docker compose run --rm importer` (or the equivalent) once a day. Its exit code and the one-line summary are the only things the agent receives. To limit the privilege, give the agent a dedicated wrapper script that runs only that command, instead of general Docker access.
- **Configuration:** paths, `ACTIVITY_DB_PATH`, `CORS_ORIGINS` (the portfolio site origins) and the time zone come from environment variables with documented defaults. No secrets are baked into the image.
- **Unprivileged runtime:** the containers run as a non-root user with a read-only root filesystem where practical.

## Consequences
- Positive: a clear privilege split between the public-facing API and the tool logs; one image to build and test in CI; repeatable setup.
- Negative or accepted trade-offs: if the Hermes agent or Open WebUI data is not on a volume, either the data must be moved to one or the importer needs Docker socket access (see "Where the tool data lives"); the agent's Docker access has to be constrained by the wrapper script; the mount paths of three tools must be set correctly per machine; the copy-before-read step costs time and disk space proportional to the tool database sizes (to be measured; see NFR-3).

## Related
Requirements: FR-15, FR-16, BR-1, BR-7. NFRs: NFR-3, NFR-5, NFR-6, NFR-12. Supersedes: none. Builds on: ADR-2, ADR-3.
