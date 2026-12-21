// Meridian on Azure: a Linux App Service (Node 22) and Azure Database for PostgreSQL Flexible Server.
// Deploy with infra/azure/provision.sh, using an isolated migration runner.

@description('Short lowercase name used for every resource, for example meridian-pricing.')
@minLength(3)
@maxLength(24)
param name string

@description('Azure region.')
param location string = resourceGroup().location

@description('Region for Postgres, when it differs from the app (some subscriptions restrict Postgres or App Service by region).')
param dbLocation string = location

@description('Postgres administrator login.')
param dbAdminLogin string = 'meridianadmin'

@secure()
@description('Postgres administrator password.')
param dbAdminPassword string

@secure()
@minLength(24)
@description('Password for the dedicated application login. Must differ from the database administrator password.')
param dbRuntimePassword string

@description('Approved public IPv4 addresses for the app and isolated migration runner. No access by default.')
@maxLength(100)
param postgresEgress string[] = []

@secure()
@description('Password of the first admin account (MERIDIAN_ACCESS_SECRET).')
param accessSecret string

@secure()
@description('Bearer secret for the daily cron endpoints (CRON_SECRET).')
param cronSecret string

@description('App Service plan SKU. B1 is the smallest tier with Always On.')
param appServiceSku string = 'B1'

@description('Grant the app identity Monitoring Reader on the site, its plan and the PostgreSQL server. Requires roleAssignments/write on each resource.')
param assignMonitoringReader bool = false

var suffix = uniqueString(resourceGroup().id)
var siteName = '${name}-${substring(suffix, 0, 6)}'
var dbServerName = '${name}-db-${substring(suffix, 0, 6)}'
var dbName = 'meridian'
var databaseUrl = 'postgres://meridian_runtime:${uriComponent(dbRuntimePassword)}@${dbServerName}.postgres.database.azure.com:5432/${dbName}?sslmode=verify-full'
var monitoringReaderRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '43d0d8ad-25c7-4714-9337-8ba259a9fe05')

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: '${name}-plan'
  location: location
  kind: 'linux'
  sku: {
    name: appServiceSku
  }
  properties: {
    reserved: true
  }
}

resource db 'Microsoft.DBforPostgreSQL/flexibleServers@2022-12-01' = {
  name: dbServerName
  location: dbLocation
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '16'
    administratorLogin: dbAdminLogin
    administratorLoginPassword: dbAdminPassword
    storage: {
      storageSizeGB: 32
    }
    backup: {
      backupRetentionDays: 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
  }
}

resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2022-12-01' = {
  parent: db
  name: dbName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

// Only individual addresses. Even a direct template deployment cannot opt into the Azure-wide marker.
resource approvedEgress 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2022-12-01' = [for ip in postgresEgress: if (ip != '0.0.0.0') {
  parent: db
  name: 'meridian-${replace(ip, '.', '-')}'
  properties: {
    startIpAddress: ip
    endIpAddress: ip
  }
}]

resource site 'Microsoft.Web/sites@2023-12-01' = {
  name: siteName
  location: location
  kind: 'app,linux'
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'NODE|22-lts'
      appCommandLine: 'sh start.sh'
      alwaysOn: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      healthCheckPath: '/'
      appSettings: [
        { name: 'DATABASE_URL', value: databaseUrl }
        { name: 'MERIDIAN_SCHEMA_MODE', value: 'external' }
        { name: 'MERIDIAN_ACCESS_SECRET', value: accessSecret }
        { name: 'CRON_SECRET', value: cronSecret }
        { name: 'APP_ORIGIN', value: 'https://${siteName}.azurewebsites.net' }
        // Construct the site ID without making the site depend on itself.
        { name: 'MERIDIAN_AZURE_SITE_ID', value: resourceId('Microsoft.Web/sites', siteName) }
        { name: 'MERIDIAN_AZURE_PLAN_ID', value: plan.id }
        { name: 'MERIDIAN_AZURE_POSTGRES_ID', value: db.id }
        { name: 'NODE_ENV', value: 'production' }
        { name: 'HOSTNAME', value: '0.0.0.0' }
        { name: 'PORT', value: '8080' }
        { name: 'WEBSITES_PORT', value: '8080' }
        // The package is already built; App Service must not run npm install or a build on it.
        { name: 'SCM_DO_BUILD_DURING_DEPLOYMENT', value: 'false' }
        { name: 'WEBSITE_RUN_FROM_PACKAGE', value: '1' }
      ]
    }
  }
}

// Keep each grant at resource scope. The deployment identity needs no RBAC write access by default.
resource siteMonitoring 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (assignMonitoringReader) {
  name: guid(site.id, monitoringReaderRoleId)
  scope: site
  properties: {
    roleDefinitionId: monitoringReaderRoleId
    principalId: site.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

resource planMonitoring 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (assignMonitoringReader) {
  name: guid(plan.id, site.id, monitoringReaderRoleId)
  scope: plan
  properties: {
    roleDefinitionId: monitoringReaderRoleId
    principalId: site.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

resource dbMonitoring 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (assignMonitoringReader) {
  name: guid(db.id, site.id, monitoringReaderRoleId)
  scope: db
  properties: {
    roleDefinitionId: monitoringReaderRoleId
    principalId: site.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

output siteName string = site.name
output url string = 'https://${site.properties.defaultHostName}'
output dbHost string = '${db.name}.postgres.database.azure.com'
