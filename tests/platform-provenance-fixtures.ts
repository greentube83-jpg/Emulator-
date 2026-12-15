import { deflateRawSync } from "node:zlib";

export const provenanceRun = {
  id: 987654,
  html_url: "https://github.com/greentube83-jpg/Emulator-/actions/runs/987654",
  status: "completed",
  conclusion: "success",
  head_sha: "a".repeat(40),
  created_at: "2026-12-12T05:08:00Z",
  event: "workflow_dispatch",
  display_title: "external-android-36e5d67f-24c4-4f17-a359-bf0ddf53ce91",
  run_attempt: 2,
};

export const provenanceReport = {
  schemaVersion: 1,
  workflowRunId: String(provenanceRun.id),
  workflowRunAttempt: provenanceRun.run_attempt,
  workflowCommit: provenanceRun.head_sha,
  sourceRepository: "example/mobile",
  sourceRef: "main",
  sourceCommit: "b".repeat(40),
};

const encoder = new TextEncoder();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(
  path: string,
  contents: Uint8Array,
  compress: boolean,
): Buffer {
  const name = encoder.encode(path);
  const crc = crc32(contents);
  const data = Buffer.from(contents);
  const compressed = compress ? deflateRawSync(data) : data;
  const method = compress ? 8 : 0;
  const local = Buffer.alloc(30 + name.length + compressed.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(contents.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  Buffer.from(name).copy(local, 30);
  compressed.copy(local, 30 + name.length);

  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(contents.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt32LE(0, 42);
  Buffer.from(name).copy(central, 46);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(local.length, 16);

  return Buffer.concat([local, central, end]);
}

export function makeStoredZip(path: string, contents: Uint8Array): Buffer {
  return makeZip(path, contents, false);
}

export function makeReportArchive(
  report: Record<string, unknown> = provenanceReport,
  path = "report.json",
): Buffer {
  return makeZip(path, encoder.encode(JSON.stringify(report)), true);
}

export function makeMalformedReportArchive(): Buffer {
  return makeZip("report.json", encoder.encode("{"), true);
}

export function makeInvalidZipArchive(): Buffer {
  return deflateRawSync(Buffer.from("not a ZIP archive"));
}
