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

Set `POSTGRES_ADMIN_PASSWORD` in each GitHub `*-terraform-plan` environment
before running the infrastructure workflow. It must meet Azure PostgreSQL
password requirements and contain at least 16 characters. The password and
connection string are sensitive but are stored in Terraform state and the
App Service settings; protect access to both and to saved Terraform plans.
The application currently connects as the PostgreSQL administrator because it
initializes its own tables. Provisioning and database connectivity should be
verified in the target Azure environment after deployment.
