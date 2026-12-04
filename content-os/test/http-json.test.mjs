import test from "node:test";
import assert from "node:assert/strict";
import { fetchHttpJson } from "../src/connectors/http-json.mjs";

test("custom API adapter maps configured JSON paths", async () => {
  const fakeFetch = async () => new Response(JSON.stringify({
    data: [{ key: "v1", headline: "Demo title", link: "https://source.example/v1", author: "Creator" }]
  }), { status: 200, headers: { "content-type": "application/json" } });
  const items = await fetchHttpJson({
    url: "https://example.com/api/items",
    items_path: "data", id_path: "key", title_path: "headline", url_path: "link", creator_path: "author"
  }, "", fakeFetch);
  assert.equal(items[0].externalId, "v1");
  assert.equal(items[0].title, "Demo title");
  assert.equal(items[0].creatorName, "Creator");
});

test("custom API adapter refuses redirects", async () => {
  const fakeFetch = async () => new Response("", { status: 302, headers: { location: "https://elsewhere.example" } });
  await assert.rejects(() => fetchHttpJson({ url: "https://example.com/api" }, "", fakeFetch), /Redirects are blocked/);
});

test("custom API adapter obtains a customer OAuth2 client-credentials token", async () => {
  const calls = [];
  const fakeFetch = async (url, options = {}) => {
    calls.push({ url:String(url), method:options.method || "GET", headers:options.headers || {} });
    if (String(url).includes("/oauth/token")) {
      return new Response(JSON.stringify({ access_token:"temporary-token", token_type:"Bearer", expires_in:3600 }), { status:200 });
    }
    assert.equal(options.headers.Authorization, "Bearer temporary-token");
    return new Response(JSON.stringify({ items:[{ id:"oauth-1", title:"OAuth source", url:"https://example.com/watch/1" }] }), { status:200 });
  };
  const items = await fetchHttpJson({
    url:"https://example.com/api/items",
    token_url:"https://example.com/oauth/token",
    auth_type:"oauth2_client_credentials",
    scope:"videos.read",
    items_path:"items"
  }, { client_id:"customer-client", client_secret:"customer-secret" }, fakeFetch);
  assert.equal(items[0].externalId,"oauth-1");
  assert.equal(calls.length,2);
  assert.equal(calls[0].url,"https://example.com/oauth/token");
});
