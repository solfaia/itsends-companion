'use strict';
// Runs without an itsends account and without the internet: node --test checks/companion.cjs
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.join(__dirname, '..'), pkg = require('../package.json');

test('installing it runs nothing and brings in no other package', () => {
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'scripts']) assert.equal(pkg[field], undefined, field);
});

test('every module loads', () => {
  for (const file of fs.readdirSync(root).filter(name => name.endsWith('.cjs') && !['index.cjs', 'motion-runner.cjs'].includes(name))) require(path.join(root, file));
});

test('the MCP server starts, names itself and lists its tools', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'itsends-test-')); t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  const input = ['initialize', 'tools/list'].map((method, id) => JSON.stringify({jsonrpc: '2.0', id, method, params: {}})).join('\n') + '\n';
  const result = spawnSync(process.execPath, [path.join(root, 'index.cjs'), 'mcp'], {input, encoding: 'utf8', timeout: 30000, env: {PATH: process.env.PATH, HOME: home, USERPROFILE: home}});
  const [hello, tools] = result.stdout.trim().split('\n').map(line => JSON.parse(line).result);
  assert.deepEqual(hello.serverInfo, {name: 'itsends', version: pkg.version});
  assert.ok(tools.tools.length > 200);
});

test('updates come from npm only, and a changed archive is refused', async () => {
  const update = require('../self-update.cjs');
  assert.equal(update.MANIFEST, 'https://registry.npmjs.org/itsends/latest');
  assert.throws(() => update.checkManifest({name: 'itsends', version: '9.9.9', dist: {tarball: 'https://example.com/x.tgz', integrity: 'sha512-' + 'A'.repeat(86) + '=='}}), /npm address/);
  assert.throws(() => update.checkListing(['package/index.cjs', 'package/../../evil'], []), /outside/);
});
