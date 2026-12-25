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

Install Node.js 24 and Docker with Compose. Configure the Battle.net OAuth
settings (`APP_ORIGIN`, `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET`, and
`SESSION_SECRET`) in `web/.env.local`. For the default development server, use
`https://localhost:3000` as `APP_ORIGIN`, register its `/callback` URL with
Battle.net, and enable the `wow.profile` scope.

From `web`, install dependencies once with `npm ci`, then start development:

```powershell
npm run dev:local
```

This starts SQL Server 2022 in Docker, creates the empty `rosters` database if
needed, and launches the HTTPS development server. Starting the container
accepts the [SQL Server container license](https://learn.microsoft.com/en-us/sql/linux/quickstart-install-connect-docker).
Docker must be running, and local port 1433 must be available. The first run
may take a few minutes while the image downloads and SQL Server starts.

The script generates a password in the ignored `web/.env.local-sql-password`
file and passes the database connection to the development server without
changing `web/.env.local`. Existing database settings are overridden only for
this command. Keep the password file private and retain it with the Docker
volume: losing it prevents reconnecting to the existing database. The database
is persisted in a Docker volume, and the container remains running after the
development server stops. To stop it without deleting data:

```powershell
docker compose -p exposed-web-tools-local -f compose.local.yml stop
```

`npm run dev:local` starts it again. Its local connection trusts the container's
self-signed SQL certificate; this is not suitable for production. You can
instead use `npm run dev` with your own SQL Server `DATABASE_URL`.

Run `npm test` and `npm run lint` for the targeted checks. The login must be
repeated after the Battle.net access token expires. To run the SQL integration
test, set `SQL_TEST_DATABASE_URL` to a connection string for a **dedicated
disposable SQL Server database** before running `npm test`. The test writes
data and does not remove it.

## Azure deployment

Terraform creates an Azure SQL logical server and a serverless database using
the free offer, with private endpoint and DNS access from the App Service's
virtual network. Register the `Microsoft.Sql` and `Microsoft.Network` resource
providers in the subscription and verify free-offer eligibility and regional
availability before deployment.

For the main environment, the SQL server and database are in France Central;
the app, virtual network, and private endpoint remain in Austria East.
Cross-region traffic can incur additional charges. The previously created SQL
server remains managed and protected in Austria East; no data is transferred.
The new database starts empty. If the previous database exists in Terraform
state, its destruction protection blocks the switch until a safe migration is
planned. Review the plan before applying, including replacement of the
private endpoint. The app can be unavailable during the switch.

Any German SQL server or database recorded in Terraform state is detached
without deletion. If such resources exist, they remain in Azure unmanaged and
may incur charges; review them separately before any cleanup.

The database is configured to pause when its monthly free allowance is
exhausted and remain unavailable until the next month. Serverless databases can
also take time to resume after inactivity. The free offer has no SLA. Private
endpoints, networking, App Service, and other resources can incur charges even
when database usage is free.

Azure SQL uses Microsoft Entra authentication only. Terraform configures the
App Service's system-assigned managed identity as the SQL server's Entra
administrator; the app connects using managed identity and verified TLS, with
no database password. This administrator has broad privileges because the app
initializes its tables. A least-privilege application role requires a separate
database provisioning step.

### Existing PostgreSQL deployments

The Azure SQL database starts empty; no PostgreSQL data is migrated. Plan a
coordinated infrastructure and application deployment, including possible
downtime. Terraform detaches the existing PostgreSQL server, database, Entra
administrator, subnet, and private DNS resources from its state **without
deleting them**. They remain in Azure, can continue to incur charges, and must
be managed separately. Do not remove them until you have reviewed any data,
dependencies, and cleanup requirements.

Review the Terraform plan before applying, including any network changes. The
new SQL server and database are protected from Terraform destruction while
their lifecycle rules remain configured. The deployment workflow can apply
plans automatically unless the GitHub environment requires approval; arrange
manual review before migration. Historical Terraform state, saved plans, and
old App Service settings may contain former passwords; protect them and retire
old credentials as appropriate. Verify provisioning, free-offer eligibility,
private connectivity, and managed-identity login in Azure after deployment.
