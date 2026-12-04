from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]


class PublicationIdempotencyWorkflowTests(unittest.TestCase):
    def test_workflow_serializes_uploads_by_canonical_source_url(self):
        workflow = (ROOT / ".github/workflows/render-short.yml").read_text(encoding="utf-8")
        self.assertIn(
            "group: gta6-shorts-source-publish-${{ inputs.source_url || inputs.job_id || github.run_id }}",
            workflow,
        )

    def test_successful_youtube_upload_marker_runs_even_after_optional_step_failure(self):
        workflow = (ROOT / ".github/workflows/render-short.yml").read_text(encoding="utf-8")
        marker = workflow.split(
            "- name: Record successful YouTube upload to prevent duplicates", 1
        )[1].split("- name: Report render result to Cloudflare Worker", 1)[0]
        self.assertIn(
            "if: always() && startsWith(steps.youtube.outputs.upload_status, 'uploaded_')",
            marker,
        )

    def test_worker_canonicalizes_legacy_twitch_urls_before_signing_and_dispatch(self):
        source = (ROOT / "src/index.js").read_text(encoding="utf-8")
        self.assertIn(
            'function canonicalTwitchClipUrl(sourceUrl){const slug=extractClipSlug(String(sourceUrl||""));return slug?"https://clips.twitch.tv/"+slug:"";}',
            source,
        )
        self.assertIn("const sourceUrl=canonicalTwitchClipUrl(row.source_url);", source)
        self.assertIn("permissionAttestationPayload=[row.job_id,sourceUrl,", source)
        self.assertIn("inputs:{source_url:sourceUrl,", source)

    def test_title_reservation_is_rechecked_inside_atomic_job_claim(self):
        source = (ROOT / "src/index.js").read_text(encoding="utf-8")
        dispatch = source.split("async function dispatchRender", 1)[1].split(
            "async function renderCallback", 1
        )[0]
        self.assertIn("AND NOT EXISTS(SELECT 1 FROM jobs existing", dispatch)
        self.assertIn("existing.youtube_url IS NOT NULL", dispatch)
        self.assertIn("existing.youtube_status LIKE 'uploaded_%'", dispatch)
        self.assertIn("existing.status IN ('processing','ready')", dispatch)


    def test_public_upload_has_a_live_rights_check_immediately_before_youtube(self):
        worker = (ROOT / "src/index.js").read_text(encoding="utf-8")
        workflow = (ROOT / ".github/workflows/render-short.yml").read_text(encoding="utf-8")
        self.assertIn('path==="/api/render/permission-check"', worker)
        self.assertIn("checkCurrentRenderRights(rightsRow,attempt,requestedMax,broadcasterId)", worker)
        self.assertIn("api/render/permission-check", workflow)
        self.assertLess(
            workflow.index("- name: Revalidate current creator, game and audio rights before upload"),
            workflow.index("- name: Automatically publish YouTube Short"),
        )

if __name__ == "__main__":
    unittest.main()
