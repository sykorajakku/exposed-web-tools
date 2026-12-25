resource "azurerm_service_plan" "web" {
  name                = "${var.web_app_name}-plan"
  resource_group_name = var.resource_group_name
  location            = var.location
  os_type             = "Linux"
  sku_name            = "B1"
}

data "azurerm_client_config" "current" {}

locals {
  roster_database_body = {
    sku = {
      name     = "GP_S_Gen5"
      tier     = "GeneralPurpose"
      family   = "Gen5"
      capacity = 2
    }
    properties = {
      createMode                       = "Default"
      maxSizeBytes                     = 34359738368
      requestedBackupStorageRedundancy = "Local"
      useFreeLimit                     = true
      freeLimitExhaustionBehavior      = "AutoPause"
    }
  }
}

resource "azurerm_virtual_network" "web" {
  name                = "${var.web_app_name}-vnet"
  resource_group_name = var.resource_group_name
  location            = var.location
  address_space       = ["10.40.0.0/16"]
}

resource "azurerm_subnet" "web" {
  name                 = "app-service"
  resource_group_name  = var.resource_group_name
  virtual_network_name = azurerm_virtual_network.web.name
  address_prefixes     = ["10.40.1.0/24"]

  delegation {
    name = "app-service"
    service_delegation {
      name    = "Microsoft.Web/serverFarms"
      actions = ["Microsoft.Network/virtualNetworks/subnets/action"]
    }
  }
}

resource "azurerm_subnet" "sql" {
  name                 = "sql-private-endpoint"
  resource_group_name  = var.resource_group_name
  virtual_network_name = azurerm_virtual_network.web.name
  address_prefixes     = ["10.40.3.0/24"]
}

resource "azurerm_private_dns_zone" "sql" {
  name                = "privatelink.database.windows.net"
  resource_group_name = var.resource_group_name
}

resource "azurerm_private_dns_zone_virtual_network_link" "sql" {
  name                  = "${var.web_app_name}-sql-link"
  resource_group_name   = var.resource_group_name
  private_dns_zone_name = azurerm_private_dns_zone.sql.name
  virtual_network_id    = azurerm_virtual_network.web.id
}

removed {
  from = azurerm_postgresql_flexible_server_active_directory_administrator.web
  lifecycle {
    destroy = false
  }
}

removed {
  from = azurerm_postgresql_flexible_server_database.rosters
  lifecycle {
    destroy = false
  }
}

removed {
  from = azurerm_postgresql_flexible_server.rosters
  lifecycle {
    destroy = false
  }
}

removed {
  from = azurerm_subnet.postgres
  lifecycle {
    destroy = false
  }
}

removed {
  from = azurerm_private_dns_zone_virtual_network_link.postgres
  lifecycle {
    destroy = false
  }
}

removed {
  from = azurerm_private_dns_zone.postgres
  lifecycle {
    destroy = false
  }
}

removed {
  from = azapi_resource.rosters_germany
  lifecycle {
    destroy = false
  }
}

removed {
  from = azurerm_mssql_server.rosters_germany
  lifecycle {
    destroy = false
  }
}

resource "azurerm_key_vault" "web" {
  name                       = var.key_vault_name
  resource_group_name        = var.resource_group_name
  location                   = var.location
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = true
}

resource "azurerm_linux_web_app" "web" {
  name                      = var.web_app_name
  resource_group_name       = var.resource_group_name
  location                  = var.location
  service_plan_id           = azurerm_service_plan.web.id
  https_only                = true
  virtual_network_subnet_id = azurerm_subnet.web.id

  ftp_publish_basic_authentication_enabled       = false
  webdeploy_publish_basic_authentication_enabled = false

  identity {
    type = "SystemAssigned"
  }

  app_settings = {
    HOSTNAME                       = "0.0.0.0"
    SCM_DO_BUILD_DURING_DEPLOYMENT = "false"
    APP_ORIGIN                     = "https://${var.web_app_name}.azurewebsites.net"
    BLIZZARD_CLIENT_ID             = var.blizzard_client_id
    BLIZZARD_CLIENT_SECRET         = "@Microsoft.KeyVault(VaultName=${azurerm_key_vault.web.name};SecretName=blizzard-client-secret)"
    SESSION_SECRET                 = "@Microsoft.KeyVault(VaultName=${azurerm_key_vault.web.name};SecretName=session-secret)"
    DATABASE_AUTH                  = "managed-identity"
    DATABASE_HOST                  = var.use_france_sql ? "${var.web_app_name}-sql-fr.database.windows.net" : "${var.web_app_name}-sql.database.windows.net"
    DATABASE_NAME                  = "rosters"
  }

  site_config {
    always_on        = true
    app_command_line = "node server.js"
    ftps_state       = "Disabled"

    application_stack {
      node_version = "24-lts"
    }
  }
}

resource "azurerm_mssql_server" "rosters" {
  name                          = "${var.web_app_name}-sql"
  resource_group_name           = var.resource_group_name
  location                      = var.location
  version                       = "12.0"
  minimum_tls_version           = "1.2"
  public_network_access_enabled = false
  connection_policy             = "Proxy"

  azuread_administrator {
    login_username              = azurerm_linux_web_app.web.name
    object_id                   = azurerm_linux_web_app.web.identity[0].principal_id
    tenant_id                   = data.azurerm_client_config.current.tenant_id
    azuread_authentication_only = true
  }

  lifecycle {
    prevent_destroy = true
  }
}

moved {
  from = azapi_resource.rosters
  to   = azapi_resource.rosters[0]
}

resource "azapi_resource" "rosters" {
  count     = var.use_france_sql ? 0 : 1
  type      = "Microsoft.Sql/servers/databases@2023-08-01"
  parent_id = azurerm_mssql_server.rosters.id
  name      = "rosters"
  location  = var.location

  body = local.roster_database_body

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_mssql_server" "rosters_france" {
  count                         = var.use_france_sql ? 1 : 0
  name                          = "${var.web_app_name}-sql-fr"
  resource_group_name           = var.resource_group_name
  location                      = "France Central"
  version                       = "12.0"
  minimum_tls_version           = "1.2"
  public_network_access_enabled = false
  connection_policy             = "Proxy"

  azuread_administrator {
    login_username              = azurerm_linux_web_app.web.name
    object_id                   = azurerm_linux_web_app.web.identity[0].principal_id
    tenant_id                   = data.azurerm_client_config.current.tenant_id
    azuread_authentication_only = true
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "azapi_resource" "rosters_france" {
  count     = var.use_france_sql ? 1 : 0
  type      = "Microsoft.Sql/servers/databases@2023-08-01"
  parent_id = azurerm_mssql_server.rosters_france[0].id
  name      = "rosters"
  location  = "France Central"

  body = local.roster_database_body

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_private_endpoint" "sql" {
  name                = "${var.web_app_name}-sql-endpoint"
  location            = var.location
  resource_group_name = var.resource_group_name
  subnet_id           = azurerm_subnet.sql.id

  private_service_connection {
    name                           = "${var.web_app_name}-sql-connection"
    private_connection_resource_id = var.use_france_sql ? azurerm_mssql_server.rosters_france[0].id : azurerm_mssql_server.rosters.id
    subresource_names              = ["sqlServer"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "sql"
    private_dns_zone_ids = [azurerm_private_dns_zone.sql.id]
  }
}

resource "azurerm_role_assignment" "web_key_vault_secrets" {
  scope                = azurerm_key_vault.web.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_web_app.web.identity[0].principal_id
}

output "web_app_name" {
  value = azurerm_linux_web_app.web.name
}

output "resource_group_name" {
  value = azurerm_linux_web_app.web.resource_group_name
}

output "web_app_url" {
  value = "https://${azurerm_linux_web_app.web.default_hostname}"
}

output "key_vault_name" {
  value = azurerm_key_vault.web.name
}
