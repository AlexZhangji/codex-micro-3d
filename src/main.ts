import "./style.css";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createControlPadModel } from "./model";

const params = new URLSearchParams(location.search);
const auditMode = params.has("audit") || params.has("codex-mobile-audit");
const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
const stage = document.querySelector<HTMLElement>(".stage")!;

function revealWebGLFallback(error: unknown) {
  console.error("The interactive 3D preview could not start.", error);
  document.documentElement.classList.add("scene-ready", "webgl-unavailable");
  document.querySelector("#loader")?.remove();
  document.querySelector<HTMLElement>("#render-status")?.setAttribute("aria-hidden", "false");
}

let renderer: THREE.WebGLRenderer;
try {
  if (params.get("audit") === "webgl-failure") {
    throw new Error("Simulated WebGL initialization failure.");
  }
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: (devicePixelRatio || 1) < 2,
    alpha: false,
    powerPreference: "high-performance",
  });
} catch (error) {
  revealWebGLFallback(error);
  throw error;
}

function sceneViewportSize() {
  const bounds = stage.getBoundingClientRect();
  return {
    width: Math.max(1, Math.round(bounds.width)),
    height: Math.max(1, Math.round(bounds.height)),
  };
}

const initialViewport = sceneViewportSize();
const isCompactViewport = () => stage.clientWidth < 760;
const renderPixelRatio = () => Math.min(devicePixelRatio || 1, 1.75);
renderer.setPixelRatio(renderPixelRatio());
renderer.setSize(initialViewport.width, initialViewport.height, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = isCompactViewport() ? 0.8 : 0.88;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
document.documentElement.dataset.renderPixelRatio = renderer.getPixelRatio().toFixed(2);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdbe5ec);
const sceneFog = new THREE.FogExp2(0xdbe5ec, isCompactViewport() ? 0.0065 : 0.012);
scene.fog = sceneFog;
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnvironment = new RoomEnvironment();
scene.environment = pmrem.fromScene(roomEnvironment, 0.035).texture;
roomEnvironment.traverse((object) => {
  if (!(object instanceof THREE.Mesh)) return;
  object.geometry.dispose();
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  materials.forEach((material) => material.dispose());
});
pmrem.dispose();

const camera = new THREE.PerspectiveCamera(
  34,
  initialViewport.width / initialViewport.height,
  0.1,
  100,
);
camera.position.set(8.45, 7.65, 9.45);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = isCompactViewport() ? 0.085 : 0.055;
controls.target.set(0.82, 0.48, 0.08);
controls.minDistance = 7.2;
controls.maxDistance = isCompactViewport() ? 52 : 22;
controls.maxPolarAngle = Math.PI * 0.94;

const hemi = new THREE.HemisphereLight(0xeaf4ff, 0x46515b, 0.9);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xffefd8, 3.0);
key.position.set(-6, 11, 6);
key.castShadow = true;
const shadowMapSize = isCompactViewport() ? 1024 : 2048;
key.shadow.mapSize.set(shadowMapSize, shadowMapSize);
key.shadow.camera.near = 1;
key.shadow.camera.far = 32;
key.shadow.camera.left = -8;
key.shadow.camera.right = 8;
key.shadow.camera.top = 8;
key.shadow.camera.bottom = -8;
key.shadow.bias = -0.0005;
scene.add(key);
const rim = new THREE.DirectionalLight(0x9fcaff, 1.35);
rim.position.set(8, 4, -8);
scene.add(rim);
const warm = new THREE.PointLight(0xffedda, 18, 18, 2);
warm.position.set(-7, 4, -3);
scene.add(warm);
const undersideFill = new THREE.DirectionalLight(0xe8f0f4, 1.65);
undersideFill.position.set(-4, -8, 5);
scene.add(undersideFill);
const undersideRake = new THREE.DirectionalLight(0xfff1df, 1.15);
undersideRake.position.set(8, -3.5, -7);
scene.add(undersideRake);
const edgeAura = new THREE.PointLight(0xff9572, 0, 9, 2);
edgeAura.position.set(1.05, 0.72, 0);
// Keep the light in the scene graph even when it is off. Toggling visibility
// changes Three.js's light count and can compile a new shader variant exactly
// when the user presses Record; intensity zero is visually off without that
// interaction hitch.
edgeAura.visible = true;
scene.add(edgeAura);

function updateViewportLighting() {
  const compact = isCompactViewport();
  renderer.toneMappingExposure = compact ? 0.8 : 0.88;
  sceneFog.density = compact ? 0.0065 : 0.012;
  hemi.intensity = compact ? 0.7 : 0.9;
  key.intensity = compact ? 2.55 : 3;
  rim.intensity = compact ? 1.55 : 1.35;
  warm.intensity = compact ? 10 : 18;
  undersideFill.intensity = compact ? 1.35 : 1.65;
  undersideRake.intensity = compact ? 1.35 : 1.15;
}
updateViewportLighting();

const model = createControlPadModel();
const shellBaseColor = model.userData.shellMaterial.color.clone();
const transmissionMaterials = new Set<THREE.MeshPhysicalMaterial>();
model.traverse((object) => {
  if (!(object instanceof THREE.Mesh)) return;
  const materials = Array.isArray(object.material) ? object.material : [object.material];
  for (const material of materials) {
    if (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0) {
      material.userData.desktopTransmission = material.transmission;
      transmissionMaterials.add(material);
    }
  }
});

function updateViewportMaterials() {
  const compact = isCompactViewport();
  const usePhysicalTransmission = !compact && params.get("quality") === "high";
  for (const material of transmissionMaterials) {
    const nextTransmission = usePhysicalTransmission
      ? Number(material.userData.desktopTransmission ?? 0)
      : 0;
    if (material.transmission === nextTransmission) continue;
    material.transmission = nextTransmission;
    material.needsUpdate = true;
  }
  document.documentElement.dataset.renderQuality = usePhysicalTransmission ? "high-transmission" : "balanced";
}
updateViewportMaterials();
model.position.set(1.05, 1.14, 0);
model.rotation.x = 0.035;
const modelRestY = model.position.y;
const captureMode = params.get("capture") === "1";
let revealStart = captureMode ? performance.now() - 2000 : Number.POSITIVE_INFINITY;
if (!captureMode) {
  model.position.y = 0.66;
  model.rotation.y = -0.085;
  model.scale.setScalar(0.94);
}
scene.add(model);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(12, 96),
  new THREE.MeshStandardMaterial({ color: 0xcbd6dd, roughness: 0.92, metalness: 0 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = 0;
ground.receiveShadow = true;
scene.add(ground);

const halo = new THREE.Mesh(
  new THREE.RingGeometry(4.7, 8.8, 96),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false }),
);
halo.rotation.x = -Math.PI / 2;
halo.position.y = 0.008;
scene.add(halo);

const views: Record<string, { position: THREE.Vector3; target: THREE.Vector3 }> = {
  hero: { position: new THREE.Vector3(8.45, 7.65, 9.45), target: new THREE.Vector3(0.82, 0.48, 0.08) },
  top: { position: new THREE.Vector3(1.05, 12.6, 0.01), target: new THREE.Vector3(1.05, 0.35, 0) },
  side: { position: new THREE.Vector3(11.8, 3.0, 0.01), target: new THREE.Vector3(1.05, 0.42, 0) },
  bottom: { position: new THREE.Vector3(5.35, -7.7, 5.75), target: new THREE.Vector3(1.05, 0.38, 0) },
  knob: { position: new THREE.Vector3(-4.9, 4.4, -5.7), target: new THREE.Vector3(-1.1, 1.82, -2.08) },
};
let currentViewName = "hero";

function resolveView(name: string) {
  const view = views[name];
  if (!isCompactViewport()) return view;
  // Every desktop view needs a portrait fit, not only Hero. Portrait screens
  // have a much narrower horizontal field of view, so derive the pull-back
  // from the live camera aspect while retaining each view's original angle.
  const fitWidthByView: Record<string, number> = {
    hero: 1.28,
    top: 1.18,
    side: 1.3,
    bottom: 1.75,
    knob: 0.72,
  };
  const mobileDistance = THREE.MathUtils.clamp(
    (fitWidthByView[name] ?? 0.82) / Math.max(camera.aspect, 0.4),
    name === "knob" ? 1.35 : 2.2,
    name === "knob" ? 1.9 : name === "bottom" ? 4.3 : 3.2,
  );
  return {
    position: view.target.clone().add(view.position.clone().sub(view.target).multiplyScalar(mobileDistance)),
    target: view.target.clone(),
  };
}

const initialHeroView = resolveView("hero");
camera.position.copy(initialHeroView.position);
controls.target.copy(initialHeroView.target);

let cameraTween:
  | { start: number; fromPos: THREE.Vector3; toPos: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3 }
  | undefined;

function setView(name: string) {
  currentViewName = name;
  const view = resolveView(name);
  cameraTween = {
    start: performance.now(),
    fromPos: camera.position.clone(),
    toPos: view.position.clone(),
    fromTarget: controls.target.clone(),
    toTarget: view.target.clone(),
  };
  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === name);
  });
  requestRender(950);
}

document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.view!));
});

let exploded = false;
document.querySelector<HTMLButtonElement>("#explode")!.addEventListener("click", (event) => {
  exploded = !exploded;
  model.userData.setExploded(exploded);
  renderer.shadowMap.needsUpdate = true;
  (event.currentTarget as HTMLButtonElement).textContent = exploded ? "Assemble" : "Explode";
  requestRender();
});

const edgeModes = ["off", "breathe", "reactive"] as const;
let edgeModeIndex = 0;
let edgeReactiveStart = -Infinity;
let recordingActive = false;
const edgeButton = document.querySelector<HTMLButtonElement>("#edge-light")!;
edgeButton.addEventListener("click", (event) => {
  recordingActive = false;
  document.documentElement.dataset.recording = "false";
  edgeModeIndex = (edgeModeIndex + 1) % edgeModes.length;
  const mode = edgeModes[edgeModeIndex];
  model.userData.setEdgeLighting(mode, mode === "breathe" ? 0xff9b72 : 0x74cfff);
  (event.currentTarget as HTMLButtonElement).textContent = `Edge: ${mode[0].toUpperCase()}${mode.slice(1)}`;
  requestRender();
});

document.querySelector<HTMLButtonElement>("#download")!.addEventListener("click", async () => {
  const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
  const exporter = new GLTFExporter();
  exporter.parse(
    model,
    (result) => {
      const blob = result instanceof ArrayBuffer
        ? new Blob([result], { type: "model/gltf-binary" })
        : new Blob([JSON.stringify(result)], { type: "model/gltf+json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result instanceof ArrayBuffer ? "work-louder-control.glb" : "work-louder-control.gltf";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    (error) => console.error("GLB export failed", error),
    { binary: true, onlyVisible: true },
  );
});

function setLanguage(language: "en" | "zh") {
  document.body.classList.toggle("lang-en", language === "en");
  document.body.classList.toggle("lang-zh", language === "zh");
  document.documentElement.lang = language === "zh" ? "zh-Hans" : "en";
  document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((button) => {
    button.classList.toggle("active", button.dataset.lang === language);
  });
  try {
    localStorage.setItem("jz-article-language", language);
  } catch {
    // Storage is optional. The page still works without persistence.
  }
}

let initialLanguage: "en" | "zh" = "en";
try {
  const savedLanguage = localStorage.getItem("jz-article-language");
  if (savedLanguage === "zh" || savedLanguage === "en") initialLanguage = savedLanguage;
} catch {
  // Ignore unavailable storage.
}
setLanguage(initialLanguage);
document.querySelectorAll<HTMLButtonElement>("[data-lang]").forEach((button) => {
  button.addEventListener("click", () => setLanguage(button.dataset.lang as "en" | "zh"));
});

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const impulses = new Map<THREE.Object3D, number>();
const lightBursts = new Map<THREE.Object3D, number>();
const joystickReturns = new Map<THREE.Object3D, {
  start: number;
  fromX: number;
  fromY: number;
}>();

type JoystickSource = "pointer" | "api";
type ActiveJoystick = {
  object: THREE.Object3D;
  pointerId: number;
  startX: number;
  startY: number;
};

type ActiveKnob = {
  object: THREE.Object3D;
  pointerId: number;
  startX: number;
  startAngle: number;
};

let activeJoystick: ActiveJoystick | undefined;
let activeKnob: ActiveKnob | undefined;
const activeCanvasPointers = new Set<number>();
let pendingClick:
  | {
      x: number;
      y: number;
      maxTravel: number;
      pointerId: number;
      pointerType: string;
      target: THREE.Object3D | null;
    }
  | undefined;
let audioContext: AudioContext | undefined;
let keyNoiseBuffer: AudioBuffer | undefined;
let soundEnabled = true;
let pendingInputAt = 0;

type KeySoundProfileId = "opaque" | "acrylic" | "record";
type KeySoundProfile = {
  masterGain: number;
  noiseFilterType: BiquadFilterType;
  noiseFrequency: number;
  noiseQ: number;
  noiseGain: number;
  noiseDuration: number;
  clickType: OscillatorType;
  clickStart: number;
  clickEnd: number;
  clickGain: number;
  clickDuration: number;
  bodyStart: number;
  bodyEnd: number;
  bodyGain: number;
  bodyDuration: number;
  resonanceFrequency: number;
  resonanceGain: number;
  resonanceDuration: number;
  releaseType: OscillatorType;
  releaseFrequency: number;
  releaseGain: number;
  releaseDelay: number;
  releaseDuration: number;
};

const KEY_SOUND_PROFILES: Record<KeySoundProfileId, KeySoundProfile> = {
  opaque: {
    masterGain: 0.32,
    noiseFilterType: "bandpass",
    noiseFrequency: 3600,
    noiseQ: 0.88,
    noiseGain: 0.155,
    noiseDuration: 0.016,
    clickType: "triangle",
    clickStart: 2550,
    clickEnd: 1100,
    clickGain: 0.052,
    clickDuration: 0.023,
    bodyStart: 165,
    bodyEnd: 95,
    bodyGain: 0.028,
    bodyDuration: 0.045,
    resonanceFrequency: 3100,
    resonanceGain: 0.0012,
    resonanceDuration: 0.02,
    releaseType: "square",
    releaseFrequency: 1680,
    releaseGain: 0.015,
    releaseDelay: 0.098,
    releaseDuration: 0.015,
  },
  acrylic: {
    masterGain: 0.3,
    noiseFilterType: "bandpass",
    noiseFrequency: 3950,
    noiseQ: 0.96,
    noiseGain: 0.15,
    noiseDuration: 0.014,
    clickType: "triangle",
    clickStart: 2750,
    clickEnd: 1200,
    clickGain: 0.05,
    clickDuration: 0.021,
    bodyStart: 178,
    bodyEnd: 105,
    bodyGain: 0.024,
    bodyDuration: 0.041,
    resonanceFrequency: 3500,
    resonanceGain: 0.002,
    resonanceDuration: 0.023,
    releaseType: "square",
    releaseFrequency: 1820,
    releaseGain: 0.013,
    releaseDelay: 0.094,
    releaseDuration: 0.014,
  },
  record: {
    masterGain: 0.33,
    noiseFilterType: "bandpass",
    noiseFrequency: 3450,
    noiseQ: 0.84,
    noiseGain: 0.158,
    noiseDuration: 0.017,
    clickType: "triangle",
    clickStart: 2400,
    clickEnd: 1000,
    clickGain: 0.052,
    clickDuration: 0.025,
    bodyStart: 155,
    bodyEnd: 88,
    bodyGain: 0.032,
    bodyDuration: 0.052,
    resonanceFrequency: 2850,
    resonanceGain: 0.0015,
    resonanceDuration: 0.024,
    releaseType: "square",
    releaseFrequency: 1540,
    releaseGain: 0.016,
    releaseDelay: 0.104,
    releaseDuration: 0.017,
  },
};

function getAudioContext() {
  const AudioContextConstructor = window.AudioContext
    ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) return undefined;
  if (!audioContext) {
    audioContext = new AudioContextConstructor();
    audioContext.addEventListener("statechange", () => {
      document.documentElement.dataset.audioState = audioContext?.state ?? "closed";
    });
  }
  if (!keyNoiseBuffer) {
    const length = Math.ceil(audioContext.sampleRate * 0.028);
    keyNoiseBuffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
    const data = keyNoiseBuffer.getChannelData(0);
    let state = 0x51f15e;
    for (let i = 0; i < data.length; i += 1) {
      state = (state * 1664525 + 1013904223) >>> 0;
      data[i] = ((state >>> 8) / 0xffffff) * 2 - 1;
    }
  }
  return audioContext;
}

function primeAudioContext(context: AudioContext) {
  const silentBuffer = context.createBuffer(1, 1, context.sampleRate);
  const source = context.createBufferSource();
  const silentGain = context.createGain();
  source.buffer = silentBuffer;
  silentGain.gain.value = 0.00001;
  source.connect(silentGain).connect(context.destination);
  source.start();
}

function unlockAudio() {
  if (!soundEnabled) return undefined;
  const context = getAudioContext();
  if (!context) {
    document.documentElement.dataset.audioState = "unsupported";
    return undefined;
  }
  document.documentElement.dataset.audioState = context.state;
  if (context.state !== "running") {
    // Safari may leave resume() pending until the gesture has fully completed.
    // Prime and resume on every real gesture, but return the context immediately
    // so the key sound can be scheduled while its clock is still suspended.
    // The scheduled nodes begin as soon as the context starts running.
    primeAudioContext(context);
    document.documentElement.dataset.audioState = "unlocking";
    void context.resume().then(() => {
      primeAudioContext(context);
      document.documentElement.dataset.audioState = context.state;
    }).catch(() => {
      document.documentElement.dataset.audioState = "blocked";
    });
  }
  return context;
}

function playMechanicalKeySound(object: THREE.Object3D) {
  if (!soundEnabled) return;
  const context = unlockAudio();
  if (!context) return;
  const profileId = (object.userData.soundProfile ?? "opaque") as KeySoundProfileId;
  const profile = KEY_SOUND_PROFILES[profileId] ?? KEY_SOUND_PROFILES.opaque;
  document.documentElement.dataset.lastKeySoundProfile = profileId;
  const start = context.currentTime + 0.008;
  const nameHash = [...object.name].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  const keyVariation = 0.985 + (nameHash % 5) * 0.006;
  const recordStateVariation = profileId === "record" && recordingActive ? 0.98 : 1;
  const pitchVariation = keyVariation * recordStateVariation;

  const master = context.createGain();
  master.gain.value = profile.masterGain * (isCompactViewport() ? 1.7 : 1);
  master.connect(context.destination);

  const noise = context.createBufferSource();
  noise.buffer = keyNoiseBuffer!;
  const noiseFilter = context.createBiquadFilter();
  noiseFilter.type = profile.noiseFilterType;
  noiseFilter.frequency.value = profile.noiseFrequency * pitchVariation;
  noiseFilter.Q.value = profile.noiseQ;
  const noiseGain = context.createGain();
  noiseGain.gain.setValueAtTime(profile.noiseGain, start);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, start + profile.noiseDuration);
  noise.connect(noiseFilter).connect(noiseGain).connect(master);
  noise.start(start);
  noise.stop(start + profile.noiseDuration + 0.005);

  const click = context.createOscillator();
  click.type = profile.clickType;
  click.frequency.setValueAtTime(profile.clickStart * pitchVariation, start);
  click.frequency.exponentialRampToValueAtTime(
    profile.clickEnd * pitchVariation,
    start + profile.clickDuration * 0.82,
  );
  const clickGain = context.createGain();
  clickGain.gain.setValueAtTime(profile.clickGain, start);
  clickGain.gain.exponentialRampToValueAtTime(0.0001, start + profile.clickDuration);
  click.connect(clickGain).connect(master);
  click.start(start);
  click.stop(start + profile.clickDuration + 0.004);

  const body = context.createOscillator();
  body.type = "sine";
  body.frequency.setValueAtTime(profile.bodyStart * pitchVariation, start);
  body.frequency.exponentialRampToValueAtTime(
    profile.bodyEnd * pitchVariation,
    start + profile.bodyDuration * 0.86,
  );
  const bodyGain = context.createGain();
  bodyGain.gain.setValueAtTime(profile.bodyGain, start);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, start + profile.bodyDuration);
  body.connect(bodyGain).connect(master);
  body.start(start);
  body.stop(start + profile.bodyDuration + 0.004);

  const resonance = context.createOscillator();
  resonance.type = "sine";
  resonance.frequency.value = profile.resonanceFrequency * pitchVariation;
  const resonanceGain = context.createGain();
  resonanceGain.gain.setValueAtTime(profile.resonanceGain, start);
  resonanceGain.gain.exponentialRampToValueAtTime(0.0001, start + profile.resonanceDuration);
  resonance.connect(resonanceGain).connect(master);
  resonance.start(start);
  resonance.stop(start + profile.resonanceDuration + 0.004);

  const release = context.createOscillator();
  release.type = profile.releaseType;
  release.frequency.value = profile.releaseFrequency * pitchVariation;
  const releaseGain = context.createGain();
  releaseGain.gain.setValueAtTime(0.0001, start);
  releaseGain.gain.setValueAtTime(profile.releaseGain, start + profile.releaseDelay);
  releaseGain.gain.exponentialRampToValueAtTime(
    0.0001,
    start + profile.releaseDelay + profile.releaseDuration,
  );
  release.connect(releaseGain).connect(master);
  release.start(start);
  release.stop(start + profile.releaseDelay + profile.releaseDuration + 0.004);

  document.documentElement.dataset.keySoundCount = String(
    Number(document.documentElement.dataset.keySoundCount ?? 0) + 1,
  );
  window.dispatchEvent(new CustomEvent("controlpad:sound", {
    detail: {
      id: object.name,
      type: "mechanical-click",
      profile: profileId,
      timestamp: Date.now(),
    },
  }));
}

function interactiveTargetAt(clientX: number, clientY: number, hitRadius = 0) {
  const bounds = canvas.getBoundingClientRect();
  const sampleOffsets = hitRadius > 0
    ? [
        [0, 0],
        [-hitRadius, 0],
        [hitRadius, 0],
        [0, -hitRadius],
        [0, hitRadius],
        [-hitRadius * 0.7, -hitRadius * 0.7],
        [hitRadius * 0.7, -hitRadius * 0.7],
        [-hitRadius * 0.7, hitRadius * 0.7],
        [hitRadius * 0.7, hitRadius * 0.7],
      ]
    : [[0, 0]];
  for (const [offsetX, offsetY] of sampleOffsets) {
    pointer.x = ((clientX + offsetX - bounds.left) / bounds.width) * 2 - 1;
    pointer.y = -((clientY + offsetY - bounds.top) / bounds.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(model.userData.interactive, true);
    if (!hits.length) continue;
    let target: THREE.Object3D | null = hits[0].object;
    while (target && !target.userData.kind && target.parent !== model) target = target.parent;
    if (target?.userData.kind) return target;
  }
  return null;
}

function dispatchJoystick(
  object: THREE.Object3D,
  x: number,
  y: number,
  phase: "start" | "move" | "return" | "center",
  source: JoystickSource,
) {
  if (auditMode) {
    const eventCount = Number(document.documentElement.dataset.joystickEventCount ?? 0) + 1;
    document.documentElement.dataset.joystickEventCount = String(eventCount);
    document.documentElement.dataset.lastJoystick = `${object.name}:${phase}:${x.toFixed(3)}:${y.toFixed(3)}`;
  }
  window.dispatchEvent(new CustomEvent("controlpad:joystick", {
    detail: {
      id: object.name,
      x,
      y,
      phase,
      source,
      timestamp: Date.now(),
    },
  }));
}

function setJoystickValue(
  object: THREE.Object3D,
  x: number,
  y: number,
  phase: "start" | "move" | "return" | "center",
  source: JoystickSource,
) {
  const valueX = THREE.MathUtils.clamp(x, -1, 1);
  const valueY = THREE.MathUtils.clamp(y, -1, 1);
  const maxTilt = object.userData.maxTilt as number;
  const pivot = object.userData.joystickPivot as THREE.Object3D;
  pivot.rotation.x = valueY * maxTilt;
  pivot.rotation.z = -valueX * maxTilt;
  object.userData.valueX = valueX;
  object.userData.valueY = valueY;
  dispatchJoystick(object, valueX, valueY, phase, source);
  requestRender();
}

function setKnobAngle(
  object: THREE.Object3D,
  angle: number,
  phase: "start" | "move" | "end",
  source: JoystickSource,
) {
  const pivot = object.userData.knobPivot as THREE.Object3D;
  const previous = Number(object.userData.angle ?? 0);
  pivot.rotation.y = angle;
  object.userData.angle = angle;
  if (auditMode) {
    const eventCount = Number(document.documentElement.dataset.knobEventCount ?? 0) + 1;
    document.documentElement.dataset.knobEventCount = String(eventCount);
    document.documentElement.dataset.lastKnob = `${object.name}:${phase}:${angle.toFixed(3)}`;
  }
  window.dispatchEvent(new CustomEvent("controlpad:knob", {
    detail: {
      id: object.name,
      angle,
      delta: angle - previous,
      phase,
      source,
      timestamp: Date.now(),
    },
  }));
  requestRender();
}

function triggerControlKey(object: THREE.Object3D, source: "pointer" | "keyboard" | "api") {
  const now = performance.now();
  pendingInputAt = now;
  document.documentElement.dataset.lastPressedKey = object.name;
  document.documentElement.dataset.lastPressedSource = source;
  document.documentElement.dataset.keyPressCount = String(
    Number(document.documentElement.dataset.keyPressCount ?? 0) + 1,
  );
  impulses.set(object, now);
  playMechanicalKeySound(object);
  if (object.userData.glow) lightBursts.set(object, now);
  if (object.name === "key-mic-wide") {
    recordingActive = !recordingActive;
    document.documentElement.dataset.recording = String(recordingActive);
    edgeModeIndex = recordingActive ? 1 : 0;
    model.userData.setEdgeLighting(recordingActive ? "breathe" : "off", 0xff9572);
    edgeButton.textContent = recordingActive ? "Edge: Recording" : "Edge: Off";
  }
  if (model.userData.edgeLightMode === "reactive" && object.userData.glow) {
    const glow = object.userData.glow as THREE.PointLight;
    model.userData.edgeLightMaterial.emissive.copy(glow.color);
    model.userData.edgeGlowMaterial.color.copy(glow.color);
    edgeReactiveStart = now;
  }
  window.dispatchEvent(new CustomEvent("controlpad:press", {
    detail: {
      id: object.name,
      source,
      effect: object.userData.effect ?? "mechanical",
      soundProfile: object.userData.soundProfile ?? "opaque",
      recording: object.name === "key-mic-wide" ? recordingActive : undefined,
      timestamp: Date.now(),
    },
  }));
  requestRender();
}

canvas.addEventListener("pointerdown", (event) => {
  activeCanvasPointers.add(event.pointerId);
  document.documentElement.dataset.lastPointerType = event.pointerType;
  unlockAudio();
  if (activeCanvasPointers.size > 1) {
    // A second contact always belongs to OrbitControls pinch/rotate. It also
    // invalidates a possible key tap that began under the first finger.
    pendingClick = undefined;
    return;
  }
  const touchHitRadius = event.pointerType === "touch" || isCompactViewport() ? 16 : 0;
  const target = interactiveTargetAt(event.clientX, event.clientY, touchHitRadius);
  pendingClick = {
    x: event.clientX,
    y: event.clientY,
    maxTravel: 0,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    target,
  };
  // Keys arbitrate on pointerup: a short tap presses the key, while any
  // meaningful drag keeps flowing to OrbitControls and rotates the model.
  if (target?.userData.kind !== "joystick" && target?.userData.kind !== "knob") return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (target.userData.kind === "joystick") {
    activeJoystick = {
      object: target,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
    };
    joystickReturns.delete(target);
    setJoystickValue(target, target.userData.valueX ?? 0, target.userData.valueY ?? 0, "start", "pointer");
  } else {
    activeKnob = {
      object: target,
      pointerId: event.pointerId,
      startX: event.clientX,
      startAngle: Number(target.userData.angle ?? 0),
    };
    setKnobAngle(target, Number(target.userData.angle ?? 0), "start", "pointer");
  }
  controls.enabled = false;
  canvas.setPointerCapture(event.pointerId);
}, { capture: true });

canvas.addEventListener("pointermove", (event) => {
  if (pendingClick?.pointerId === event.pointerId) {
    pendingClick.maxTravel = Math.max(
      pendingClick.maxTravel,
      Math.hypot(event.clientX - pendingClick.x, event.clientY - pendingClick.y),
    );
  }
  if (activeKnob && event.pointerId === activeKnob.pointerId) {
    event.preventDefault();
    event.stopImmediatePropagation();
    setKnobAngle(
      activeKnob.object,
      activeKnob.startAngle + (event.clientX - activeKnob.startX) * 0.018,
      "move",
      "pointer",
    );
    return;
  }
  if (!activeJoystick || event.pointerId !== activeJoystick.pointerId) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const x = (event.clientX - activeJoystick.startX) / 72;
  const y = -(event.clientY - activeJoystick.startY) / 72;
  setJoystickValue(activeJoystick.object, x, y, "move", "pointer");
}, { capture: true });

canvas.addEventListener("pointerup", (event) => {
  activeCanvasPointers.delete(event.pointerId);
  if (activeKnob && event.pointerId === activeKnob.pointerId) {
    event.preventDefault();
    event.stopImmediatePropagation();
    setKnobAngle(activeKnob.object, Number(activeKnob.object.userData.angle ?? 0), "end", "pointer");
    canvas.releasePointerCapture(event.pointerId);
    activeKnob = undefined;
    pendingClick = undefined;
    controls.enabled = true;
    return;
  }
  if (activeJoystick && event.pointerId === activeJoystick.pointerId) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const object = activeJoystick.object;
    joystickReturns.set(object, {
      start: performance.now(),
      fromX: object.userData.valueX ?? 0,
      fromY: object.userData.valueY ?? 0,
    });
    canvas.releasePointerCapture(event.pointerId);
    activeJoystick = undefined;
    pendingClick = undefined;
    controls.enabled = true;
    return;
  }
  if (!pendingClick || pendingClick.pointerId !== event.pointerId) return;
  const travel = Math.max(
    pendingClick.maxTravel,
    Math.hypot(event.clientX - pendingClick.x, event.clientY - pendingClick.y),
  );
  const tapThreshold = pendingClick.pointerType === "touch" || isCompactViewport() ? 12 : 7;
  const target = pendingClick.target
    ?? interactiveTargetAt(
      event.clientX,
      event.clientY,
      pendingClick.pointerType === "touch" || isCompactViewport() ? 18 : 0,
    );
  pendingClick = undefined;
  if (travel > tapThreshold) return;
  if (target?.userData.kind === "key") triggerControlKey(target, "pointer");
}, { capture: true });

canvas.addEventListener("pointercancel", (event) => {
  activeCanvasPointers.delete(event.pointerId);
  if (activeJoystick) {
    const object = activeJoystick.object;
    joystickReturns.set(object, {
      start: performance.now(),
      fromX: object.userData.valueX ?? 0,
      fromY: object.userData.valueY ?? 0,
    });
  }
  activeKnob = undefined;
  activeJoystick = undefined;
  pendingClick = undefined;
  controls.enabled = true;
}, { capture: true });

const keyboardKeys = model.userData.interactive.filter((object) => object.userData.kind === "key" && object.userData.glow);
const joysticks = model.userData.interactive.filter((object) => object.userData.kind === "joystick");
const knobs = model.userData.interactive.filter((object) => object.userData.kind === "knob");
addEventListener("keydown", (event) => {
  if (event.repeat || !/^[1-9]$/.test(event.key)) return;
  const keyObject = keyboardKeys[Number(event.key) - 1];
  if (!keyObject) return;
  triggerControlKey(keyObject, "keyboard");
});

const programmableApi = {
  keyIds: keyboardKeys.map((object) => object.name),
  soundProfiles: Object.fromEntries(
    keyboardKeys.map((object) => [object.name, object.userData.soundProfile ?? "opaque"]),
  ),
  joystickIds: joysticks.map((object) => object.name),
  knobIds: knobs.map((object) => object.name),
  press(id: string) {
    const object = keyboardKeys.find((candidate) => candidate.name === id);
    if (!object) return false;
    triggerControlKey(object, "api");
    return true;
  },
  setExploded(value: boolean) {
    exploded = value;
    model.userData.setExploded(value);
    renderer.shadowMap.needsUpdate = true;
    requestRender();
  },
  setEdgeLight(mode: "off" | "breathe" | "reactive", color: THREE.ColorRepresentation = 0xff8a45) {
    model.userData.setEdgeLighting(mode, color);
    requestRender();
  },
  setSoundEnabled(value: boolean) {
    soundEnabled = value;
  },
  moveJoystick(id: string, x: number, y: number) {
    const object = joysticks.find((candidate) => candidate.name === id);
    if (!object) return false;
    joystickReturns.delete(object);
    setJoystickValue(object, x, y, "move", "api");
    return true;
  },
  centerJoystick(id: string) {
    const object = joysticks.find((candidate) => candidate.name === id);
    if (!object) return false;
    joystickReturns.set(object, {
      start: performance.now(),
      fromX: object.userData.valueX ?? 0,
      fromY: object.userData.valueY ?? 0,
    });
    return true;
  },
  rotateKnob(id: string, deltaRadians: number) {
    const object = knobs.find((candidate) => candidate.name === id);
    if (!object) return false;
    setKnobAngle(object, Number(object.userData.angle ?? 0) + deltaRadians, "move", "api");
    return true;
  },
  onPress(handler: (detail: {
    id: string;
    source: string;
    effect: string;
    soundProfile: KeySoundProfileId;
    timestamp: number;
  }) => void) {
    const listener = (event: Event) => handler((event as CustomEvent).detail);
    window.addEventListener("controlpad:press", listener);
    return () => window.removeEventListener("controlpad:press", listener);
  },
  onSound(handler: (detail: {
    id: string;
    type: string;
    profile: KeySoundProfileId;
    timestamp: number;
  }) => void) {
    const listener = (event: Event) => handler((event as CustomEvent).detail);
    window.addEventListener("controlpad:sound", listener);
    return () => window.removeEventListener("controlpad:sound", listener);
  },
  onJoystick(handler: (detail: {
    id: string;
    x: number;
    y: number;
    phase: string;
    source: string;
    timestamp: number;
  }) => void) {
    const listener = (event: Event) => handler((event as CustomEvent).detail);
    window.addEventListener("controlpad:joystick", listener);
    return () => window.removeEventListener("controlpad:joystick", listener);
  },
  onKnob(handler: (detail: {
    id: string;
    angle: number;
    delta: number;
    phase: string;
    source: string;
    timestamp: number;
  }) => void) {
    const listener = (event: Event) => handler((event as CustomEvent).detail);
    window.addEventListener("controlpad:knob", listener);
    return () => window.removeEventListener("controlpad:knob", listener);
  },
};
(window as typeof window & { controlPad?: typeof programmableApi }).controlPad = programmableApi;
document.documentElement.dataset.controlPadApi = "ready";
document.documentElement.dataset.soundProfiles = JSON.stringify(programmableApi.soundProfiles);
document.documentElement.dataset.joystickEventCount = "0";
document.documentElement.dataset.knobEventCount = "0";
document.documentElement.dataset.recording = "false";
document.documentElement.dataset.keySoundCount = "0";
document.documentElement.dataset.renderFrameCount = "0";
document.documentElement.dataset.renderingMode = "active";
document.documentElement.dataset.longTaskCount = "0";
document.documentElement.dataset.longTaskMaxMs = "0";

if (auditMode && "PerformanceObserver" in window) {
  try {
    const longTaskObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const previousCount = Number(document.documentElement.dataset.longTaskCount ?? 0);
      const previousMax = Number(document.documentElement.dataset.longTaskMaxMs ?? 0);
      document.documentElement.dataset.longTaskCount = String(previousCount + entries.length);
      document.documentElement.dataset.longTaskMaxMs = Math.max(
        previousMax,
        ...entries.map((entry) => entry.duration),
      ).toFixed(1);
    });
    longTaskObserver.observe({ entryTypes: ["longtask"] });
  } catch {
    // Long Task timing is not available in every browser.
  }
}

let renderRequested = true;
let controlsInteracting = false;
let controlsSettlingUntil = 0;

function requestRender(settleMs = 0) {
  renderRequested = true;
  if (settleMs > 0) controlsSettlingUntil = Math.max(controlsSettlingUntil, performance.now() + settleMs);
}

canvas.addEventListener("webglcontextlost", () => {
  document.documentElement.classList.add("webgl-paused");
  document.querySelector<HTMLElement>("#render-status")?.setAttribute("aria-hidden", "false");
});
canvas.addEventListener("webglcontextrestored", () => {
  document.documentElement.classList.remove("webgl-paused");
  document.querySelector<HTMLElement>("#render-status")?.setAttribute("aria-hidden", "true");
  renderer.shadowMap.needsUpdate = true;
  requestRender(250);
});

controls.addEventListener("start", () => {
  controlsInteracting = true;
  requestRender();
});
controls.addEventListener("change", () => requestRender());
controls.addEventListener("end", () => {
  controlsInteracting = false;
  requestRender(650);
});

let currentViewportWidth = initialViewport.width;
let currentViewportHeight = initialViewport.height;
let currentPixelRatio = renderer.getPixelRatio();

function resize() {
  const { width, height } = sceneViewportSize();
  const nextPixelRatio = renderPixelRatio();
  if (
    width === currentViewportWidth
    && height === currentViewportHeight
    && nextPixelRatio === currentPixelRatio
  ) return;
  const previousAspect = camera.aspect;
  currentViewportWidth = width;
  currentViewportHeight = height;
  currentPixelRatio = nextPixelRatio;
  renderer.setPixelRatio(nextPixelRatio);
  renderer.setSize(width, height, false);
  document.documentElement.dataset.renderPixelRatio = renderer.getPixelRatio().toFixed(2);
  updateViewportLighting();
  updateViewportMaterials();
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  controls.dampingFactor = isCompactViewport() ? 0.085 : 0.055;
  controls.maxDistance = isCompactViewport() ? 52 : 22;
  if (Math.abs(previousAspect - camera.aspect) > 0.3) {
    const view = resolveView(currentViewName);
    camera.position.copy(view.position);
    controls.target.copy(view.target);
  }
  requestRender(180);
}
const stageResizeObserver = new ResizeObserver(resize);
stageResizeObserver.observe(stage);
addEventListener("orientationchange", resize);

const clock = new THREE.Clock();
let stageVisible = true;
let lastRenderedAt = -Infinity;
const stageObserver = new IntersectionObserver(
  ([entry]) => {
    stageVisible = entry.isIntersecting;
    if (stageVisible) {
      lastRenderedAt = -Infinity;
      renderer.shadowMap.needsUpdate = true;
      requestRender();
    }
  },
  { threshold: 0.01 },
);
stageObserver.observe(stage);

function animate(now: number) {
  requestAnimationFrame(animate);
  if (!stageVisible || document.hidden) return;
  const edgeMode = model.userData.edgeLightMode as string;
  const hasInteractionAnimation =
    Number.isFinite(revealStart)
    || cameraTween !== undefined
    || impulses.size > 0
    || lightBursts.size > 0
    || joystickReturns.size > 0
    || controlsInteracting
    || now < controlsSettlingUntil;
  const hasActiveAnimation =
    hasInteractionAnimation
    || edgeMode === "breathe"
    || (edgeMode === "reactive" && now - edgeReactiveStart < 1150);
  if (!renderRequested && !hasActiveAnimation) {
    if (auditMode) document.documentElement.dataset.renderingMode = "idle";
    return;
  }
  if (auditMode) document.documentElement.dataset.renderingMode = "active";
  const breatheOnly = edgeMode === "breathe" && !hasInteractionAnimation;
  const targetFrameRate = isCompactViewport() ? (breatheOnly ? 18 : 30) : (breatheOnly ? 30 : 60);
  const frameInterval = 1000 / targetFrameRate;
  if (Number.isFinite(lastRenderedAt)) {
    const frameDelta = now - lastRenderedAt;
    if (frameDelta < frameInterval) return;
    lastRenderedAt = now - (frameDelta % frameInterval);
  } else {
    lastRenderedAt = now;
  }
  const elapsed = clock.getElapsedTime();
  if (Number.isFinite(revealStart)) {
    const t = Math.min(1, Math.max(0, (now - revealStart) / 1450));
    const eased = 1 - Math.pow(1 - t, 4);
    model.position.y = THREE.MathUtils.lerp(0.66, modelRestY, eased);
    model.rotation.y = THREE.MathUtils.lerp(-0.085, 0, eased);
    model.scale.setScalar(THREE.MathUtils.lerp(0.94, 1, eased));
    if (t >= 1) {
      revealStart = Number.POSITIVE_INFINITY;
      renderer.shadowMap.needsUpdate = true;
    }
  }
  if (cameraTween) {
    const t = Math.min(1, (now - cameraTween.start) / 850);
    const eased = 1 - Math.pow(1 - t, 4);
    camera.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, eased);
    controls.target.lerpVectors(cameraTween.fromTarget, cameraTween.toTarget, eased);
    if (t >= 1) cameraTween = undefined;
  }
  for (const [object, start] of impulses) {
    const t = (now - start) / (isCompactViewport() ? 420 : 330);
    if (t >= 1) {
      object.position.y = object.userData.baseY;
      impulses.delete(object);
      window.dispatchEvent(new CustomEvent("controlpad:release", {
        detail: { id: object.name, timestamp: Date.now() },
      }));
    } else {
      object.position.y = object.userData.baseY
        - Math.sin(t * Math.PI) * (isCompactViewport() ? 0.19 : 0.13);
    }
  }
  for (const [object, start] of lightBursts) {
    const duration = object.userData.effect === "slow-fade"
      ? 1800
      : isCompactViewport()
        ? 1450
        : 1100;
    const t = (now - start) / duration;
    const glow = object.userData.glow as THREE.PointLight;
    const glowMaterial = object.userData.glowMaterial as THREE.MeshStandardMaterial;
    const feedbackMaterial = object.userData.feedbackMaterial as THREE.MeshStandardMaterial;
    if (t >= 1) {
      glow.intensity = 0;
      glowMaterial.emissiveIntensity = 0;
      feedbackMaterial.emissiveIntensity = 0;
      lightBursts.delete(object);
    } else {
      const pulse = object.userData.effect === "double-pulse"
        ? Math.max(0, Math.sin(t * Math.PI * 3)) * (1 - t)
        : Math.pow(1 - t, isCompactViewport() ? 1.08 : 1.65);
      glow.intensity = pulse * 6.2;
      glowMaterial.emissiveIntensity = pulse * (isCompactViewport() ? 9.2 : 7.4);
      feedbackMaterial.emissiveIntensity = pulse * (isCompactViewport() ? 3.4 : 1.55);
    }
  }
  for (const [object, returnState] of joystickReturns) {
    const t = Math.min(1, (now - returnState.start) / 240);
    const eased = 1 - Math.pow(1 - t, 3);
    const x = THREE.MathUtils.lerp(returnState.fromX, 0, eased);
    const y = THREE.MathUtils.lerp(returnState.fromY, 0, eased);
    setJoystickValue(object, x, y, t >= 1 ? "center" : "return", "pointer");
    if (t >= 1) joystickReturns.delete(object);
  }
  if (model.userData.edgeLightMode === "breathe") {
    const breathe = 0.5 + Math.sin(elapsed * 2.1) * 0.5;
    model.userData.edgeLightMaterial.emissiveIntensity = 0.35 + breathe * 0.52;
    model.userData.edgeGlowMaterial.opacity = 0.045 + breathe * 0.085;
    model.userData.shellMaterial.emissive.copy(model.userData.edgeLightMaterial.emissive);
    model.userData.shellMaterial.emissiveIntensity = 0.075 + breathe * 0.12;
    model.userData.shellMaterial.color
      .copy(shellBaseColor)
      .lerp(model.userData.edgeLightMaterial.emissive, 0.025 + breathe * 0.05);
    edgeAura.color.copy(model.userData.edgeLightMaterial.emissive);
    edgeAura.intensity = 0.45 + breathe * 1.15;
  } else if (model.userData.edgeLightMode === "reactive") {
    const edgeT = (now - edgeReactiveStart) / 1100;
    const reactive = edgeT < 1 ? Math.pow(1 - edgeT, 1.5) : 0;
    model.userData.edgeLightMaterial.emissiveIntensity = reactive * 5.2;
    model.userData.edgeGlowMaterial.opacity = reactive * 0.58;
    model.userData.shellMaterial.emissive.copy(model.userData.edgeLightMaterial.emissive);
    model.userData.shellMaterial.emissiveIntensity = reactive * 0.82;
    model.userData.shellMaterial.color
      .copy(shellBaseColor)
      .lerp(model.userData.edgeLightMaterial.emissive, reactive * 0.3);
    edgeAura.color.copy(model.userData.edgeLightMaterial.emissive);
    edgeAura.intensity = reactive * 4.2;
  } else {
    model.userData.shellMaterial.color.copy(shellBaseColor);
    model.userData.shellMaterial.emissiveIntensity = 0;
    edgeAura.intensity = 0;
  }
  controls.update();
  const renderStartedAt = performance.now();
  renderer.render(scene, camera);
  const renderCpuMs = performance.now() - renderStartedAt;
  if (pendingInputAt > 0) {
    if (auditMode) {
      document.documentElement.dataset.lastInputToRenderMs = (performance.now() - pendingInputAt).toFixed(1);
    }
    pendingInputAt = 0;
  }
  if (auditMode) {
    document.documentElement.dataset.lastRenderCpuMs = renderCpuMs.toFixed(2);
    const bounds = new THREE.Box3().setFromObject(model);
    const min = bounds.min;
    const max = bounds.max;
    const corners = [
      new THREE.Vector3(min.x, min.y, min.z),
      new THREE.Vector3(min.x, min.y, max.z),
      new THREE.Vector3(min.x, max.y, min.z),
      new THREE.Vector3(min.x, max.y, max.z),
      new THREE.Vector3(max.x, min.y, min.z),
      new THREE.Vector3(max.x, min.y, max.z),
      new THREE.Vector3(max.x, max.y, min.z),
      new THREE.Vector3(max.x, max.y, max.z),
    ].map((corner) => corner.project(camera));
    document.documentElement.dataset.modelNdcBounds = JSON.stringify({
      minX: Math.min(...corners.map((corner) => corner.x)),
      maxX: Math.max(...corners.map((corner) => corner.x)),
      minY: Math.min(...corners.map((corner) => corner.y)),
      maxY: Math.max(...corners.map((corner) => corner.y)),
    });
    document.documentElement.dataset.cameraDistance = camera.position.distanceTo(controls.target).toFixed(3);
    document.documentElement.dataset.cameraPosition = JSON.stringify(
      camera.position.toArray().map((value) => Number(value.toFixed(4))),
    );
    document.documentElement.dataset.cameraTarget = JSON.stringify(
      controls.target.toArray().map((value) => Number(value.toFixed(4))),
    );
    document.documentElement.dataset.currentView = currentViewName;
    document.documentElement.dataset.renderStats = JSON.stringify({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
    });
  }
  renderRequested = false;
  if (auditMode) {
    document.documentElement.dataset.renderFrameCount = String(
      Number(document.documentElement.dataset.renderFrameCount ?? 0) + 1,
    );
  }
}
requestAnimationFrame(animate);

if (params.get("clay") === "1") {
  const clay = new THREE.MeshStandardMaterial({ color: 0x9ba2a8, roughness: 0.84, metalness: 0 });
  model.traverse((object) => {
    if (object instanceof THREE.Mesh) object.material = clay;
  });
}
const initialView = params.get("view");
if (initialView && views[initialView]) {
  currentViewName = initialView;
  const view = resolveView(initialView);
  camera.position.copy(view.position);
  controls.target.copy(view.target);
}
if (captureMode) {
  const loader = document.querySelector<HTMLElement>("#loader");
  if (loader) loader.style.display = "none";
  document.querySelectorAll<HTMLElement>(".masthead, .info, .view-controls, .actions, .hint").forEach((el) => {
    el.style.display = "none";
  });
  document.documentElement.classList.add("scene-ready");
} else {
  void Promise.race([
    document.fonts.ready,
    new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
  ]).then(() => {
    window.setTimeout(() => {
      revealStart = performance.now();
      document.documentElement.classList.add("scene-ready");
      document.querySelector("#loader")?.remove();
    }, 650);
  });
}
