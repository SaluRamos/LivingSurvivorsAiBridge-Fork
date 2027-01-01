'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const THREE = require('three');

global.THREE = THREE;
THREE.TextureLoader = class HeadlessTextureLoader {
  setPath() { return this; }
  setCrossOrigin() { return this; }
  load() { return new THREE.Texture(); }
};
require(path.join(__dirname, '..', '..', 'resources', 'public', 'vendor', 'XLoader.js'));

const DEFAULT_PZ_ROOT = process.env.PZ_ROOT || 'G:\\Steam\\steamapps\\common\\ProjectZomboid';
const DEFAULT_MOD_ROOT = process.env.PZ_MOD_ROOT || path.join(os.homedir(), 'Zomboid', 'mods', 'LivingSurvivorsAI-Fork');
const DEFAULT_FPS = 30;

const MIXAMO_TO_PZ_BONES = Object.freeze({
  Bip01_Pelvis: 'mixamorigHips',
  Bip01_Spine: 'mixamorigSpine',
  Bip01_Spine1: 'mixamorigSpine2',
  Bip01_Neck: 'mixamorigNeck',
  Bip01_Head: 'mixamorigHead',
  Bip01_L_Clavicle: 'mixamorigLeftShoulder',
  Bip01_L_UpperArm: 'mixamorigLeftArm',
  Bip01_L_Forearm: 'mixamorigLeftForeArm',
  Bip01_L_Hand: 'mixamorigLeftHand',
  Bip01_R_Clavicle: 'mixamorigRightShoulder',
  Bip01_R_UpperArm: 'mixamorigRightArm',
  Bip01_R_Forearm: 'mixamorigRightForeArm',
  Bip01_R_Hand: 'mixamorigRightHand',
  Bip01_L_Thigh: 'mixamorigLeftUpLeg',
  Bip01_L_Calf: 'mixamorigLeftLeg',
  Bip01_L_Foot: 'mixamorigLeftFoot',
  Bip01_L_Toe0: 'mixamorigLeftToeBase',
  Bip01_R_Thigh: 'mixamorigRightUpLeg',
  Bip01_R_Calf: 'mixamorigRightLeg',
  Bip01_R_Foot: 'mixamorigRightFoot',
  Bip01_R_Toe0: 'mixamorigRightToeBase'
});

const HELP = `Retarget a Mixamo FBX animation to the Project Zomboid Human rig.

Usage
  node sources/tools/retarget-mixamo-to-pz.js <animation.fbx> [ClipName] [options]

Options
  --source-clip <name>  Select an FBX clip by name. Defaults to the first clip.
  --append-input <path> Append another FBX clip to the same output animation (repeatable).
  --dance-set <name>    Write a dedicated ALife dance AnimSet for this clip and bump type.
  --pz-root <path>      Project Zomboid install. Default is PZ_ROOT or the Steam path.
  --mod-root <path>     Local mod root. Default is PZ_MOD_ROOT or the user's fork.
  --output <path>       Override the output .x file path.
  --fps <number>        Sampling rate. Default is 30.
  --dance               Point the fork's ALifeDance AnimSet to ClipName.
  --force               Replace an existing output file.
  --help                Show this help.

Example
  node sources/tools/retarget-mixamo-to-pz.js "C:\\Users\\SaluC\\Downloads\\Hip Hop Dancing.fbx" Living_HipHopDance --dance --force
`;

function normalizeClipName(value) {
  const normalized = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || 'Mixamo_Animation';
}

function parseArguments(argv) {
  const options = {
    pzRoot: DEFAULT_PZ_ROOT,
    modRoot: DEFAULT_MOD_ROOT,
    fps: DEFAULT_FPS,
    dance: false,
    appendInputs: [],
    danceSet: null,
    force: false,
    help: false
  };
  const positional = [];

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (argument === '--dance') {
      options.dance = true;
      continue;
    }
    if (argument === '--append-input') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--append-input requires a value');
      options.appendInputs.push(value);
      index += 1;
      continue;
    }
    if (argument === '--dance-set') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--dance-set requires a value');
      options.danceSet = normalizeClipName(value);
      index += 1;
      continue;
    }
    if (argument === '--force') {
      options.force = true;
      continue;
    }

    const valueOptions = new Map([
      ['--source-clip', 'sourceClip'],
      ['--pz-root', 'pzRoot'],
      ['--mod-root', 'modRoot'],
      ['--output', 'output'],
      ['--fps', 'fps']
    ]);
    const key = valueOptions.get(argument);
    if (key) {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value`);
      options[key] = value;
      index += 1;
      continue;
    }
    if (argument.startsWith('--')) throw new Error(`Unknown option ${argument}`);
    positional.push(argument);
  }

  options.input = positional[0];
  options.clipName = positional[1]
    ? normalizeClipName(positional[1])
    : normalizeClipName(path.basename(positional[0] || 'Mixamo_Animation', path.extname(positional[0] || '')));
  options.fps = Number(options.fps);
  if (!Number.isFinite(options.fps) || options.fps <= 0 || options.fps > 120) {
    throw new Error('--fps must be a number from 1 to 120');
  }
  return options;
}

function getTrackMap(clip) {
  return new Map((clip?.tracks || []).map((track) => [track.name, track]));
}

function valueAt(track, frame, stride, fallback) {
  if (!track || track.values.length < (frame + 1) * stride) return fallback;
  return Array.from(track.values.slice(frame * stride, (frame + 1) * stride));
}

function formatFloat(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('Retarget produced a non-finite animation value');
  return (Math.abs(number) < 0.0000005 ? 0 : number).toFixed(6);
}

function formatKeyBlock(channel, kind, frameCount, stride, valueAtFrame) {
  const lines = [`  AnimationKey ${channel} {`, `   ${kind};`, `   ${frameCount};`];
  for (let frame = 0; frame < frameCount; frame += 1) {
    const values = valueAtFrame(frame);
    if (values.length !== stride) throw new Error(`${channel} key ${frame} has ${values.length} values, expected ${stride}`);
    const terminator = frame === frameCount - 1 ? ';;;' : ';;,';
    lines.push(`   ${frame};${stride};${values.map(formatFloat).join(',')}${terminator}`);
  }
  lines.push('  }');
  return lines.join('\n');
}

function createAnimationSet(clipName, targetBones, retargetedClip, frameCount) {
  const tracks = getTrackMap(retargetedClip);
  const animationBlocks = [];

  for (const bone of targetBones) {
    if (bone.name === 'Body') continue;

    const rotationTrack = tracks.get(`.bones[${bone.name}].quaternion`);
    const positionTrack = tracks.get(`.bones[${bone.name}].position`);
    const restQuaternion = [bone.quaternion.x, bone.quaternion.y, bone.quaternion.z, bone.quaternion.w];
    const restPosition = [bone.position.x, bone.position.y, bone.position.z];

    const rotationKeys = formatKeyBlock('R', 0, frameCount, 4, (frame) => {
      const [x, y, z, w] = valueAt(rotationTrack, frame, 4, restQuaternion);
      const quaternion = new THREE.Quaternion(x, y, z, w).normalize();
      // XLoader decodes the .x order as [x, y, z, -w].
      return [-quaternion.w, quaternion.x, quaternion.y, quaternion.z];
    });

    const positionKeys = formatKeyBlock('T', 2, frameCount, 3, (frame) => {
      const position = valueAt(positionTrack, frame, 3, restPosition);
      if (bone.name === 'Bip01_Pelvis') {
        position[0] = 0;
        position[2] = 0;
      }
      return position;
    });

    animationBlocks.push([
      ' Animation {',
      `  { ${bone.name} }`,
      rotationKeys,
      positionKeys,
      ' }'
    ].join('\n'));
  }

  return `AnimationSet ${clipName} {\n${animationBlocks.join('\n')}\n}`;
}

function removeExistingAnimationSets(modelText) {
  const match = /^AnimationSet\s+[^\r\n]+\{/m.exec(modelText);
  if (!match) throw new Error('The PZ body model has no AnimationSet section to replace');
  return modelText.slice(0, match.index).trimEnd();
}

function setAnimationTicksPerSecond(modelText, fps) {
  const pattern = /(^AnimTicksPerSecond\s*\{\s*)\d+(\s*;\s*\})/m;
  if (!pattern.test(modelText)) throw new Error('Could not find AnimTicksPerSecond in the PZ body model');
  return modelText.replace(pattern, `$1${fps}$2`);
}

function loadXModel(modelText) {
  const loader = new THREE.XLoader();
  loader.options = { putPos: true, putRot: true, putScl: true };
  return new Promise((resolve, reject) => {
    try {
      loader.parse(modelText, (result) => resolve({ result, loader }));
    } catch (error) {
      reject(error);
    }
  });
}

async function loadMixamoFbx(inputPath, sourceClipName) {
  const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
  const buffer = fs.readFileSync(inputPath);
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const group = new FBXLoader().parse(arrayBuffer, `${path.dirname(inputPath)}${path.sep}`);
  let sourceMesh = null;
  group.traverse((object) => {
    if (!sourceMesh && object.isSkinnedMesh && object.skeleton) sourceMesh = object;
  });
  if (!sourceMesh) throw new Error('No skinned mesh/skeleton found in the FBX');

  const clips = group.animations || [];
  const sourceClip = sourceClipName
    ? clips.find((clip) => clip.name === sourceClipName)
    : clips[0];
  if (!sourceClip) {
    const available = clips.map((clip) => clip.name || '(unnamed)').join(', ') || '(none)';
    throw new Error(`FBX animation clip not found. Available clips: ${available}`);
  }
  return { sourceMesh, sourceClip };
}

async function retarget(options) {
  if (!options.input) throw new Error('Supply a Mixamo FBX path');
  const inputPath = path.resolve(options.input);
  const pzRoot = path.resolve(options.pzRoot);
  const modRoot = path.resolve(options.modRoot);
  const targetModelPath = path.join(pzRoot, 'media', 'models_X', 'Skinned', 'MaleBody.x');
  const outputPath = path.resolve(options.output || path.join(modRoot, '42', 'media', 'anims_X', 'Bob', `${options.clipName}.x`));
  const danceAnimSetPath = path.join(modRoot, '42', 'media', 'AnimSets', 'zombie', 'bumped',
    options.danceSet ? `alife_${options.danceSet.replace(/^ALife/i, '').toLowerCase()}.xml` : 'alife_dance.xml');

  for (const [label, filePath] of [['FBX', inputPath], ['PZ MaleBody.x', targetModelPath]]) {
    if (!fs.existsSync(filePath)) throw new Error(`${label} file not found: ${filePath}`);
  }
  if (fs.existsSync(outputPath) && !options.force) {
    throw new Error(`Output already exists. Use --force to replace it: ${outputPath}`);
  }

  const [sources, targetLoaded] = await Promise.all([
    Promise.all([inputPath, ...options.appendInputs.map((file) => path.resolve(file))]
      .map((file, index) => loadMixamoFbx(file, index === 0 ? options.sourceClip : undefined))),
    loadXModel(fs.readFileSync(targetModelPath, 'utf8'))
  ]);
  const targetResult = targetLoaded.result;
  const targetMesh = (targetResult.models || []).find((model) => model.isSkinnedMesh && model.skeleton);
  if (!targetMesh) throw new Error('Could not read the PZ Human skeleton from MaleBody.x');

  targetMesh.skeleton.pose();
  targetMesh.updateMatrixWorld(true);
  const referencePath = path.join(pzRoot, 'media', 'anims_X', 'Bob', 'Bob_Idle_Bag.x');
  const reference = await loadXModel(fs.readFileSync(referencePath, 'utf8'));
  const { sampleHuman } = require('./sample-human');
  const retargetedClips = [];
  for (const source of sources) {
    const sourceBoneNames = new Set(source.sourceMesh.skeleton.bones.map((bone) => bone.name));
    const missingSourceBones = Object.values(MIXAMO_TO_PZ_BONES).filter((name) => !sourceBoneNames.has(name));
    if (missingSourceBones.length) throw new Error(`FBX is missing expected Mixamo bones: ${missingSourceBones.join(', ')}`);
    const frameCount = Math.round(source.sourceClip.duration * options.fps);
    if (frameCount < 2) throw new Error('The source animation is too short to retarget');
    retargetedClips.push({
      source,
      frameCount,
      clip: sampleHuman(targetMesh, source, MIXAMO_TO_PZ_BONES, reference.result.animations[0], frameCount, options.fps)
    });
  }
  const frameCount = retargetedClips.reduce((sum, item) => sum + item.frameCount, 0);
  const trackNames = retargetedClips[0].clip.tracks.map((track) => track.name);
  const retargetedClip = { tracks: trackNames.map((name) => ({
    name,
    values: new Float32Array(retargetedClips.flatMap((item) => {
      const track = item.clip.tracks.find((entry) => entry.name === name);
      return track ? Array.from(track.values) : [];
    }))
  })) };
  const animationSet = createAnimationSet(options.clipName, targetMesh.skeleton.bones, retargetedClip, frameCount);
  const modelPrefix = setAnimationTicksPerSecond(
    removeExistingAnimationSets(fs.readFileSync(targetModelPath, 'utf8')),
    options.fps
  );
  const outputText = `${modelPrefix}\n\n${animationSet}\n`;
  const parsedLoaded = await loadXModel(outputText);
  const parsedOutput = parsedLoaded.result;
  const parsedModel = (parsedOutput.models || []).find((model) => model.isSkinnedMesh && model.skeleton);
  const parsedAnimation = (parsedOutput.animations || []).find((animation) => animation.name === options.clipName);
  if (!parsedModel || !parsedAnimation) throw new Error(`Generated .x did not contain ${options.clipName}`);
  parsedLoaded.loader.assignAnimation(parsedModel, parsedAnimation);
  const parsedClip = parsedModel?.geometry?.animations?.find((clip) => clip.name === options.clipName);
  if (!parsedClip) throw new Error(`Generated .x did not assign as ${options.clipName}`);
  const expectedDuration = (frameCount - 1) / options.fps;
  if (Math.abs(parsedClip.duration - expectedDuration) > 1 / options.fps) {
    throw new Error(`Generated .x duration ${parsedClip.duration.toFixed(3)}s does not match expected ${expectedDuration.toFixed(3)}s`);
  }

  let updatedDanceXml = null;
  if (options.dance || options.danceSet) {
    if (!fs.existsSync(danceAnimSetPath) && !options.danceSet) throw new Error(`Dance AnimSet not found: ${danceAnimSetPath}`);
    const template = options.danceSet
      ? fs.readFileSync(path.join(modRoot, '42', 'media', 'AnimSets', 'zombie', 'bumped', 'alife_dance.xml'), 'utf8')
      : fs.readFileSync(danceAnimSetPath, 'utf8');
    const bumpName = options.danceSet ? options.danceSet : null;
    let xml = template;
    const animationNamePattern = /(<m_AnimName>)[^<]*(<\/m_AnimName>)/;
    if (!animationNamePattern.test(xml)) throw new Error(`No m_AnimName field found in ${danceAnimSetPath}`);
    updatedDanceXml = xml.replace(animationNamePattern, `$1${options.clipName}$2`);
    if (bumpName) {
      updatedDanceXml = updatedDanceXml.replace(/<m_Name>[^<]*<\/m_Name>/, `<m_Name>${bumpName}</m_Name>`)
        .replace(/<m_Value>[^<]*<\/m_Value>/, `<m_Value>${bumpName}</m_Value>`);
    }
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, outputText, 'utf8');
  if (updatedDanceXml !== null) fs.writeFileSync(danceAnimSetPath, updatedDanceXml, 'utf8');

  return {
    inputPath,
    sourceClip: sources.map((source) => source.sourceClip.name || '(unnamed)').join(' + '),
    targetBones: targetMesh.skeleton.bones.length - 1,
    outputPath,
    durationSeconds: parsedClip.duration,
    trackCount: parsedClip.tracks.length,
    danceAnimSetPath: (options.dance || options.danceSet) ? danceAnimSetPath : null
  };
}

async function main(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }
  const result = await retarget(options);
  process.stdout.write(`Retargeted ${result.sourceClip}\n`);
  process.stdout.write(`PZ Human bones: ${result.targetBones}\n`);
  process.stdout.write(`Clip: ${result.durationSeconds.toFixed(3)}s, ${result.trackCount} tracks\n`);
  process.stdout.write(`Output: ${result.outputPath}\n`);
  if (result.danceAnimSetPath) process.stdout.write(`Dance AnimSet linked in: ${result.danceAnimSetPath}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`Mixamo retarget failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  loadXModel,
  MIXAMO_TO_PZ_BONES,
  createAnimationSet,
  normalizeClipName,
  parseArguments,
  removeExistingAnimationSets,
  setAnimationTicksPerSecond
};
