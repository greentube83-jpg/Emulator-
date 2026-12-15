"""Static and unit security checks for the external Android build boundary."""

import json
import os
import pathlib
import subprocess
import tempfile
import unittest
from unittest import mock

import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github" / "workflows" / "android-project.yml"
HELPER_PATH = ROOT / "scripts" / "external_android_pipeline.py"
SMOKE_SCRIPT = ROOT / "scripts" / "android-apk-smoke.sh"
sys.path.insert(0, str(ROOT / "scripts"))

import external_android_pipeline as pipeline  # noqa: E402


class WorkflowSecurityTest(unittest.TestCase):
    def test_external_build_checkout_does_not_persist_platform_credentials(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        marker = "      - name: Check out trusted build helper without persisted credentials\n"
        self.assertIn(marker, text)
        step = text.split(marker, 1)[1].split("\n      - name:", 1)[0]
        self.assertIn("uses: actions/checkout@v5", step)
        self.assertIn("persist-credentials: false", step)

    def test_untrusted_build_has_minimal_permissions_no_secrets_or_gradle_cache(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        build = text.split("  external-build:\n", 1)[1].split("\n  validate-and-smoke:\n", 1)[0]
        self.assertIn("permissions:\n      contents: read", build)
        self.assertNotIn("secrets.", build)
        self.assertNotRegex(build, r"(?i)(ANDROID_KEYSTORE|PASSWORD|ACCESS_TOKEN|GITHUB_TOKEN)")
        self.assertNotIn("cache: gradle", build)
        self.assertNotIn("actions/cache", build)
        self.assertIn("GRADLE_USER_HOME=", build)
        self.assertIn("--no-build-cache", HELPER_PATH.read_text(encoding="utf-8"))
        self.assertIn("env -i", build)
        self.assertIn("sudo -u extandroid", build)

    def test_build_cannot_write_trusted_workspace_or_later_job_logic(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        build = text.split("  external-build:\n", 1)[1].split("\n  validate-and-smoke:\n", 1)[0]
        validator = text.split("  validate-and-smoke:\n", 1)[1]
        self.assertIn('sudo chmod -R a-w "$GITHUB_WORKSPACE"', build)
        self.assertIn('test ! -w "$GITHUB_WORKSPACE/scripts/external_android_pipeline.py"', build)
        self.assertIn("${{ runner.temp }}/external-android-build/project", build)
        self.assertNotRegex(build, r"(?m)^\s*working-directory:\s*project")
        self.assertIn("runs-on: ubuntu-latest", validator)
        self.assertIn("actions/download-artifact@v4", validator)
        self.assertIn("ref: ${{ github.sha }}", validator)
        self.assertIn("persist-credentials: false", validator)
        self.assertIn("script: bash scripts/android-apk-smoke.sh", validator)
        self.assertNotIn("git clone", validator)
        self.assertNotRegex(validator, r"(?i)gradlew|\bgradle\s+build")

    def test_only_bounded_candidate_transfer_and_fixed_report_artifacts_are_declared(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("name: external-android-candidates-${{ github.run_id }}-${{ github.run_attempt }}", text)
        self.assertIn("name: external-android-report-${{ github.run_id }}", text)
        self.assertIn("overwrite: true", text)
        self.assertEqual(text.count("uses: actions/upload-artifact@v4"), 3)
        self.assertIn("Write blocked provenance report when source resolution fails", text)
        self.assertIn('"sourceResolutionStatus": "FAILED"', text)
        for field in pipeline.METADATA_FIELDS:
            self.assertIn(f'"{field}"', HELPER_PATH.read_text(encoding="utf-8"))
        self.assertIn('"validatedArtifacts"', HELPER_PATH.read_text(encoding="utf-8"))

    def test_resolver_captures_full_source_sha_before_build_and_validation_checks_all_metadata(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        self.assertLess(text.index("resolve-source:"), text.index("external-build:"))
        self.assertIn("Resolve public source ref before any Gradle execution", text)
        self.assertIn("Verified source SHA before Gradle", HELPER_PATH.read_text(encoding="utf-8"))
        self.assertIn("workflowRunId", pipeline.METADATA_FIELDS)
        self.assertIn("workflowRunAttempt", pipeline.METADATA_FIELDS)
        self.assertIn("workflowCommit", pipeline.METADATA_FIELDS)
        self.assertIn("sourceRepository", pipeline.METADATA_FIELDS)
        self.assertIn("sourceRef", pipeline.METADATA_FIELDS)
        self.assertIn("sourceCommit", pipeline.METADATA_FIELDS)

    def test_public_source_and_task_inputs_are_closed_and_shell_safe(self):
        repository, clone_url = pipeline.normalize_source("https://github.com/Example/AndroidDemo.git")
        self.assertEqual(repository, "Example/AndroidDemo")
        self.assertEqual(clone_url, "https://github.com/Example/AndroidDemo.git")
        self.assertEqual(pipeline.parse_gradle_tasks(":app:testDebugUnitTest assembleDebug"), [":app:testDebugUnitTest", "assembleDebug"])
        with self.assertRaises(pipeline.PipelineError):
            pipeline.normalize_source("https://github.com.evil.example/Example/AndroidDemo")
        with self.assertRaises(pipeline.PipelineError):
            pipeline.parse_gradle_tasks("assembleDebug; touch /tmp/marker")
        with self.assertRaises(pipeline.PipelineError):
            pipeline.validate_source_ref("--upload-pack=evil")

    def test_source_resolver_captures_the_exact_commit_from_a_local_remote(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            source = root / "source"
            source.mkdir()
            subprocess.run(["git", "init", "--quiet", "--initial-branch=main"], cwd=source, check=True)
            subprocess.run(["git", "config", "user.name", "Workflow Test"], cwd=source, check=True)
            subprocess.run(["git", "config", "user.email", "workflow-test@example.invalid"], cwd=source, check=True)
            (source / "README.txt").write_text("source commit fixture\n", encoding="utf-8")
            subprocess.run(["git", "add", "README.txt"], cwd=source, check=True)
            subprocess.run(["git", "commit", "--quiet", "-m", "fixture"], cwd=source, check=True)
            expected_sha = subprocess.run(
                ["git", "rev-parse", "HEAD"], cwd=source, check=True, text=True, capture_output=True
            ).stdout.strip()
            remote = root / "remote.git"
            subprocess.run(["git", "clone", "--quiet", "--bare", str(source), str(remote)], check=True)

            with mock.patch.object(pipeline, "normalize_source", return_value=("owner/repo", str(remote))):
                resolved = pipeline.resolve_source("https://github.com/owner/repo", "main")

            self.assertEqual(resolved["sourceRepository"], "owner/repo")
            self.assertEqual(resolved["sourceCommit"], expected_sha)

    def test_smoke_rejects_shell_metacharacters_in_untrusted_apk_metadata(self):
        cases = (
            ("com.example; touch /tmp/untrusted-apk-marker", ".MainActivity"),
            ("com.example", ".MainActivity; touch /tmp/untrusted-apk-marker"),
        )
        for package_name, activity_name in cases:
            with self.subTest(package_name=package_name, activity_name=activity_name), tempfile.TemporaryDirectory() as temporary:
                root = pathlib.Path(temporary)
                binaries = root / "bin"
                binaries.mkdir()
                apk = root / "candidate.apk"
                apk.write_bytes(b"test-only placeholder APK")
                adb_log = root / "adb.jsonl"
                results = root / "results"
                badging = (
                    f"package: name='{package_name}' versionCode='1'\n"
                    f"launchable-activity: name='{activity_name}' label='Test'\n"
                )
                aapt = binaries / "aapt"
                aapt.write_text(
                    "#!/usr/bin/env python3\nprint(" + repr(badging) + ")\n",
                    encoding="utf-8",
                )
                aapt.chmod(0o755)
                adb = binaries / "adb"
                adb.write_text(
                    "#!/usr/bin/env python3\n"
                    "import json, os, sys\n"
                    "args = sys.argv[1:]\n"
                    "with open(os.environ['ADB_LOG'], 'a', encoding='utf-8') as log:\n"
                    "    log.write(json.dumps(args) + '\\n')\n"
                    "if args == ['get-state']:\n"
                    "    print('device')\n"
                    "elif args == ['shell', 'getprop', 'sys.boot_completed']:\n"
                    "    print('1')\n"
                    "elif args == ['shell', 'getprop', 'ro.build.version.sdk']:\n"
                    "    print('35')\n"
                    "elif args == ['shell', 'getprop', 'ro.product.model']:\n"
                    "    print('Pixel_2')\n",
                    encoding="utf-8",
                )
                adb.chmod(0o755)
                env = os.environ.copy()
                env.update(
                    {
                        "ADB_LOG": str(adb_log),
                        "APK_PATH": str(apk),
                        "RESULTS_DIR": str(results),
                        "PATH": f"{binaries}:{env.get('PATH', '')}",
                    }
                )
                result = subprocess.run(
                    ["bash", str(SMOKE_SCRIPT)],
                    cwd=ROOT,
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=20,
                )
                self.assertNotEqual(result.returncode, 0)
                calls = [json.loads(line) for line in adb_log.read_text(encoding="utf-8").splitlines()]
                self.assertFalse(any(call[:1] == ["install"] for call in calls))
                self.assertFalse(any(call[:2] == ["shell", "am"] for call in calls))
                report = json.loads((results / "report.json").read_text(encoding="utf-8"))
                self.assertEqual(report["status"], "BLOCKED")

    def test_candidate_transfer_and_final_report_preserve_exact_metadata_and_hashes(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            project = root / "project"
            output = project / "app" / "build" / "outputs" / "apk" / "debug"
            output.mkdir(parents=True)
            (output / "app-debug.apk").write_bytes(b"trusted-test-apk-bytes")
            transfer = root / "transfer"
            manifest = pipeline.collect_candidates(project, transfer, metadata, "success")
            self.assertEqual(manifest["collectionStatus"], "success")
            checked_manifest, artifacts = pipeline.validate_transfer(transfer, metadata)
            self.assertEqual(checked_manifest["sourceCommit"], metadata["sourceCommit"])
            self.assertEqual(len(artifacts), 1)
            self.assertEqual(artifacts[0]["filename"], "candidate-0001.apk")
            self.assertEqual(artifacts[0]["bytes"], len(b"trusted-test-apk-bytes"))
            self.assertEqual(artifacts[0]["sha256"], pipeline.hashlib.sha256(b"trusted-test-apk-bytes").hexdigest())

            report_path = root / "report" / "report.json"
            with mock.patch.dict(os.environ, {"EMULATOR_SMOKE": "false"}, clear=False):
                report, ok, smoke_apk = pipeline.validate_for_workflow(transfer, report_path, metadata)
            self.assertTrue(ok)
            self.assertEqual(smoke_apk, "")
            self.assertTrue(set(pipeline.METADATA_FIELDS).issubset(report))
            self.assertEqual(report["workflowRunId"], metadata["workflowRunId"])
            self.assertEqual(report["workflowRunAttempt"], metadata["workflowRunAttempt"])
            self.assertEqual(report["workflowCommit"], metadata["workflowCommit"])
            self.assertEqual(report["sourceRepository"], metadata["sourceRepository"])
            self.assertEqual(report["sourceRef"], metadata["sourceRef"])
            self.assertEqual(report["sourceCommit"], metadata["sourceCommit"])
            self.assertEqual(report["gradleTasks"], metadata["gradleTasks"])
            self.assertEqual(report["validatedArtifacts"], artifacts)
            self.assertEqual(json.loads(report_path.read_text(encoding="utf-8")), report)

    def test_report_does_not_claim_success_when_requested_smoke_never_starts(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            report_path = root / "report.json"
            report = {
                **metadata,
                "status": "PASSED",
                "validationStatus": "PASSED",
                "smoke": {"status": "BLOCKED", "testOutcome": "NOT_STARTED"},
            }
            report_path.write_text(json.dumps(report), encoding="utf-8")
            finalized = pipeline.finalize_report(report_path, None)
            self.assertEqual(finalized["status"], "BLOCKED")
            self.assertEqual(finalized["finalizationStatus"], "FAILED")
            self.assertEqual(finalized["smoke"]["testOutcome"], "FINALIZATION_FAILED")
            self.assertIn("report path was not provided", finalized["smoke"]["failureReason"])

    def test_finalizer_blocks_a_malformed_report_from_a_requested_smoke(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            report_path = root / "report.json"
            smoke_path = root / "smoke" / "report.json"
            smoke_path.parent.mkdir()
            smoke_path.write_text("{not-json", encoding="utf-8")
            report = {
                **metadata,
                "status": "PASSED",
                "validationStatus": "PASSED",
                "smoke": {"status": "BLOCKED", "testOutcome": "NOT_STARTED"},
            }
            report_path.write_text(json.dumps(report), encoding="utf-8")
            finalized = pipeline.finalize_report(report_path, smoke_path)
            self.assertEqual(finalized["status"], "BLOCKED")
            self.assertEqual(finalized["finalizationStatus"], "FAILED")
            self.assertIn("Invalid JSON", finalized["smoke"]["failureReason"])

    def test_workflow_requires_successful_finalization_and_passed_smoke_report(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("FINALIZE_RESULT: ${{ steps.finalize.outcome }}", text)
        self.assertIn("FINAL_REPORT_STATUS: ${{ steps.finalize.outputs.final_report_status }}", text)
        self.assertIn('"$FINALIZE_RESULT" != "success"', text)
        self.assertIn('"$FINAL_REPORT_STATUS" != "PASSED"', text)

    def test_manifest_rejects_path_traversal_and_nested_candidate_paths(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            transfer = self.make_transfer(pathlib.Path(temporary), metadata)
            manifest_path = transfer / "candidate-manifest.json"
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest["candidates"][0]["filename"] = "../candidate-0001.apk"
            manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

        with tempfile.TemporaryDirectory() as temporary:
            transfer = self.make_transfer(pathlib.Path(temporary), metadata)
            manifest_path = transfer / "candidate-manifest.json"
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest["candidates"][0]["filename"] = "nested/candidate-0001.apk"
            manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

    def test_validator_rejects_symlinked_manifest_candidate_and_candidate_directory(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            transfer = self.make_transfer(root, metadata)
            candidate = transfer / "candidates" / "candidate-0001.apk"
            outside = root / "outside.apk"
            outside.write_bytes(b"trusted-test-apk-bytes")
            candidate.unlink()
            candidate.symlink_to(outside)
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            transfer = self.make_transfer(root, metadata)
            manifest_path = transfer / "candidate-manifest.json"
            saved_manifest = root / "saved-manifest.json"
            manifest_path.rename(saved_manifest)
            manifest_path.symlink_to(saved_manifest)
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            transfer = self.make_transfer(root, metadata)
            candidate_dir = transfer / "candidates"
            saved_dir = root / "saved-candidates"
            candidate_dir.rename(saved_dir)
            candidate_dir.symlink_to(saved_dir, target_is_directory=True)
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

    def test_validator_rejects_candidate_substitution_after_transfer(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            transfer = self.make_transfer(pathlib.Path(temporary), metadata)
            candidate = transfer / "candidates" / "candidate-0001.apk"
            candidate.write_bytes(b"substituted-apk-bytes!!")
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

    def test_candidate_count_and_per_file_size_limits_are_enforced(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            project = root / "project"
            output = project / "app" / "build" / "outputs"
            output.mkdir(parents=True)
            (output / "one.apk").write_bytes(b"1")
            (output / "two.apk").write_bytes(b"2")
            with mock.patch.object(pipeline, "MAX_CANDIDATES", 1):
                manifest = pipeline.collect_candidates(project, root / "transfer", metadata, "success")
            self.assertEqual(manifest["collectionStatus"], "failed")
            self.assertIn("count", manifest["error"])

        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            project = root / "project"
            output = project / "app" / "build" / "outputs"
            output.mkdir(parents=True)
            (output / "app.apk").write_bytes(b"more-than-four")
            with mock.patch.object(pipeline, "MAX_CANDIDATE_BYTES", 4):
                manifest = pipeline.collect_candidates(project, root / "transfer", metadata, "success")
            self.assertEqual(manifest["collectionStatus"], "failed")
            self.assertIn("size", manifest["error"])

    def test_validator_enforces_total_transfer_size_and_exact_file_set(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            project = root / "project"
            output = project / "app" / "build" / "outputs"
            output.mkdir(parents=True)
            (output / "one.apk").write_bytes(b"1234")
            (output / "two.aab").write_bytes(b"5678")
            transfer = root / "transfer"
            pipeline.collect_candidates(project, transfer, metadata, "success")
            with mock.patch.object(pipeline, "MAX_TOTAL_CANDIDATE_BYTES", 7):
                with self.assertRaises(pipeline.PipelineError):
                    pipeline.validate_transfer(transfer, metadata)
            (transfer / "unexpected.txt").write_text("extra", encoding="utf-8")
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

    def test_validator_rejects_wrong_run_repo_ref_source_sha_and_workflow_sha(self):
        metadata = self.metadata()
        mutations = {
            "workflowRunId": "99887766",
            "workflowRunAttempt": 3,
            "sourceRepository": "attacker/other",
            "sourceRef": "release/other",
            "sourceCommit": "c" * 40,
            "workflowCommit": "d" * 40,
        }
        for field, wrong_value in mutations.items():
            with self.subTest(field=field), tempfile.TemporaryDirectory() as temporary:
                transfer = self.make_transfer(pathlib.Path(temporary), metadata)
                wrong_expected = dict(metadata)
                wrong_expected[field] = wrong_value
                with self.assertRaises(pipeline.PipelineError):
                    pipeline.validate_transfer(transfer, wrong_expected)

    def test_candidate_manifest_rejects_metadata_substitution(self):
        metadata = self.metadata()
        with tempfile.TemporaryDirectory() as temporary:
            transfer = self.make_transfer(pathlib.Path(temporary), metadata)
            manifest_path = transfer / "candidate-manifest.json"
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest["workflowCommit"] = "e" * 40
            manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
            with self.assertRaises(pipeline.PipelineError):
                pipeline.validate_transfer(transfer, metadata)

    @staticmethod
    def metadata():
        return {
            "workflowRunId": "49335700073",
            "workflowRunAttempt": 2,
            "workflowCommit": "a" * 40,
            "sourceRepository": "owner/android-app",
            "sourceRef": "refs/heads/main",
            "sourceCommit": "b" * 40,
            "gradleTasks": [":app:assembleDebug", ":app:testDebugUnitTest"],
        }

    @staticmethod
    def make_transfer(root, metadata):
        project = root / "project"
        output = project / "app" / "build" / "outputs" / "apk" / "debug"
        output.mkdir(parents=True)
        (output / "app-debug.apk").write_bytes(b"trusted-test-apk-bytes")
        transfer = root / "transfer"
        pipeline.collect_candidates(project, transfer, metadata, "success")
        return transfer


if __name__ == "__main__":
    unittest.main()
