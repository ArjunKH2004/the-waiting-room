import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Fewer draw calls: the meshes directly under `group` that never move are joined into one
 * mesh per material (and shadow setting). Every separate mesh costs a draw call each frame
 * (two with shadows), and the lounge is made of hundreds of plain boxes.
 *
 * Left as they are: anything in `keep` (and its children), see-through or layered meshes
 * (their draw order matters), things you can interact with, and multi-material meshes.
 * The merged meshes use the same material objects, so lights-off and other material
 * changes still reach them. Returns how many meshes were merged away.
 */
export function mergeStatic(group, keep = []) {
  const kept = new Set();
  for (const k of keep) k?.traverse?.((o) => kept.add(o));
  group.updateMatrix();
  const buckets = new Map();
  for (const m of group.children) {
    if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || kept.has(m) || m.children.length) continue;
    const mat = m.material;
    if (Array.isArray(mat) || mat.transparent || !mat.visible || m.renderOrder || m.userData.interact || !m.visible) continue;
    const attrs = Object.keys(m.geometry.attributes).sort().join(',');
    if (!m.geometry.attributes.position || m.geometry.morphAttributes.position) continue;
    const key = `${mat.uuid}|${m.castShadow}|${m.receiveShadow}|${attrs}|${m.geometry.index ? 1 : 0}`;
    (buckets.get(key) || buckets.set(key, []).get(key)).push(m);
  }
  let merged = 0;
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const geos = list.map((m) => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); });
    const geo = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!geo) continue;
    const one = new THREE.Mesh(geo, list[0].material);
    one.castShadow = list[0].castShadow; one.receiveShadow = list[0].receiveShadow;
    one.name = 'merged';
    one.matrixAutoUpdate = false; one.updateMatrix();
    for (const m of list) group.remove(m);
    group.add(one);
    merged += list.length - 1;
  }
  return merged;
}
