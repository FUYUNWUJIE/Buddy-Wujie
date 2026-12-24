import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';
import assert from 'node:assert/strict';

const config = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const version = config.version;
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(JSON.parse(fs.readFileSync('package.json')).version, version);
for (const file of ['src-tauri/Cargo.toml','crates/wb-switch-core/Cargo.toml','crates/wb-switch-server/Cargo.toml']) {
  assert.equal(fs.readFileSync(file,'utf8').match(/^version = "([^"]+)"/m)?.[1], version, file);
}
const repo = 'FUYUNWUJIE/Buddy-Wujie';
const base = 'https://github.com/' + repo + '/releases';
assert.equal(config.plugins.updater.endpoints[0], base + '/latest/download/latest.json');
if (process.env.GITHUB_ACTIONS) {
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_REF, 'refs/tags/v' + version);
}
const dir = process.argv[2] || 'target/release/bundle/nsis';
const windows = 'Buddy-Wujie_' + version + '_x64-setup.exe';
const mac = process.argv.includes('--mac');
const platforms = {};
const checksums = [];
function verifyAsset(name,targets) {
  const file = path.join(dir, name);
  const bytes = fs.readFileSync(file);
  const signature = fs.readFileSync(file + '.sig', 'utf8').trim();
  const unpack = value => Buffer.from(value,'base64').toString().split(/\r?\n/);
  const pub = Buffer.from(unpack(config.plugins.updater.pubkey)[1], 'base64');
  const [, payload, comment, globalSig] = unpack(signature);
  const sig = Buffer.from(payload,'base64');
  assert.equal(pub.length,42);
  assert.equal(sig.length,74);
  assert.equal(sig.subarray(0,2).toString(),'ED');
  assert.deepEqual(sig.subarray(2,10),pub.subarray(2,10));
  const key = createPublicKey({format:'der',type:'spki',key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),pub.subarray(10)])});
  assert(verify(null,createHash('blake2b512').update(bytes).digest(),key,sig.subarray(10)), 'Invalid installer signature');
  assert.match(comment,/^trusted comment: /);
  assert(verify(null,Buffer.concat([sig.subarray(10),Buffer.from(comment.slice(17))]),key,Buffer.from(globalSig,'base64')), 'Invalid signed comment');
  const asset = {signature,url:base + '/download/v' + version + '/' + name};
  for (const target of targets) platforms[target] = asset;
  checksums.push(createHash('sha256').update(bytes).digest('hex')+'  '+name);
  console.log('Verified update signature:',name);
}
verifyAsset(windows,['windows-x86_64','windows-x86_64-nsis']);
if (mac) {
  for (const [arch,rustArch] of [['arm64','aarch64'],['x86_64','x86_64']]) {
    const prefix = 'Buddy-Wujie_' + version + '_' + arch;
    verifyAsset(prefix+'.app.tar.gz',['darwin-'+rustArch,'darwin-'+rustArch+'-app']);
    const dmg = prefix+'.dmg';
    const bytes = fs.readFileSync(path.join(dir,dmg));
    assert.equal(bytes.subarray(-512,-508).toString(),'koly','Invalid DMG');
    checksums.push(createHash('sha256').update(bytes).digest('hex')+'  '+dmg);
  }
}
const manifest = {version,notes:'Buddy-Wujie ' + version + (mac?' · Windows x64 / macOS Apple Silicon / Intel':' · Windows x64'),pub_date:new Date().toISOString(),platforms};
fs.writeFileSync(path.join(dir,'latest.json'),JSON.stringify(manifest,null,2)+'\n');
fs.writeFileSync(path.join(dir,'SHA256SUMS.txt'),checksums.join('\n')+'\n');
