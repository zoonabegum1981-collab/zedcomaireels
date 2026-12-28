import * as THREE from 'three';
import type { AvatarRig } from './buildAvatarRig';
import type { CharacterAction, SceneMood, WalkDirection } from '../types/studio';

export const CHARACTER_ACTION_OPTIONS: Array<{ id: CharacterAction; label: string }> = [
  { id: 'idle_talk', label: 'Speak & Gesture' },
  { id: 'walk_in', label: 'Walk In' },
  { id: 'walk_across', label: 'Walk Across' },
  { id: 'walk_out', label: 'Walk Out' },
  { id: 'jog', label: 'Jog / Rush' },
  { id: 'wave', label: 'Wave Hello' },
  { id: 'point_explain', label: 'Point & Explain' },
  { id: 'think', label: 'Think & Pace' },
  { id: 'celebrate', label: 'Celebrate' },
  { id: 'work_desk', label: 'Work / Type' },
  { id: 'look_around', label: 'Look Around' },
];

export const WALK_DIRECTION_OPTIONS: Array<{ id: WalkDirection; label: string }> = [
  { id: 'left_to_right', label: 'Left → Right' },
  { id: 'right_to_left', label: 'Right → Left' },
  { id: 'to_camera', label: 'Toward Camera' },
  { id: 'center', label: 'In Place' },
];

/**
 * Infers a realistic 3D character action (locomotion or activity) from
 * English, Hindi, or Hinglish stage directions and dialogue lines.
 */
export function inferActionFromDirection(text: string, sceneIndex = 0): CharacterAction {
  const s = (text || '').toLowerCase();
  if (/(jog|run|sprint|rush|hurry|chase|दौड़|भाग|जल्दी)/.test(s)) return 'jog';
  if (/(walk\s*in|enter|arrive|step\s*in|अंदर|आता|आती|प्रवेश)/.test(s)) return 'walk_in';
  if (/(walk\s*out|exit|leave|depart|जाता|जाती|निकल)/.test(s)) return 'walk_out';
  if (/(walk|stroll|stride|move\s*across|pace|चल|टहल|घूम|कदम)/.test(s)) return 'walk_across';
  if (/(wave|greet|hello|hi |bye|नमस्ते|हाथ हिला|सलाम)/.test(s)) return 'wave';
  if (/(celebrat|cheer|jump|victory|won|success|happy|खुश|जीत|जश्न)/.test(s)) return 'celebrate';
  if (/(type|laptop|computer|desk|work|code|repair|screen|काम|टाइप|कंप्यूटर|स्क्रीन)/.test(s)) return 'work_desk';
  if (/(think|wonder|ponder|puzzle|mystery|doubt|सोच|विचार|संदेह)/.test(s)) return 'think';
  if (/(point|show|reveal|look at|there|दिखा|इशारा|देखो|यहाँ)/.test(s)) return 'point_explain';
  if (/(look\s*around|search|scan|check|around|चारों ओर|खोज|देख रहा|देख रही)/.test(s)) return 'look_around';

  const cycle: CharacterAction[] = [
    'walk_in',
    'point_explain',
    'walk_across',
    'look_around',
    'think',
    'work_desk',
    'wave',
    'celebrate',
  ];
  return cycle[sceneIndex % cycle.length];
}

export function isLocomotionAction(action: CharacterAction): boolean {
  return action === 'walk_in' || action === 'walk_across' || action === 'walk_out' || action === 'jog';
}

export interface ActionPoseParams {
  dt: number;
  elapsed: number;
  sceneProgress: number; // 0..1 within current scene
  action: CharacterAction;
  walkDirection: WalkDirection;
  baseX: number;
  baseZ: number;
  baseYaw: number;
  speaking: boolean;
  lipOpen: number;
  gestureIntensity: number;
  isSong: boolean;
  moodTiltZ: number;
  mood?: SceneMood;
  headEmoteX?: number;
  headEmoteY?: number;
  headEmoteZ?: number;
  /** Dominant named facial expression so full body mirrors emotional state like a real actor */
  activeExpression?: string;
  /** True for secondary co-star listener (keeps subtle range and avoids exaggerated front-exit) */
  isSecondary?: boolean;
}

export interface ActionPoseResult {
  targetX: number;
  targetZ: number;
  walkingBlend: number;
  gaitPhase: number;
  strideAmp: number;
}

/**
 * Applies smooth, physically grounded full-body locomotion (walking stride,
 * hip bob, leg swing, arm counter-swing, body turning), mood-driven human gestures,
 * neck-leads-head rotation, articulated wrist turns, and secondary hair sway.
 */
export function applyCharacterActionPose(
  rig: AvatarRig,
  p: ActionPoseParams
): ActionPoseResult {
  const {
    dt,
    elapsed,
    sceneProgress,
    action,
    walkDirection,
    baseX,
    baseZ,
    baseYaw,
    speaking,
    lipOpen,
    gestureIntensity: g,
    isSong,
    moodTiltZ,
    mood = 'confident',
    headEmoteX = 0,
    headEmoteY = 0,
    headEmoteZ = 0,
    activeExpression = 'neutral',
    isSecondary = false,
  } = p;

  const prog = Math.max(0, Math.min(1, sceneProgress));
  const ease = prog * prog * (3 - 2 * prog);
  const sign = walkDirection === 'right_to_left' ? -1 : 1;

  // Compute root translation + facing yaw based on locomotion & direction
  let targetX = baseX;
  let targetZ = baseZ;
  let targetYaw = baseYaw;
  let walkingBlend = 0; // 0 = standing, 1 = walking stride active
  let strideFreq = 5.4;
  let strideAmp = 0.42;
  let torsoLeanX = 0;

  if (action === 'walk_in') {
    const startOffset = isSecondary ? 0.55 : 0.95;
    if (walkDirection === 'to_camera') {
      targetZ = baseZ - (1 - ease) * 0.95;
      targetYaw = baseYaw;
    } else if (walkDirection === 'center') {
      targetZ = baseZ - (1 - ease) * 0.45;
    } else {
      targetX = baseX - sign * (1 - ease) * startOffset;
      targetYaw = THREE.MathUtils.lerp(sign * 0.72, baseYaw, Math.min(1, ease * 1.25));
    }
    walkingBlend = prog < 0.86 ? 1 : Math.max(0, (1 - prog) / 0.14);
    torsoLeanX = 0.06 * walkingBlend;
  } else if (action === 'walk_out') {
    const endOffset = isSecondary ? 0.5 : 0.92;
    if (walkDirection === 'to_camera') {
      targetZ = baseZ + ease * 0.72;
    } else if (walkDirection === 'center') {
      targetZ = baseZ - ease * 0.65;
      targetYaw = THREE.MathUtils.lerp(baseYaw, Math.PI * 0.92, ease);
    } else {
      targetX = baseX + sign * ease * endOffset;
      targetYaw = THREE.MathUtils.lerp(baseYaw, sign * 0.82, Math.min(1, ease * 1.4));
    }
    walkingBlend = prog > 0.1 ? 1 : prog / 0.1;
    torsoLeanX = 0.07 * walkingBlend;
  } else if (action === 'walk_across') {
    const travel = isSecondary ? 0.36 : 0.58;
    if (walkDirection === 'to_camera') {
      targetZ = baseZ - 0.35 + ease * 0.7;
    } else if (walkDirection === 'center') {
      targetX = baseX + Math.sin(elapsed * 0.7) * 0.22;
      targetYaw = baseYaw + Math.cos(elapsed * 0.7) * 0.18;
    } else {
      targetX = baseX + sign * (-travel + ease * travel * 2);
      targetYaw = baseYaw + sign * 0.36;
    }
    walkingBlend = 0.95;
    torsoLeanX = 0.055;
  } else if (action === 'jog') {
    strideFreq = 9.4;
    strideAmp = 0.62;
    walkingBlend = 1;
    torsoLeanX = 0.16;
    if (walkDirection === 'to_camera') {
      targetZ = baseZ - 0.3 + Math.sin(ease * Math.PI) * 0.55;
    } else if (walkDirection !== 'center') {
      const span = isSecondary ? 0.3 : 0.55;
      targetX = baseX + sign * (-span + ease * span * 2);
      targetYaw = baseYaw + sign * 0.44;
    }
  } else if (action === 'think') {
    // Gentle thoughtful pacing sway
    targetX = baseX + Math.sin(elapsed * 0.65) * (isSecondary ? 0.04 : 0.09);
    walkingBlend = Math.abs(Math.cos(elapsed * 0.65)) * 0.18;
    strideFreq = 3.2;
    strideAmp = 0.18;
  }

  // Natural contrapposto weight shift when standing (humans never freeze symmetrically!)
  const phaseSalt = isSecondary ? 1.9 : 0;
  const contrapposto =
    walkingBlend < 0.25 && action !== 'work_desk' && action !== 'celebrate'
      ? Math.sin(elapsed * 0.42 + phaseSalt) * 0.022 + Math.sin(elapsed * 0.93 + phaseSalt) * 0.008
      : 0;
  const effectiveTargetX = targetX + contrapposto;

  const moveDamp = Math.max(4, isLocomotionAction(action) ? 5.2 : 6.0);
  rig.root.position.x = THREE.MathUtils.damp(rig.root.position.x, effectiveTargetX, moveDamp, dt);
  rig.root.position.z = THREE.MathUtils.damp(rig.root.position.z, targetZ, moveDamp, dt);
  rig.root.rotation.y = THREE.MathUtils.damp(rig.root.rotation.y, targetYaw, 5.2, dt);

  // Emotion-driven full-body rhythm (belly laugh bounce, sobbing chest tremble, fearful recoil)
  const isLaugh = activeExpression === 'laugh' || activeExpression === 'giggle';
  const isCry = activeExpression === 'cry';
  const isSad = activeExpression === 'sad' || isCry;
  const isFear = activeExpression === 'fear';
  const isAngryOrShout = activeExpression === 'angry' || activeExpression === 'shout';
  const isSurprise = activeExpression === 'surprise';

  // Full articulated stride cycle for hips/legs + vertical double-frequency bob
  const gaitPhase = elapsed * strideFreq + (isSecondary ? 1.4 : 0);
  const legSwing = Math.sin(gaitPhase) * strideAmp * walkingBlend;
  const gaitBob = Math.abs(Math.sin(gaitPhase)) * (action === 'jog' ? 0.044 : 0.022) * walkingBlend;
  const celebrateBob = action === 'celebrate' ? Math.abs(Math.sin(elapsed * 6.2)) * 0.036 : 0;
  const excitedBob = mood === 'excited' && speaking ? Math.abs(Math.sin(elapsed * 4.4)) * 0.011 * g : 0;
  const laughBob = isLaugh ? Math.abs(Math.sin(elapsed * (activeExpression === 'giggle' ? 14 : 11.5))) * 0.014 : 0;
  const sobBob = isCry ? Math.max(0, Math.sin(elapsed * 7.8)) * 0.0085 : 0;
  const breathCycle = Math.sin(
    elapsed * (isSong && speaking ? 4.4 : isFear ? 3.9 : isAngryOrShout ? 3.2 : mood === 'excited' ? 2.7 : 1.85)
  );
  const breathBob = breathCycle * (isSong && speaking ? 0.014 : isFear ? 0.011 : 0.008);

  // Subtle natural chest breathing expansion
  if (!rig.bodyPivot.userData.baseScaleY) {
    rig.bodyPivot.userData.baseScaleY = rig.bodyPivot.scale.y;
  }
  const breathScale = 1 + breathCycle * (speaking ? 0.016 : 0.01) + (isLaugh ? 0.012 : 0);
  rig.bodyPivot.scale.y = THREE.MathUtils.damp(
    rig.bodyPivot.scale.y,
    rig.bodyPivot.userData.baseScaleY * breathScale,
    8,
    dt
  );

  if (rig.leftLegPivot && rig.rightLegPivot) {
    rig.leftLegPivot.rotation.x = THREE.MathUtils.damp(rig.leftLegPivot.rotation.x, legSwing, 12, dt);
    rig.rightLegPivot.rotation.x = THREE.MathUtils.damp(rig.rightLegPivot.rotation.x, -legSwing, 12, dt);
    rig.leftLegPivot.rotation.z = THREE.MathUtils.damp(rig.leftLegPivot.rotation.z, walkingBlend * 0.018, 10, dt);
    rig.rightLegPivot.rotation.z = THREE.MathUtils.damp(rig.rightLegPivot.rotation.z, -walkingBlend * 0.018, 10, dt);
  }

  // Mood + emotion-driven torso posture (lean-in for anger/drama, slumped for sad/cry, recoil for fear/surprise)
  const emoteLeanX = isAngryOrShout
    ? 0.085
    : isSad
      ? 0.095
      : isFear
        ? -0.055
        : isSurprise
          ? -0.075
          : isLaugh
            ? -0.05 + laughBob * 3.8
            : 0;
  const moodLeanX =
    emoteLeanX +
    (mood === 'dramatic'
      ? 0.045
      : mood === 'warm'
        ? 0.03
        : mood === 'thoughtful'
          ? 0.02
          : mood === 'excited'
            ? -0.022
            : 0);
  const moodRollZ =
    -contrapposto * 1.45 +
    (isCry
      ? Math.sin(elapsed * 18) * 0.008
      : isFear
        ? Math.sin(elapsed * 24) * 0.009
        : speaking
          ? mood === 'warm'
            ? Math.sin(elapsed * 1.05) * 0.022
            : mood === 'excited'
              ? Math.sin(elapsed * 2.6) * 0.026 * g
              : Math.sin(elapsed * 0.78) * 0.014
          : Math.sin(elapsed * 0.48 + phaseSalt) * 0.01);

  rig.bodyPivot.position.y = THREE.MathUtils.damp(
    rig.bodyPivot.position.y,
    0.62 + breathBob + gaitBob + celebrateBob + excitedBob + laughBob - sobBob - (isSad ? 0.016 : 0),
    12,
    dt
  );
  rig.bodyPivot.rotation.x = THREE.MathUtils.damp(
    rig.bodyPivot.rotation.x,
    torsoLeanX + moodLeanX + (action === 'work_desk' ? 0.14 : 0) + (action === 'look_around' ? -0.02 : 0),
    8,
    dt
  );
  rig.bodyPivot.rotation.z = THREE.MathUtils.damp(rig.bodyPivot.rotation.z, moodRollZ, 7, dt);
  rig.bodyPivot.rotation.y = THREE.MathUtils.damp(
    rig.bodyPivot.rotation.y,
    (walkingBlend > 0.1
      ? -Math.sin(gaitPhase) * 0.095 * walkingBlend
      : action === 'look_around'
        ? Math.sin(elapsed * 1.35) * 0.28
        : Math.sin(elapsed * (isSong && speaking ? 1.65 : 0.61) + phaseSalt) *
          (isSong && speaking ? 0.055 : 0.036) *
          (speaking ? g : 0.5)),
    7,
    dt
  );

  // Non-repeating multi-harmonic speech gesture beats (organic rises, holds, and settles)
  const phraseEnv = speaking ? 0.45 + 0.55 * Math.max(0, Math.sin(elapsed * 0.72 + phaseSalt)) : 0;
  const beatA =
    Math.sin(elapsed * (mood === 'excited' ? 4.2 : mood === 'dramatic' ? 3.3 : 2.65) + phaseSalt) * 0.68 +
    Math.sin(elapsed * 1.47 + 0.9) * 0.32;
  const beatB =
    Math.cos(elapsed * (mood === 'excited' ? 3.7 : 2.25) + 0.7 + phaseSalt) * 0.68 +
    Math.sin(elapsed * 1.19 + 1.8) * 0.32;
  const gestureWave = speaking
    ? beatA * phraseEnv * (mood === 'excited' ? 0.26 : mood === 'thoughtful' ? 0.09 : 0.2) * g
    : Math.sin(elapsed * 1.08 + phaseSalt) * 0.022;

  let lArmX = speaking
    ? mood === 'excited'
      ? -0.44 - Math.abs(beatA) * 0.22 * g
      : mood === 'dramatic'
        ? -0.36 - lipOpen * 0.18 * g
        : mood === 'warm'
          ? -0.28 - gestureWave * 0.65
          : mood === 'thoughtful'
            ? -0.22 - gestureWave * 0.35
            : -0.24 - gestureWave * 0.8
    : 0.05;
  let rArmX = speaking
    ? mood === 'excited'
      ? -0.48 - Math.abs(beatB) * 0.24 * g
      : mood === 'dramatic'
        ? -0.46 - lipOpen * 0.26 * g
        : mood === 'warm'
          ? -0.32 + gestureWave * 0.65
          : mood === 'thoughtful'
            ? -0.38 + beatB * 0.08 * g
            : -0.3 + gestureWave * 0.85
    : -0.03;
  let lArmZ = speaking && (mood === 'warm' || mood === 'excited') ? 0.14 + Math.abs(beatA) * 0.06 : 0.06;
  let rArmZ = speaking && (mood === 'warm' || mood === 'excited') ? -0.14 - Math.abs(beatB) * 0.06 : -0.06;
  let lForeX = speaking ? -0.44 - lipOpen * 0.24 * g - (mood === 'warm' ? 0.12 : 0) : -0.18;
  let rForeX = speaking ? -0.5 + beatB * (mood === 'dramatic' ? 0.28 : 0.2) * g - (mood === 'thoughtful' ? 0.28 : 0) : -0.18;
  let lForeY = speaking ? 0.14 + beatB * 0.16 * g : 0;
  let rForeY = speaking ? -0.14 - beatA * 0.18 * g : 0;

  // Expressive emotional upper-body pose modifiers
  if (walkingBlend <= 0.25 && action === 'idle_talk' && !isSecondary) {
    if (isFear) {
      lArmX = -0.52;
      rArmX = -0.54;
      lArmZ = 0.2;
      rArmZ = -0.2;
      lForeX = -1.08 + Math.sin(elapsed * 22) * 0.02;
      rForeX = -1.12 - Math.sin(elapsed * 22) * 0.02;
    } else if (isSurprise) {
      lArmX = -0.68;
      rArmX = -0.7;
      lArmZ = 0.28;
      rArmZ = -0.28;
      lForeX = -0.64;
      rForeX = -0.68;
    } else if (isSad) {
      lArmX = 0.04;
      rArmX = 0.04;
      lArmZ = 0.02;
      rArmZ = -0.02;
      lForeX = isCry ? -0.82 : -0.34;
      rForeX = isCry ? -0.86 : -0.34;
    } else if (isLaugh) {
      lArmX = -0.32 - laughBob * 10;
      rArmX = -0.36 - laughBob * 10;
      lForeX = -0.72;
      rForeX = -0.78;
    }
  }

  // Expressive wrist/hand articulation
  let lHandX = speaking ? -0.1 + beatA * 0.2 * g : 0;
  let rHandX = speaking ? -0.14 + beatB * 0.24 * g : 0;
  let lHandY = speaking ? 0.12 + beatB * 0.22 * g : 0;
  let rHandY = speaking ? -0.12 + beatA * 0.26 * g : 0;
  let lHandZ = speaking ? beatA * 0.16 * g : 0;
  let rHandZ = speaking ? -beatB * 0.16 * g : 0;

  // Subtle listener hands stay relaxed with slight alive shift
  if (isSecondary) {
    lHandX *= 0.25;
    rHandX *= 0.25;
    lHandY *= 0.2;
    rHandY *= 0.2;
    lArmZ = 0.05;
    rArmZ = -0.05;
  }

  let headX = speaking
    ? Math.sin(elapsed * (isSong ? 4.8 : 3.8)) * (isSong ? 0.07 : 0.044) * g - lipOpen * 0.032
    : Math.sin(elapsed * 1.1) * 0.015;
  let headY = speaking
    ? Math.sin(elapsed * (isSong ? 2.1 : 1.7)) * (isSong ? 0.11 : 0.088) * g
    : Math.sin(elapsed * 0.6) * 0.04;
  let headZ = moodTiltZ + (speaking ? Math.cos(elapsed * 2.2) * 0.036 * g : Math.sin(elapsed * 0.5) * 0.015);

  if (walkingBlend > 0.25) {
    // Natural opposite-phase arm swing while walking/jogging
    const armAmp = action === 'jog' ? 0.72 : 0.48;
    const armSwing = Math.sin(gaitPhase) * armAmp * walkingBlend;
    lArmX = -armSwing;
    rArmX = speaking ? -0.22 + armSwing * 0.55 : armSwing;
    lForeX = action === 'jog' ? -1.18 : -0.32 - Math.max(0, -armSwing) * 0.35;
    rForeX = action === 'jog' ? -1.18 : speaking ? -0.52 - lipOpen * 0.2 : -0.32 - Math.max(0, armSwing) * 0.35;
    lHandX = armSwing * 0.18;
    rHandX = -armSwing * 0.18;
    headY = speaking ? headY * 0.65 : Math.sin(elapsed * 0.9) * 0.07;
  } else if (action === 'wave') {
    rArmX = -2.35;
    rArmZ = -0.32 + Math.sin(elapsed * 8.2) * 0.22;
    rForeX = -0.28 + Math.sin(elapsed * 8.2 + 0.6) * 0.26;
    rHandZ = Math.sin(elapsed * 8.2 + 0.9) * 0.32;
    rHandY = -0.25;
    lArmX = 0.08;
    lForeX = -0.18;
    headZ = -0.09;
    headY = Math.sin(elapsed * 1.6) * 0.06;
  } else if (action === 'point_explain') {
    rArmX = -1.15 + Math.sin(elapsed * 2.8) * 0.09;
    rArmZ = -0.22 + Math.sin(elapsed * 1.6) * 0.08;
    rForeX = -0.22 + Math.cos(elapsed * 3.1) * 0.1;
    rHandX = -0.25 + Math.sin(elapsed * 3.6) * 0.18;
    rHandY = -0.18;
    lArmX = speaking ? -0.36 - gestureWave * 0.5 : -0.18;
    lForeX = -0.55;
    headY = -0.08 + Math.sin(elapsed * 1.2) * 0.06;
  } else if (action === 'think') {
    rArmX = -1.05;
    rArmZ = 0.12;
    rForeX = -1.42 + Math.sin(elapsed * 1.8) * 0.08;
    rHandX = -0.22;
    rHandY = 0.35;
    lArmX = -0.45;
    lArmZ = -0.18;
    lForeX = -0.95;
    headX = 0.09 + Math.sin(elapsed * 1.1) * 0.03;
    headZ = 0.11;
    headY = Math.sin(elapsed * 0.75) * 0.12;
  } else if (action === 'celebrate') {
    const cheer = Math.sin(elapsed * 6.2) * 0.18;
    lArmX = -2.55 + cheer;
    rArmX = -2.55 - cheer;
    lArmZ = 0.28;
    rArmZ = -0.28;
    lForeX = -0.25;
    rForeX = -0.25;
    lHandZ = Math.sin(elapsed * 7.2) * 0.24;
    rHandZ = -Math.sin(elapsed * 7.2) * 0.24;
    headX = -0.12 + Math.sin(elapsed * 6.2) * 0.06;
    headY = Math.sin(elapsed * 2.8) * 0.12;
  } else if (action === 'work_desk') {
    lArmX = -0.78;
    rArmX = -0.78;
    lForeX = -0.82 + Math.sin(elapsed * 11.5) * 0.08;
    rForeX = -0.82 + Math.cos(elapsed * 10.2) * 0.08;
    lHandX = Math.sin(elapsed * 13.0) * 0.16;
    rHandX = Math.cos(elapsed * 12.1) * 0.16;
    headX = 0.2 + Math.sin(elapsed * 2.0) * 0.035;
    headY = Math.sin(elapsed * 1.1) * 0.09;
  } else if (action === 'look_around') {
    lArmX = -0.12;
    rArmX = -0.16;
    lForeX = -0.42;
    rForeX = -0.48;
    headY = Math.sin(elapsed * 1.35) * 0.42;
    headX = Math.cos(elapsed * 0.9) * 0.06;
  }

  rig.leftArmPivot.rotation.x = THREE.MathUtils.damp(rig.leftArmPivot.rotation.x, lArmX, 8, dt);
  rig.rightArmPivot.rotation.x = THREE.MathUtils.damp(rig.rightArmPivot.rotation.x, rArmX, 8, dt);
  rig.leftArmPivot.rotation.z = THREE.MathUtils.damp(rig.leftArmPivot.rotation.z, lArmZ, 8, dt);
  rig.rightArmPivot.rotation.z = THREE.MathUtils.damp(rig.rightArmPivot.rotation.z, rArmZ, 8, dt);
  rig.leftForearmPivot.rotation.x = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.x, lForeX, 9, dt);
  rig.rightForearmPivot.rotation.x = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.x, rForeX, 9, dt);
  rig.leftForearmPivot.rotation.y = THREE.MathUtils.damp(rig.leftForearmPivot.rotation.y, lForeY, 8, dt);
  rig.rightForearmPivot.rotation.y = THREE.MathUtils.damp(rig.rightForearmPivot.rotation.y, rForeY, 8, dt);

  // Subtle biological clavicle/shoulder rise on inhale, laugh bounce, sobbing, fear tension, or emphasis shrug
  if (rig.leftArmPivot.userData.baseY === undefined) {
    rig.leftArmPivot.userData.baseY = rig.leftArmPivot.position.y;
    rig.rightArmPivot.userData.baseY = rig.rightArmPivot.position.y;
  }
  const shoulderLift =
    breathCycle * 0.0055 +
    (isFear ? 0.018 : isSad ? -0.011 : isLaugh ? laughBob * 0.95 : sobBob * 0.85) +
    (speaking ? Math.max(0, lipOpen - 0.35) * 0.008 * g : 0);
  rig.leftArmPivot.position.y = THREE.MathUtils.damp(
    rig.leftArmPivot.position.y,
    rig.leftArmPivot.userData.baseY + shoulderLift,
    9,
    dt
  );
  rig.rightArmPivot.position.y = THREE.MathUtils.damp(
    rig.rightArmPivot.position.y,
    rig.rightArmPivot.userData.baseY + shoulderLift,
    9,
    dt
  );

  // Articulated wrist/hand gestures
  if (rig.leftHandPivot) {
    const restX = rig.leftHandPivot.userData.restX || 0;
    const restY = rig.leftHandPivot.userData.restY || 0;
    const restZ = rig.leftHandPivot.userData.restZ || 0;
    rig.leftHandPivot.rotation.x = THREE.MathUtils.damp(rig.leftHandPivot.rotation.x, restX + lHandX, 10, dt);
    rig.leftHandPivot.rotation.y = THREE.MathUtils.damp(rig.leftHandPivot.rotation.y, restY + lHandY, 10, dt);
    rig.leftHandPivot.rotation.z = THREE.MathUtils.damp(rig.leftHandPivot.rotation.z, restZ + lHandZ, 10, dt);
  }
  if (rig.rightHandPivot) {
    const restX = rig.rightHandPivot.userData.restX || 0;
    const restY = rig.rightHandPivot.userData.restY || 0;
    const restZ = rig.rightHandPivot.userData.restZ || 0;
    rig.rightHandPivot.rotation.x = THREE.MathUtils.damp(rig.rightHandPivot.rotation.x, restX + rHandX, 10, dt);
    rig.rightHandPivot.rotation.y = THREE.MathUtils.damp(rig.rightHandPivot.rotation.y, restY + rHandY, 10, dt);
    rig.rightHandPivot.rotation.z = THREE.MathUtils.damp(rig.rightHandPivot.rotation.z, restZ + rHandZ, 10, dt);
  }

  // Natural neck-leads-head split (neck absorbs ~34%, head absorbs ~66% + micro emotion)
  const totalHeadX = headX + headEmoteX;
  const totalHeadY = headY + headEmoteY;
  const totalHeadZ = headZ + headEmoteZ;
  if (rig.neckPivot) {
    rig.neckPivot.rotation.x = THREE.MathUtils.damp(rig.neckPivot.rotation.x, totalHeadX * 0.34, 7.5, dt);
    rig.neckPivot.rotation.y = THREE.MathUtils.damp(rig.neckPivot.rotation.y, totalHeadY * 0.38, 6.2, dt);
    rig.neckPivot.rotation.z = THREE.MathUtils.damp(rig.neckPivot.rotation.z, totalHeadZ * 0.34, 6.2, dt);
    rig.headPivot.rotation.x = THREE.MathUtils.damp(rig.headPivot.rotation.x, totalHeadX * 0.66, 9, dt);
    rig.headPivot.rotation.y = THREE.MathUtils.damp(rig.headPivot.rotation.y, totalHeadY * 0.62, 7.2, dt);
    rig.headPivot.rotation.z = THREE.MathUtils.damp(rig.headPivot.rotation.z, totalHeadZ * 0.66, 7.2, dt);
  } else {
    rig.headPivot.rotation.x = THREE.MathUtils.damp(rig.headPivot.rotation.x, totalHeadX, 8, dt);
    rig.headPivot.rotation.y = THREE.MathUtils.damp(rig.headPivot.rotation.y, totalHeadY, 6, dt);
    rig.headPivot.rotation.z = THREE.MathUtils.damp(rig.headPivot.rotation.z, totalHeadZ, 6, dt);
  }

  // Velocity-reactive secondary hair follow-through (lags behind head turns/nods & settles naturally)
  if (rig.hairGroup) {
    const prevYaw = (rig.hairGroup.userData.prevHeadYaw as number | undefined) ?? rig.headPivot.rotation.y;
    const prevPitch = (rig.hairGroup.userData.prevHeadPitch as number | undefined) ?? rig.headPivot.rotation.x;
    const safeDt = Math.max(0.008, dt);
    const yawVel = Math.max(-4, Math.min(4, (rig.headPivot.rotation.y - prevYaw) / safeDt));
    const pitchVel = Math.max(-4, Math.min(4, (rig.headPivot.rotation.x - prevPitch) / safeDt));
    rig.hairGroup.userData.prevHeadYaw = rig.headPivot.rotation.y;
    rig.hairGroup.userData.prevHeadPitch = rig.headPivot.rotation.x;

    const hairBounceX = (gaitBob + celebrateBob + excitedBob + laughBob) * 0.9 + Math.sin(elapsed * 2.2) * 0.007;
    const hairLagZ =
      -rig.headPivot.rotation.y * 0.055 -
      yawVel * 0.028 -
      rig.bodyPivot.rotation.z * 0.34 +
      Math.sin(elapsed * 1.85 + 0.4) * 0.011;
    const hairLagX = -rig.headPivot.rotation.x * 0.05 - pitchVel * 0.022 + hairBounceX;
    rig.hairGroup.rotation.x = THREE.MathUtils.damp(rig.hairGroup.rotation.x, hairLagX, 6.2, dt);
    rig.hairGroup.rotation.z = THREE.MathUtils.damp(rig.hairGroup.rotation.z, hairLagZ, 5.8, dt);
  }

  return { targetX, targetZ, walkingBlend, gaitPhase, strideAmp };
}
