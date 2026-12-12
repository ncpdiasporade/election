# Deploy the official election

The zero-new-cost target uses Cloudflare Pages for the website and a SQLite Durable Object on Workers Free for election state. STRATO can continue to manage `ncpdagermany.de` DNS. Configure a custom subdomain on Pages, then point the existing `election` CNAME at the Pages project. The election database uses Cloudflare’s EU jurisdiction. [Pages custom subdomains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Durable Object limits and pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Data location](https://developers.cloudflare.com/durable-objects/reference/data-location/)

## Build and rehearse

From `official/`, use Node 22.13 or later.

```sh
npm ci
npm test
node edge/build-pages.mjs
npx wrangler deploy --config edge/wrangler.state.toml --dry-run
```

The Pages output contains the portal, practice and official screens, and the router for the private state binding. Deploy the production Worker with `edge/wrangler.state.toml` from the account that owns the Pages project. Keep its public routes disabled. Set the Worker variables described below in Cloudflare's secret settings or with Wrangler’s secret prompt. Create a Direct Upload Pages project named `ncpda-election` or match its name in `edge/wrangler.toml`. Run `npx wrangler pages deploy --branch main` from `official/edge/` so Pages can load its default config filename. If the Worker name changes, update the Pages binding to match. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/)

Run staging with separate Worker and Pages project names, a separate state binding, fresh secrets, a staging origin in both configurations, and a fictional roster whose addresses you control. Confirm actual delivery and inbox arrival for those voters and observers. Test voting from distinct devices, a retry after interrupted connectivity, recovery of an uncast invitation, closure and result reconciliation. Check the planned electorate and expected traffic against the Free quotas and verify the sender’s package limits before distributing invitations. Public turnout refreshes every 45 seconds. [Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/) · [STRATO mail errors and sending limits](https://www.strato.de/faq/mail/fehlermeldungen-bei-e-mails/)

## Configure privately

| Settings | Value |
| --- | --- |
| `ELECTION_ORIGIN` | Exact canonical origin with no trailing slash. Production is `https://election.ncpdagermany.de`. Set it on both the state Worker and Pages. |
| `ELECTION_INVITE_KEY` | 32 random bytes, base64url encoded. Generate with `node -p "require('node:crypto').randomBytes(32).toString('base64url')"`. Keep it stable for an election and store a protected recovery copy. |
| `ELECTION_ADMIN_EMAIL`, `ELECTION_ADMIN_PASSWORD_HASH` | Administrator email and the hash from `npm run password:hash`, which reads the password in an interactive terminal. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Settings for the authorized sending mailbox. The Worker uses implicit TLS on port 465. Use `smtp.gmail.com` and the dedicated mailbox address when sending through Gmail. With STRATO, use `smtp.strato.de` and the authorized mailbox address. [Google SMTP](https://support.google.com/a/answer/176600) · [STRATO SMTP](https://www.strato.de/faq/mail/e-mailserver-adressen-ports-ssl-tls/) |

For a Gmail sender, generate an app password in the chosen mailbox’s Google Account. This requires 2-Step Verification. Once the production Worker, its admin email, and its sender address are configured, `npm run setup:credentials` in `official/` prompts privately for the new portal administrator password and Gmail app password. It uploads the administrator password hash and Gmail app password as Worker secrets. [Google app passwords](https://support.google.com/accounts/answer/185833)

Enter passwords and keys in secret settings. Keep the roster, credentials and live database out of Git and out of shared logs. Arrange restricted access to the hosting and mail accounts. The vote is private from routine admin, observer and public screens. The hosting operator remains trusted because the application processes both eligibility and the ballot in the same submission.

## Publish the portal and prepare the election

1. Associate `election.ncpdagermany.de` with the Pages project. At STRATO, update the `election` CNAME to the project’s Pages target. Verify HTTPS, `/healthz`, the portal and practice pages before entering any actual roster. [STRATO DNS](https://www.strato.de/faq/domains/wie-kann-ich-bei-strato-meine-dns-eintraege-verwalten/) · [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)
2. Agree on who reviews the roster, handles access problems, and records the decision if a material outage interrupts voting. Rehearse recovery on staging before the election. Durable Object SQLite provides point-in-time recovery. Restoring to an earlier time can remove accepted ballots, so treat a restore as an election committee decision. [Durable Object recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)
3. Prepare the real draft, review the roster and candidates, and send invitations ahead of the announced opening. Verify representative inboxes. The administrator opens the poll deliberately. Voters have 10 minutes from opening to sign in and may submit before the voting window ends. Keep the deployment stable until voting ends.
4. After closure, the committee compares the observer view and tally with turnout. The administrator publishes the final count and sends the aggregate report. Save the published result fingerprint and the observer review notes together.

## Run on a Node host you already control

The portable build also runs on a private Node service using `npm ci --omit=dev` and `npm start` in `official/` with the surrounding portal files present. Add `ELECTION_DATABASE` as an absolute path on a persistent private volume, `HOST` and `PORT`. The Node mailer also supports authenticated STARTTLS on port 587. Use HTTPS at a reverse proxy and keep a SQLite-aware backup with a rehearsed restore. On a loopback proxy, enable `ELECTION_LOCAL_PROXY=true` only when the proxy overwrites `X-Election-Client-IP` with the direct client address.
