'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createAnimationSet,
  normalizeClipName,
  parseArguments,
  setAnimationTicksPerSecond
} = require('../sources/tools/retarget-mixamo-to-pz');
const { sampleHuman } = require('../sources/tools/sample-human');

test('Mixamo retargeter emits X animation keys with final terminators and omits the non-rig Body track', () => {
  const bones = [
    {
      name: 'Bip01_Pelvis',
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      position: { x: 0, y: 1, z: 0 }
    },
    {
      name: 'Body',
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      position: { x: 0, y: 0, z: 0 }
    }
  ];
  const clip = {
    tracks: [
      {
        name: '.bones[Bip01_Pelvis].quaternion',
        values: new Float32Array([0, 0, 0, 1, 0, 0.1, 0, 0.995])
      },
      {
        name: '.bones[Bip01_Pelvis].position',
        values: new Float32Array([0.5, 1, 0.5, 0.5, 1.1, 0.5])
      }
    ]
  };

  const output = createAnimationSet('Dance_Test', bones, clip, 2);

  assert.match(output, /^AnimationSet Dance_Test \{/);
  assert.match(output, /AnimationKey R \{/);
  assert.match(output, /AnimationKey T \{/);
  assert.match(output, /;;,/);
  assert.match(output, /;;;/);
  assert.doesNotMatch(output, /\{ Body \}/);
  assert.equal((output.match(/\n Animation \{/g) || []).length, 1);
  assert.match(output, /0\.000000,1\.000000,0\.000000;;,/);
});

test('Mixamo retargeter normalizes clip names and sets the X animation tick rate', () => {
  assert.equal(normalizeClipName('Hip Hop Dancing'), 'Hip_Hop_Dancing');
  assert.equal(setAnimationTicksPerSecond('AnimTicksPerSecond {\n  4800;\n}', 30), 'AnimTicksPerSecond {\n  30;\n}');
});

test('Mixamo retargeter parses appended sequence clips and dedicated dance bump types', () => {
  const options = parseArguments([
    'Thriller Part 1.fbx', 'Living_Thriller',
    '--append-input', 'Thriller Part 2.fbx',
    '--append-input', 'Thriller Part 3.fbx',
    '--dance-set', 'ALifeThriller', '--force'
  ]);
  assert.equal(options.input, 'Thriller Part 1.fbx');
  assert.equal(options.clipName, 'Living_Thriller');
  assert.deepEqual(options.appendInputs, ['Thriller Part 2.fbx', 'Thriller Part 3.fbx']);
  assert.equal(options.danceSet, 'ALifeThriller');
  assert.equal(options.force, true);
});

test('Mixamo retargeter restores the target bind pose between appended source clips', () => {
  const THREE = require('three');
  const root = new THREE.Bone();
  root.name = 'Bip01';
  const pelvis = new THREE.Bone();
  pelvis.name = 'Bip01_Pelvis';
  pelvis.position.set(0, 1, 0);
  root.add(pelvis);
  const bones = [root, pelvis];
  for (const side of ['L', 'R']) {
    const foot = new THREE.Bone();
    foot.name = `Bip01_${side}_Foot`;
    foot.position.set(0, -0.6, 0);
    root.add(foot);
    bones.push(foot);
    const toe = new THREE.Bone();
    toe.name = `Bip01_${side}_Toe0`;
    toe.position.set(0, -0.1, 0);
    foot.add(toe);
    bones.push(toe);
  }
  const dummy = new THREE.Bone();
  dummy.name = 'Dummy01';
  root.add(dummy);
  bones.push(dummy);
  const target = new THREE.Group();
  target.add(root);
  target.updateMatrixWorld(true);
  target.skeleton = new THREE.Skeleton(bones);

  const reference = {
    hierarchy: bones.map(bone => ({
      name: bone.name,
      keys: [{ pos: new THREE.Vector3(0, 0, 0.1), rot: new THREE.Quaternion() }]
    }))
  };
  const createSource = () => {
    const sourceRoot = new THREE.Bone();
    sourceRoot.name = 'mixamorigRoot';
    const sourceHips = new THREE.Bone();
    sourceHips.name = 'mixamorigHips';
    sourceHips.position.set(0, 1, 0);
    sourceRoot.add(sourceHips);
    const sourceMesh = new THREE.Group();
    sourceMesh.add(sourceRoot);
    sourceMesh.updateMatrixWorld(true);
    sourceMesh.skeleton = new THREE.Skeleton([sourceHips]);
    const sourceClip = new THREE.AnimationClip('source', 1, [
      new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, 1], [0, 1, 0, 0, 1, 1]),
      new THREE.QuaternionKeyframeTrack('mixamorigHips.quaternion', [0, 1], [0, 0, 0, 1, 0, 0.7071068, 0, 0.7071068])
    ]);
    return { sourceMesh, sourceClip };
  };
  const names = { Bip01_Pelvis: 'mixamorigHips' };
  const first = sampleHuman(target, createSource(), names, reference, 30, 30)
    .tracks.find(track => track.name === '.bones[Bip01_Pelvis].quaternion').values;
  const second = sampleHuman(target, createSource(), names, reference, 30, 30)
    .tracks.find(track => track.name === '.bones[Bip01_Pelvis].quaternion').values;

  assert.deepEqual(Array.from(second), Array.from(first));
});

test('Hip Hop preview keeps the head above the hips and feet on both PZ rigs', async t => {
  const assets = require('../sources/pz-animation-assets');
  const fs = require('node:fs');
  const THREE = require('three');
  const { loadXModel } = require('../sources/tools/retarget-mixamo-to-pz');
  const file = assets.getAnimationFile('preview/Bob/Living_HipHopDance');
  if (!file) return t.skip('Local Hip Hop preview unavailable');
  const { loader, result } = await loadXModel(fs.readFileSync(file, 'utf8'));
  const dance = result.animations[0];
  assert.equal(dance.name, 'Living_HipHopDance');
  for (const gender of ['male', 'female']) {
    const modelFile = assets.getModelFile('Skinned/MaleBody', gender);
    const model = (await loadXModel(fs.readFileSync(modelFile, 'utf8'))).result.models[0];
    model.geometry.animations = [];
    loader.assignAnimation(model, dance);
    const clip = model.geometry.animations[0];
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
    const point = name => model.skeleton.getBoneByName('Bip01_' + name).getWorldPosition(new THREE.Vector3());
    const hand = [];
    for (let frame = 0; frame <= Math.round(clip.duration * dance.fps); frame++) {
      mixer.setTime(frame / dance.fps);
      const hip = point('Pelvis');
      assert.ok(point('Head').z > hip.z, gender + ' head at frame ' + frame);
      for (const side of ['L', 'R']) {
        const foot = point(side + '_Foot');
        assert.ok(foot.z > 0 && foot.z < hip.z, gender + ' foot at frame ' + frame);
      }
      hand.push(point('L_Hand').z);
    }
    assert.ok(Math.max(...hand) - Math.min(...hand) > 0.1);
  }
});
