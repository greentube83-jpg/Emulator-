#!/usr/bin/env python3
"""Trusted helpers for the isolated external Android build workflow.

Gradle and all project-provided build logic run only from the ``build`` command,
which is invoked with a clean environment as an unprivileged user. Transfer
collection and validation run as trusted workflow code in separate steps/jobs.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

MAX_TASKS = 30
MAX_TASK_INPUT_BYTES = 4096
MAX_CANDIDATES = 8
MAX_CANDIDATE_BYTES = 256 * 1024 * 1024
MAX_TOTAL_CANDIDATE_BYTES = 512 * 1024 * 1024
MAX_MANIFEST_BYTES = 64 * 1024
MAX_SCAN_ENTRIES = 200_000
CHUNK_BYTES = 1024 * 1024
SHA_RE = re.compile(r"\A(?:[0-9a-f]{40}|[0-9a-f]{64})\Z")
REPOSITORY_PART_RE = re.compile(r"\A[A-Za-z0-9_.-]+\Z")
TASK_RE = re.compile(r"\A:?[A-Za-z][A-Za-z0-9_.:-]*\Z")
CANDIDATE_NAME_RE = re.compile(r"\Acandidate-[0-9]{4}\.(?:apk|aab)\Z")

METADATA_FIELDS = (
    "workflowRunId",
    "workflowRunAttempt",
    "workflowCommit",
    "sourceRepository",
    "sourceRef",
    "sourceCommit",
    "gradleTasks",
)


class PipelineError(ValueError):
    """Raised when a workflow input or artifact violates the closed contract."""


def _git_env() -> dict[str, str]:
    """Return a minimal public-Git environment without inherited Git credentials."""
    env = {key: os.environ[key] for key in ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR") if key in os.environ}
    env.update(
        {
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_TERMINAL_PROMPT": "0",
        }
    )
    return env


def normalize_source(repository_url: str) -> tuple[str, str]:
    """Validate a public GitHub HTTPS URL and return owner/repo and clone URL."""
    if not isinstance(repository_url, str) or len(repository_url) > 512:
        raise PipelineError("Repository must be a public GitHub HTTPS URL")
    try:
        parsed = urlsplit(repository_url)
        port = parsed.port
    except ValueError as exc:
        raise PipelineError("Invalid repository URL") from exc
    if (
        parsed.scheme != "https"
        or parsed.netloc.lower() != "github.com"
        or parsed.query
        or parsed.fragment
        or parsed.username is not None
        or parsed.password is not None
        or port is not None
    ):
        raise PipelineError("Only public HTTPS GitHub repositories are supported")
    path = parsed.path.strip("/")
    parts = path.split("/") if path else []
    if len(parts) != 2:
        raise PipelineError("Expected https://github.com/OWNER/REPOSITORY")
    owner, repo = parts
    if repo.endswith(".git"):
        repo = repo[:-4]
    if (
        not REPOSITORY_PART_RE.fullmatch(owner)
        or not REPOSITORY_PART_RE.fullmatch(repo)
        or owner in {".", ".."}
        or repo in {".", ".."}
    ):
        raise PipelineError("Expected a plain GitHub owner/repository path")
    source_repository = f"{owner}/{repo}"
    return source_repository, f"https://github.com/{source_repository}.git"


def validate_source_ref(source_ref: str) -> str:
    """Validate a single Git ref or full object ID without shell interpretation."""
    if not isinstance(source_ref, str) or not source_ref or len(source_ref) > 200:
        raise PipelineError("Invalid source ref")
    if source_ref.startswith("-") or any(ord(char) < 32 or char.isspace() for char in source_ref):
        raise PipelineError("Invalid source ref")
    if SHA_RE.fullmatch(source_ref):
        return source_ref
    result = subprocess.run(
        ["git", "check-ref-format", "--allow-onelevel", source_ref],
        env=_git_env(),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    if result.returncode:
        raise PipelineError("Invalid Git ref")
    return source_ref


def parse_gradle_tasks(raw_tasks: str) -> list[str]:
    """Parse a bounded task list; options and shell syntax are not accepted."""
    if not isinstance(raw_tasks, str) or not raw_tasks or len(raw_tasks.encode("utf-8")) > MAX_TASK_INPUT_BYTES:
        raise PipelineError("Provide between 1 and 30 Gradle task names")
    try:
        tasks = shlex.split(raw_tasks, posix=True)
    except ValueError as exc:
        raise PipelineError("Invalid Gradle task list") from exc
    if not 1 <= len(tasks) <= MAX_TASKS or any(not TASK_RE.fullmatch(task) for task in tasks):
        raise PipelineError("Provide up to 30 plain Gradle task names; options are not accepted")
    return tasks


def _validate_task_list(tasks: Any) -> list[str]:
    if not isinstance(tasks, list) or not tasks or len(tasks) > MAX_TASKS:
        raise PipelineError("Invalid Gradle task metadata")
    if any(not isinstance(task, str) or not TASK_RE.fullmatch(task) for task in tasks):
        raise PipelineError("Invalid Gradle task metadata")
    return tasks


def _valid_sha(value: Any, label: str) -> str:
    if not isinstance(value, str) or not SHA_RE.fullmatch(value):
        raise PipelineError(f"Invalid {label} SHA")
    return value


def validate_metadata(metadata: dict[str, Any]) -> dict[str, Any]:
    """Validate trusted workflow/source metadata against the report contract."""
    if not isinstance(metadata, dict) or set(metadata) != set(METADATA_FIELDS):
        raise PipelineError("Workflow metadata fields do not match the contract")
    run_id = metadata["workflowRunId"]
    attempt = metadata["workflowRunAttempt"]
    if not isinstance(run_id, str) or not re.fullmatch(r"[0-9]{1,30}", run_id):
        raise PipelineError("Invalid workflow run ID")
    if isinstance(attempt, bool) or not isinstance(attempt, int) or attempt < 1:
        raise PipelineError("Invalid workflow run attempt")
    workflow_commit = _valid_sha(metadata["workflowCommit"], "workflow")
    source_commit = _valid_sha(metadata["sourceCommit"], "source")
    source_repository = metadata["sourceRepository"]
    if not isinstance(source_repository, str) or source_repository.count("/") != 1:
        raise PipelineError("Invalid source repository metadata")
    owner, repo = source_repository.split("/", 1)
    if (
        not REPOSITORY_PART_RE.fullmatch(owner)
        or not REPOSITORY_PART_RE.fullmatch(repo)
        or owner in {".", ".."}
        or repo in {".", ".."}
    ):
        raise PipelineError("Invalid source repository metadata")
    source_ref = validate_source_ref(metadata["sourceRef"])
    tasks = _validate_task_list(metadata["gradleTasks"])
    return {
        "workflowRunId": run_id,
        "workflowRunAttempt": attempt,
        "workflowCommit": workflow_commit,
        "sourceRepository": source_repository,
        "sourceRef": source_ref,
        "sourceCommit": source_commit,
        "gradleTasks": tasks,
    }


def resolve_source(repository_url: str, source_ref: str) -> dict[str, str]:
    """Resolve the requested ref to a commit before any Gradle code is run."""
    source_repository, clone_url = normalize_source(repository_url)
    ref = validate_source_ref(source_ref)
    with tempfile.TemporaryDirectory(prefix="external-android-resolve-") as temporary:
        checkout = Path(temporary) / "source"
        subprocess.run(["git", "init", "--quiet", str(checkout)], env=_git_env(), check=True)
        subprocess.run(
            ["git", "-C", str(checkout), "fetch", "--no-tags", "--depth=1", "--no-recurse-submodules", clone_url, ref],
            env=_git_env(),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            check=True,
            text=True,
        )
        commit = subprocess.run(
            ["git", "-C", str(checkout), "rev-parse", "--verify", "FETCH_HEAD^{commit}"],
            env=_git_env(),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=True,
            text=True,
        ).stdout.strip().lower()
    _valid_sha(commit, "resolved source")
    return {"sourceRepository": source_repository, "cloneUrl": clone_url, "sourceRef": ref, "sourceCommit": commit}


def _write_github_output(values: dict[str, str]) -> None:
    output_path = os.environ.get("GITHUB_OUTPUT")
    if not output_path:
        raise PipelineError("GITHUB_OUTPUT is unavailable")
    lines = []
    for key, value in values.items():
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key) or "\n" in value or "\r" in value:
            raise PipelineError("Unsafe workflow output")
        lines.append(f"{key}={value}\n")
    with open(output_path, "a", encoding="utf-8") as stream:
        stream.writelines(lines)


def command_resolve() -> int:
    repository_url = os.environ.get("SOURCE_REPOSITORY_URL", "")
    source_ref = os.environ.get("SOURCE_REF", "")
    tasks = parse_gradle_tasks(os.environ.get("GRADLE_TASKS", ""))
    metadata = resolve_source(repository_url, source_ref)
    workflow_commit = _valid_sha(os.environ.get("WORKFLOW_COMMIT", ""), "workflow")
    run_id = os.environ.get("WORKFLOW_RUN_ID", "")
    if not re.fullmatch(r"[0-9]{1,30}", run_id):
        raise PipelineError("Invalid workflow run ID")
    attempt_text = os.environ.get("WORKFLOW_RUN_ATTEMPT", "")
    if not attempt_text.isdigit() or int(attempt_text) < 1:
        raise PipelineError("Invalid workflow run attempt")
    _write_github_output(
        {
            "source_repository": metadata["sourceRepository"],
            "clone_url": metadata["cloneUrl"],
            "source_ref": metadata["sourceRef"],
            "source_commit": metadata["sourceCommit"],
            "gradle_tasks_json": json.dumps(tasks, separators=(",", ":")),
            "workflow_commit": workflow_commit,
            "workflow_run_id": run_id,
            "workflow_run_attempt": str(int(attempt_text)),
        }
    )
    print(f"Resolved {metadata['sourceRepository']}@{metadata['sourceRef']} to {metadata['sourceCommit']}")
    return 0


def _run_git(args: list[str], cwd: Path) -> str:
    result = subprocess.run(
        ["git", *args],
        cwd=cwd,
        env=_git_env(),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=True,
    )
    return result.stdout.strip()


def _find_gradle_wrapper(project_root: Path) -> Path:
    root = project_root.resolve(strict=True)
    wrappers: list[Path] = []
    visited = 0
    for current, directories, filenames in os.walk(root, followlinks=False):
        directories[:] = [name for name in directories if name not in {".git", ".gradle", "node_modules"}]
        visited += len(directories) + len(filenames)
        if visited > MAX_SCAN_ENTRIES:
            raise PipelineError("Project contains too many entries to inspect safely")
        for name in filenames:
            if name != "gradlew":
                continue
            wrapper = Path(current) / name
            mode = wrapper.lstat().st_mode
            if not stat.S_ISREG(mode):
                raise PipelineError("Gradle wrapper must be a regular file, not a symlink")
            resolved = wrapper.resolve(strict=True)
            if root not in resolved.parents:
                raise PipelineError("Gradle wrapper escapes the project directory")
            wrappers.append(wrapper)
    if not wrappers:
        raise PipelineError("No Gradle wrapper found; refusing to use ambient Gradle")
    return sorted(wrappers)[0]


def command_build(args: argparse.Namespace) -> int:
    source_repository, clone_url = normalize_source(args.repository_url)
    del source_repository
    source_commit = _valid_sha(args.source_commit, "source")
    try:
        tasks = json.loads(args.tasks_json)
    except json.JSONDecodeError as exc:
        raise PipelineError("Invalid Gradle task JSON") from exc
    tasks = _validate_task_list(tasks)
    project_root = Path(args.project_dir)
    if project_root.exists() and any(project_root.iterdir()):
        raise PipelineError("Build project directory must be empty")
    project_root.mkdir(parents=True, exist_ok=True)
    _run_git(["init", "--quiet"], project_root)
    _run_git(["remote", "add", "origin", clone_url], project_root)
    _run_git(["fetch", "--no-tags", "--depth=1", "--no-recurse-submodules", "origin", source_commit], project_root)
    _run_git(["checkout", "--quiet", "--detach", source_commit], project_root)
    checked_out_commit = _run_git(["rev-parse", "--verify", "HEAD^{commit}"], project_root).lower()
    if checked_out_commit != source_commit:
        raise PipelineError("Checked-out source SHA differs from the resolver SHA")
    print(f"Verified source SHA before Gradle: {checked_out_commit}")
    wrapper = _find_gradle_wrapper(project_root)
    wrapper.chmod(wrapper.stat().st_mode | 0o111)
    result = subprocess.run(
        [str(wrapper), "--no-daemon", "--no-build-cache", *tasks],
        cwd=wrapper.parent,
        env=os.environ.copy(),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.STDOUT,
        check=False,
    )
    if result.returncode:
        print(f"Gradle exited with status {result.returncode}")
    else:
        print("Configured Gradle tasks completed")
    return result.returncode


def _lstat_regular(path: Path, label: str) -> os.stat_result:
    try:
        metadata = path.lstat()
    except OSError as exc:
        raise PipelineError(f"Missing {label}") from exc
    if not stat.S_ISREG(metadata.st_mode):
        raise PipelineError(f"{label} must be a regular file, not a symlink or special file")
    return metadata


def _candidate_files(project_root: Path) -> list[Path]:
    root = project_root.resolve(strict=True)
    if not root.is_dir() or project_root.is_symlink():
        raise PipelineError("Project root must be a real directory")
    result: list[Path] = []
    visited = 0
    for current, directories, filenames in os.walk(root, followlinks=False):
        kept_directories = []
        for name in directories:
            child = Path(current) / name
            if name in {".git", ".gradle", "node_modules"}:
                continue
            if child.is_symlink():
                continue
            kept_directories.append(name)
        directories[:] = kept_directories
        visited += len(directories) + len(filenames)
        if visited > MAX_SCAN_ENTRIES:
            raise PipelineError("Project contains too many entries to collect safely")
        for name in filenames:
            if Path(name).suffix.lower() not in {".apk", ".aab"}:
                continue
            candidate = Path(current) / name
            relative = candidate.relative_to(root)
            if not relative.parts or any(part in {"", ".", ".."} for part in relative.parts):
                raise PipelineError("Candidate path is unsafe")
            for parent in [candidate.parent, *candidate.parents]:
                if parent == root.parent:
                    break
                try:
                    parent_mode = parent.lstat().st_mode
                except OSError as exc:
                    raise PipelineError("Candidate path changed during collection") from exc
                if stat.S_ISLNK(parent_mode):
                    raise PipelineError("Candidate path contains a symlink directory")
                if parent == root:
                    break
            info = _lstat_regular(candidate, "APK/AAB candidate")
            if info.st_size <= 0:
                raise PipelineError("APK/AAB candidate is empty")
            result.append(candidate)
    return sorted(result, key=lambda path: path.relative_to(root).as_posix())


def _copy_hash_bounded(source: Path, destination: Path, maximum: int) -> tuple[int, str]:
    if not hasattr(os, "O_NOFOLLOW"):
        raise PipelineError("This platform cannot enforce no-follow artifact opens")
    try:
        source_fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError as exc:
        raise PipelineError("Could not safely open APK/AAB candidate") from exc
    digest = hashlib.sha256()
    copied = 0
    try:
        source_stat = os.fstat(source_fd)
        if not stat.S_ISREG(source_stat.st_mode):
            raise PipelineError("APK/AAB candidate changed to a non-regular file")
        if source_stat.st_size <= 0 or source_stat.st_size > maximum:
            raise PipelineError("APK/AAB candidate exceeds the per-file size limit")
        destination_fd = os.open(
            destination,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
            0o600,
        )
        try:
            with os.fdopen(source_fd, "rb", closefd=False) as source_stream, os.fdopen(
                destination_fd, "wb", closefd=False
            ) as destination_stream:
                while True:
                    chunk = source_stream.read(CHUNK_BYTES)
                    if not chunk:
                        break
                    copied += len(chunk)
                    if copied > maximum:
                        raise PipelineError("APK/AAB candidate exceeds the per-file size limit")
                    digest.update(chunk)
                    destination_stream.write(chunk)
                destination_stream.flush()
                os.fsync(destination_stream.fileno())
            if copied != source_stat.st_size:
                raise PipelineError("APK/AAB candidate changed while being copied")
        finally:
            os.close(destination_fd)
    finally:
        os.close(source_fd)
    return copied, digest.hexdigest()


def _json_bytes(value: Any) -> bytes:
    return (json.dumps(value, sort_keys=True, indent=2) + "\n").encode("utf-8")


def _write_json_file(path: Path, value: Any, maximum: int = MAX_MANIFEST_BYTES) -> None:
    data = _json_bytes(value)
    if len(data) > maximum:
        raise PipelineError("Workflow report exceeds the size limit")
    with path.open("xb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())


def collect_candidates(
    project_dir: Path | str,
    transfer_dir: Path | str,
    metadata: dict[str, Any],
    build_status: str,
) -> dict[str, Any]:
    """Copy only bounded regular APK/AAB files into a fresh transfer directory."""
    trusted_metadata = validate_metadata(metadata)
    if build_status not in {"success", "failure", "cancelled", "skipped"}:
        raise PipelineError("Invalid build status")
    transfer_root = Path(transfer_dir)
    if transfer_root.is_symlink() or (
        transfer_root.exists() and (not transfer_root.is_dir() or any(transfer_root.iterdir()))
    ):
        raise PipelineError("Candidate transfer directory must be new and empty")
    transfer_root.mkdir(parents=True, exist_ok=True, mode=0o700)
    transfer_root.chmod(0o700)
    candidate_root = transfer_root / "candidates"
    candidate_root.mkdir(mode=0o700)
    manifest: dict[str, Any] = {
        "schemaVersion": 1,
        **trusted_metadata,
        "buildStatus": build_status,
        "collectionStatus": "failed",
        "candidates": [],
        "error": None,
    }
    try:
        source_files = _candidate_files(Path(project_dir))
        if not source_files:
            raise PipelineError("No APK/AAB candidates were produced")
        if len(source_files) > MAX_CANDIDATES:
            raise PipelineError("APK/AAB candidate count exceeds the limit")
        total = 0
        records = []
        for index, source in enumerate(source_files, start=1):
            extension = source.suffix.lower()
            filename = f"candidate-{index:04d}{extension}"
            destination = candidate_root / filename
            byte_count, digest = _copy_hash_bounded(source, destination, MAX_CANDIDATE_BYTES)
            total += byte_count
            if total > MAX_TOTAL_CANDIDATE_BYTES:
                raise PipelineError("Total APK/AAB candidate size exceeds the transfer limit")
            records.append({"filename": filename, "bytes": byte_count, "sha256": digest})
        manifest["candidates"] = records
        manifest["collectionStatus"] = "success"
    except (PipelineError, OSError) as exc:
        shutil.rmtree(candidate_root)
        candidate_root.mkdir(mode=0o700)
        manifest["error"] = str(exc)[:1000]
    _write_json_file(transfer_root / "candidate-manifest.json", manifest)
    return manifest


def _json_no_duplicates(raw: bytes, label: str) -> Any:
    def reject_duplicates(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in pairs:
            if key in result:
                raise PipelineError(f"Duplicate JSON key in {label}")
            result[key] = value
        return result

    try:
        return json.loads(raw.decode("utf-8"), object_pairs_hook=reject_duplicates)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise PipelineError(f"Invalid JSON in {label}") from exc


def _hash_regular_bounded(path: Path, expected_bytes: int) -> str:
    if not hasattr(os, "O_NOFOLLOW"):
        raise PipelineError("This platform cannot enforce no-follow artifact opens")
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError as exc:
        raise PipelineError("Could not safely open transferred candidate") from exc
    digest = hashlib.sha256()
    count = 0
    try:
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode) or before.st_size != expected_bytes:
            raise PipelineError("Transferred candidate is not a regular file of the reported size")
        while True:
            chunk = os.read(fd, CHUNK_BYTES)
            if not chunk:
                break
            count += len(chunk)
            if count > MAX_CANDIDATE_BYTES:
                raise PipelineError("Transferred candidate exceeds the per-file size limit")
            digest.update(chunk)
        after = os.fstat(fd)
        if count != expected_bytes or after.st_size != before.st_size or after.st_mtime_ns != before.st_mtime_ns:
            raise PipelineError("Transferred candidate changed during validation")
    finally:
        os.close(fd)
    return digest.hexdigest()


def validate_transfer(
    transfer_dir: Path | str,
    expected_metadata: dict[str, Any],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Validate transfer paths, metadata, bounds, and candidate content hashes."""
    expected = validate_metadata(expected_metadata)
    root = Path(transfer_dir)
    try:
        root_stat = root.lstat()
    except OSError as exc:
        raise PipelineError("Candidate transfer artifact is missing") from exc
    if not stat.S_ISDIR(root_stat.st_mode):
        raise PipelineError("Candidate transfer root must be a real directory")
    manifest_path = root / "candidate-manifest.json"
    manifest_stat = _lstat_regular(manifest_path, "candidate manifest")
    if manifest_stat.st_size <= 0 or manifest_stat.st_size > MAX_MANIFEST_BYTES:
        raise PipelineError("Candidate manifest exceeds the size limit")
    manifest = _json_no_duplicates(manifest_path.read_bytes(), "candidate manifest")
    if not isinstance(manifest, dict) or manifest.get("schemaVersion") != 1:
        raise PipelineError("Unsupported candidate manifest schema")
    allowed_manifest_fields = set(METADATA_FIELDS) | {
        "schemaVersion",
        "buildStatus",
        "collectionStatus",
        "candidates",
        "error",
    }
    if set(manifest) != allowed_manifest_fields:
        raise PipelineError("Candidate manifest fields do not match the contract")
    for key, expected_value in expected.items():
        if manifest.get(key) != expected_value:
            raise PipelineError(f"Candidate manifest has mismatched {key}")
    if manifest.get("buildStatus") not in {"success", "failure", "cancelled", "skipped"}:
        raise PipelineError("Candidate manifest has invalid build status")
    if manifest.get("collectionStatus") != "success":
        raise PipelineError("Candidate collection did not complete successfully")
    if manifest.get("error") is not None:
        raise PipelineError("Successful candidate collection cannot contain an error")
    records = manifest.get("candidates")
    if not isinstance(records, list) or not 1 <= len(records) <= MAX_CANDIDATES:
        raise PipelineError("Candidate manifest has an invalid file count")
    candidate_root = root / "candidates"
    try:
        candidate_root_stat = candidate_root.lstat()
    except OSError as exc:
        raise PipelineError("Candidate directory is missing") from exc
    if not stat.S_ISDIR(candidate_root_stat.st_mode):
        raise PipelineError("Candidate directory must be a real directory")
    expected_names: set[str] = set()
    artifacts: list[dict[str, Any]] = []
    total = 0
    for record in records:
        if not isinstance(record, dict) or set(record) != {"filename", "bytes", "sha256"}:
            raise PipelineError("Candidate record fields do not match the contract")
        filename = record["filename"]
        byte_count = record["bytes"]
        digest = record["sha256"]
        if not isinstance(filename, str) or not CANDIDATE_NAME_RE.fullmatch(filename):
            raise PipelineError("Candidate filename is unsafe")
        if filename in expected_names:
            raise PipelineError("Candidate filename is duplicated")
        expected_names.add(filename)
        if isinstance(byte_count, bool) or not isinstance(byte_count, int) or not 1 <= byte_count <= MAX_CANDIDATE_BYTES:
            raise PipelineError("Candidate size is invalid or exceeds the limit")
        _valid_sha(digest, "candidate")
        total += byte_count
        if total > MAX_TOTAL_CANDIDATE_BYTES:
            raise PipelineError("Total candidate size exceeds the transfer limit")
        candidate = candidate_root / filename
        candidate_stat = _lstat_regular(candidate, "transferred candidate")
        if candidate_stat.st_size != byte_count:
            raise PipelineError("Transferred candidate size differs from the manifest")
        actual_digest = _hash_regular_bounded(candidate, byte_count)
        if actual_digest != digest:
            raise PipelineError("Transferred candidate SHA-256 differs from the manifest")
        artifacts.append({"filename": filename, "bytes": byte_count, "sha256": actual_digest})
    try:
        entries = list(os.scandir(candidate_root))
    except OSError as exc:
        raise PipelineError("Could not enumerate transferred candidates") from exc
    actual_names = {entry.name for entry in entries}
    if actual_names != expected_names:
        raise PipelineError("Candidate directory contains missing or unexpected files")
    with os.scandir(root) as root_entries:
        for entry in root_entries:
            if entry.name not in {"candidate-manifest.json", "candidates"}:
                raise PipelineError("Candidate transfer contains an unexpected path")
            if entry.name == "candidates" and entry.is_symlink():
                raise PipelineError("Candidate directory cannot be a symlink")
    return manifest, artifacts


def _metadata_from_env(prefix: str = "") -> dict[str, Any]:
    def get(name: str) -> str:
        return os.environ.get(prefix + name, "")

    try:
        tasks = json.loads(get("GRADLE_TASKS_JSON"))
        attempt = int(get("WORKFLOW_RUN_ATTEMPT"))
    except (json.JSONDecodeError, ValueError) as exc:
        raise PipelineError("Invalid trusted workflow metadata") from exc
    return {
        "workflowRunId": get("WORKFLOW_RUN_ID"),
        "workflowRunAttempt": attempt,
        "workflowCommit": get("WORKFLOW_COMMIT"),
        "sourceRepository": get("SOURCE_REPOSITORY"),
        "sourceRef": get("SOURCE_REF"),
        "sourceCommit": get("SOURCE_COMMIT"),
        "gradleTasks": tasks,
    }


def _write_validation_output(values: dict[str, str]) -> None:
    output_path = os.environ.get("GITHUB_OUTPUT")
    if not output_path:
        return
    with open(output_path, "a", encoding="utf-8") as stream:
        for key, value in values.items():
            if "\n" in value or "\r" in value:
                raise PipelineError("Unsafe validator output")
            stream.write(f"{key}={value}\n")


def validate_for_workflow(transfer_dir: Path | str, report_path: Path | str, metadata: dict[str, Any]) -> tuple[dict[str, Any], bool, str]:
    trusted = validate_metadata(metadata)
    report = {
        "schemaVersion": 1,
        **trusted,
        "buildStatus": "unknown",
        "validationStatus": "FAILED",
        "validatedArtifacts": [],
        "smoke": {"status": "NOT_REQUESTED"},
        "errors": [],
    }
    smoke_requested = os.environ.get("EMULATOR_SMOKE", "false").lower() == "true"
    smoke_filename = ""
    validation_ok = False
    try:
        manifest, artifacts = validate_transfer(transfer_dir, trusted)
        report["buildStatus"] = manifest["buildStatus"]
        report["validatedArtifacts"] = artifacts
        if manifest["buildStatus"] == "success":
            report["validationStatus"] = "PASSED"
            report["status"] = "PASSED"
            validation_ok = True
            if smoke_requested:
                apks = [item["filename"] for item in artifacts if item["filename"].endswith(".apk")]
                if apks:
                    smoke_filename = apks[0]
                    report["smoke"] = {"status": "BLOCKED", "testOutcome": "NOT_STARTED", "phase": "emulator_boot"}
                else:
                    report["smoke"] = {"status": "BLOCKED", "testOutcome": "NOT_RUN", "phase": "apk-selection", "failureReason": "No validated APK candidate was transferred"}
            else:
                report["smoke"] = {"status": "NOT_REQUESTED"}
        else:
            report["buildStatus"] = manifest["buildStatus"]
            report["validationStatus"] = "PARTIAL"
            report["status"] = "FAILED"
            report["errors"].append("The configured Gradle task step did not complete successfully")
            if smoke_requested:
                report["smoke"] = {"status": "BLOCKED", "testOutcome": "NOT_RUN", "phase": "build"}
    except (PipelineError, OSError) as exc:
        report["status"] = "BLOCKED"
        report["validationStatus"] = "FAILED"
        report["errors"].append(str(exc)[:1000])
        if smoke_requested:
            report["smoke"] = {"status": "BLOCKED", "testOutcome": "NOT_RUN", "phase": "validation"}
    output = Path(report_path)
    output.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if output.exists() or output.is_symlink():
        raise PipelineError("Validation report destination must be new")
    _write_json_file(output, report)
    _write_validation_output({"validation_ok": str(validation_ok).lower(), "smoke_apk_filename": smoke_filename})
    return report, validation_ok, smoke_filename


def _bounded_smoke_summary(smoke_path: Path) -> dict[str, Any]:
    info = _lstat_regular(smoke_path, "trusted emulator smoke report")
    if info.st_size <= 0 or info.st_size > 256 * 1024:
        raise PipelineError("Emulator smoke report is invalid or too large")
    payload = _json_no_duplicates(smoke_path.read_bytes(), "emulator smoke report")
    if not isinstance(payload, dict):
        raise PipelineError("Emulator smoke report must be a JSON object")
    result: dict[str, Any] = {
        "status": str(payload.get("status", "BLOCKED"))[:64],
        "testOutcome": str(payload.get("testOutcome", "UNKNOWN"))[:64],
        "phase": str(payload.get("phase", "unknown"))[:128],
    }
    reason = payload.get("failureReason")
    if isinstance(reason, str) and reason:
        result["failureReason"] = reason[:2000]
    checks = payload.get("checks")
    if isinstance(checks, dict):
        result["checks"] = {str(key)[:80]: value for key, value in list(checks.items())[:32] if isinstance(value, bool)}
    artifacts = payload.get("artifacts")
    if isinstance(artifacts, dict):
        result["artifacts"] = {
            str(key)[:80]: value
            for key, value in list(artifacts.items())[:32]
            if value is None or isinstance(value, bool) or (isinstance(value, str) and len(value) <= 128)
        }
    return result


def finalize_report(report_path: Path | str, smoke_report_path: Path | str | None) -> dict[str, Any]:
    target = Path(report_path)
    info = _lstat_regular(target, "validation report")
    if info.st_size > MAX_MANIFEST_BYTES:
        raise PipelineError("Validation report exceeds the size limit")
    report = _json_no_duplicates(target.read_bytes(), "validation report")
    if not isinstance(report, dict):
        raise PipelineError("Validation report must be a JSON object")
    initial_smoke = report.get("smoke")
    smoke_pending = isinstance(initial_smoke, dict) and initial_smoke.get("testOutcome") == "NOT_STARTED"
    smoke_summary_loaded = False
    finalization_error: str | None = None
    if smoke_report_path:
        path = Path(smoke_report_path)
        if path.exists() or path.is_symlink():
            try:
                report["smoke"] = _bounded_smoke_summary(path)
                smoke_summary_loaded = True
            except (PipelineError, OSError) as exc:
                if not smoke_pending:
                    raise
                finalization_error = str(exc)[:1000]
        elif smoke_pending:
            finalization_error = "The requested emulator smoke produced no trusted report"
    elif smoke_pending:
        finalization_error = "The requested emulator smoke report path was not provided"

    if finalization_error:
        report["smoke"] = {
            "status": "BLOCKED",
            "testOutcome": "FINALIZATION_FAILED",
            "phase": "report-finalization",
            "failureReason": finalization_error,
        }
        report["status"] = "BLOCKED"
        errors = report.setdefault("errors", [])
        if isinstance(errors, list):
            errors.append(f"Smoke report finalization failed: {finalization_error}")
        report["finalizationStatus"] = "FAILED"
    else:
        report["finalizationStatus"] = "PASSED" if smoke_summary_loaded else "NOT_REQUIRED"

    smoke = report.get("smoke")
    if report.get("validationStatus") == "PASSED" and isinstance(smoke, dict) and smoke.get("status") != "NOT_REQUESTED":
        if smoke.get("status") == "REAL + VERIFIED" and smoke.get("testOutcome") == "PASSED":
            report["status"] = "PASSED"
        elif smoke.get("status") == "PARTIAL":
            report["status"] = "PARTIAL"
        else:
            report["status"] = "BLOCKED"
    _write_final = _json_bytes(report)
    if len(_write_final) > MAX_MANIFEST_BYTES:
        raise PipelineError("Final workflow report exceeds the size limit")
    target.write_bytes(_write_final)
    return report


def _metadata_from_cli(args: argparse.Namespace) -> dict[str, Any]:
    try:
        tasks = json.loads(args.gradle_tasks_json)
        attempt = int(args.workflow_run_attempt)
    except (json.JSONDecodeError, ValueError) as exc:
        raise PipelineError("Invalid workflow metadata") from exc
    return {
        "workflowRunId": args.workflow_run_id,
        "workflowRunAttempt": attempt,
        "workflowCommit": args.workflow_commit,
        "sourceRepository": args.source_repository,
        "sourceRef": args.source_ref,
        "sourceCommit": args.source_commit,
        "gradleTasks": tasks,
    }


def _command_collect(args: argparse.Namespace) -> int:
    metadata = _metadata_from_cli(args)
    manifest = collect_candidates(args.project_dir, args.transfer_dir, metadata, args.build_status)
    if manifest["collectionStatus"] != "success":
        print(f"Candidate collection failed: {manifest.get('error')}", file=sys.stderr)
        return 0  # Upload the bounded failure manifest for the fresh validator.
    print(f"Collected {len(manifest['candidates'])} bounded APK/AAB candidate(s)")
    return 0


def _command_validate(args: argparse.Namespace) -> int:
    metadata = _metadata_from_env()
    report, ok, _ = validate_for_workflow(args.transfer_dir, args.report_path, metadata)
    print(f"Candidate validation: {report['validationStatus']}")
    return 0 if ok else 1


def _command_finalize(args: argparse.Namespace) -> int:
    report = finalize_report(args.report_path, args.smoke_report_path or None)
    print(f"Final external Android report status: {report.get('status', 'UNKNOWN')}")
    _write_validation_output({"final_report_status": str(report.get("status", "UNKNOWN"))})
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)
    subparsers.add_parser("resolve", help="resolve public source and emit trusted workflow outputs")
    build_parser = subparsers.add_parser("build", help="fetch the exact source SHA and run Gradle as the isolated build user")
    build_parser.add_argument("--repository-url", required=True)
    build_parser.add_argument("--source-commit", required=True)
    build_parser.add_argument("--tasks-json", required=True)
    build_parser.add_argument("--project-dir", required=True)
    collect_parser = subparsers.add_parser("collect", help="copy bounded APK/AAB candidates and write the transfer manifest")
    collect_parser.add_argument("--project-dir", required=True)
    collect_parser.add_argument("--transfer-dir", required=True)
    collect_parser.add_argument("--build-status", required=True)
    collect_parser.add_argument("--workflow-run-id", required=True)
    collect_parser.add_argument("--workflow-run-attempt", required=True)
    collect_parser.add_argument("--workflow-commit", required=True)
    collect_parser.add_argument("--source-repository", required=True)
    collect_parser.add_argument("--source-ref", required=True)
    collect_parser.add_argument("--source-commit", required=True)
    collect_parser.add_argument("--gradle-tasks-json", required=True)
    validate_parser = subparsers.add_parser("validate", help="validate the transferred candidates and write the report")
    validate_parser.add_argument("--transfer-dir", required=True)
    validate_parser.add_argument("--report-path", required=True)
    finalize_parser = subparsers.add_parser("finalize", help="attach bounded trusted emulator-smoke summary to the report")
    finalize_parser.add_argument("--report-path", required=True)
    finalize_parser.add_argument("--smoke-report-path", default="")
    args = parser.parse_args(argv)
    try:
        if args.command == "resolve":
            return command_resolve()
        if args.command == "build":
            return command_build(args)
        if args.command == "collect":
            return _command_collect(args)
        if args.command == "validate":
            return _command_validate(args)
        if args.command == "finalize":
            return _command_finalize(args)
    except (PipelineError, OSError, subprocess.CalledProcessError) as exc:
        print(f"External Android pipeline error: {exc}", file=sys.stderr)
        return 1
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
