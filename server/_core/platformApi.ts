import { randomUUID } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import type { Express, Request } from "express";
import { requireAgentScope, type AgentIdentity } from "./platformAgentAuth";
import {
  createAgentBuildTask,
  getAgentBuildTaskForAgent,
  listAgentAuditEventsForAgent,
  updateAgentBuildTask,
  type AgentBuildTaskState,
} from "./platformAgentBuildStore";

const PLATFORM_REPOSITORY = "greentube83-jpg/Emulator-";
const WORKFLOW_FILE = "android-apk.yml";
const GENERIC_WORKFLOW_FILE = "android-project.yml";
const GITHUB_API = "https://api.github.com";
const REPORT_ARTIFACT_PREFIX = "external-android-report-";
const REPORT_ENTRY_PATHS = new Set(["report.json"]);
const MAX_REPORT_ARCHIVE_BYTES = 2 * 1024 * 1024;
const MAX_REPORT_ENTRIES = 32;
const MAX_REPORT_ENTRY_BYTES = 64 * 1024;
const FULL_GIT_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;

export const PLATFORM_CAPABILITIES = {
  apiVersion: "v1",
  service: "Emulator- Android Engineering Platform",
  capabilities: [
    {
      id: "android-ci-build",
      status: "PARTIAL",
      description:
        "GitHub Actions builds the platform debug APK; consult the exact run for current build and emulator evidence.",
    },
    {
      id: "android-emulator-smoke-test",
      status: "PARTIAL",
      description:
        "Run 19 booted the API 35 emulator, installed the self-contained APK, and retained a screenshot/UI hierarchy of the rendered FrameCheck interface with no detected startup error. This is startup smoke evidence only, not functional QA or physical-device verification.",
    },
    {
      id: "rest-capability-discovery",
      status: "REAL + VERIFIED",
      description: "Public machine-readable capability discovery is available.",
    },
    {
      id: "agent-rate-limiting",
      status: "PARTIAL",
      description:
        "Authenticated REST and MCP calls share a bounded per-process fixed-window per-agent limiter. It does not protect unauthenticated traffic, persist across restarts, or coordinate limits across replicas.",
    },
    {
      id: "rest-agent-build-dispatch",
      status: "PARTIAL",
      description:
        "Scoped bearer authentication and workflow dispatch are implemented; operation requires configured hashed agent tokens, a repository allowlist, and a server-side GitHub Actions token.",
    },
    {
      id: "rest-agent-build-status",
      status: "PARTIAL",
      description:
        "Agent-scoped workflow status lookup is implemented and requires agent credentials plus server-side GitHub read access.",
    },
    {
      id: "rest-agent-artifact-metadata",
      status: "PARTIAL",
      description:
        "Scoped artifact metadata and download-path lookup are implemented; the download endpoint validates run membership and redirects to a short-lived HTTPS GitHub archive URL. Live credentials are not configured here.",
    },
    {
      id: "mcp-server",
      status: "PARTIAL",
      description:
        "Authenticated stateless Streamable HTTP MCP exposes capability discovery, scope-gated GitHub build dispatch, exact request status, and artifact metadata with authorized REST download paths. MCP does not stream artifact bytes; logs, runtime interaction, and durable MCP sessions are not implemented.",
    },
    {
      id: "persistent-agent-jobs",
      status: "PARTIAL",
      description:
        "MySQL-backed, agent-owned build request records and append-only lifecycle audit events persist dispatch inputs and observed run metadata. GitHub Actions remains the executor; durable queues/workers, cancellation, webhook delivery, and agent coordination are not implemented.",
    },
    {
      id: "interactive-runtime-testing",
      status: "MISSING",
      description:
        "No remote touch, screen streaming, comprehensive UI automation, or regression exploration is available.",
    },
    {
      id: "release-signing-and-publishing",
      status: "PARTIAL",
      description:
        "An approval-gated signed APK/AAB workflow and optional GitHub Release publication are implemented, but protected secrets, environment reviewers, and a hosted release run are not configured here.",
    },
    {
      id: "physical-device-verification",
      status: "BLOCKED",
      description:
        "Hosted emulator runs do not verify Samsung Galaxy S24 hardware.",
    },
  ],
} as const;

type WorkflowRun = {
  id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  created_at: string;
  event: string;
  display_title?: string;
  run_attempt?: number;
};

type RunPayload = { workflow_runs?: WorkflowRun[] };
type ArtifactPayload = {
  artifacts?: Array<{
    id: number;
    name: string;
    size_in_bytes: number;
    expired: boolean;
    created_at: string;
    archive_download_url: string;
  }>;
};
export type DispatchBody = {
  repository?: unknown;
  ref?: unknown;
  gradleTasks?: unknown;
};

export type PlatformApiResult = {
  status: number;
  body: Record<string, unknown>;
};

function githubHeaders(token: string) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "emulator-android-engineering-platform",
  };
}

function allowedRepositories(): Set<string> {
  return new Set(
    (process.env.PLATFORM_ALLOWED_REPOSITORIES ?? "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function parseDispatch(
  body: DispatchBody,
): { repository: string; ref: string; gradleTasks: string } | null {
  if (
    typeof body.repository !== "string" ||
    typeof body.ref !== "string" ||
    typeof body.gradleTasks !== "string"
  )
    return null;
  const repository = body.repository
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .toLowerCase();
  if (!/^[a-z0-9_.-]{1,39}\/[a-z0-9_.-]{1,100}$/.test(repository)) return null;
  const ref = body.ref.trim();
  if (
    !/^[A-Za-z0-9_./-]{1,200}$/.test(ref) ||
    ref.startsWith("-") ||
    ref.includes("..") ||
    ref.includes("//")
  )
    return null;
  const gradleTasks = body.gradleTasks.trim();
  const tasks = gradleTasks.split(/\s+/);
  if (
    !gradleTasks ||
    gradleTasks.length > 500 ||
    tasks.length > 30 ||
    tasks.some((task) => !/^:?[A-Za-z0-9_.:-]+$/.test(task))
  )
    return null;
  return { repository, ref, gradleTasks: tasks.join(" ") };
}

async function githubJson<T>(
  path: string,
  token: string,
): Promise<{ ok: boolean; status: number; data?: T }> {
  const response = await fetch(`${GITHUB_API}${path}`, {
    headers: githubHeaders(token),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) return { ok: false, status: response.status };
  return {
    ok: true,
    status: response.status,
    data: (await response.json()) as T,
  };
}

async function findAgentRun(
  requestId: string,
  token: string,
): Promise<{ run: WorkflowRun | null; errorStatus?: number }> {
  const result = await githubJson<RunPayload>(
    `/repos/${PLATFORM_REPOSITORY}/actions/workflows/${GENERIC_WORKFLOW_FILE}/runs?event=workflow_dispatch&branch=main&per_page=100`,
    token,
  );
  if (!result.ok) return { run: null, errorStatus: result.status };
  return {
    run:
      result.data?.workflow_runs?.find(
        (run) =>
          run.display_title === `external-android-${requestId}` ||
          run.display_title === `agent-build-${requestId}`,
      ) ?? null,
  };
}

function taskStateFromRun(run: WorkflowRun): AgentBuildTaskState {
  if (run.status !== "completed")
    return run.status === "in_progress" ? "running" : "accepted";
  if (run.conclusion === "success") return "completed";
  if (run.conclusion === "cancelled") return "cancelled";
  return "failed";
}

type SourceCommitStatus =
  | "pending"
  | "matched"
  | "missing"
  | "malformed"
  | "mismatched"
  | "unverifiable";

type SourceCommitProvenance = {
  sourceCommit: string | null;
  sourceCommitStatus: SourceCommitStatus;
  sourceCommitDetail?: string;
};

type ProvenanceReport = {
  schemaVersion: 1;
  workflowRunId: string;
  workflowRunAttempt: number;
  workflowCommit: string;
  sourceRepository: string;
  sourceRef: string;
  sourceCommit: string;
};

class MalformedArtifactError extends Error {}
class OversizedArtifactError extends Error {}

function normalizeGitHubRepository(value: string): string | null {
  let candidate = value.trim();
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const url = new URL(candidate);
      if (
        url.protocol !== "https:" ||
        url.hostname.toLowerCase() !== "github.com" ||
        url.username ||
        url.password ||
        url.port ||
        url.search ||
        url.hash
      )
        return null;
      candidate = url.pathname.replace(/^\/+|\/+$/g, "");
    } catch {
      return null;
    }
  }
  candidate = candidate.replace(/\.git$/i, "");
  if (!/^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(candidate))
    return null;
  return candidate.toLowerCase();
}

function allowedArtifactUrl(raw: string, base?: URL): URL | null {
  try {
    const url = new URL(raw, base);
    const hostname = url.hostname.toLowerCase();
    const storageHost = [
      "blob.core.windows.net",
      "actions.githubusercontent.com",
      "githubusercontent.com",
    ].some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      (url.port && url.port !== "443") ||
      !storageHost
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

async function readBoundedBody(
  response: Response,
  limit: number,
): Promise<Buffer> {
  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (!Number.isSafeInteger(parsedLength) || parsedLength < 0)
      throw new MalformedArtifactError("invalid_content_length");
    if (parsedLength > limit)
      throw new OversizedArtifactError("artifact_exceeds_size_limit");
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new OversizedArtifactError("artifact_exceeds_size_limit");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

function zipCrc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeZipName(bytes: Buffer, flags: number): string {
  if (flags & 0x0800) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new MalformedArtifactError("invalid_zip_filename_encoding");
    }
  }
  if (bytes.some((byte) => byte > 0x7f))
    throw new MalformedArtifactError("unsupported_zip_filename_encoding");
  return bytes.toString("ascii");
}

function validateZipName(name: string): void {
  if (
    !name ||
    name.includes("\\") ||
    name.includes("\0") ||
    name.startsWith("/")
  )
    throw new MalformedArtifactError("unsafe_zip_filename");
  const parts = name.endsWith("/")
    ? name.slice(0, -1).split("/")
    : name.split("/");
  if (
    parts.some((part) => !part || part === "." || part === "..") ||
    /^[A-Za-z]:/.test(name)
  )
    throw new MalformedArtifactError("unsafe_zip_filename");
}

function extractReportFromZip(archive: Buffer): Buffer | null {
  if (archive.length > MAX_REPORT_ARCHIVE_BYTES)
    throw new OversizedArtifactError("report_archive_exceeds_size_limit");
  if (archive.length < 22)
    throw new MalformedArtifactError("zip_end_record_missing");
  const minimumEocd = Math.max(0, archive.length - 22 - 0xffff);
  let eocd = -1;
  for (let offset = archive.length - 22; offset >= minimumEocd; offset--) {
    if (archive.readUInt32LE(offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0 || eocd + 22 > archive.length)
    throw new MalformedArtifactError("zip_end_record_missing");
  const commentLength = archive.readUInt16LE(eocd + 20);
  if (eocd + 22 + commentLength !== archive.length)
    throw new MalformedArtifactError("zip_end_record_invalid");
  if (eocd >= 20 && archive.readUInt32LE(eocd - 20) === 0x07064b50)
    throw new MalformedArtifactError("zip64_not_supported");

  const diskNumber = archive.readUInt16LE(eocd + 4);
  const centralDisk = archive.readUInt16LE(eocd + 6);
  const entriesOnDisk = archive.readUInt16LE(eocd + 8);
  const entryCount = archive.readUInt16LE(eocd + 10);
  const centralSize = archive.readUInt32LE(eocd + 12);
  const centralOffset = archive.readUInt32LE(eocd + 16);
  if (
    diskNumber !== 0 ||
    centralDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff ||
    entryCount === 0 ||
    entryCount > MAX_REPORT_ENTRIES ||
    centralOffset + centralSize > eocd
  )
    throw new MalformedArtifactError("zip_directory_invalid_or_unsupported");

  const centralEnd = centralOffset + centralSize;
  let cursor = centralOffset;
  const names = new Set<string>();
  let report: Buffer | null = null;
  for (let index = 0; index < entryCount; index++) {
    if (cursor + 46 > centralEnd || archive.readUInt32LE(cursor) !== 0x02014b50)
      throw new MalformedArtifactError("zip_central_entry_invalid");
    const flags = archive.readUInt16LE(cursor + 8);
    const method = archive.readUInt16LE(cursor + 10);
    const crc = archive.readUInt32LE(cursor + 16);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const uncompressedSize = archive.readUInt32LE(cursor + 24);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const extraLength = archive.readUInt16LE(cursor + 30);
    const entryCommentLength = archive.readUInt16LE(cursor + 32);
    const diskStart = archive.readUInt16LE(cursor + 34);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const next = cursor + 46 + nameLength + extraLength + entryCommentLength;
    if (
      next > centralEnd ||
      diskStart !== 0 ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff ||
      (flags & 1) !== 0
    )
      throw new MalformedArtifactError("zip_central_entry_unsupported");
    const nameBytes = archive.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = decodeZipName(nameBytes, flags);
    validateZipName(name);
    if (names.has(name))
      throw new MalformedArtifactError("duplicate_zip_entry");
    names.add(name);

    if (REPORT_ENTRY_PATHS.has(name)) {
      if (report) throw new MalformedArtifactError("duplicate_build_report");
      if (
        uncompressedSize > MAX_REPORT_ENTRY_BYTES ||
        compressedSize > MAX_REPORT_ENTRY_BYTES ||
        localOffset + 30 > centralOffset ||
        archive.readUInt32LE(localOffset) !== 0x04034b50
      )
        throw new MalformedArtifactError("build_report_entry_invalid");
      const localFlags = archive.readUInt16LE(localOffset + 6);
      const localMethod = archive.readUInt16LE(localOffset + 8);
      const localCrc = archive.readUInt32LE(localOffset + 14);
      const localCompressedSize = archive.readUInt32LE(localOffset + 18);
      const localUncompressedSize = archive.readUInt32LE(localOffset + 22);
      const localNameLength = archive.readUInt16LE(localOffset + 26);
      const localExtraLength = archive.readUInt16LE(localOffset + 28);
      const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataOffset + compressedSize;
      const localName = decodeZipName(
        archive.subarray(localOffset + 30, localOffset + 30 + localNameLength),
        localFlags,
      );
      if (
        localName !== name ||
        localFlags !== flags ||
        localMethod !== method ||
        dataEnd > centralOffset ||
        (!(flags & 8) &&
          (localCrc !== crc ||
            localCompressedSize !== compressedSize ||
            localUncompressedSize !== uncompressedSize))
      )
        throw new MalformedArtifactError("build_report_local_header_mismatch");
      const compressed = archive.subarray(dataOffset, dataEnd);
      let content: Buffer;
      try {
        if (method === 0) content = Buffer.from(compressed);
        else if (method === 8)
          content = inflateRawSync(compressed, {
            maxOutputLength: MAX_REPORT_ENTRY_BYTES,
          });
        else throw new MalformedArtifactError("unsupported_zip_compression");
      } catch (error) {
        if (error instanceof MalformedArtifactError) throw error;
        throw new MalformedArtifactError("build_report_decompression_failed");
      }
      if (content.length !== uncompressedSize || zipCrc32(content) !== crc)
        throw new MalformedArtifactError("build_report_checksum_mismatch");
      report = content;
    }
    cursor = next;
  }
  if (cursor !== centralEnd)
    throw new MalformedArtifactError("zip_directory_size_mismatch");
  return report;
}

async function fetchArtifactZip(
  artifactId: number,
  token: string,
): Promise<
  | { status: "found"; archive: Buffer }
  | { status: "missing" }
  | { status: "malformed"; detail: string }
  | { status: "unverifiable"; detail: string }
> {
  let initial: Response;
  try {
    initial = await fetch(
      `${GITHUB_API}/repos/${PLATFORM_REPOSITORY}/actions/artifacts/${artifactId}/zip`,
      {
        headers: githubHeaders(token),
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
      },
    );
  } catch {
    return { status: "unverifiable", detail: "report_download_unavailable" };
  }
  if (initial.status === 404) return { status: "missing" };
  if (![301, 302, 303, 307, 308].includes(initial.status))
    return { status: "unverifiable", detail: "report_download_unavailable" };
  const location = initial.headers.get("location");
  if (!location)
    return { status: "unverifiable", detail: "report_redirect_missing" };
  const initialTarget = allowedArtifactUrl(location);
  if (!initialTarget)
    return { status: "unverifiable", detail: "report_redirect_untrusted" };
  let target: URL = initialTarget;

  for (let redirectCount = 0; redirectCount <= 3; redirectCount++) {
    let response: Response;
    try {
      response = await fetch(target, {
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      return { status: "unverifiable", detail: "report_download_unavailable" };
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const nextLocation = response.headers.get("location");
      const nextTarget: URL | null = nextLocation
        ? allowedArtifactUrl(nextLocation, target)
        : null;
      if (!nextTarget || redirectCount === 3)
        return { status: "unverifiable", detail: "report_redirect_untrusted" };
      target = nextTarget;
      continue;
    }
    if (response.status === 404) return { status: "missing" };
    if (!response.ok)
      return { status: "unverifiable", detail: "report_download_unavailable" };
    try {
      const archive = await readBoundedBody(response, MAX_REPORT_ARCHIVE_BYTES);
      if (archive.length === 0)
        return { status: "malformed", detail: "report_archive_empty" };
      return { status: "found", archive };
    } catch (error) {
      if (error instanceof OversizedArtifactError)
        return { status: "malformed", detail: "report_archive_too_large" };
      return { status: "malformed", detail: "report_archive_malformed" };
    }
  }
  return { status: "unverifiable", detail: "report_redirect_untrusted" };
}

async function inspectSourceCommitProvenance(
  task: { repository: string; ref: string },
  run: WorkflowRun,
  token: string,
): Promise<SourceCommitProvenance> {
  if (run.status !== "completed")
    return { sourceCommit: null, sourceCommitStatus: "pending" };
  if (
    !Number.isSafeInteger(run.id) ||
    run.id < 1 ||
    !Number.isSafeInteger(run.run_attempt) ||
    (run.run_attempt ?? 0) < 1 ||
    !FULL_GIT_SHA.test(run.head_sha)
  )
    return {
      sourceCommit: null,
      sourceCommitStatus: "unverifiable",
      sourceCommitDetail: "workflow_run_metadata_incomplete",
    };

  let artifacts: ArtifactPayload;
  try {
    const listed = await githubJson<ArtifactPayload>(
      `/repos/${PLATFORM_REPOSITORY}/actions/runs/${run.id}/artifacts`,
      token,
    );
    if (!listed.ok)
      return {
        sourceCommit: null,
        sourceCommitStatus: "unverifiable",
        sourceCommitDetail: "report_artifact_list_unavailable",
      };
    artifacts = listed.data ?? {};
  } catch {
    return {
      sourceCommit: null,
      sourceCommitStatus: "unverifiable",
      sourceCommitDetail: "report_artifact_list_unavailable",
    };
  }
  if (
    artifacts.artifacts !== undefined &&
    (!Array.isArray(artifacts.artifacts) ||
      artifacts.artifacts.some(
        (item) =>
          !item ||
          typeof item !== "object" ||
          typeof item.name !== "string" ||
          typeof item.expired !== "boolean" ||
          !Number.isSafeInteger(item.id) ||
          !Number.isSafeInteger(item.size_in_bytes),
      ))
  )
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: "report_artifact_list_malformed",
    };
  const expectedName = `${REPORT_ARTIFACT_PREFIX}${run.id}`;
  const matchingArtifacts =
    artifacts.artifacts?.filter((item) => item.name === expectedName) ?? [];
  if (matchingArtifacts.length > 1)
    return {
      sourceCommit: null,
      sourceCommitStatus: "mismatched",
      sourceCommitDetail: "duplicate_report_artifacts_for_run",
    };
  const artifact = matchingArtifacts[0];
  if (!artifact || artifact.expired)
    return {
      sourceCommit: null,
      sourceCommitStatus: "missing",
      sourceCommitDetail: artifact?.expired
        ? "report_artifact_expired"
        : "report_artifact_missing",
    };
  if (
    !Number.isSafeInteger(artifact.id) ||
    artifact.id < 1 ||
    !Number.isSafeInteger(artifact.size_in_bytes) ||
    artifact.size_in_bytes < 1
  )
    return {
      sourceCommit: null,
      sourceCommitStatus: "unverifiable",
      sourceCommitDetail: "report_artifact_metadata_invalid",
    };
  if (artifact.size_in_bytes > MAX_REPORT_ARCHIVE_BYTES)
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: "report_archive_too_large",
    };

  const downloaded = await fetchArtifactZip(artifact.id, token);
  if (downloaded.status === "missing")
    return {
      sourceCommit: null,
      sourceCommitStatus: "missing",
      sourceCommitDetail: "report_archive_missing",
    };
  if (downloaded.status === "malformed")
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: downloaded.detail,
    };
  if (downloaded.status === "unverifiable")
    return {
      sourceCommit: null,
      sourceCommitStatus: "unverifiable",
      sourceCommitDetail: downloaded.detail,
    };
  if (downloaded.archive.length !== artifact.size_in_bytes)
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: "report_archive_size_mismatch",
    };

  let reportBytes: Buffer | null;
  try {
    reportBytes = extractReportFromZip(downloaded.archive);
  } catch (error) {
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail:
        error instanceof OversizedArtifactError
          ? "report_archive_too_large"
          : "report_archive_malformed",
    };
  }
  if (!reportBytes)
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: "build_report_missing_from_artifact",
    };

  let value: unknown;
  try {
    value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(reportBytes),
    );
  } catch {
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: "build_report_json_invalid",
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: "build_report_schema_invalid",
    };
  const candidate = value as Record<string, unknown>;
  const normalizedRepository =
    typeof candidate.sourceRepository === "string"
      ? normalizeGitHubRepository(candidate.sourceRepository)
      : null;
  if (
    candidate.schemaVersion !== 1 ||
    typeof candidate.workflowRunId !== "string" ||
    !/^[0-9]{1,30}$/.test(candidate.workflowRunId) ||
    !Number.isSafeInteger(candidate.workflowRunAttempt) ||
    typeof candidate.workflowCommit !== "string" ||
    !FULL_GIT_SHA.test(candidate.workflowCommit) ||
    !normalizedRepository ||
    typeof candidate.sourceRef !== "string" ||
    !candidate.sourceRef ||
    candidate.sourceRef.length > 200 ||
    /[\r\n\0]/.test(candidate.sourceRef) ||
    typeof candidate.sourceCommit !== "string" ||
    !FULL_GIT_SHA.test(candidate.sourceCommit)
  )
    return {
      sourceCommit: null,
      sourceCommitStatus: "malformed",
      sourceCommitDetail: "build_report_schema_invalid",
    };

  const report = candidate as unknown as ProvenanceReport;
  if (
    report.workflowRunId !== String(run.id) ||
    report.workflowRunAttempt !== run.run_attempt ||
    report.workflowCommit.toLowerCase() !== run.head_sha.toLowerCase() ||
    normalizedRepository !== normalizeGitHubRepository(task.repository) ||
    report.sourceRef !== task.ref
  )
    return {
      sourceCommit: null,
      sourceCommitStatus: "mismatched",
      sourceCommitDetail: "build_report_does_not_match_request_or_run",
    };
  return {
    sourceCommit: report.sourceCommit.toLowerCase(),
    sourceCommitStatus: "matched",
  };
}

export async function dispatchAgentBuild(
  body: DispatchBody,
  agentId: string,
): Promise<PlatformApiResult> {
  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };
  const allowlist = allowedRepositories();
  if (!allowlist.size)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_ALLOWED_REPOSITORIES",
      },
    };
  const input = parseDispatch(body);
  if (!input)
    return {
      status: 400,
      body: {
        error: "invalid_build_request",
        expected: {
          repository: "owner/repository",
          ref: "branch-or-tag",
          gradleTasks: "space-separated Gradle task names",
        },
      },
    };
  if (!allowlist.has(input.repository))
    return { status: 403, body: { error: "repository_not_allowed" } };

  const requestId = randomUUID();
  try {
    await createAgentBuildTask({
      requestId,
      agentId,
      repository: input.repository,
      ref: input.ref,
      gradleTasks: input.gradleTasks,
    });
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }

  try {
    const response = await fetch(
      `${GITHUB_API}/repos/${PLATFORM_REPOSITORY}/actions/workflows/${GENERIC_WORKFLOW_FILE}/dispatches`,
      {
        method: "POST",
        headers: {
          ...githubHeaders(token),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: "main",
          inputs: {
            repository: `https://github.com/${input.repository}`,
            ref: input.ref,
            gradle_tasks: input.gradleTasks,
            emulator_smoke: "false",
            request_id: requestId,
          },
        }),
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (response.status !== 204) {
      await updateAgentBuildTask(requestId, agentId, {
        state: "failed",
        failureReason: `GitHub workflow dispatch returned HTTP ${response.status}`,
      });
      return {
        status: 502,
        body: {
          error: "github_workflow_dispatch_failed",
          upstreamStatus: response.status,
          requestId,
        },
      };
    }
    await updateAgentBuildTask(requestId, agentId, { state: "accepted" });
    return {
      status: 202,
      body: {
        requestId,
        state: "dispatch_accepted",
        statusUrl: `/api/platform/v1/builds/${requestId}`,
        limitation:
          "This workflow runs configured Gradle tasks only; generic emulator installation and UI testing are not implemented.",
      },
    };
  } catch {
    try {
      await updateAgentBuildTask(requestId, agentId, {
        state: "dispatch_unknown",
        failureReason:
          "Dispatch or durable state update failed; query this requestId before retrying",
      });
    } catch {
      // The initial durable row remains available for later reconciliation.
    }
    return {
      status: 503,
      body: {
        error: "github_workflow_dispatch_unavailable",
        requestId,
        state: "dispatch_unknown",
      },
    };
  }
}

export async function getAgentBuildStatus(
  requestId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  let task;
  try {
    task = await getAgentBuildTaskForAgent(requestId, agentId);
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }
  if (!task) return { status: 404, body: { error: "build_request_not_found" } };

  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };
  try {
    const lookup = await findAgentRun(requestId, token);
    if (lookup.errorStatus)
      return {
        status: 502,
        body: {
          error: "github_status_unavailable",
          upstreamStatus: lookup.errorStatus,
        },
      };
    const run = lookup.run;
    if (!run)
      return {
        status: 202,
        body: {
          requestId,
          state: task.state,
          runVisible: false,
          sourceRepository: task.repository,
          sourceRef: task.ref,
          sourceCommit: null,
          sourceCommitStatus: "pending",
          createdAt: task.createdAt,
        },
      };
    const provenance = await inspectSourceCommitProvenance(task, run, token);
    let persistentStateUpdated = true;
    try {
      await updateAgentBuildTask(requestId, agentId, {
        state: taskStateFromRun(run),
        githubRunId: String(run.id),
        githubStatus: run.status,
        conclusion: run.conclusion,
        sourceCommit: provenance.sourceCommit,
        runUrl: run.html_url,
        failureReason:
          run.conclusion && run.conclusion !== "success"
            ? `GitHub Actions concluded: ${run.conclusion}`
            : null,
      });
    } catch {
      persistentStateUpdated = false;
    }
    return {
      status: 200,
      body: {
        requestId,
        state: taskStateFromRun(run),
        persistentStateUpdated,
        runId: run.id,
        url: run.html_url,
        status: run.status,
        conclusion: run.conclusion,
        workflowCommit: run.head_sha,
        sourceRepository: task.repository,
        sourceRef: task.ref,
        ...provenance,
        createdAt: run.created_at,
        trigger: run.event,
      },
    };
  } catch {
    return { status: 503, body: { error: "github_status_unavailable" } };
  }
}

export async function getAgentBuildAudit(
  requestId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  try {
    const events = await listAgentAuditEventsForAgent(requestId, agentId);
    if (events.length === 0)
      return { status: 404, body: { error: "build_request_not_found" } };
    return {
      status: 200,
      body: {
        requestId,
        events,
        evidenceBoundary:
          "Audit events record platform-observed lifecycle actions; they do not by themselves prove a build, emulator, release, or physical-device test passed.",
      },
    };
  } catch {
    return { status: 503, body: { error: "agent_task_store_unavailable" } };
  }
}

export async function getAgentBuildArtifacts(
  requestId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  let task;
  try {
    task = await getAgentBuildTaskForAgent(requestId, agentId);
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }
  if (!task) return { status: 404, body: { error: "build_request_not_found" } };

  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };
  try {
    const lookup = await findAgentRun(requestId, token);
    if (lookup.errorStatus)
      return {
        status: 502,
        body: {
          error: "github_status_unavailable",
          upstreamStatus: lookup.errorStatus,
        },
      };
    const run = lookup.run;
    if (!run)
      return {
        status: 404,
        body: { error: "build_run_not_found", requestId },
      };
    const result = await githubJson<ArtifactPayload>(
      `/repos/${PLATFORM_REPOSITORY}/actions/runs/${run.id}/artifacts`,
      token,
    );
    if (!result.ok)
      return {
        status: 502,
        body: {
          error: "github_artifact_metadata_unavailable",
          upstreamStatus: result.status,
        },
      };
    return {
      status: 200,
      body: {
        requestId,
        runId: run.id,
        artifacts: (result.data?.artifacts ?? []).map(
          ({ id, name, size_in_bytes, expired, created_at }) => ({
            id,
            name,
            sizeBytes: size_in_bytes,
            expired,
            createdAt: created_at,
            downloadPath: `/api/platform/v1/builds/${requestId}/artifacts/${id}/download`,
          }),
        ),
        download:
          "Follow a returned downloadPath with the same artifacts:read bearer token. The endpoint verifies run membership and redirects to GitHub's short-lived signed archive URL without storing or logging it.",
      },
    };
  } catch {
    return {
      status: 503,
      body: { error: "github_artifact_metadata_unavailable" },
    };
  }
}

export async function getAgentArtifactDownload(
  requestId: string,
  rawArtifactId: string,
  agentId: string,
): Promise<PlatformApiResult> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId))
    return { status: 400, body: { error: "invalid_request_id" } };
  if (!/^[1-9][0-9]{0,15}$/.test(rawArtifactId))
    return { status: 400, body: { error: "invalid_artifact_id" } };
  const artifactId = Number(rawArtifactId);
  if (!Number.isSafeInteger(artifactId))
    return { status: 400, body: { error: "invalid_artifact_id" } };
  let task;
  try {
    task = await getAgentBuildTaskForAgent(requestId, agentId);
  } catch {
    return {
      status: 503,
      body: { error: "agent_task_store_unavailable" },
    };
  }
  if (!task) return { status: 404, body: { error: "build_request_not_found" } };

  const token = process.env.PLATFORM_GITHUB_ACTIONS_TOKEN;
  if (!token)
    return {
      status: 503,
      body: {
        error: "agent_build_control_not_configured",
        requiredConfiguration: "PLATFORM_GITHUB_ACTIONS_TOKEN",
      },
    };

  try {
    const lookup = await findAgentRun(requestId, token);
    if (lookup.errorStatus)
      return {
        status: 502,
        body: {
          error: "github_status_unavailable",
          upstreamStatus: lookup.errorStatus,
        },
      };
    if (!lookup.run)
      return {
        status: 404,
        body: { error: "build_run_not_found", requestId },
      };

    const listed = await githubJson<ArtifactPayload>(
      `/repos/${PLATFORM_REPOSITORY}/actions/runs/${lookup.run.id}/artifacts`,
      token,
    );
    if (!listed.ok)
      return {
        status: 502,
        body: {
          error: "github_artifact_metadata_unavailable",
          upstreamStatus: listed.status,
        },
      };
    const artifact = listed.data?.artifacts?.find(
      (candidate) => candidate.id === artifactId,
    );
    if (!artifact)
      return { status: 404, body: { error: "artifact_not_found_for_build" } };
    if (artifact.expired)
      return { status: 410, body: { error: "artifact_expired" } };

    const response = await fetch(
      `${GITHUB_API}/repos/${PLATFORM_REPOSITORY}/actions/artifacts/${artifactId}/zip`,
      {
        headers: githubHeaders(token),
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (![301, 302, 303].includes(response.status))
      return {
        status: response.status === 404 ? 404 : 502,
        body: {
          error: "github_artifact_download_unavailable",
          upstreamStatus: response.status,
        },
      };
    const location = response.headers.get("location");
    if (!location)
      return {
        status: 502,
        body: { error: "github_artifact_redirect_missing" },
      };
    let target: URL;
    try {
      target = new URL(location);
    } catch {
      return {
        status: 502,
        body: { error: "github_artifact_redirect_invalid" },
      };
    }
    if (target.protocol !== "https:")
      return {
        status: 502,
        body: { error: "github_artifact_redirect_invalid" },
      };
    return { status: 302, body: { location: target.toString() } };
  } catch {
    return {
      status: 503,
      body: { error: "github_artifact_download_unavailable" },
    };
  }
}

export function registerPlatformApi(app: Express) {
  app.get("/api/platform/v1/capabilities", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json(PLATFORM_CAPABILITIES);
  });

  app.get("/api/platform/v1/builds/latest", async (_req, res) => {
    try {
      const url = `${GITHUB_API}/repos/${PLATFORM_REPOSITORY}/actions/workflows/${WORKFLOW_FILE}/runs?branch=main&per_page=1`;
      const response = await fetch(url, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "emulator-android-engineering-platform",
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        res.status(502).json({ error: "github_status_unavailable" });
        return;
      }
      const payload = (await response.json()) as RunPayload;
      const run = payload.workflow_runs?.[0];
      res.setHeader("Cache-Control", "public, max-age=15");
      res.json({
        run: run
          ? {
              id: run.id,
              url: run.html_url,
              status: run.status,
              conclusion: run.conclusion,
              commitSha: run.head_sha,
              createdAt: run.created_at,
              trigger: run.event,
            }
          : null,
      });
    } catch {
      res.status(503).json({ error: "github_status_unavailable" });
    }
  });

  app.post(
    "/api/platform/v1/builds",
    requireAgentScope("build:dispatch"),
    async (req: Request<unknown, unknown, DispatchBody>, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await dispatchAgentBuild(req.body ?? {}, identity.agentId);
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId",
    requireAgentScope("build:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentBuildStatus(
        req.params.requestId,
        identity.agentId,
      );
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId/artifacts",
    requireAgentScope("artifacts:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentBuildArtifacts(
        req.params.requestId,
        identity.agentId,
      );
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId/audit",
    requireAgentScope("build:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentBuildAudit(
        req.params.requestId,
        identity.agentId,
      );
      res.status(result.status).json(result.body);
    },
  );

  app.get(
    "/api/platform/v1/builds/:requestId/artifacts/:artifactId/download",
    requireAgentScope("artifacts:read"),
    async (req, res) => {
      const identity = res.locals.agent as AgentIdentity;
      const result = await getAgentArtifactDownload(
        req.params.requestId,
        req.params.artifactId,
        identity.agentId,
      );
      if (result.status === 302 && typeof result.body.location === "string") {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Location", result.body.location);
        res.status(302).end();
        return;
      }
      res.status(result.status).json(result.body);
    },
  );
}
