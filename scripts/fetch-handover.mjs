#!/usr/bin/env node
// Fetches a BUILT artifact that revturbine-sdk-internal handed to this repository, and verifies it.
//
// This repository is a mirror: its source comes from revturbine-sdk-internal, which builds the SDK
// from source together with the private packages it bundles. This repository cannot build it, and
// does not need to: the mirror's sync commit records, in .handover/, exactly which built file goes
// with the source it mirrors, and uploads that file as an asset of this repository's standing
// `build-handover` release.
//
//   .handover/npm.json    the @revturbine/sdk tarball for one release tag (release-npm.yml)
//   .handover/docs.json   the two built docs sites (deploy-pages.yml, deploy-docs-vercel.yml)
//
//   node scripts/fetch-handover.mjs npm  --tag v1.2.3 --out <directory>
//   node scripts/fetch-handover.mjs docs --bundle github-pages|vercel --out <directory> [--extract <directory>]
//
// Writes `mode` and `path` to $GITHUB_OUTPUT (and prints them):
//   mode=handover  the recorded file was downloaded to `path` and IS the recorded file: its size and
//                  sha256 match the record, and (npm) it is @revturbine/sdk at the tag's version with
//                  no workspace-local dependency left in its manifest.
//   mode=source    no file was handed over for this (no record, or the record is for another tag)
//                  and the mirrored source still names published versions: the workflow builds
//                  from source as it did before the hand-over existed.
// Fails when a record exists but its file cannot be fetched or is not the recorded bytes, and when
// nothing was handed over for source that can only be built inside revturbine-sdk-internal.
//
// The download is anonymous (release assets of a public repository): no token is read.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;
const TAG = /^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$/;
const LOCAL = /^(workspace|link|file|portal):/;

/** The validated download for one recorded file: `{ url, asset, sha256, size }`. The URL is derived, never read. */
export function recordedFile(item, release, repository) {
  if (!NAME.test(release ?? '')) throw new Error('the record names no release');
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repository ?? '')) throw new Error('GITHUB_REPOSITORY is not set');
  const { asset, sha256, size } = item ?? {};
  if (!NAME.test(asset ?? '') || !SHA256.test(sha256 ?? '') || !Number.isInteger(size) || size <= 0) throw new Error('the record names no valid asset, sha256 and size');
  return { url: `https://github.com/${repository}/releases/download/${release}/${asset}`, asset, sha256, size };
}

/** Dependencies of a manifest that only resolve inside a workspace: `workspace:*`, `link:`, `file:`. */
export function localDependencies(manifest, groups = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
  return groups.flatMap((group) => Object.entries(manifest[group] ?? {}).filter(([, specifier]) => LOCAL.test(String(specifier))).map(([name, specifier]) => `${group}.${name}: ${specifier}`));
}

/**
 * What to do for `kind`, from the record text (null when there is no record file).
 * Returns `{ mode: 'source' }` or `{ mode: 'handover', file, expect }`.
 */
export function decide({ kind, record, tag = null, bundle = null, repository }) {
  if (record === null) return { mode: 'source', why: `no .handover/${kind}.json` };
  const parsed = JSON.parse(record);
  if (kind === 'npm') {
    if (!TAG.test(tag ?? '')) throw new Error('--tag v<x.y.z> is required');
    if (parsed.tag !== tag) return { mode: 'source', why: `.handover/npm.json is for ${parsed.tag}, not ${tag}` };
    if (parsed.package !== '@revturbine/sdk' || `v${parsed.version}` !== tag) throw new Error(`.handover/npm.json records ${parsed.package}@${parsed.version} for ${tag}`);
    return { mode: 'handover', file: recordedFile(parsed, parsed.release, repository), expect: { name: '@revturbine/sdk', version: parsed.version } };
  }
  if (kind === 'docs') {
    if (!['github-pages', 'vercel'].includes(bundle)) throw new Error('--bundle github-pages|vercel is required');
    return { mode: 'handover', file: recordedFile(parsed.bundles?.[bundle], parsed.release, repository), expect: null };
  }
  throw new Error('the first argument is npm or docs');
}

async function download(url, to) {
  let last;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const response = await fetch(url, { redirect: 'follow' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      writeFileSync(to, Buffer.from(await response.arrayBuffer()));
      return;
    } catch (error) {
      last = error;
      if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
    }
  }
  throw new Error(`could not download ${url}: ${last.message}`);
}

function tar(args, options = {}) {
  const result = spawnSync('tar', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
  if (result.status !== 0) throw new Error(`tar ${args[0]} failed: ${(result.stderr ?? '').trim().split('\n').slice(-1)[0]}`);
  return result.stdout;
}

/** Archive member names that stay inside the directory they are extracted into. */
export function unsafeMembers(names) {
  return names.filter((name) => name.startsWith('/') || name.split('/').includes('..'));
}

function output(values) {
  for (const [key, value] of Object.entries(values)) {
    console.log(`${key}=${value}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}

async function main(argv) {
  const kind = argv[0];
  const value = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
  const recordPath = path.join(ROOT, '.handover', `${kind}.json`);
  const decision = decide({
    kind, record: existsSync(recordPath) ? readFileSync(recordPath, 'utf8') : null,
    tag: value('--tag'), bundle: value('--bundle'), repository: process.env.GITHUB_REPOSITORY,
  });

  if (decision.mode === 'source') {
    // Source that links its private build dependencies from a workspace cannot be built here.
    const manifests = kind === 'npm' ? ['web-sdk/package.json'] : ['web-sdk/package.json', 'pages-build/package.json'];
    const local = manifests.flatMap((file) => (existsSync(path.join(ROOT, file)) ? localDependencies(JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'))).map((entry) => `${file} ${entry}`) : []));
    if (local.length) {
      throw new Error(`nothing was handed over (${decision.why}), and this source cannot be built here: ${local.join('; ')}. `
        + 'Run the mirror again in revturbine-sdk-internal (publish-to-public.yml for a release tag, sync-docs-to-public.yml for docs): it builds and hands over the artifact.');
    }
    console.log(`[handover] ${decision.why}: building from source.`);
    return output({ mode: 'source', path: '' });
  }

  const out = path.resolve(value('--out') ?? '');
  if (!value('--out')) throw new Error('--out <directory> is required');
  mkdirSync(out, { recursive: true });
  const { url, asset, sha256, size } = decision.file;
  const file = path.join(out, asset);
  await download(url, file);
  const bytes = readFileSync(file);
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== size || actual !== sha256) {
    throw new Error(`${asset} is not the recorded file: ${bytes.length} bytes, sha256 ${actual}; the record says ${size} bytes, sha256 ${sha256}. Nothing was published or deployed.`);
  }
  const members = tar(['-tzf', file]).split('\n').filter(Boolean);
  const unsafe = unsafeMembers(members);
  if (unsafe.length) throw new Error(`${asset} holds paths outside its root: ${unsafe.slice(0, 3).join(', ')}`);

  if (decision.expect) {
    const manifest = JSON.parse(tar(['-xzOf', file, 'package/package.json']));
    if (manifest.name !== decision.expect.name || manifest.version !== decision.expect.version) {
      throw new Error(`${asset} is ${manifest.name}@${manifest.version}, not ${decision.expect.name}@${decision.expect.version}`);
    }
    const local = localDependencies(manifest);
    if (local.length) throw new Error(`${asset}: the packed manifest names workspace-local dependencies (${local.join('; ')})`);
    if (manifest.publishConfig?.registry !== 'https://registry.npmjs.org') throw new Error(`${asset}: publishConfig.registry is ${manifest.publishConfig?.registry}`);
  }
  const extract = value('--extract');
  if (extract) {
    mkdirSync(path.resolve(extract), { recursive: true });
    tar(['-xzf', file, '--no-same-owner', '-C', path.resolve(extract)]);
    if (!existsSync(path.join(path.resolve(extract), 'index.html'))) throw new Error(`${asset} holds no index.html at its root`);
  }
  console.log(`[handover] ${asset}: ${size} bytes, sha256 ${sha256} — verified against .handover/${kind}.json`);
  output({ mode: 'handover', path: file });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
