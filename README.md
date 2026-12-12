# NCP Diaspora Alliance Germany Election Portal

The public portal offers two distinct entry points in Bangla and English.

- **Practice Election** opens `practice/`, a browser-only rehearsal for setup, ballots, timing, observer access and results. Keep it in one browser tab, use only sample data, and refresh to reset. [Practice walkthrough](practice/README.md)
- **Official Election** opens the election committee's approved voting service when that service is ready for the announced election. The default configuration gives no ballot link and accepts no real votes.

## Hosting

Deploy this folder as the root of the dedicated election site. The same files also work under `/election/` on the main website. For a local preview, run `python3 -m http.server 8123 --bind 127.0.0.1` from the directory above `election/`, then open `http://localhost:8123/election/`.

## Adding an official election

The portal links to a separate authenticated ballot service. The committee should first verify its rules, roster, invitation and recovery procedures, observer access, count and publication policy in that service. Test the final setup across different devices using sample accounts. After the approved election is open in the service, update `official-election.mjs` to set `status: 'open'` and provide its public absolute HTTPS entry URL. Move the status to `closed` as soon as voting ends. The ballot service must enforce its own opening and closing times independently of this link. Use a public entry URL without any individual token.

Keep voter names, invitations, identity checks and ballots out of this public repository. If the contest requires a secret ballot, the voting service must keep voters' choices unlinkable to their identities. An election that permits named records needs approved recipient, access and retention rules before activation.

The illustration credit is displayed in the portal footer and documented in the practice site's README.
