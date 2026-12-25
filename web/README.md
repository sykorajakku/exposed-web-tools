# Rosters

Sign in with Battle.net to create up to five rosters. Choose the region at
creation; it cannot be changed. Each roster supports 50 members including its
owner, and each member can select up to eight of their own characters from that
region. The character picker is sorted by level, then item level, and shows class for all
characters. To limit Battle.net requests, specialization and item level are
fetched only for level 90 characters. Profile details are cached per user for
five minutes and specialization icons for up to 24 hours within each app
instance; saving a selection may reuse those cached details. Previously saved
details for other levels are retained but are not refreshed. Update
`MAX_CHARACTER_LEVEL` in `src/lib/battlenet.ts` when the game level cap changes.
Older saved characters may lack class and level information until their owner
saves their selection again. Character names on the roster link to their
World of Warcraft Armory profiles.

In My characters, lock a character's specialization for the current roster
to keep showing it even when the character's active specialization changes.
The lock icon marks pinned specializations. Select "Use active spec" and save
to remove the lock. Specialization choices are loaded only when requested, and
the chosen specialization's icon loads on selection. Class metadata and icons
are cached for up to 24 hours per app instance. For characters below level 90, unlocking does not fetch their active
specialization, so it remains unavailable until profile details can be fetched.

Owners can generate, replace, and revoke invitation links. Revoking or replacing
a link prevents further joins with the old link; existing members keep access.
Treat invitation links as secrets.

## Local setup

Use Node.js 24 and PostgreSQL. Configure the existing Battle.net OAuth settings
(`APP_ORIGIN`, `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET`, and
`SESSION_SECRET`) and set `DATABASE_URL` to a PostgreSQL connection string in
`web/.env.local`. Register the callback URL `${APP_ORIGIN}/callback` with
Battle.net and enable the `wow.profile` scope. The database user must be able to
create tables. The app creates its roster tables on first use.

Run `npm ci`, then `npm run dev`. Run `npm test` and `npm run lint` for the
targeted checks. The login must be repeated after the Battle.net access token
expires.

## Azure deployment

Terraform creates a PostgreSQL Flexible Server with private virtual-network
access and integrates the App Service with that network. PostgreSQL incurs
additional Azure charges. Ensure the subscription has the Microsoft.Network
and Microsoft.DBforPostgreSQL resource providers registered and that the
selected region supports the configured SKU.
The main environment uses the General Purpose D2s v3 PostgreSQL SKU; other
environments default to B1ms. Set `postgres_sku_name` in an environment's
Terraform variables if another SKU is needed, and review its cost and
availability before applying.

Azure PostgreSQL uses Microsoft Entra authentication only. Terraform grants
the App Service's system-assigned managed identity PostgreSQL administrator
access, and the app obtains a short-lived access token for each new connection
over verified TLS. No PostgreSQL password is configured for Azure. The app
currently needs administrator access to initialize its tables; a separate
least-privilege application role requires a database provisioning step.

Existing password-based deployments require a coordinated migration and may
experience downtime. Review the Terraform plan before applying: removing an
existing administrator login can require server replacement. The server and
database are protected from Terraform destruction; back up data and plan the
migration rather than removing that protection to apply a replacement. Existing
tables may need ownership or permissions transferred to the managed identity.
The deployment workflow can apply plans automatically unless the relevant
GitHub environment requires approval; ensure a manual review is in place
before migrating. Current or historical Terraform state, saved plans, and
previous App Service settings may contain the old password; protect them,
manage their retention, and retire the old credential.
Provisioning and managed-identity connectivity must be verified in Azure
after deployment.
