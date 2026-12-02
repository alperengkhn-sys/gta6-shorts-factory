# Multi-platform publishing and rights prerequisites

This repository has an optional Instagram Reels publishing hook alongside its YouTube publisher. TikTok Content Posting API integration is intentionally not included for this workflow. Platform eligibility and publishing authorization remain separate from copyright permission.

## Instagram Reels

The adapter uses the Instagram API with Instagram Login (graph.instagram.com). Configure these GitHub Actions values:

- Secret INSTAGRAM_ACCESS_TOKEN: token authorized for the target professional Instagram account.
- Secret INSTAGRAM_USER_ID: Instagram professional account ID.
- Repository variable META_GRAPH_VERSION: the Graph API version enabled for the Meta app (for example, vXX.0).

The Instagram account must be a professional Creator or Business account and the Meta app must have the Instagram content-publishing permission (instagram_business_content_publishing). A Reel is created from the public HTTPS MP4 URL produced by the render workflow; the adapter waits for the media container to finish processing and only then calls media_publish. The workflow stores the returned Reel URL and status in D1 and the dashboard.

Do not add tokens to source files, workflow inputs, or the delivery ZIP. Configure them as GitHub Actions secrets/variables.

## TikTok

No TikTok Content Posting API adapter or TikTok API secret is included in this delivery. TikTok's current Content Sharing Guidelines say API clients should support authentic creators posting original content; they explicitly reject apps that copy arbitrary content from other platforms. They also require API clients not to add promotional logos or watermarks to content shared through the API.

This factory selects third-party Twitch clips for a separate VI RUSH channel and burns VI RUSH branding into the rendered video. That makes this workflow unsuitable for automated TikTok inbox upload or Direct Post. Do not re-enable TikTok API upload in this pipeline or route these branded clips through a TikTok API token. Any manual, platform-native TikTok use is separate and still requires all applicable creator, game-footage and audio rights to be cleared.

Official guidance: [TikTok Content Sharing Guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines) and [Content Posting API overview](https://developers.tiktok.com/docs/en/content-posting-api-get-started-upload-content).

## Rights and the GTA VI source bottleneck

The current zero-eligible-candidate state is not fixed by removing a SQL condition. Twitch makes clips viewable and provides APIs; that does not grant the factory permission to republish a streamer's performance, third-party audio, or the underlying game footage.

Rockstar/Take-Two's published policy on posting copyrighted material states that its general fan-use allowance is for non-commercial use and defines non-commercial as not making money from the footage and not using it to promote a product or service. It also reserves the right to remove content and directs licensing requests to copyright@take2games.com. Rockstar's support page updated November 19, 2026 separately warns creators to mute licensed in-game music to avoid claims and monetization problems.

Therefore, for a monetized/commercial GTA VI channel, a creator's consent alone is not enough to clear the game IP. A written Take-Two/Rockstar licence that covers the intended commercial use, plus creator permission and clear audio/music rights, is required before this factory can safely make the corresponding source eligible. This repository will not manufacture that permission or auto-approve public clips.

The batch targets 5–10 successful posts and can replace failed candidates, but it cannot guarantee that many posts when the eligible, licensed source pool is empty. The production-readiness dashboard is the source of truth.

## Commercial reseller licensing

The owner Worker now contains a vendor-side online activation service:

- License keys are generated with 192 bits of random entropy; only SHA-256 hashes are stored in the central D1 database.
- Each license has a product code, customer label, plan, expiry date and maximum active installation count.
- Customer Workers call the vendor endpoint over HTTPS. The vendor records installation IDs, rejects activation-limit overflow, checks expiry, and supports central revocation.
- A dashboard panel creates and lists licences. The full key is displayed only once.
- The clean package contains a customer Worker configuration template. Each buyer must create their own Worker/D1 resources and set their issued key as a Cloudflare secret.

The activation service is not unbreakable DRM. A customer who controls the source code and their own Worker can patch out a client-side check. Do not promise an uncopyable ZIP. Practical enforcement comes from the vendor-hosted license authority, contract terms, hosted rendering/update services and revocation of central access. Use [Commercial license terms](COMMERCIAL-LICENSE-TERMS.md) with the sale.
