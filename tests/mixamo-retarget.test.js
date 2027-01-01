'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createAnimationSet,
  normalizeClipName,
  setAnimationTicksPerSecond
} = require('../sources/tools/retarget-mixamo-to-pz');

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
