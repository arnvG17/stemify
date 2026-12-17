# Independent Stemify hosting

Primary hostname: `stemify.arnv.in`.
Standalone host: https://stemify-audio.pages.dev.
Cloudflare Pages project: `stemify-audio`.
Production deployment: `170e77d1-0663-4ce5-962d-65a29dc414b9`.

The project uses Pages because `arnv.in` keeps its existing GoDaddy nameservers. The user added this record:

| Type | Name | Target |
| --- | --- | --- |
| CNAME | stemify | stemify-audio.pages.dev |

The Pages custom domain was associated before the DNS record was added. Cloudflare manages its certificate. Its domain ID is `de67f2b5-1f3f-4930-a423-240ab6855a01`.

On 16 December 2026, the user saved the GoDaddy CNAME. Independent DNS resolution confirmed the target, Cloudflare reported both DNS verification and certificate validation active, and `https://stemify.arnv.in/` returned HTTP 200 with the intended COOP/COEP/CSP headers.

Publish both live addresses with `npm run deploy`. It builds the application, deploys the `stemify` Worker on the kriv address, then publishes the same browser assets to Pages. The Pages advanced-mode worker forwards audio and thumbnail requests to the fixed kriv backend. MP4 lookup runs from the browser and its file transfer calls that backend directly with narrowly scoped CORS, avoiding a failing extra proxy hop. The custom domain keeps its existing external DNS setup.

`scripts/deploy-pages.mjs` reads `.cloudflare/output/v1/workers/default/assets`, loads the reviewed Pages proxy source, obtains a limited Pages asset-upload token and creates a production deployment. Credentials stay in memory and are never printed. `node scripts/deploy-pages.mjs --dry-run` checks the build without network writes. Refresh CLI credentials first with `cf auth whoami` if needed.

The `cloudflare.config.ts` in this directory targets an earlier private Worker named `stemify-audio`. That Worker has both workers.dev and preview URLs disabled and is not the Pages production host. Do not use its Worker deploy command to update the Pages site. The previous `stemify` Worker is a separate deployment.

No domain was purchased. The earlier proposed `stemify.audio` domain was replaced by the user-owned `stemify.arnv.in` subdomain.
