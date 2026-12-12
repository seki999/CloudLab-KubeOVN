export interface NavItem {
  key: string; // i18n key under nav.
  to: string;
  icon: string;
}
export interface NavGroup {
  key: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { key: 'start', items: [{ key: 'home', to: '/', icon: '⌂' }] },
  {
    key: 'console',
    items: [
      { key: 'overview', to: '/console', icon: '▦' },
      { key: 'aws', to: '/console/provider/aws', icon: '◆' },
      { key: 'oci', to: '/console/provider/oci', icon: '◆' },
      { key: 'azure', to: '/console/provider/azure', icon: '◆' },
      { key: 'gcp', to: '/console/provider/gcp', icon: '◆' },
      { key: 'regions', to: '/console/regions', icon: '◎' },
    ],
  },
  {
    key: 'network',
    items: [
      { key: 'vpcs', to: '/console/vpcs', icon: '▭' },
      { key: 'subnets', to: '/console/subnets', icon: '▤' },
      { key: 'routeTables', to: '/console/route-tables', icon: '⇄' },
      { key: 'securityGroups', to: '/console/security-groups', icon: '⛨' },
      { key: 'networkAcls', to: '/console/network-acls', icon: '≣' },
      { key: 'gateways', to: '/console/gateways', icon: '⬡' },
      { key: 'instances', to: '/console/instances', icon: '▣' },
      { key: 'topology', to: '/topology', icon: '⌘' },
      { key: 'packet', to: '/packet', icon: '➜' },
    ],
  },
  {
    key: 'services',
    items: [
      { key: 'kubernetes', to: '/console/service/kubernetes', icon: '☸' },
      { key: 'serverless', to: '/console/service/serverless', icon: 'λ' },
      { key: 'apiGateway', to: '/console/service/apiGateway', icon: '⇉' },
      { key: 'objectStorage', to: '/console/service/objectStorage', icon: '▥' },
      { key: 'database', to: '/console/service/database', icon: '⛁' },
      { key: 'iam', to: '/console/service/iam', icon: '⚿' },
      { key: 'monitoring', to: '/console/service/monitoring', icon: '∿' },
    ],
  },
  {
    key: 'tools',
    items: [
      { key: 'live', to: '/live', icon: '●' },
      { key: 'troubleshooting', to: '/troubleshooting', icon: '⚠' },
      { key: 'terraform', to: '/terraform', icon: '⌗' },
      { key: 'mapping', to: '/mapping', icon: '⇋' },
    ],
  },
  {
    key: 'learn',
    items: [
      { key: 'learning', to: '/learn', icon: '✎' },
      { key: 'osi', to: '/osi', icon: '☰' },
      { key: 'labs', to: '/labs', icon: '⚗' },
      { key: 'exam', to: '/exam', icon: '✓' },
      { key: 'glossary', to: '/glossary', icon: 'Aa' },
      { key: 'progress', to: '/progress', icon: '◔' },
    ],
  },
  { key: 'system', items: [{ key: 'settings', to: '/settings', icon: '⚙' }] },
];
