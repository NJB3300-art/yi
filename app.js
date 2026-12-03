// Ohabbi — put yourself inside any 3D world, straight from your phone or computer.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { buildCity } from './city.js?v=6';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const MP_VERSION = '0.10.14';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

const $ = (id) => document.getElementById(id);
const inClaudePreview = (() => { try { return window.self !== window.top; } catch { return true; } })();
const isTouch = matchMedia('(hover: none), (pointer: coarse)').matches;

// ---------------------------------------------------------------- state
const state = {
  mode: 'chroma',          // 'chroma' | 'ai'
  facing: 'user',
  stream: null,
  segmenter: null,
  segLoading: false,
  lastVideoTime: -1,
  gyro: false,
  recording: null,
};

// ---------------------------------------------------------------- renderer / scene
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.debug.onShaderError = (gl, program, vs, fs) => window.__ohabbiErr?.('3D shader failed: ' + (gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(program) || 'unknown').slice(0, 200));
canvas.addEventListener('webglcontextlost', () => window.__ohabbiErr?.('3D graphics crashed (out of memory?). Reload the page.'));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 3000);
camera.rotation.order = 'YXZ';

const hemi = new THREE.HemisphereLight(0xcfd8ff, 0x2a2238, 1.2);
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 12, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, near: 1, far: 900 });
const SUN_OFFSET = new THREE.Vector3(180, 320, 120);
scene.add(hemi, sun, sun.target);

// a handful of real lights that hop to the streetlamps nearest the camera
const lampLights = Array.from({ length: 6 }, () => {
  const l = new THREE.PointLight(0xffd6a0, 0, 28, 1.6);
  scene.add(l);
  return l;
});
let lampPositions = [];
let lampTick = 0;
function updateLampLights() {
  if (!lampPositions.length) { lampLights.forEach((l) => (l.intensity = 0)); return; }
  const p = camera.position;
  const near = lampPositions
    .map((v) => [v, (v.x - p.x) ** 2 + (v.z - p.z) ** 2])
    .sort((a, b) => a[1] - b[1]).slice(0, lampLights.length);
  near.forEach(([v], i) => { lampLights[i].position.copy(v); lampLights[i].intensity = 140; });
}

function setLighting(mode) {
  if (mode === 'night') {
    hemi.color.set(0x3a4a7a); hemi.groundColor.set(0x1a1410); hemi.intensity = 0.45;
    sun.color.set(0x9fb4ff); sun.intensity = 0.45;
    SUN_OFFSET.set(-160, 300, -220);
    renderer.toneMappingExposure = 1.05;
    bloom.strength = 0.75;
    personMat.uniforms.tint.value.set(1.0, 0.9, 0.78);
    personMat.uniforms.gain.value = 0.85;
  } else {
    hemi.color.set(0xcfd8ff); hemi.groundColor.set(0x2a2238); hemi.intensity = 1.2;
    sun.color.set(0xffffff); sun.intensity = 2.2;
    SUN_OFFSET.set(180, 320, 120);
    renderer.toneMappingExposure = 1;
    bloom.strength = 0.25;
    lampPositions = [];
    personMat.uniforms.tint.value.set(1, 1, 1);
    personMat.uniforms.gain.value = 1.1;
  }
  $('p-bright').value = personMat.uniforms.gain.value;
}

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.5, 0.95);
composer.addPass(bloom);
composer.addPass(new OutputPass());

let environment = null; // currently loaded world (default or imported)

function setEnvironment(obj) {
  if (environment) {
    scene.remove(environment);
    environment.traverse((o) => {
      o.geometry?.dispose?.();
      const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((mm) => mm.dispose?.());
    });
  }
  environment = obj;
  scene.add(obj);
}

let cityCache = null;
function loadDefaultScene() {
  status('Building the city…');
  // let the status paint before the heavy build
  return new Promise((r) => setTimeout(r, 30)).then(() => {
    const city = buildCity(renderer);
    cityCache = city;
    scene.background = city.background;
    scene.environment = city.environment;
    scene.fog = city.fog;
    lampPositions = city.lampPositions;
    setLighting('night');
    placement.x = city.spawn.x; placement.z = city.spawn.z;
    $('p-x').value = placement.x; $('p-z').value = placement.z;
    updatePerson();
    setEnvironment(city.group);
    resetView();
    status('', 0);
  });
}

// ---------------------------------------------------------------- the person (cutout)
const video = $('cam');
const videoTex = new THREE.VideoTexture(video);
videoTex.minFilter = THREE.LinearFilter;
videoTex.magFilter = THREE.LinearFilter;
videoTex.generateMipmaps = false;

let maskTex = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat);
maskTex.needsUpdate = true;
let maskBuf = null;

const personMat = new THREE.ShaderMaterial({
  transparent: true,
  side: THREE.DoubleSide,
  uniforms: {
    map: { value: videoTex },
    maskMap: { value: maskTex },
    mode: { value: 1 },
    flipX: { value: 1 },
    keyColor: { value: new THREE.Color('#00b140') },
    similarity: { value: 0.25 },
    smoothness: { value: 0.08 },
    spill: { value: 0.12 },
    aiEdge: { value: 0.5 },
    aiFeather: { value: 0.15 },
    gain: { value: 0.85 },
    tint: { value: new THREE.Color(1, 0.9, 0.78) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D map; uniform sampler2D maskMap;
    uniform int mode; uniform float flipX;
    uniform vec3 keyColor; uniform float similarity, smoothness, spill;
    uniform float aiEdge, aiFeather, gain;
    uniform vec3 tint;
    varying vec2 vUv;
    vec2 rgb2uv(vec3 c) {
      return vec2(c.r * -0.169 + c.g * -0.331 + c.b * 0.5 + 0.5,
                  c.r * 0.5 + c.g * -0.419 + c.b * -0.081 + 0.5);
    }
    void main() {
      vec2 uv = vUv;
      if (flipX > 0.5) uv.x = 1.0 - uv.x;
      vec4 c = texture2D(map, uv);
      float a = 1.0;
      if (mode == 1) {
        float d = distance(rgb2uv(c.rgb), rgb2uv(keyColor));
        float base = d - similarity;
        a = pow(clamp(base / smoothness, 0.0, 1.0), 1.5);
        float spillVal = pow(clamp(base / spill, 0.0, 1.0), 1.5);
        float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        c.rgb = mix(vec3(lum), c.rgb, spillVal);
      } else {
        float m = texture2D(maskMap, vec2(uv.x, 1.0 - uv.y)).r;
        a = smoothstep(aiEdge - aiFeather, aiEdge + aiFeather, m);
      }
      if (a < 0.04) discard;
      vec3 lin = pow(max(c.rgb, 0.0), vec3(2.2)) * gain * tint; // camera is sRGB, the pipeline is linear
      gl_FragColor = vec4(lin, a);
    }
  `,
});
personMat.toneMapped = false;

const personGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0); // pivot at the feet
const person = new THREE.Mesh(personGeo, personMat);
person.renderOrder = 10;

// soft contact shadow
const shadowCanvas = document.createElement('canvas');
shadowCanvas.width = shadowCanvas.height = 128;
{
  const x = shadowCanvas.getContext('2d');
  const grd = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.6)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = grd; x.fillRect(0, 0, 128, 128);
}
const blob = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false })
);
blob.rotation.x = -Math.PI / 2;
blob.renderOrder = 9;

const personRig = new THREE.Group();
personRig.add(blob, person);
scene.add(personRig);

const placement = { height: 1.8, x: 0, y: 0, z: 0, rot: 0, face: true };
let videoAspect = 9 / 16;

function updatePerson() {
  personRig.position.set(placement.x, placement.y, placement.z);
  person.scale.set(placement.height * videoAspect, placement.height, 1);
  blob.scale.set(placement.height * 0.45, placement.height * 0.18, 1);
  blob.position.y = 0.01;
}

// ---------------------------------------------------------------- camera / webcam
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('Camera timed out'), { name: 'TimeoutError' })), ms))]);
}

function camLog(text) {
  $('start-msg').textContent = text;
  if (!$('studio').classList.contains('hidden')) status(text, 4000);
}

function waitForVideo(ms = 6000) {
  return withTimeout(new Promise((r) => {
    if (video.videoWidth) return r();
    video.addEventListener('loadedmetadata', r, { once: true });
    video.addEventListener('resize', r, { once: true });
  }), ms);
}

async function startCamera() {
  state.stream?.getTracks().forEach((t) => t.stop());
  camLog('Asking for camera… tap Allow if your phone asks.');
  // the permission prompt waits for the person, so only time out inside Claude's preview
  const ask = (c) => (inClaudePreview ? withTimeout(navigator.mediaDevices.getUserMedia(c), 3500) : navigator.mediaDevices.getUserMedia(c));
  let stream;
  try {
    stream = await ask({ video: { facingMode: { ideal: state.facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError' || e.name === 'TimeoutError') throw e;
    camLog('Retrying with basic camera settings…');
    stream = await ask({ video: true, audio: false });
  }
  camLog('Camera connected, starting picture…');
  video.removeAttribute('src');
  state.stream = stream;
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  await video.play().catch(() => {});
  try { await waitForVideo(); } catch {
    throw Object.assign(new Error('The camera connected but sent no picture.'), { name: 'NoFramesError' });
  }
  videoAspect = video.videoWidth / video.videoHeight || 9 / 16;
  personMat.uniforms.flipX.value = $('p-mirror').checked ? 1 : 0;
  state.lastVideoTime = -1;
  personRig.visible = true;
  updatePerson();
}

// iOS sometimes pauses the hidden camera video; any tap resumes it
addEventListener('pointerdown', () => { if (video.paused && (video.srcObject || video.src)) video.play().catch(() => {}); });

// fallback source: a video file
async function useSource({ stream, file }) {
  state.stream?.getTracks().forEach((t) => t.stop());
  state.stream = stream || null;
  if (file) { video.srcObject = null; video.src = URL.createObjectURL(file); video.loop = true; }
  else { video.removeAttribute('src'); video.srcObject = stream; }
  await video.play().catch(() => {});
  await new Promise((r) => (video.videoWidth ? r() : video.addEventListener('loadedmetadata', r, { once: true })));
  videoAspect = video.videoWidth / video.videoHeight;
  $('p-mirror').checked = false;
  personMat.uniforms.flipX.value = 0;
  state.lastVideoTime = -1;
  updatePerson();
}

// ---------------------------------------------------------------- AI segmentation
async function ensureSegmenter() {
  if (state.segmenter || state.segLoading) return;
  state.segLoading = true;
  status('Loading AI cutout…');
  try {
    const { FilesetResolver, ImageSegmenter } = await import(MP_URL);
    const fileset = await FilesetResolver.forVisionTasks(MP_WASM);
    const make = (delegate) => ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MP_MODEL, delegate },
      runningMode: 'VIDEO',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
    state.segmenter = await make('GPU').catch(() => make('CPU'));
    status('');
  } catch (e) {
    console.error(e);
    status('AI cutout failed to load — check your connection', 4000);
  } finally {
    state.segLoading = false;
  }
}

function runSegmentation() {
  const seg = state.segmenter;
  if (!seg || video.readyState < 2 || video.currentTime === state.lastVideoTime) return;
  state.lastVideoTime = video.currentTime;
  seg.segmentForVideo(video, performance.now(), (result) => {
    const mask = result.confidenceMasks?.[0];
    if (!mask) return;
    const w = mask.width, h = mask.height;
    const f = mask.getAsFloat32Array();
    if (!maskBuf || maskBuf.length !== w * h) {
      maskBuf = new Uint8Array(w * h);
      maskTex.dispose();
      maskTex = new THREE.DataTexture(maskBuf, w, h, THREE.RedFormat);
      maskTex.unpackAlignment = 1;
      maskTex.minFilter = maskTex.magFilter = THREE.LinearFilter;
      personMat.uniforms.maskMap.value = maskTex;
    }
    for (let i = 0; i < f.length; i++) maskBuf[i] = f[i] * 255;
    maskTex.needsUpdate = true;
    result.close?.();
  });
}

function setMode(mode) {
  state.mode = mode;
  personMat.uniforms.mode.value = mode === 'chroma' ? 1 : 2;
  document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('chroma-ctrls').classList.toggle('hidden', mode !== 'chroma');
  $('ai-ctrls').classList.toggle('hidden', mode !== 'ai');
  if (mode === 'ai') ensureSegmenter();
}

// sample the camera edges to find the green-screen color
function autoPickKey() {
  if (!video.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 36;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(video, 0, 0, 64, 36);
  const d = x.getImageData(0, 0, 64, 36).data;
  let r = 0, g = 0, b = 0, n = 0;
  const take = (px, py) => { const i = (py * 64 + px) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; };
  for (let py = 0; py < 36; py++) for (let px = 0; px < 64; px++) {
    if (px < 8 || px > 55 || py < 5) take(px, py); // left, right and top border
  }
  const col = new THREE.Color(r / n / 255, g / n / 255, b / n / 255);
  personMat.uniforms.keyColor.value.copy(col);
  $('key-color').value = '#' + col.getHexString();
  status('Key color picked', 1500);
}

// ---------------------------------------------------------------- camera movement
const look = { yaw: 0, pitch: 0 };
const move = { x: 0, z: 0, y: 0 };
const keys = new Set();
let speed = 6;

function resetView() {
  camera.position.set(placement.x, placement.y + 1.6, placement.z + 4);
  look.yaw = 0; look.pitch = -0.08;
  gyroYawOffset = null;
}

// drag to look (mouse or touch outside joystick/UI)
let dragId = null, lastX = 0, lastY = 0;
canvas.addEventListener('pointerdown', (e) => {
  dragId = e.pointerId; lastX = e.clientX; lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== dragId) return;
  const k = isTouch ? 0.005 : 0.004;
  look.yaw -= (e.clientX - lastX) * k;
  if (!state.gyro) look.pitch = THREE.MathUtils.clamp(look.pitch - (e.clientY - lastY) * k, -1.5, 1.5);
  lastX = e.clientX; lastY = e.clientY;
});
const endDrag = (e) => { if (e.pointerId === dragId) dragId = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLInputElement)) keys.add(e.code); });
addEventListener('keyup', (e) => keys.delete(e.code));

// joystick
const joy = $('joystick'), knob = joy.querySelector('.knob');
let joyId = null;
function joyUpdate(e) {
  const r = joy.getBoundingClientRect();
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const max = r.width / 2, len = Math.hypot(dx, dy);
  if (len > max) { dx *= max / len; dy *= max / len; }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  move.x = dx / max; move.z = dy / max;
}
joy.addEventListener('pointerdown', (e) => { joyId = e.pointerId; joy.setPointerCapture(joyId); joyUpdate(e); });
joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) joyUpdate(e); });
const joyEnd = (e) => { if (e.pointerId !== joyId) return; joyId = null; move.x = move.z = 0; knob.style.transform = ''; };
joy.addEventListener('pointerup', joyEnd);
joy.addEventListener('pointercancel', joyEnd);

document.querySelectorAll('.updown button').forEach((b) => {
  const dir = Number(b.dataset.dir);
  b.addEventListener('pointerdown', () => (move.y = dir));
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => (move.y = 0)));
});

// handheld mode: the phone's motion steers the virtual camera
const orient = { alpha: 0, beta: 90, gamma: 0, has: false };
let gyroYawOffset = null;
function onOrient(e) {
  if (e.alpha == null) return;
  orient.alpha = e.alpha; orient.beta = e.beta; orient.gamma = e.gamma; orient.has = true;
}
const zee = new THREE.Vector3(0, 0, 1);
const qTilt = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); // -90° about X
const qTmp = new THREE.Quaternion(), qYaw = new THREE.Quaternion(), eTmp = new THREE.Euler();
function deviceQuaternion(out) {
  const D = THREE.MathUtils.DEG2RAD;
  const screenAngle = (screen.orientation?.angle ?? window.orientation ?? 0) * D;
  eTmp.set(orient.beta * D, orient.alpha * D, -orient.gamma * D, 'YXZ');
  out.setFromEuler(eTmp).multiply(qTilt).multiply(qTmp.setFromAxisAngle(zee, -screenAngle));
  return out;
}

async function toggleGyro() {
  if (!state.gyro) {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const res = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
      if (res !== 'granted') return status('Motion access was denied', 2500);
    }
    if (!('DeviceOrientationEvent' in window)) return status('No motion sensor on this device', 2500);
    addEventListener('deviceorientation', onOrient);
    state.gyro = true;
    gyroYawOffset = null;
    look._gyroBase = look.yaw;
    status('Handheld on — move your phone to look around', 2500);
  } else {
    removeEventListener('deviceorientation', onOrient);
    state.gyro = false;
    eTmp.setFromQuaternion(camera.quaternion, 'YXZ');
    look.yaw = eTmp.y; look.pitch = THREE.MathUtils.clamp(eTmp.x, -1.5, 1.5);
  }
  $('t-gyro').classList.toggle('on', state.gyro);
}

const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
function updateCamera(dt) {
  if (state.gyro && orient.has) {
    const q = deviceQuaternion(new THREE.Quaternion());
    if (gyroYawOffset === null) {
      // first reading: keep looking where we were looking
      eTmp.setFromQuaternion(q, 'YXZ');
      gyroYawOffset = look.yaw - eTmp.y;
    }
    qYaw.setFromAxisAngle(up, gyroYawOffset + look.yaw - look._gyroBase);
    camera.quaternion.copy(qYaw).multiply(q);
  } else {
    camera.rotation.set(look.pitch, look.yaw, 0);
  }

  let mx = move.x, mz = move.z, my = move.y;
  if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if (keys.has('KeyE') || keys.has('Space')) my += 1;
  if (keys.has('KeyQ')) my -= 1;
  const boost = keys.has('ShiftLeft') ? 3 : 1;

  camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  right.crossVectors(fwd, up).normalize();
  const s = speed * boost * dt;
  camera.position.addScaledVector(fwd, -mz * s).addScaledVector(right, mx * s);
  camera.position.y += my * s;
}

// ---------------------------------------------------------------- importing
const gltfLoader = new GLTFLoader();
const objLoader = new OBJLoader();
const fbxLoader = new FBXLoader();

async function importScene(files) {
  files = [...files];
  const main = files.find((f) => /\.(glb|gltf|obj|fbx)$/i.test(f.name));
  if (!main) return status('Pick a .glb, .gltf, .obj or .fbx file', 3000);
  status(`Loading ${main.name}…`);

  // map side files (textures/.bin for .gltf) to blob URLs
  const urls = new Map(files.map((f) => [f.name, URL.createObjectURL(f)]));
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((u) => {
    const name = decodeURIComponent(u.split('/').pop().split('?')[0]);
    return urls.get(name) || u;
  });
  const ext = main.name.split('.').pop().toLowerCase();
  const url = urls.get(main.name);

  try {
    let obj;
    if (ext === 'glb' || ext === 'gltf') { gltfLoader.manager = manager; obj = (await gltfLoader.loadAsync(url)).scene; }
    else if (ext === 'obj') { objLoader.manager = manager; obj = await objLoader.loadAsync(url); }
    else { fbxLoader.manager = manager; obj = await fbxLoader.loadAsync(url); }

    obj.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });

    // auto-fit: center it, sit it on the ground, fix silly scales
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const big = Math.max(size.x, size.y, size.z) || 1;
    if (big > 2000 || big < 2) obj.scale.multiplyScalar(40 / big);
    box.setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    obj.position.x -= center.x; obj.position.z -= center.z; obj.position.y -= box.min.y;

    const wrap = new THREE.Group();
    wrap.add(obj);
    scene.fog = null;
    setLighting('day');
    setEnvironment(wrap);
    resetView();
    status('Scene loaded', 1500);
  } catch (e) {
    console.error(e);
    status('Could not load that file', 3000);
  }
}

async function importSky(file) {
  const url = URL.createObjectURL(file);
  try {
    const tex = /\.hdr$/i.test(file.name)
      ? await new RGBELoader().loadAsync(url)
      : await new THREE.TextureLoader().loadAsync(url);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    if (!/\.hdr$/i.test(file.name)) tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
    scene.environment = tex;
    scene.fog = null;
    status('Sky set', 1500);
  } catch {
    status('Could not load that image', 3000);
  }
}

// ---------------------------------------------------------------- recording / photo
function pickMime() {
  const opts = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return opts.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

let recStart = 0, recTimer = 0;
let micStream = null;
async function toggleRecord() {
  if (state.recording) { state.recording.stop(); return; }
  if (!window.MediaRecorder) return status('Recording is not supported in this browser', 3000);
  const out = canvas.captureStream(30);
  if (!micStream) micStream = await navigator.mediaDevices?.getUserMedia({ audio: true }).catch(() => null);
  micStream?.getAudioTracks().forEach((t) => out.addTrack(t));
  const mimeType = pickMime();
  const rec = new MediaRecorder(out, mimeType ? { mimeType, videoBitsPerSecond: 8_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    clearInterval(recTimer);
    state.recording = null;
    $('t-rec').classList.remove('on');
    $('rec-dot').classList.add('hidden');
    const type = rec.mimeType || 'video/webm';
    const blob = new Blob(chunks, { type });
    const a = $('download');
    a.href = URL.createObjectURL(blob);
    a.download = `ohabbi-${Date.now()}.${type.includes('mp4') ? 'mp4' : 'webm'}`;
    a.classList.remove('hidden');
    setTimeout(() => a.classList.add('hidden'), 15000);
  };
  rec.start(250);
  state.recording = rec;
  $('t-rec').classList.add('on');
  $('rec-dot').classList.remove('hidden');
  recStart = performance.now();
  recTimer = setInterval(() => {
    const s = Math.floor((performance.now() - recStart) / 1000);
    $('rec-time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }, 500);
}

function takePhoto() {
  canvas.toBlob((b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = `ohabbi-${Date.now()}.png`;
    a.click();
  }, 'image/png');
}

// ---------------------------------------------------------------- UI wiring
let statusTimer = 0;
function status(text, ms) {
  const el = $('status');
  clearTimeout(statusTimer);
  el.textContent = text;
  el.classList.toggle('hidden', !text);
  if (ms) statusTimer = setTimeout(() => el.classList.add('hidden'), ms);
}


function cameraHelp(err) {
  const name = err?.name || '';
  if (!window.isSecureContext) return 'The camera only works over https:// or localhost.';
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser has no camera access.';
  if (inClaudePreview) return 'This preview runs inside Claude, which blocks the camera. Open the real site (njb3300-art.github.io/yi), or use a video file below.';
  if (name === 'TimeoutError') return 'The camera did not respond. Close other apps using it and try again, or use a video file.';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return /iPhone|iPad|iPod/.test(navigator.userAgent)
      ? 'Camera is blocked for this site. In Safari tap aA (left of the address) → Website Settings → Camera → Allow, then reload. Also check iPhone Settings → Safari → Camera → Allow.'
      : 'Camera permission was blocked. Click the camera/lock icon by the address bar, allow the camera, then reload.';
  }
  if (name === 'NoFramesError') return 'The camera connected but sent no picture. Close other apps using the camera, then try again (or try the other camera).';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. Try the other camera option, or use a video file.';
  if (name === 'NotReadableError') return 'Another app is using the camera. Close it and try again.';
  return 'Could not start the camera: ' + (name || 'error') + (err?.message ? ' – ' + err.message : '');
}

let pendingMode = 'chroma';
async function openStudio(mode) {
  $('start').classList.add('hidden');
  $('studio').classList.remove('hidden');
  resize();
  setMode(mode);
  try { await loadDefaultScene(); } catch (e) { console.error(e); status('City failed to build: ' + e.message, 10000); }
  if (mode === 'chroma') setTimeout(autoPickKey, 800);
  // watchdog: tell the person if the camera picture is frozen
  if (state.stream) {
    const t0 = video.currentTime;
    setTimeout(() => {
      if (state.stream && video.currentTime === t0) status('Camera picture is frozen. Tap the screen once; if it stays frozen, reload the page.', 6000);
    }, 3000);
  }
}

async function enterStudio(mode) {
  pendingMode = mode;
  $('start-msg').textContent = 'Starting camera…';
  $('start-video').classList.add('hidden');
  $('start-skip').classList.add('hidden');
  state.facing = $('start-facing').value;
  $('p-mirror').checked = state.facing === 'user';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera API');
    await startCamera();
    $('start-msg').textContent = '';
  } catch (e) {
    console.warn('Camera failed', e);
    $('start-msg').textContent = cameraHelp(e);
    $('start-video').classList.remove('hidden');
    $('start-skip').classList.remove('hidden');
    return;
  }
  await openStudio(mode);
}

$('start-video').onclick = () => { startWithFile = true; $('file-video').click(); };
let startWithFile = false;
$('start-skip').onclick = () => { personRig.visible = false; openStudio(pendingMode); };

$('btn-green').onclick = () => enterStudio('chroma');
$('btn-ai').onclick = () => enterStudio('ai');

$('t-scene').onclick = () => $('file-scene').click();
$('t-sky').onclick = () => $('file-sky').click();
$('file-scene').onchange = (e) => { if (e.target.files.length) importScene(e.target.files); e.target.value = ''; };
$('file-sky').onchange = (e) => { if (e.target.files[0]) importSky(e.target.files[0]); e.target.value = ''; };
$('t-gyro').onclick = toggleGyro;
$('t-rec').onclick = toggleRecord;
$('t-photo').onclick = takePhoto;
$('t-settings').onclick = () => $('panel').classList.toggle('hidden');
$('panel-close').onclick = () => $('panel').classList.add('hidden');

document.querySelectorAll('.mode-btn').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
$('key-color').oninput = (e) => personMat.uniforms.keyColor.value.set(e.target.value);
$('key-auto').onclick = autoPickKey;

const bindRange = (id, fn) => { const el = $(id); el.oninput = () => fn(parseFloat(el.value)); };
bindRange('similarity', (v) => (personMat.uniforms.similarity.value = v));
bindRange('smoothness', (v) => (personMat.uniforms.smoothness.value = v));
bindRange('spill', (v) => (personMat.uniforms.spill.value = v));
bindRange('ai-edge', (v) => (personMat.uniforms.aiEdge.value = v));
bindRange('ai-feather', (v) => (personMat.uniforms.aiFeather.value = v));
bindRange('p-bright', (v) => (personMat.uniforms.gain.value = v));
bindRange('p-height', (v) => { placement.height = v; updatePerson(); });
bindRange('p-x', (v) => { placement.x = v; updatePerson(); });
bindRange('p-y', (v) => { placement.y = v; updatePerson(); });
bindRange('p-z', (v) => { placement.z = v; updatePerson(); });
bindRange('p-rot', (v) => { placement.rot = v * THREE.MathUtils.DEG2RAD; });
bindRange('c-fov', (v) => { camera.fov = v; camera.updateProjectionMatrix(); });
bindRange('c-speed', (v) => (speed = v));
$('p-face').onchange = (e) => (placement.face = e.target.checked);
$('p-mirror').onchange = (e) => (personMat.uniforms.flipX.value = e.target.checked ? 1 : 0);
$('p-shadow').onchange = (e) => (blob.visible = e.target.checked);
$('c-reset').onclick = resetView;
$('use-video').onclick = () => $('file-video').click();
$('file-video').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  await useSource({ file: f });
  personRig.visible = true;
  if (startWithFile) { startWithFile = false; await openStudio(pendingMode); }
  else if (state.mode === 'chroma') setTimeout(autoPickKey, 500);
};
$('use-camera').onclick = async () => { try { await startCamera(); } catch { status('Camera is not available here', 2500); } };
$('scene-default').onclick = () => loadDefaultScene();
$('show-preview').onclick = () => video.classList.toggle('preview');
$('c-flip').onclick = async () => {
  state.facing = state.facing === 'user' ? 'environment' : 'user';
  $('p-mirror').checked = state.facing === 'user';
  try { await startCamera(); } catch { status('Could not switch camera', 2500); }
};

// ---------------------------------------------------------------- loop
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (state.mode === 'ai') runSegmentation();
  updateCamera(dt);
  sun.target.position.set(camera.position.x, 0, camera.position.z);
  sun.position.copy(sun.target.position).add(SUN_OFFSET);

  // turn the cutout toward the camera (around the vertical axis only)
  if (placement.face) {
    const dx = camera.position.x - personRig.position.x;
    const dz = camera.position.z - personRig.position.z;
    person.rotation.y = Math.atan2(dx, dz) + placement.rot;
  } else {
    person.rotation.y = placement.rot;
  }

  if ((lampTick++ & 15) === 0) updateLampLights();
  composer.render();
});

resize();
window.__ohabbiReady = true;
