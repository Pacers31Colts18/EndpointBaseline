#Requires -Version 7.0
#Requires -Modules Microsoft.Graph.Authentication

<#
.SYNOPSIS
    Saves the settings of the Intune policies behind each baseline as one source file per baseline.

.DESCRIPTION
    Signs in to the tenant you name and reads settings catalog policies, including security baseline profiles. It
    only reads. You need DeviceManagementConfiguration.Read.All.

    Each baseline in tools/baselines.json lists policy name patterns. A baseline with "source": "deviceConfigurations"
    is read from device configuration profiles (Device Restrictions, Device Features and similar) instead of settings
    catalog policies. Those match on the profile's display name and are saved with their properties as they are. Policies matching any pattern are saved, in
    one file named for the baseline id. A pattern that matches nothing is a warning; a baseline that matches nothing
    at all is an error.

    A baseline may also list "compliancePolicies": name patterns for device compliance policies (such as the CIS
    device health checks). A compliance policy returns every property, with the ones nobody configured as false, null,
    zero or a placeholder such as notConfigured, so only properties that carry a real value are saved. A requirement
    of false cannot be told apart from not set.

    Only the settings and each policy's last modified date are written: no policy names, IDs, descriptions,
    assignments or tenant ID. Profile properties with password or secret in the name are blanked. Secret values are removed. Anything you customized for your organization (account
    names, URLs, paths) is still a setting value, so check the files before the site built from them is shared.
    The date is when the policy last changed in your tenant, which is not the publisher's release date.

.PARAMETER TenantId
    The tenant to sign in to, as a GUID or domain.

.PARAMETER ConfigPath
    The baseline list. Each entry needs an id and a policies array of name wildcards.

.PARAMETER Id
    Export only these baseline ids. Defaults to every baseline in the list.

.PARAMETER Destination
    Folder for the files. Defaults to data\tenant in this repository, which git ignores.

.INPUTS
    None

.OUTPUTS
    System.IO.FileInfo

.EXAMPLE
    ./tools/Export-TenantBaseline.ps1 -TenantId contoso.onmicrosoft.com

.EXAMPLE
    ./tools/Export-TenantBaseline.ps1 -TenantId contoso.onmicrosoft.com -Id msft-win11, cis-ios-l1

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
    [ValidateScript({
        if (-not (Test-Path -LiteralPath $_ -PathType Leaf)) { throw "Baseline list not found: $_" }
        $true
    })]
    [string]$ConfigPath = (Join-Path -Path $PSScriptRoot -ChildPath 'baselines.json'),

    [Parameter()]
    [ValidateNotNullOrEmpty()]
    [string[]]$Id,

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

$definitions = @(Get-Content -LiteralPath $ConfigPath -Raw -ErrorAction Stop | ConvertFrom-Json)
# A baseline built from a definition file has no policies to export.
$definitions = @($definitions | Where-Object { -not $_.PSObject.Properties['definition'] })
if ($Id) { $definitions = @($definitions | Where-Object { $_.id -in $Id }) }

# Compliance policies list every property, set or not. This keeps the ones someone set.
function Test-ConfiguredValue {
    [CmdletBinding()]
    [OutputType([bool])]
    param(
        [Parameter()]
        [AllowNull()]
        [object]$Value
    )

    if ($null -eq $Value) { return $false }
    if ($Value -is [bool]) { return $Value }
    if ($Value -is [string]) { return $Value -ne '' -and $Value -notin 'notConfigured', 'deviceDefault', 'unavailable' }
    if ($Value -is [System.Collections.IDictionary]) { return $false }
    if ($Value -is [System.Collections.IList]) { return $Value.Count -gt 0 }
    # Numbers: zero is how an unset one comes back.
    return $Value -ne 0
}

$connectParams = @{
    TenantId     = $TenantId
    Scopes       = 'DeviceManagementConfiguration.Read.All'
    ContextScope = 'Process'
    NoWelcome    = $true
    ErrorAction  = 'Stop'
}
Connect-MgGraph @connectParams

$root = 'https://graph.microsoft.com/beta/deviceManagement'
$base = "$root/configurationPolicies"
$policies = @(Get-GraphCollection -Uri "$base`?`$select=id,name,lastModifiedDateTime")
# Loaded the first time a baseline needs it. Profiles carry their settings in the list itself.
$profiles = $null
$compliance = $null
# Identity and housekeeping, which say nothing about the settings.
$profileIdentity = 'id', 'displayName', 'description', 'createdDateTime', 'version', 'roleScopeTagIds', 'supportsScopeTags'

foreach ($definition in $definitions) {
    $isProfile = $definition.PSObject.Properties['source'] -and $definition.source -eq 'deviceConfigurations'
    if ($isProfile -and $null -eq $profiles) {
        $profiles = @(Get-GraphCollection -Uri "$root/deviceConfigurations")
    }
    $pool = if ($isProfile) { $profiles } else { $policies }
    $nameKey = if ($isProfile) { 'displayName' } else { 'name' }
    # @() around the whole expression: a one-item result would otherwise unroll to a plain string.
    $compliancePatterns = @(if ($definition.PSObject.Properties['compliancePolicies']) { $definition.compliancePolicies })
    if ($compliancePatterns.Count -gt 0 -and $null -eq $compliance) {
        $compliance = @(Get-GraphCollection -Uri "$root/deviceCompliancePolicies")
    }

    $matched = [System.Collections.Generic.List[object]]::new()
    foreach ($pattern in $definition.policies) {
        $hits = @($pool | Where-Object { $_[$nameKey] -like $pattern })
        if ($hits.Count -eq 0) { Write-Warning -Message "$($definition.id): no policy matches '$pattern'." }
        # A policy that matches two patterns is still one policy.
        foreach ($hit in $hits) {
            if (-not ($matched | Where-Object { $_['id'] -eq $hit['id'] })) { $matched.Add($hit) }
        }
    }
    $matchedCompliance = [System.Collections.Generic.List[object]]::new()
    foreach ($pattern in $compliancePatterns) {
        $hits = @($compliance | Where-Object { $_['displayName'] -like $pattern })
        if ($hits.Count -eq 0) { Write-Warning -Message "$($definition.id): no compliance policy matches '$pattern'." }
        foreach ($hit in $hits) {
            if (-not ($matchedCompliance | Where-Object { $_['id'] -eq $hit['id'] })) { $matchedCompliance.Add($hit) }
        }
    }
    if ($matched.Count -eq 0 -and $matchedCompliance.Count -eq 0) {
        Write-Error -Message "No policies match for '$($definition.id)'." -Category ObjectNotFound -TargetObject $definition.id
        continue
    }
    Write-Information -MessageData "$($definition.id): $((@($matched | ForEach-Object { $_[$nameKey] }) + @($matchedCompliance | ForEach-Object { $_['displayName'] })) -join ', ')" -InformationAction Continue

    $content = @(
        foreach ($policy in $matched) {
            if ($isProfile) {
                $copy = @{}
                foreach ($key in $policy.Keys) {
                    if ($key -in $profileIdentity) { continue }
                    $copy[$key] = if ($key -match 'password|secret') { '' } else { $policy[$key] }
                }
                $copy
                continue
            }
            $settings = @(
                foreach ($setting in Get-GraphCollection -Uri "$base/$($policy['id'])/settings") {
                    Clear-SecretValue -Node $setting['settingInstance']
                    @{ settingInstance = $setting['settingInstance'] }
                }
            )
            @{ lastModifiedDateTime = $policy['lastModifiedDateTime']; settings = $settings }
        }
        foreach ($policy in $matchedCompliance) {
            $copy = @{}
            foreach ($key in $policy.Keys) {
                if ($key -in $profileIdentity) { continue }
                # Keep the type and date, and any requirement that has a real value.
                if ($key -in '@odata.type', 'lastModifiedDateTime' -or (Test-ConfiguredValue -Value $policy[$key])) {
                    $copy[$key] = $policy[$key]
                }
            }
            $copy
        }
    )

    $path = Join-Path -Path $Destination -ChildPath "$($definition.id).json"
    if ($PSCmdlet.ShouldProcess($path, "Write settings from $($matched.Count + $matchedCompliance.Count) policies")) {
        $null = New-Item -ItemType Directory -Path $Destination -Force -ErrorAction Stop
        ConvertTo-Json -InputObject $content -Depth 100 | Set-Content -LiteralPath $path -Encoding utf8 -ErrorAction Stop
        Get-Item -LiteralPath $path
    }
}
