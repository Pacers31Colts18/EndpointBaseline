#Requires -Version 7.0
#Requires -Modules Microsoft.Graph.Authentication

<#
.SYNOPSIS
    Saves the Intune settings catalog from Microsoft Graph to a JSON file.

.DESCRIPTION
    Signs in to the tenant you name and reads every setting definition and category. It only reads. You need an
    account that can consent to, or already has, DeviceManagementConfiguration.Read.All.

    The sign-in applies to this PowerShell process only, so it leaves your saved Graph context alone. The output
    holds no tenant ID or account name. The endpoints are in Graph beta, so their shape can change.

.PARAMETER TenantId
    The tenant to sign in to, as a GUID or domain. Required so that you choose it on purpose. Use a personal or
    test tenant.

.PARAMETER Path
    Where to write the catalog. Defaults to data\catalog\settings.json in this repository, which git ignores.

.INPUTS
    None

.OUTPUTS
    System.IO.FileInfo

.EXAMPLE
    ./tools/Export-SettingCatalog.ps1 -TenantId contoso.onmicrosoft.com

.EXAMPLE
    ./tools/Export-SettingCatalog.ps1 -TenantId contoso.onmicrosoft.com -Verbose

    Shows progress while it pages through the catalog.

.EXAMPLE
    ./tools/Export-SettingCatalog.ps1 -TenantId contoso.onmicrosoft.com -Path C:\Temp\catalog.json -WhatIf

    Signs in and reads, but writes no file.
#>
[CmdletBinding(SupportsShouldProcess)]
[OutputType([System.IO.FileInfo])]
param(
    [Parameter(Mandatory)]
    [ValidateNotNullOrEmpty()]
    [string]$TenantId,

    [Parameter()]
    [ValidateNotNullOrEmpty()]
    [string]$Path = (Join-Path -Path $PSScriptRoot -ChildPath '../data/catalog/settings.json')
)

Set-StrictMode -Version 3.0

function Get-GraphCollection {
    [CmdletBinding()]
    [OutputType([hashtable])]
    param(
        [Parameter(Mandatory)]
        [string]$Uri
    )

    $next = $Uri
    $count = 0
    while ($next) {
        $page = Invoke-MgGraphRequest -Method GET -Uri $next -ErrorAction Stop
        foreach ($item in $page['value']) {
            $count++
            $item
        }
        Write-Verbose "Read $count items from $Uri"
        $next = $page['@odata.nextLink']
    }
}

$connectParams = @{
    TenantId     = $TenantId
    Scopes       = 'DeviceManagementConfiguration.Read.All'
    ContextScope = 'Process'
    NoWelcome    = $true
    ErrorAction  = 'Stop'
}
Connect-MgGraph @connectParams

$base = 'https://graph.microsoft.com/beta/deviceManagement'

$categories = @(
    foreach ($category in Get-GraphCollection -Uri "$base/configurationCategories") {
        [ordered]@{
            id       = $category['id']
            name     = $category['displayName']
            parentId = $category['parentCategoryId']
        }
    }
)

$settings = @(
    foreach ($definition in Get-GraphCollection -Uri "$base/configurationSettings") {
        $applicability = $definition['applicability']
        $options = @(
            foreach ($option in $definition['options']) {
                if ($null -ne $option) {
                    [ordered]@{ id = $option['itemId']; name = $option['displayName'] }
                }
            }
        )
        [ordered]@{
            id          = $definition['id']
            name        = $definition['displayName']
            description = $definition['description']
            type        = "$($definition['@odata.type'])" -replace '^#microsoft\.graph\.deviceManagementConfiguration'
            categoryId  = $definition['categoryId']
            rootId      = $definition['rootDefinitionId']
            platform    = if ($applicability) { $applicability['platform'] }
            options     = $options
        }
    }
)

# An empty result means something is wrong, and writing it would replace a good catalog.
if ($settings.Count -eq 0 -or $categories.Count -eq 0) {
    throw "Graph returned $($settings.Count) settings and $($categories.Count) categories. Nothing was written."
}

$catalog = [ordered]@{
    schemaVersion = 1
    retrieved     = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd')
    categories    = @($categories | Sort-Object -Property { $_.id })
    settings      = @($settings | Sort-Object -Property { $_.id })
}

if ($PSCmdlet.ShouldProcess($Path, "Write $($settings.Count) settings")) {
    $folder = Split-Path -Path $Path -Parent
    if ($folder) { $null = New-Item -ItemType Directory -Path $folder -Force -ErrorAction Stop }
    $catalog | ConvertTo-Json -Depth 10 -Compress | Set-Content -LiteralPath $Path -Encoding utf8 -ErrorAction Stop
    Get-Item -LiteralPath $Path
}
