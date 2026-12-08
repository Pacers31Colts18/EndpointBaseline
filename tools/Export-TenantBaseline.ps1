#Requires -Version 7.0
#Requires -Modules Microsoft.Graph.Authentication

<#
.SYNOPSIS
    Saves the settings of Intune policies matching a name pattern as one baseline source file each.

.DESCRIPTION
    Signs in to the tenant you name and reads settings catalog policies, including security baseline profiles. It
    only reads. You need DeviceManagementConfiguration.Read.All.

    Only the settings are written: no policy names, IDs, descriptions, assignments or tenant ID. Secret values are
    removed. Anything you customized for your organization (account names, URLs, paths) is still a setting value, so
    check the files before the site built from them is shared.

.PARAMETER TenantId
    The tenant to sign in to, as a GUID or domain.

.PARAMETER Baseline
    File name to policy name wildcard. The default matches this project's Microsoft and ASD policies.

.PARAMETER Destination
    Folder for the files. Defaults to data\tenant in this repository, which git ignores.

.INPUTS
    None

.OUTPUTS
    System.IO.FileInfo

.EXAMPLE
    ./tools/Export-TenantBaseline.ps1 -TenantId contoso.onmicrosoft.com

.EXAMPLE
    ./tools/Export-TenantBaseline.ps1 -TenantId contoso.onmicrosoft.com -Baseline @{ 'msft-win11' = 'W11_D_MSFT*' }

.EXAMPLE
    ./tools/Export-TenantBaseline.ps1 -TenantId contoso.onmicrosoft.com -WhatIf

    Lists what it would write, and writes nothing.
#>
[CmdletBinding(SupportsShouldProcess)]
[OutputType([System.IO.FileInfo])]
param(
    [Parameter(Mandatory)]
    [ValidateNotNullOrEmpty()]
    [string]$TenantId,

    [Parameter()]
    [ValidateNotNullOrEmpty()]
    [hashtable]$Baseline = @{ 'msft-win11' = 'W11_D_MSFT*'; 'asd-win11' = 'W11_D_ASD*' },

    [Parameter()]
    [ValidateNotNullOrEmpty()]
    [string]$Destination = (Join-Path -Path $PSScriptRoot -ChildPath '../data/tenant')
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
    while ($next) {
        $page = Invoke-MgGraphRequest -Method GET -Uri $next -ErrorAction Stop
        foreach ($item in $page['value']) { $item }
        $next = $page['@odata.nextLink']
    }
}

# Walks a setting instance and blanks every secret value in place.
function Clear-SecretValue {
    [CmdletBinding()]
    param(
        [Parameter()]
        [AllowNull()]
        [object]$Node
    )

    if ($Node -is [System.Collections.IDictionary]) {
        if ("$($Node['@odata.type'])" -like '*SecretSettingValue') { $Node['value'] = '' }
        foreach ($key in @($Node.Keys)) { Clear-SecretValue -Node $Node[$key] }
    }
    elseif ($Node -is [System.Collections.IList]) {
        foreach ($item in $Node) { Clear-SecretValue -Node $item }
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

$base = 'https://graph.microsoft.com/beta/deviceManagement/configurationPolicies'
$policies = @(Get-GraphCollection -Uri "$base`?`$select=id,name")

foreach ($key in $Baseline.Keys | Sort-Object) {
    $matched = @($policies | Where-Object { $_['name'] -like $Baseline[$key] })
    if ($matched.Count -eq 0) {
        Write-Error -Message "No policies match '$($Baseline[$key])'." -Category ObjectNotFound -TargetObject $key
        continue
    }
    Write-Information -MessageData "$key`: $(($matched | ForEach-Object { $_['name'] }) -join ', ')" -InformationAction Continue

    $content = @(
        foreach ($policy in $matched) {
            $settings = @(
                foreach ($setting in Get-GraphCollection -Uri "$base/$($policy['id'])/settings") {
                    Clear-SecretValue -Node $setting['settingInstance']
                    @{ settingInstance = $setting['settingInstance'] }
                }
            )
            @{ settings = $settings }
        }
    )

    $path = Join-Path -Path $Destination -ChildPath "$key.json"
    if ($PSCmdlet.ShouldProcess($path, "Write settings from $($matched.Count) policies")) {
        $null = New-Item -ItemType Directory -Path $Destination -Force -ErrorAction Stop
        ConvertTo-Json -InputObject $content -Depth 100 | Set-Content -LiteralPath $path -Encoding utf8 -ErrorAction Stop
        Get-Item -LiteralPath $path
    }
}
