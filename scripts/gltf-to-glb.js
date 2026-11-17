// Packs a .gltf with embedded (data: URI) buffers into a single binary .glb.
// Usage: node scripts/gltf-to-glb.js input.gltf client/public/models/character.glb
import fs from 'node:fs';

const [, , input, output] = process.argv;
if (!input || !output) { console.error('Usage: node scripts/gltf-to-glb.js input.gltf output.glb'); process.exit(1); }
const gltf = JSON.parse(fs.readFileSync(input, 'utf8'));
const chunks = [];
let offset = 0;
const bufferOffsets = gltf.buffers.map((b) => {
  if (!b.uri?.startsWith('data:')) throw new Error('Only embedded data: buffers are supported');
  const data = Buffer.from(b.uri.split(',')[1], 'base64');
  const start = offset;
  const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
  chunks.push(padded); offset += padded.length;
  return start;
});
for (const bv of gltf.bufferViews) { bv.byteOffset = (bv.byteOffset || 0) + bufferOffsets[bv.buffer]; bv.buffer = 0; }
const bin = Buffer.concat(chunks);
gltf.buffers = [{ byteLength: bin.length }];
const json = Buffer.from(JSON.stringify(gltf));
const jsonPadded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12); const jh = Buffer.alloc(8); const bh = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonPadded.length + 8 + bin.length, 8);
jh.writeUInt32LE(jsonPadded.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(output, Buffer.concat([header, jh, jsonPadded, bh, bin]));
console.log(`${output}: ${(fs.statSync(output).size / 1024).toFixed(0)} KB`);
