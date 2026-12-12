# NCP Diaspora Alliance Germany Election Portal

The election portal offers two experiences in English and Bangla.

- **Practice Election** uses fictional data for setup, invitation sign-in, voting and the count. Keep it in one browser tab. Reloading starts a new practice session. [Practice walkthrough](practice/README.md)
- **Official Election** runs on the private backend at the same address. It uses one-time email invitations, a private ballot, public turnout during voting, read-only observer access and published candidate totals after closing and review. A receipt can confirm acceptance without displaying the voter’s choices. The static GitHub Pages build keeps the official workspace closed.

The real roster and candidate PDFs are parsed in the administrator’s browser. Only the reviewed rows are sent to the backend. Voter participation, ballots and receipts have separate records. Candidate totals can be recalculated from the stored ballots after closing. The super admin and observers receive the aggregate report only.

See the [deployment and rehearsal instructions](official/DEPLOYMENT.md) for running the official workflow on the same subdomain. The [practice guide](practice/README.md) includes the July Uprising illustration credit.
