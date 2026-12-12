import { createRouter, createWebHashHistory } from 'vue-router';
import type { RouteRecordRaw } from 'vue-router';

// Hash history: works on GitHub Pages without server-side rewrites.
const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
  { path: '/console', name: 'overview', component: () => import('./views/OverviewView.vue') },
  { path: '/console/provider/:provider', name: 'provider', component: () => import('./views/ProviderView.vue'), props: true },
  { path: '/console/regions', name: 'regions', component: () => import('./views/RegionsView.vue') },
  { path: '/console/vpcs', name: 'vpcs', component: () => import('./views/resources/VpcsView.vue') },
  { path: '/console/subnets', name: 'subnets', component: () => import('./views/resources/SubnetsView.vue') },
  { path: '/console/route-tables', name: 'routeTables', component: () => import('./views/resources/RouteTablesView.vue') },
  { path: '/console/security-groups', name: 'securityGroups', component: () => import('./views/resources/SecurityGroupsView.vue') },
  { path: '/console/network-acls', name: 'networkAcls', component: () => import('./views/resources/NetworkAclsView.vue') },
  { path: '/console/gateways', name: 'gateways', component: () => import('./views/resources/GatewaysView.vue') },
  { path: '/console/instances', name: 'instances', component: () => import('./views/resources/InstancesView.vue') },
  { path: '/console/service/:service', name: 'service', component: () => import('./views/ServiceView.vue'), props: true },
  { path: '/topology', name: 'topology', component: () => import('./views/TopologyView.vue') },
  { path: '/packet', name: 'packet', component: () => import('./views/PacketJourneyView.vue') },
  { path: '/troubleshooting', name: 'troubleshooting', component: () => import('./views/TroubleshootingView.vue') },
  { path: '/troubleshooting/:id', name: 'scenario', component: () => import('./views/ScenarioView.vue'), props: true },
  { path: '/live', name: 'live', component: () => import('./views/LiveLabView.vue') },
  { path: '/terraform', name: 'terraform', component: () => import('./views/TerraformStudioView.vue') },
  { path: '/mapping', name: 'mapping', component: () => import('./views/ServiceMappingView.vue') },
  { path: '/osi', name: 'osi', component: () => import('./views/OsiView.vue') },
  { path: '/learn', name: 'learning', component: () => import('./views/LearningCenterView.vue') },
  { path: '/learn/:id', name: 'lesson', component: () => import('./views/LessonView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
  { path: '/labs', name: 'labs', component: () => import('./views/LabCenterView.vue') },
  { path: '/labs/:id', name: 'lab', component: () => import('./views/LabView.vue'), props: true },
  { path: '/exam', name: 'exam', component: () => import('./views/ExamView.vue') },
  { path: '/glossary', name: 'glossary', component: () => import('./views/GlossaryView.vue') },
  { path: '/progress', name: 'progress', component: () => import('./views/ProgressView.vue') },
  { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
  { path: '/:pathMatch(.*)*', name: 'notfound', component: () => import('./views/NotFoundView.vue') },
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});
