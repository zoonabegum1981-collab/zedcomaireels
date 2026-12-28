import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { FacialExpressionState } from './facialExpressions';
import type { VisemeId, VisemeRigWeights } from './phoneticViseme';

export interface ExternalAvatarInfo {
  fileName: string;
  meshCount: number;
  morphTargetCount: number;
  hasLipSync: boolean;
  hasBlink: boolean;
  hasBones: boolean;
  animationCount: number;
}

export interface ExternalAvatarRig {
  root: THREE.Group;
  modelRoot: THREE.Group;
  info: ExternalAvatarInfo;
  setFacingFlip: (flip: boolean) => void;
  update: (params: {
    dt: number;
    elapsed: number;
    speaking: boolean;
    lipOpen: number;
    blinkWeight: number;
    gestureIntensity: number;
    isSong: boolean;
    expression?: FacialExpressionState;
    visemeRig?: VisemeRigWeights;
  }) => void;
  dispose: () => void;
}

interface MorphBinding {
  influences: number[];
  index: number;
  weight: number;
}

interface BoneRest {
  bone: THREE.Object3D;
  rx: number;
  ry: number;
  rz: number;
}

const LIP_PATTERNS: Array<{ re: RegExp; weight: number }> = [
  { re: /^jawopen$/i, weight: 0.72 },
  { re: /mouthopen/i, weight: 0.82 },
  { re: /viseme_aa/i, weight: 0.92 },
  { re: /^aa$/i, weight: 0.9 },
  { re: /vrc\.v_aa/i, weight: 0.92 },
  { re: /fcl_mth_a/i, weight: 0.9 },
];

const WIDE_PATTERNS: RegExp[] = [
  /mouthstretch(left|right)?$/i,
  /viseme_e$/i,
  /viseme_i$/i,
  /fcl_mth_(e|i)/i,
  /vrc\.v_(e|i|ih|ee)/i,
];

const ROUND_PATTERNS: RegExp[] = [
  /mouthfunnel/i,
  /mouthpucker/i,
  /viseme_o$/i,
  /viseme_u$/i,
  /fcl_mth_(o|u)/i,
  /vrc\.v_(o|u|oh|ou)/i,
];

const SMILE_PATTERNS: RegExp[] = [
  /mouthsmile(left|right)?$/i,
  /^smile$/i,
  /^joy$/i,
  /fcl_mth_joy/i,
  /vrc\.v_happy/i,
];

const FROWN_PATTERNS: RegExp[] = [
  /mouthfrown(left|right)?$/i,
  /^sad$/i,
  /fcl_mth_sorrow/i,
  /fcl_mth_angry/i,
];

const BROW_LIFT_PATTERNS: RegExp[] = [
  /browouterup(left|right)?$/i,
  /browinnerup$/i,
  /fcl_brw_surprised/i,
];

const BROW_FURROW_PATTERNS: RegExp[] = [
  /browdown(left|right)?$/i,
  /fcl_brw_angry/i,
];

const SQUINT_PATTERNS: RegExp[] = [
  /eyesquint(left|right)?$/i,
  /cheeksquint(left|right)?$/i,
  /fcl_eye_joy/i,
];

const BLINK_PATTERNS: RegExp[] = [
  /eyeblink(left|right)$/i,
  /^blink(_l|_r|left|right)?$/i,
  /eyeclose/i,
  /fcl_eye_close/i,
];

const EYE_WIDE_PATTERNS: RegExp[] = [
  /eyewide(left|right)?$/i,
  /fcl_eye_surprised/i,
];

const MOUTH_CLOSE_PATTERNS: RegExp[] = [/mouthclose$/i, /mouthpress(left|right)?$/i];
const MOUTH_ROLL_LOWER_PATTERNS: RegExp[] = [/mouthrolllower$/i, /mouthshruglower$/i];
const TONGUE_OUT_PATTERNS: RegExp[] = [/tongueout$/i, /vrc\.v_th/i];

const VISEME_PATTERNS: Record<VisemeId, RegExp[]> = {
  sil: [/viseme_sil$/i, /vrc\.v_sil$/i],
  PP: [/viseme_pp$/i, /vrc\.v_pp$/i, /^pp$/i],
  FF: [/viseme_ff$/i, /vrc\.v_ff$/i, /^ff$/i],
  TH: [/viseme_th$/i, /vrc\.v_th$/i],
  DD: [/viseme_dd$/i, /vrc\.v_dd$/i],
  kk: [/viseme_kk$/i, /vrc\.v_kk$/i],
  CH: [/viseme_ch$/i, /vrc\.v_ch$/i],
  SS: [/viseme_ss$/i, /vrc\.v_ss$/i],
  nn: [/viseme_nn$/i, /vrc\.v_nn$/i],
  RR: [/viseme_rr$/i, /vrc\.v_rr$/i],
  aa: [/viseme_aa$/i, /vrc\.v_aa$/i, /fcl_mth_a$/i, /^aa$/i],
  E: [/viseme_e$/i, /vrc\.v_e$/i, /fcl_mth_e$/i],
  I: [/viseme_i$/i, /vrc\.v_i(h)?$/i, /fcl_mth_i$/i],
  O: [/viseme_o$/i, /vrc\.v_o(h)?$/i, /fcl_mth_o$/i],
  U: [/viseme_u$/i, /vrc\.v_u(o|u)?$/i, /fcl_mth_u$/i],
};

const ALL_VISEMES: VisemeId[] = [
  'sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U',
];

function normalizeBoneName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findBone(root: THREE.Object3D, candidates: RegExp[]): BoneRest | null {
  let matched: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (matched) return;
    const isBoneLike = (obj as THREE.Bone).isBone || /bone|head|neck|spine|arm|hips/i.test(obj.name);
    if (!isBoneLike) return;
    const clean = normalizeBoneName(obj.name);
    if (candidates.some((re) => re.test(clean))) {
      matched = obj;
    }
  });
  if (!matched) return null;
  const bone = matched as THREE.Object3D;
  return { bone, rx: bone.rotation.x, ry: bone.rotation.y, rz: bone.rotation.z };
}

function disposeMaterialTextures(mat: THREE.Material) {
  const std = mat as THREE.MeshStandardMaterial;
  const texKeys: Array<keyof THREE.MeshStandardMaterial> = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'emissiveMap',
    'aoMap',
    'alphaMap',
    'bumpMap',
    'lightMap',
  ];
  const seen = new Set<THREE.Texture>();
  for (const key of texKeys) {
    const val = std[key];
    if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
      const tex = val as THREE.Texture;
      if (!seen.has(tex)) {
        seen.add(tex);
        tex.dispose();
      }
    }
  }
}

/**
 * Loads a user-supplied photorealistic or stylized .glb / .gltf / .vrm 3D character
 * model purely client-side via GLTFLoader, auto-scales to 1.54m studio height, grounds
 * feet firmly at y = 0.0, upgrades texture anisotropy for 4K clarity, and auto-binds
 * ARKit/Oculus/VRM morph targets + humanoid bones for full human expressions & visemes.
 */
export async function loadExternalAvatarFromFile(
  file: File,
  maxAnisotropy = 8
): Promise<ExternalAvatarRig> {
  const objectUrl = URL.createObjectURL(file);
  const loader = new GLTFLoader();

  try {
    const gltf = await loader.loadAsync(objectUrl);
    const root = new THREE.Group();
    const modelRoot = new THREE.Group();
    const sceneObj = gltf.scene;

    // Auto-scale & ground model cleanly at y = 0.0 with target height 1.54m
    sceneObj.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(sceneObj);
    const rawSize = new THREE.Vector3();
    const rawCenter = new THREE.Vector3();
    rawBox.getSize(rawSize);
    rawBox.getCenter(rawCenter);

    const safeHeight = rawSize.y > 0.01 ? rawSize.y : 1.7;
    const scaleFactor = 1.54 / safeHeight;
    sceneObj.scale.multiplyScalar(scaleFactor);
    sceneObj.position.set(
      -rawCenter.x * scaleFactor,
      -rawBox.min.y * scaleFactor,
      -rawCenter.z * scaleFactor
    );
    modelRoot.add(sceneObj);
    root.add(modelRoot);

    const lipBindings: MorphBinding[] = [];
    const wideBindings: MorphBinding[] = [];
    const roundBindings: MorphBinding[] = [];
    const smileBindings: MorphBinding[] = [];
    const frownBindings: MorphBinding[] = [];
    const browLiftBindings: MorphBinding[] = [];
    const browFurrowBindings: MorphBinding[] = [];
    const squintBindings: MorphBinding[] = [];
    const eyeWideBindings: MorphBinding[] = [];
    const blinkBindings: MorphBinding[] = [];
    const mouthCloseBindings: MorphBinding[] = [];
    const rollLowerBindings: MorphBinding[] = [];
    const tongueOutBindings: MorphBinding[] = [];
    const visemeMap: Record<VisemeId, MorphBinding[]> = {
      sil: [], PP: [], FF: [], TH: [], DD: [], kk: [], CH: [], SS: [], nn: [], RR: [], aa: [], E: [], I: [], O: [], U: [],
    };
    let meshCount = 0;
    let morphTargetCount = 0;

    sceneObj.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        meshCount += 1;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          if (!m) return;
          const std = m as THREE.MeshStandardMaterial;
          if (std.map) {
            std.map.anisotropy = maxAnisotropy;
            std.map.colorSpace = THREE.SRGBColorSpace;
          }
          if (std.normalMap) std.normalMap.anisotropy = maxAnisotropy;
          if (std.roughnessMap) std.roughnessMap.anisotropy = maxAnisotropy;
          if ('envMapIntensity' in std && typeof std.envMapIntensity === 'number') {
            std.envMapIntensity = Math.max(std.envMapIntensity, 0.95);
          }
          std.needsUpdate = true;
        });

        const dict = mesh.morphTargetDictionary;
        const influences = mesh.morphTargetInfluences;
        if (dict && influences) {
          for (const [targetName, idx] of Object.entries(dict)) {
            morphTargetCount += 1;
            for (const rule of LIP_PATTERNS) {
              if (rule.re.test(targetName)) {
                lipBindings.push({ influences, index: idx, weight: rule.weight });
                break;
              }
            }
            if (WIDE_PATTERNS.some((re) => re.test(targetName))) {
              wideBindings.push({ influences, index: idx, weight: 0.72 });
            }
            if (ROUND_PATTERNS.some((re) => re.test(targetName))) {
              roundBindings.push({ influences, index: idx, weight: 0.85 });
            }
            if (SMILE_PATTERNS.some((re) => re.test(targetName))) {
              smileBindings.push({ influences, index: idx, weight: 0.58 });
            }
            if (FROWN_PATTERNS.some((re) => re.test(targetName))) {
              frownBindings.push({ influences, index: idx, weight: 0.55 });
            }
            if (BROW_LIFT_PATTERNS.some((re) => re.test(targetName))) {
              browLiftBindings.push({ influences, index: idx, weight: 0.7 });
            }
            if (BROW_FURROW_PATTERNS.some((re) => re.test(targetName))) {
              browFurrowBindings.push({ influences, index: idx, weight: 0.65 });
            }
            if (SQUINT_PATTERNS.some((re) => re.test(targetName))) {
              squintBindings.push({ influences, index: idx, weight: 0.55 });
            }
            if (EYE_WIDE_PATTERNS.some((re) => re.test(targetName))) {
              eyeWideBindings.push({ influences, index: idx, weight: 0.72 });
            }
            if (BLINK_PATTERNS.some((re) => re.test(targetName))) {
              blinkBindings.push({ influences, index: idx, weight: 1.0 });
            }
            if (MOUTH_CLOSE_PATTERNS.some((re) => re.test(targetName))) {
              mouthCloseBindings.push({ influences, index: idx, weight: 0.85 });
            }
            if (MOUTH_ROLL_LOWER_PATTERNS.some((re) => re.test(targetName))) {
              rollLowerBindings.push({ influences, index: idx, weight: 0.82 });
            }
            if (TONGUE_OUT_PATTERNS.some((re) => re.test(targetName))) {
              tongueOutBindings.push({ influences, index: idx, weight: 0.55 });
            }
            for (const vid of ALL_VISEMES) {
              if (VISEME_PATTERNS[vid].some((re) => re.test(targetName))) {
                visemeMap[vid].push({ influences, index: idx, weight: 0.92 });
              }
            }
          }
        }
      }
    });

    // Bind humanoid skeleton bones for breathing, talking nods & gesturing
    const spine = findBone(sceneObj, [/spine2$/, /spine1$/, /upperchest$/, /chest$/, /spine$/]);
    const neck = findBone(sceneObj, [/neck$/]);
    const head = findBone(sceneObj, [/head$/]);
    const leftArm = findBone(sceneObj, [/leftupperarm$/, /leftarm$/, /upperarml$/]);
    const rightArm = findBone(sceneObj, [/rightupperarm$/, /rightarm$/, /upperarmr$/]);
    const leftForeArm = findBone(sceneObj, [/leftlowerarm$/, /leftforearm$/, /lowerarml$/]);
    const rightForeArm = findBone(sceneObj, [/rightlowerarm$/, /rightforearm$/, /lowerarmr$/]);

    const hasBones = Boolean(head || spine || leftArm || rightArm);

    let mixer: THREE.AnimationMixer | null = null;
    if (gltf.animations && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(sceneObj);
      const idleClip =
        gltf.animations.find((c) => /idle|breathe|talk|stand/i.test(c.name)) || gltf.animations[0];
      if (idleClip) {
        mixer.clipAction(idleClip).play();
      }
    }

    const info: ExternalAvatarInfo = {
      fileName: file.name,
      meshCount,
      morphTargetCount,
      hasLipSync: lipBindings.length > 0,
      hasBlink: blinkBindings.length > 0,
      hasBones,
      animationCount: gltf.animations?.length || 0,
    };

    let facingFlip = false;
    const setFacingFlip = (flip: boolean) => {
      facingFlip = flip;
      modelRoot.rotation.y = facingFlip ? Math.PI : 0;
    };

    const update: ExternalAvatarRig['update'] = ({
      dt,
      elapsed,
      speaking,
      lipOpen,
      blinkWeight,
      gestureIntensity,
      isSong,
      expression,
      visemeRig,
    }) => {
      if (mixer) {
        mixer.update(dt);
      }

      const jawVal = visemeRig ? Math.max(visemeRig.jawOpen, expression ? expression.jawOpen : 0) : expression ? expression.jawOpen : lipOpen;
      const wideVal = visemeRig ? Math.max(visemeRig.lipWide, expression ? expression.lipWide : 0) : expression ? expression.lipWide : 0;
      const roundVal = visemeRig ? Math.max(visemeRig.lipRound, expression ? expression.lipRound : 0) : expression ? expression.lipRound : 0;
      const smileVal = expression ? expression.smile : speaking ? 0.18 + lipOpen * 0.12 : 0.24;
      const frownVal = expression ? expression.frown : 0;
      const browLiftVal = expression ? Math.max(0, (expression.browLeftLift + expression.browRightLift) * 0.5) : 0;
      const browFurrowVal = expression ? expression.browFurrow : 0;
      const squintVal = expression ? expression.eyeSquint : 0;
      const eyeWideVal = expression ? expression.eyeWiden : 0;
      const hasNativeVisemes = ALL_VISEMES.some((v) => visemeMap[v].length > 0);

      // Drive native 15-viseme Oculus/VRM morphs directly when present
      if (visemeRig && hasNativeVisemes) {
        for (const vid of ALL_VISEMES) {
          const w = visemeRig.weights[vid] || 0;
          for (const b of visemeMap[vid]) {
            const target = Math.min(1, w * b.weight);
            b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 22, dt);
          }
        }
      }

      // Full ARKit / FACS-inspired morph target lip-sync, emotions & blink
      for (const b of lipBindings) {
        const target = Math.min(1, jawVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 18, dt);
      }
      for (const b of wideBindings) {
        const target = Math.min(1, wideVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 15, dt);
      }
      for (const b of roundBindings) {
        const target = Math.min(1, roundVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 15, dt);
      }
      for (const b of mouthCloseBindings) {
        const target = Math.min(1, (visemeRig ? visemeRig.lipPress : expression ? expression.closedPress : 0) * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 20, dt);
      }
      for (const b of rollLowerBindings) {
        const target = Math.min(1, (visemeRig ? visemeRig.lipTuckFF : 0) * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 20, dt);
      }
      for (const b of tongueOutBindings) {
        const target = Math.min(1, (visemeRig ? visemeRig.tongueLift : 0) * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 18, dt);
      }
      for (const b of smileBindings) {
        const target = Math.min(1, smileVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 8, dt);
      }
      for (const b of frownBindings) {
        const target = Math.min(1, frownVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 8, dt);
      }
      for (const b of browLiftBindings) {
        const target = Math.min(1, browLiftVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 10, dt);
      }
      for (const b of browFurrowBindings) {
        const target = Math.min(1, browFurrowVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 10, dt);
      }
      for (const b of squintBindings) {
        const target = Math.min(1, squintVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 10, dt);
      }
      for (const b of eyeWideBindings) {
        const target = Math.min(1, eyeWideVal * b.weight);
        b.influences[b.index] = THREE.MathUtils.damp(b.influences[b.index] || 0, target, 12, dt);
      }
      for (const b of blinkBindings) {
        b.influences[b.index] = blinkWeight;
      }

      const g = gestureIntensity;
      // Gentle breathing + talking sway (fallback on modelRoot when no embedded bones/clips exist)
      if (!mixer) {
        if (spine) {
          const sway = Math.sin(elapsed * (isSong && speaking ? 2.4 : 0.9)) * (speaking ? 0.035 * g : 0.015);
          const breathe = Math.sin(elapsed * 2.0) * 0.012;
          spine.bone.rotation.x = THREE.MathUtils.damp(spine.bone.rotation.x, spine.rx + breathe, 6, dt);
          spine.bone.rotation.y = THREE.MathUtils.damp(spine.bone.rotation.y, spine.ry + sway, 6, dt);
        } else {
          modelRoot.position.y = Math.sin(elapsed * (isSong && speaking ? 4.2 : 2.0)) * (speaking ? 0.01 : 0.004);
          modelRoot.rotation.y =
            (facingFlip ? Math.PI : 0) +
            Math.sin(elapsed * 0.7) * (speaking ? 0.045 * g : 0.018);
        }

        const emX = expression ? expression.headEmoteX : 0;
        const emY = expression ? expression.headEmoteY : 0;
        const emZ = expression ? expression.headEmoteZ : 0;

        if (head) {
          const nodX = (speaking
            ? Math.sin(elapsed * (isSong ? 4.5 : 3.6)) * 0.055 * g - jawVal * 0.035
            : Math.sin(elapsed * 1.1) * 0.015) + emX;
          const turnY = (speaking
            ? Math.sin(elapsed * 1.65) * 0.09 * g
            : Math.sin(elapsed * 0.55) * 0.035) + emY;
          const tiltZ = (speaking ? Math.cos(elapsed * 2.3) * 0.04 * g : Math.sin(elapsed * 0.48) * 0.015) + emZ;
          head.bone.rotation.x = THREE.MathUtils.damp(head.bone.rotation.x, head.rx + nodX, 8, dt);
          head.bone.rotation.y = THREE.MathUtils.damp(head.bone.rotation.y, head.ry + turnY, 6, dt);
          head.bone.rotation.z = THREE.MathUtils.damp(head.bone.rotation.z, head.rz + tiltZ, 6, dt);
        }

        if (neck) {
          neck.bone.rotation.y = THREE.MathUtils.damp(
            neck.bone.rotation.y,
            neck.ry + ((speaking ? Math.sin(elapsed * 1.2) * 0.035 * g : 0.0) + emY * 0.35),
            5,
            dt
          );
        }

        if (leftArm && rightArm && speaking) {
          const wave = Math.sin(elapsed * 3.0) * 0.14 * g;
          leftArm.bone.rotation.x = THREE.MathUtils.damp(leftArm.bone.rotation.x, leftArm.rx - 0.18 - wave, 6, dt);
          rightArm.bone.rotation.x = THREE.MathUtils.damp(rightArm.bone.rotation.x, rightArm.rx - 0.18 + wave, 6, dt);
        } else if (leftArm && rightArm) {
          leftArm.bone.rotation.x = THREE.MathUtils.damp(leftArm.bone.rotation.x, leftArm.rx, 5, dt);
          rightArm.bone.rotation.x = THREE.MathUtils.damp(rightArm.bone.rotation.x, rightArm.rx, 5, dt);
        }

        if (leftForeArm && rightForeArm && speaking) {
          leftForeArm.bone.rotation.x = THREE.MathUtils.damp(
            leftForeArm.bone.rotation.x,
            leftForeArm.rx - 0.24 - jawVal * 0.2 * g,
            7,
            dt
          );
          rightForeArm.bone.rotation.x = THREE.MathUtils.damp(
            rightForeArm.bone.rotation.x,
            rightForeArm.rx - 0.26 + Math.cos(elapsed * 2.5) * 0.16 * g,
            7,
            dt
          );
        } else if (leftForeArm && rightForeArm) {
          leftForeArm.bone.rotation.x = THREE.MathUtils.damp(leftForeArm.bone.rotation.x, leftForeArm.rx, 5, dt);
          rightForeArm.bone.rotation.x = THREE.MathUtils.damp(rightForeArm.bone.rotation.x, rightForeArm.rx, 5, dt);
        }
      }
    };

    const dispose = () => {
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(sceneObj);
      }
      sceneObj.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          const mesh = node as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            if (m) {
              disposeMaterialTextures(m);
              m.dispose();
            }
          });
        }
      });
    };

    return { root, modelRoot, info, setFacingFlip, update, dispose };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
