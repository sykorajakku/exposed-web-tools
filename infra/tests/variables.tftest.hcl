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
    condition     = azapi_resource.rosters.body.properties.useFreeLimit && azapi_resource.rosters.body.properties.freeLimitExhaustionBehavior == "AutoPause" && azapi_resource.rosters.body.properties.maxSizeBytes == 34359738368 && azapi_resource.rosters.body.properties.requestedBackupStorageRedundancy == "Local"
    error_message = "The roster database must use the free tier with no paid overages."
  }

  assert {
    condition     = azapi_resource.rosters.body.sku.name == "GP_S_Gen5" && azapi_resource.rosters.body.sku.capacity == 2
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
