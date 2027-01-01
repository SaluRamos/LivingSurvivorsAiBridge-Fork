'use strict';

const { AnimationMixer, LoopOnce, Quaternion, Vector3 } = require('three');

const position = bone => bone.getWorldPosition(new Vector3());
const rotation = bone => bone.getWorldQuaternion(new Quaternion());
const toPz = v => new Vector3(v.x, v.z, v.y);
const upright = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);

// The X body is Y-up in bind space. Native clips put the hip translation on
// Bip01 and have valid transforms for unweighted helpers missing from skin data.
function sampleHuman(target, source, names, reference, frames, fps) {
  // Each source FBX is sampled into the same target rig when clips are merged.
  // Restore the target bind pose so a previous segment cannot become the next
  // segment's retargeting reference.
  target.skeleton.pose();
  target.updateMatrixWorld(true);
  const bones = target.skeleton.bones;
  const root = target.skeleton.getBoneByName('Bip01');
  const hips = source.sourceMesh.skeleton.getBoneByName(names.Bip01_Pelvis);
  let group = source.sourceMesh;
  while (group.parent) group = group.parent;
  group.updateMatrixWorld(true);
  const restHip = position(hips);
  const native = new Map(reference.hierarchy.map(h => [h.name, h.keys[0]]));
  const scale = native.get('Bip01').pos.z / restHip.y;
  if (!(scale > 0 && Number.isFinite(scale))) throw new Error('Invalid Mixamo hip height');

  const bindings = [];
  const tracks = [];
  const movement = [];
  for (const bone of bones) {
    const src = source.sourceMesh.skeleton.getBoneByName(names[bone.name]);
    if (!src || bone.name.endsWith('_Toe0')) continue;
    const bind = rotation(bone).premultiply(upright);
    // Align each limb with its actual segment, retaining the bind twist.
    if (/_(UpperArm|Forearm|Thigh|Calf)$/.test(bone.name)) {
      const child = bone.children.find(b => names[b.name]);
      const end = source.sourceMesh.skeleton.getBoneByName(names[child.name]);
      const direction = toPz(position(end).sub(position(src))).normalize();
      bind.premultiply(new Quaternion().setFromUnitVectors(
        child.position.clone().normalize().applyQuaternion(bind), direction));
    }
    const values = [];
    bindings.push({ bone, src, inverse: rotation(src).invert(), bind, values });
    tracks.push({ name: '.bones[' + bone.name + '].quaternion', values });
  }
  for (const bone of bones) {
    const key = native.get(bone.name);
    // Solve in clip space, before the native Dummy01 import transform.
    if (!key || bone.name === 'Dummy01') continue;
    if (!names[bone.name] || bone.name.endsWith('_Toe0')) {
      bone.position.copy(key.pos);
      bone.quaternion.copy(key.rot);
    }
  }
  target.skeleton.getBoneByName('Bip01_Pelvis').position.set(0, 0, 0);
  tracks.push({ name: '.bones[Bip01].position', values: movement });
  const mixer = new AnimationMixer(group);
  const action = mixer.clipAction(source.sourceClip);
  action.clampWhenFinished = true;
  action.setLoop(LoopOnce, 1).play();
  const feet = ['L', 'R'].map(side => target.skeleton.getBoneByName('Bip01_' + side + '_Foot'));
  const footHeight = native.get('Bip01_L_Toe0').pos.x;
  let start;
  for (let i = 0; i < frames; i++) {
    mixer.setTime(i / fps);
    group.updateMatrixWorld(true);
    const hip = toPz(position(hips)).multiplyScalar(scale);
    if (!start) start = hip.clone();
    root.position.set(hip.x - start.x, hip.y - start.y, hip.z);
    // Swapping Y and Z reflects the basis. Quaternion vector parts are axial.
    // Solve in parent order since PZ parents thighs to Spine and shoulders to Neck.
    for (const { bone, src, inverse, bind, values } of bindings) {
      const d = rotation(src).multiply(inverse);
      const world = new Quaternion(-d.x, -d.z, -d.y, d.w).multiply(bind);
      bone.quaternion.copy(rotation(bone.parent).invert().multiply(world)).normalize();
      values.push(...bone.quaternion.toArray());
    }
    const floor = Math.min(...feet.flatMap(foot => [
      position(foot).z - footHeight, position(foot.children.find(b => b.name.endsWith('_Toe0'))).z
    ]));
    root.position.z -= Math.min(0, floor);
    movement.push(...root.position.toArray());
  }
  target.skeleton.getBoneByName('Dummy01').quaternion.copy(native.get('Dummy01').rot);
  return { tracks };
}

module.exports = { sampleHuman };
