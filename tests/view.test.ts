import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Catalog, CatalogSetting } from '../src/lib/catalog.ts';
import { complianceSection, humanize, toViewRows } from '../src/lib/view.ts';

const setting = (id: string, name: string, extra: Partial<CatalogSetting> = {}): CatalogSetting => ({
  id, name, description: null, type: '', categoryId: 'c2', rootId: null, platform: null, options: [], ...extra,
});
const catalog: Catalog = {
  schemaVersion: 1,
  retrieved: '2000-01-01',
  categories: [
    { id: 'c1', name: 'Top', parentId: null },
    { id: 'c2', name: 'Sub', parentId: 'c1' },
  ],
  settings: [setting('A', 'Parent'), setting('a_c', 'Child', { options: [{ id: 'a_c_1', name: 'Enabled' }] })],
};

test('names rows and values from the catalog', () => {
  const [row] = toViewRows(
    [{ target: { type: 'settingsCatalog', id: 'a' }, childId: 'a_c', status: 'single', rules: [{ op: 'equals', value: 'A_C_1' }, null] }],
    catalog,
  );
  assert.deepEqual(row, {
    status: 'single', id: 'a_c', name: 'Child', parent: 'Parent', category: 'Top > Sub', values: ['Enabled', null],
  });
});

test('falls back to IDs for settings the catalog does not have', () => {
  const [row] = toViewRows(
    [{ target: { type: 'settingsCatalog', id: 'zz' }, childId: null, status: 'single', rules: [null, { op: 'atLeast', value: 14 }] }],
    catalog,
  );
  assert.equal(row?.name, 'zz');
  assert.equal(row?.category, 'Uncategorized');
  assert.equal(row?.values[1], '14 or more');
});

test('device configuration properties are shown as words; manual rows use their category and reference', () => {
  const rows = toViewRows(
    [
      { target: { type: 'deviceConfiguration', odataType: 'x', property: 'passcodeMinimumLength' }, childId: null, status: 'single', rules: [{ op: 'equals', value: '6' }] },
      { target: { type: 'deviceConfiguration', odataType: 'x', property: 'blockMDMEnrollment' }, childId: null, status: 'single', rules: [{ op: 'equals', value: 'true' }] },
      { target: { type: 'manual', category: 'System Services', name: 'BTAGService', ref: '5.1' }, childId: null, status: 'single', rules: [{ op: 'equals', value: 'Disabled' }] },
      { target: { type: 'manual', category: 'System Services', name: 'Other', ref: null }, childId: null, status: 'single', rules: [{ op: 'equals', value: 'Manual' }] },
    ],
    catalog,
  );
  assert.deepEqual(rows.map((r) => [r.name, r.category, r.id]), [
    ['Passcode minimum length', 'Device configuration profile', 'passcodeMinimumLength'],
    ['Block MDM enrollment', 'Device configuration profile', 'blockMDMEnrollment'],
    ['BTAGService', 'System Services', '5.1'],
    ['Other', 'System Services', 'Other'],
  ]);
});

test('compliance policy properties are under Device Compliance and the section Microsoft documents for that platform', () => {
  const win = 'microsoft.graph.windows10CompliancePolicy';
  const ios = 'microsoft.graph.iosCompliancePolicy';
  const row = (odataType: string, property: string) => ({
    target: { type: 'deviceConfiguration' as const, odataType, property }, childId: null, status: 'single' as const, rules: [{ op: 'equals' as const, value: 'x' }],
  });
  const cases: [string, string, string][] = [
    [win, 'bitLockerEnabled', 'Device Compliance > Device Health'],
    [win, 'osMinimumVersion', 'Device Compliance > Device Properties > Operating System Version'],
    [win, 'configurationManagerComplianceRequired', 'Device Compliance > Configuration Manager Compliance'],
    [win, 'passwordMinimumLength', 'Device Compliance > System Security > Password'],
    [win, 'storageRequireEncryption', 'Device Compliance > System Security > Encryption'],
    [win, 'tpmRequired', 'Device Compliance > System Security > Device Security'],
    [win, 'rtpEnabled', 'Device Compliance > System Security > Defender'],
    [win, 'deviceThreatProtectionRequiredSecurityLevel', 'Device Compliance > Microsoft Defender for Endpoint'],
    [ios, 'deviceThreatProtectionRequiredSecurityLevel', 'Device Compliance > Device Health'],
    [ios, 'securityBlockJailbrokenDevices', 'Device Compliance > Device Health'],
    [ios, 'osMinimumVersion', 'Device Compliance > Device Properties > Operating System Version'],
    [ios, 'passcodeRequired', 'Device Compliance > System Security > Password'],
    [ios, 'restrictedApps', 'Device Compliance > System Security > Device Security'],
    [win, 'earlyLaunchAntiMalwareDriverEnabled', 'Device Compliance'],
  ];
  const rows = toViewRows(cases.map(([type, property]) => row(type, property)), catalog);
  assert.deepEqual(rows.map((r) => r.category), cases.map((c) => c[2]));
  assert.equal(toViewRows([row('microsoft.graph.iosGeneralDeviceConfiguration', 'passcodeRequired')], catalog)[0]!.category, 'Device configuration profile');
});

test('complianceSection says null for a property the documentation does not place', () => {
  assert.equal(complianceSection('microsoft.graph.windows10CompliancePolicy', 'memoryIntegrityEnabled'), null);
  assert.equal(complianceSection('microsoft.graph.windows10CompliancePolicy', 'tpmRequired'), 'System Security > Device Security');
});

test('humanize writes product and acronym names the way people do', () => {
  assert.equal(humanize('bitLockerEnabled'), 'BitLocker enabled');
  assert.equal(humanize('tpmRequired'), 'TPM required');
  assert.equal(humanize('osMinimumVersion'), 'OS minimum version');
  assert.equal(humanize('osMaximumBuildVersion'), 'OS maximum build version');
  assert.equal(humanize('antiSpywareRequired'), 'Antispyware required');
  assert.equal(humanize('rtpEnabled'), 'RTP enabled');
  assert.equal(humanize('passcodeMinimumLength'), 'Passcode minimum length');
  assert.equal(humanize('blockMDMEnrollment'), 'Block MDM enrollment');
});
