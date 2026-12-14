import type { EntriesRule, Rule } from './baseline.ts';
import type { NameCatalog, NamedSetting } from './catalog.ts';
import type { ComparisonRow, Status } from './compare.ts';

export interface ViewRow {
  status: Status;
  name: string;
  /** The parent setting's name when this row is a child setting. */
  parent: string | null;
  id: string;
  category: string;
  values: (string | null)[];
}

/** Turns a rule into words, using the catalog's option names where there are any. */
export function describeRule(rule: Rule | EntriesRule, setting: NamedSetting | undefined): string {
  if (rule.op === 'entries') {
    const parts = [
      rule.keys && `Names: ${describeRule(rule.keys, undefined)}`,
      rule.values && `Each value: ${describeRule(rule.values, undefined)}`,
    ];
    return parts.filter(Boolean).join('. ');
  }
  const label = (value: string) =>
    setting?.options.find((o) => o.id.toLowerCase() === value.toLowerCase())?.name ?? value;
  switch (rule.op) {
    case 'equals':
      return label(rule.value);
    case 'atLeast':
      return `${rule.value} or more`;
    case 'atMost':
      return `${rule.value} or less`;
    case 'onlyFrom':
      return rule.values.length === 1 ? label(rule.values[0]!) : `Only from: ${rule.values.map(label).join(', ')}`;
    case 'includes':
      return `Must include: ${rule.values.map(label).join(', ')}`;
    case 'exactly':
      return rule.values.map(label).join(', ') || 'Empty list';
    case 'matches':
      return `Matches ${rule.value}`;
    case 'exists':
      return 'Any value';
  }
}

const sections = (section: string, properties: string[]) => properties.map((p) => [p, section] as const);

/**
 * Where Microsoft's compliance settings reference puts each property, from learn.microsoft.com
 * (intune/device-security/compliance/ref-windows-settings and ref-ios-ipados-settings), with the property
 * names taken from the Graph resource pages. A property the documentation does not place is left out on
 * purpose: tools/build-data.ts warns about it instead of guessing.
 */
const complianceSections: Record<string, Map<string, string>> = {
  windows10compliancepolicy: new Map([
    ...sections('Device Health', ['bitLockerEnabled', 'secureBootEnabled', 'codeIntegrityEnabled']),
    ...sections('Device Properties > Operating System Version', ['osMinimumVersion', 'osMaximumVersion', 'mobileOsMinimumVersion', 'mobileOsMaximumVersion', 'validOperatingSystemBuildRanges']),
    ...sections('Configuration Manager Compliance', ['configurationManagerComplianceRequired']),
    ...sections('System Security > Password', ['passwordRequired', 'passwordBlockSimple', 'passwordRequiredType', 'passwordMinimumLength', 'passwordMinutesOfInactivityBeforeLock', 'passwordExpirationDays', 'passwordPreviousPasswordBlockCount', 'passwordRequiredToUnlockFromIdle']),
    ...sections('System Security > Encryption', ['storageRequireEncryption']),
    ...sections('System Security > Device Security', ['activeFirewallRequired', 'tpmRequired', 'antivirusRequired', 'antiSpywareRequired']),
    ...sections('System Security > Defender', ['defenderEnabled', 'defenderVersion', 'signatureOutOfDate', 'rtpEnabled']),
    ...sections('Microsoft Defender for Endpoint', ['deviceThreatProtectionRequiredSecurityLevel']),
  ]),
  ioscompliancepolicy: new Map([
    ...sections('Email', ['managedEmailProfileRequired']),
    ...sections('Device Health', ['securityBlockJailbrokenDevices', 'deviceThreatProtectionRequiredSecurityLevel']),
    ...sections('Device Properties > Operating System Version', ['osMinimumVersion', 'osMaximumVersion', 'osMinimumBuildVersion', 'osMaximumBuildVersion']),
    ...sections('Microsoft Defender for Endpoint', ['advancedThreatProtectionRequiredSecurityLevel']),
    ...sections('System Security > Password', ['passcodeRequired', 'passcodeBlockSimple', 'passcodeMinimumLength', 'passcodeRequiredType', 'passcodeMinutesOfInactivityBeforeLock', 'passcodeMinutesOfInactivityBeforeScreenTimeout', 'passcodeExpirationDays', 'passcodePreviousPasscodeBlockCount']),
    ...sections('System Security > Device Security', ['restrictedApps']),
  ]),
};

export const isCompliancePolicy = (odataType: string) => /compliancepolicy$/i.test(odataType);

/** The section under Device Compliance for a compliance policy property, or null when the documentation does not place it. */
export function complianceSection(odataType: string, property: string): string | null {
  const type = odataType.split('.').at(-1)!.toLowerCase();
  return complianceSections[type]?.get(property) ?? null;
}

/** "passcodeMinimumLength" becomes "Passcode minimum length". Runs of capitals such as MDM stay together. */
export function humanize(property: string): string {
  const words = property.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ');
  const text = words
    .map((w, i) => (i === 0 || w === w.toUpperCase() ? w : w.toLowerCase()))
    .join(' ')
    .replace(/\bbit locker\b/i, 'BitLocker')
    .replace(/\banti spyware\b/i, 'Antispyware')
    .replace(/\b(tpm|os|rtp|dma)\b/gi, (m) => m.toUpperCase());
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function toViewRows(rows: ComparisonRow[], catalog: NameCatalog): ViewRow[] {
  const settings = new Map(catalog.settings.map((s) => [s.id.toLowerCase(), s]));
  const categories = new Map(catalog.categories.map((c) => [c.id, c]));

  const categoryPath = (id: string | null | undefined): string => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (let next = id ? categories.get(id) : undefined; next && !seen.has(next.id); ) {
      seen.add(next.id);
      names.unshift(next.name);
      next = next.parentId ? categories.get(next.parentId) : undefined;
    }
    return names.join(' > ') || 'Uncategorized';
  };

  return rows.map(({ target, childId, status, rules }) => {
    if (target.type === 'manual') {
      return {
        status,
        id: target.ref ?? target.name,
        name: target.name,
        parent: null,
        category: target.category,
        values: rules.map((rule) => rule && describeRule(rule, undefined)),
      };
    }
    if (target.type === 'customProfile') {
      const path = [target.key].flat();
      return {
        status,
        id: `${target.payloadType}/${path.join('.')}`,
        name: path.map(humanize).join(' > '),
        parent: null,
        category: `Custom profile > ${target.payloadType}`,
        values: rules.map((rule) => rule && describeRule(rule, undefined)),
      };
    }
    const parentId = target.type === 'settingsCatalog' ? target.id : target.property;
    const id = childId ?? parentId;
    const parent = settings.get(parentId.toLowerCase());
    const setting = settings.get(id.toLowerCase());
    return {
      status,
      id,
      name: setting?.name || (target.type === 'deviceConfiguration' ? humanize(id) : id),
      parent: childId ? parent?.name || parentId : null,
      category:
        target.type === 'deviceConfiguration'
          ? isCompliancePolicy(target.odataType)
            ? ['Device Compliance', complianceSection(target.odataType, target.property)].filter(Boolean).join(' > ')
            : 'Device configuration profile'
          : categoryPath(parent?.categoryId),
      values: rules.map((rule) => rule && describeRule(rule, setting)),
    };
  });
}
