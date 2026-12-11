/**
 * Regenerates the checked-in example outputs from the simulator presets so CI can run
 * `terraform fmt -check`, `terraform validate` and kubeconform on real generator output.
 * Usage: npm run gen:examples   (CI fails if the committed files differ)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { multiCloudPreset } from '@cloudlab/network-simulator';
import {
  generateAwsReference,
  generateAzureReference,
  generateGcpReference,
  generateKubeOvnManifests,
  generateLocalLabTerraform,
  generateOciReference,
} from '@cloudlab/terraform-generator';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = (rel: string, content: string) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  console.log(`wrote ${rel}`);
};

const t = multiCloudPreset();
const manifests = generateKubeOvnManifests(t, { lab: 'multicloud' });
out('infrastructure/kube-ovn/generated/multicloud.yaml', manifests);
out('infrastructure/terraform/local-lab/cloudlab-kubeovn.yaml', manifests);
out('infrastructure/terraform/local-lab/main.tf', generateLocalLabTerraform());
out('infrastructure/terraform/reference/aws/main.tf', generateAwsReference(t));
out('infrastructure/terraform/reference/oci/main.tf', generateOciReference(t));
out('infrastructure/terraform/reference/azure/main.tf', generateAzureReference(t));
out('infrastructure/terraform/reference/gcp/main.tf', generateGcpReference(t));
