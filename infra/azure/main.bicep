// Meridian on Azure: a Linux App Service (Node 22) and Azure Database for PostgreSQL Flexible Server.
// Deploy with infra/azure/provision.sh, which also prints the GitHub secrets the deploy workflow needs.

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
@description('Password of the first admin account (MERIDIAN_ACCESS_SECRET).')
param accessSecret string

@secure()
@description('Bearer secret for the daily cron endpoints (CRON_SECRET).')
param cronSecret string

@description('App Service plan SKU. B1 is the smallest tier with Always On.')
param appServiceSku string = 'B1'

var suffix = uniqueString(resourceGroup().id)
var siteName = '${name}-${substring(suffix, 0, 6)}'
var dbServerName = '${name}-db-${substring(suffix, 0, 6)}'
var dbName = 'meridian'
var databaseUrl = 'postgres://${dbAdminLogin}:${uriComponent(dbAdminPassword)}@${dbServerName}.postgres.database.azure.com:5432/${dbName}?sslmode=require'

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

// 0.0.0.0 is Azure's marker for "allow connections from Azure services", which covers App Service.
resource allowAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2022-12-01' = {
  parent: db
  name: 'AllowAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

resource site 'Microsoft.Web/sites@2023-12-01' = {
  name: siteName
  location: location
  kind: 'app,linux'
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
        { name: 'MERIDIAN_ACCESS_SECRET', value: accessSecret }
        { name: 'CRON_SECRET', value: cronSecret }
        { name: 'APP_ORIGIN', value: 'https://${siteName}.azurewebsites.net' }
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

output siteName string = site.name
output url string = 'https://${site.properties.defaultHostName}'
output dbHost string = '${db.name}.postgres.database.azure.com'
