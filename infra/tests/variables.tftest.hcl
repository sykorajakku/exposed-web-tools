mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = {
      tenant_id = "00000000-0000-0000-0000-000000000000"
    }
  }
  mock_resource "azurerm_linux_web_app" {
    override_during = plan
    defaults = {
      identity = {
        type         = "SystemAssigned"
        principal_id = "11111111-1111-1111-1111-111111111111"
        tenant_id    = "00000000-0000-0000-0000-000000000000"
      }
    }
  }
}

mock_provider "azapi" {}

variables {
  resource_group_name = "example-rg"
  web_app_name        = "example-web-app"
  key_vault_name      = "example-key-vault"
  blizzard_client_id  = "example-client-id"
}

run "accept_nonempty_application_settings" {
  command = plan

  assert {
    condition     = azurerm_mssql_server.rosters.public_network_access_enabled == false && azurerm_private_endpoint.sql.private_service_connection[0].subresource_names[0] == "sqlServer"
    error_message = "The roster database must use a private endpoint without public access."
  }

  assert {
    condition     = azapi_resource.rosters[0].body.properties.useFreeLimit && azapi_resource.rosters[0].body.properties.freeLimitExhaustionBehavior == "AutoPause" && azapi_resource.rosters[0].body.properties.maxSizeBytes == 34359738368 && azapi_resource.rosters[0].body.properties.requestedBackupStorageRedundancy == "Local"
    error_message = "The roster database must use the free tier with no paid overages."
  }

  assert {
    condition     = azapi_resource.rosters[0].body.sku.name == "GP_S_Gen5" && azapi_resource.rosters[0].body.sku.capacity == 2
    error_message = "The free database must use the supported serverless SKU."
  }

  assert {
    condition     = azurerm_mssql_server.rosters.azuread_administrator[0].azuread_authentication_only && azurerm_mssql_server.rosters.azuread_administrator[0].object_id == azurerm_linux_web_app.web.identity[0].principal_id
    error_message = "The App Service managed identity must be the SQL Server Entra administrator."
  }

  assert {
    condition     = azurerm_linux_web_app.web.app_settings.DATABASE_AUTH == "managed-identity" && azurerm_linux_web_app.web.app_settings.DATABASE_HOST == "${var.web_app_name}-sql.database.windows.net" && azurerm_linux_web_app.web.app_settings.DATABASE_NAME == "rosters" && !contains(keys(azurerm_linux_web_app.web.app_settings), "DATABASE_URL")
    error_message = "The App Service must use managed identity rather than a database connection string."
  }

  assert {
    condition     = length(azurerm_mssql_server.rosters_germany) == 0 && length(azapi_resource.rosters_germany) == 0
    error_message = "Other environments must keep their existing regional SQL configuration."
  }
}

run "create_database_in_germany" {
  command = plan

  variables {
    use_germany_sql = true
  }

  override_resource {
    target          = azurerm_mssql_server.rosters_germany[0]
    override_during = plan
    values = {
      id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/example-rg/providers/Microsoft.Sql/servers/example-web-app-sql-de"
    }
  }

  assert {
    condition     = length(azapi_resource.rosters) == 0 && length(azapi_resource.rosters_germany) == 1 && azapi_resource.rosters_germany[0].location == "Germany West Central" && azapi_resource.rosters_germany[0].body.properties.useFreeLimit && azapi_resource.rosters_germany[0].body.properties.freeLimitExhaustionBehavior == "AutoPause"
    error_message = "The new database must use the free offer in Germany West Central."
  }

  assert {
    condition     = azurerm_mssql_server.rosters.location == var.location && azurerm_mssql_server.rosters_germany[0].location == "Germany West Central" && azurerm_mssql_server.rosters_germany[0].azuread_administrator[0].azuread_authentication_only && azurerm_mssql_server.rosters_germany[0].azuread_administrator[0].object_id == azurerm_linux_web_app.web.identity[0].principal_id
    error_message = "Preserve the existing SQL server and use managed identity for the German server."
  }

  assert {
    condition     = !azurerm_mssql_server.rosters_germany[0].public_network_access_enabled && azurerm_private_endpoint.sql.location == var.location && azurerm_private_endpoint.sql.private_service_connection[0].private_connection_resource_id == azurerm_mssql_server.rosters_germany[0].id
    error_message = "The app-region private endpoint must connect to the private German SQL server."
  }

  assert {
    condition     = azurerm_linux_web_app.web.location == var.location && azurerm_linux_web_app.web.app_settings.DATABASE_HOST == "${var.web_app_name}-sql-de.database.windows.net"
    error_message = "The app must remain in its original region and connect to the German SQL server."
  }
}

run "reject_empty_application_settings" {
  command = plan

  variables {
    resource_group_name = ""
    web_app_name        = " "
    key_vault_name      = ""
    blizzard_client_id  = ""
  }

  expect_failures = [
    var.resource_group_name,
    var.web_app_name,
    var.key_vault_name,
    var.blizzard_client_id,
  ]
}
