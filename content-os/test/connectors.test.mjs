import test from "node:test";
import assert from "node:assert/strict";
import { SOURCE_CONNECTORS, getSourceConnector } from "../src/connectors/catalog.mjs";
import { DESTINATIONS, validateDestinationSelection } from "../src/publishing/catalog.mjs";

test("source registry identifies implemented and catalog-only adapters honestly", () => {
  assert.equal(getSourceConnector("rss").status, "adapter");
  assert.equal(getSourceConnector("dropbox").status, "catalog");
  assert.equal(SOURCE_CONNECTORS.length >= 7, true);
});

test("destination feature entitlements are enforced", () => {
  assert.equal(validateDestinationSelection(["youtube"], ["youtube_publish"]).ok, true);
  assert.equal(validateDestinationSelection(["tiktok"], ["youtube_publish"]).reason, "plan_feature_required");
  assert.equal(validateDestinationSelection(["missing"], []).reason, "unknown_destination");
  assert.equal(DESTINATIONS.some(x => x.id === "instagram"), true);
});
