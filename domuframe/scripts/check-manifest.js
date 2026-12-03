#!/usr/bin/env node
/**
 * Validates the Home Assistant app packaging: manifest fields, least-
 * privilege rules from ARCHITECTURE.md/SECURITY.md, version consistency
 * with package.json and CHANGELOG, translations and repository.yaml.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(APP, '..');
/** @type {string[]} */
const failures = [];
const fail = (/** @type {string} */ msg) => failures.push(msg);

/**
 * @param {string} file
 * @returns {Record<string, any>}
 */
function yamlFile(file) {
  try {
    return parse(readFileSync(file, 'utf8'), { uniqueKeys: true }) ?? {};
  } catch (err) {
    fail(`${path.relative(REPO, file)}: ${err instanceof Error ? err.message.split('\n')[0] : 'unreadable'}`);
    return {};
  }
}

const manifest = yamlFile(path.join(APP, 'config.yaml'));
const pkg = JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8'));

for (const key of ['name', 'version', 'slug', 'description', 'arch', 'startup', 'boot', 'ingress', 'ingress_port', 'homeassistant_api']) {
  if (manifest[key] === undefined) fail(`config.yaml: missing ${key}`);
}
if (manifest.slug !== 'domuframe') fail('config.yaml: slug must be "domuframe"');
if (manifest.version !== pkg.version) fail(`config.yaml version ${manifest.version} != package.json ${pkg.version}`);
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(String(manifest.version))) fail('config.yaml: version must be SemVer');
if (manifest.ingress !== true || manifest.ingress_port !== 8099) fail('config.yaml: ingress must be enabled on port 8099');
if (manifest.homeassistant_api !== true) fail('config.yaml: homeassistant_api must be true (Supervisor token for Core API)');
const arch = Array.isArray(manifest.arch) ? manifest.arch : [];
if (!arch.length || arch.some((a) => !['amd64', 'aarch64'].includes(a))) fail('config.yaml: arch must be a subset of [amd64, aarch64]');
if (arch.includes('aarch64')) fail('config.yaml: aarch64 is only allowed after a verified build and smoke test (ROADMAP M5)');

const FORBIDDEN = ['privileged', 'host_network', 'host_pid', 'host_ipc', 'host_dbus', 'host_uts', 'hassio_api', 'hassio_role', 'docker_api', 'full_access', 'devices', 'usb', 'uart', 'gpio', 'kernel_modules', 'auth_api', 'video', 'audio', 'udev', 'devicetree'];
for (const key of FORBIDDEN) if (manifest[key] !== undefined) fail(`config.yaml: "${key}" is not allowed (least privilege)`);
if (manifest.apparmor === false) fail('config.yaml: AppArmor must not be disabled');
const maps = Array.isArray(manifest.map) ? manifest.map : manifest.map === undefined ? [] : null;
if (!maps || maps.some((e) => !e || e.type !== 'addon_config')) fail('config.yaml: only the addon_config folder may be mapped (ADR 0008)');

const ports = manifest.ports ?? {};
const portKeys = Object.keys(ports);
if (portKeys.length !== 1 || portKeys[0] !== '8090/tcp') fail('config.yaml: only 8090/tcp may be declared as a port');
if (Object.keys(ports).some((k) => k.startsWith('8099'))) fail('config.yaml: the ingress port must never be published');
if (!manifest.ports_description?.['8090/tcp']) fail('config.yaml: ports_description for 8090/tcp missing');
// Prebuilt images: only the project's own GHCR namespace, derived from the
// repository URL, in Home Assistant's per-architecture naming (release.md).
const owner = /^https:\/\/github\.com\/([\w-]+)\/domuframe$/.exec(String(manifest.url ?? ''))?.[1]?.toLowerCase();
if (!owner) fail('config.yaml: url must be https://github.com/<owner>/domuframe');
if (manifest.image !== undefined && manifest.image !== `ghcr.io/${owner}/{arch}-domuframe`) {
  fail(`config.yaml: image must be "ghcr.io/${owner}/{arch}-domuframe" (or absent for local builds)`);
}

for (const lang of ['en', 'de']) {
  const file = path.join(APP, 'translations', `${lang}.yaml`);
  if (!existsSync(file)) {
    fail(`translations/${lang}.yaml missing`);
    continue;
  }
  const t = yamlFile(file);
  if (!t.network?.['8090/tcp']) fail(`translations/${lang}.yaml: network description for 8090/tcp missing`);
}

const changelog = readFileSync(path.join(APP, 'CHANGELOG.md'), 'utf8');
if (!changelog.includes(`## ${pkg.version}`)) fail(`CHANGELOG.md: no section for ${pkg.version}`);
for (const file of ['Dockerfile', '.dockerignore', 'README.md', 'DOCS.md', 'icon.png', 'logo.png', 'package-lock.json']) {
  if (!existsSync(path.join(APP, file))) fail(`${file} missing`);
}
const dockerfile = readFileSync(path.join(APP, 'Dockerfile'), 'utf8');
if (/COPY\s+\.\.\//.test(dockerfile)) fail('Dockerfile: must not reference parent folders');
if (!/npm ci\b/.test(dockerfile)) fail('Dockerfile: must install with npm ci (lockfile)');
const args = Object.fromEntries([...dockerfile.matchAll(/^ARG\s+(\w+)=(\S+)/gm)].map((m) => [m[1], m[2]]));
const bases = [...dockerfile.matchAll(/^FROM\s+(\S+)/gm)].map((m) => m[1].replace(/\$\{(\w+)\}/g, (_, name) => args[name] ?? ''));
if (bases.length === 0) fail('Dockerfile: no FROM instruction');
for (const base of bases) {
  if (!/:\d+\.\d+\.\d+[\w.-]*@sha256:[0-9a-f]{64}$/.test(base)) fail(`Dockerfile: base image "${base}" must be pinned to an exact version and digest`);
}

const repo = yamlFile(path.join(REPO, 'repository.yaml'));
if (!repo.name) fail('repository.yaml: name missing');

if (failures.length) {
  process.stderr.write(`Manifest check failed:\n${failures.map((f) => `  - ${f}`).join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`Manifest check passed: DomuFrame ${manifest.version} (${arch.join(', ')}), ingress ${manifest.ingress_port}, display port 8090/tcp.\n`);
