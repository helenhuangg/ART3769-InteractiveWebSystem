const videoElement = document.querySelector(".input-video");
const canvasElement = document.querySelector(".output-canvas");
const canvasCtx = canvasElement ? canvasElement.getContext("2d") : null;
const metricsEl = document.querySelector("#metrics");
const heroTextEl = document.querySelector("#hero-text");
const heroTextWrapEl = document.getElementById("hero-text-wrap");
const rippleTurbulenceEl = document.getElementById("hero-ripple-turbulence");
const typeButtonEl = document.querySelector("#type-button");
const typeTabEl = document.querySelector("#type-tab");
const typeInputEl = document.querySelector("#type-input");

const gesture = {
  weight: 0,
  scale: 1,
  stretch: 0,
};

/** Sine wave on EXPO (variable font): Space/1 when not typing, or right thumb+ring pinch. */
let sineAnimActive = false;
/** Vertical translate wave on split chars (right thumb+middle or 2). Independent from sine EXPO. */
let waveAnimActive = false;
/** Kinetic workshop–style jitter + rotate per .char (thumb+pinky or 3); same DOM text as EXPO/scale. */
let kineticAnimActive = false;
/** Left thumb + middle: SVG turbulence + displacement on .hero-text-wrap (“adjustment layer”). */
let rippleDisplaceActive = false;
/** Left thumb + ring: each .char opacity snaps ~0 or ~1 at random every frame (CRT-style flicker). */
let charFlickerActive = false;
let frameCount = 0;
/** Average EXPO from sine or uniform hand mapping */
let displayAvgExpo = 0;
/** 0–3: Exposure → GT Era VF → Irregardless → Gimlet (from mic level). */
let soundFontBand = 0;

const FONT_STACK_FROM_SOUND = [
  '"Exposure Trial", Inter, system-ui, sans-serif',
  '"GT Era Trial VF", "Exposure Trial", Inter, system-ui, sans-serif',
  '"Irregardless Demo", Inter, system-ui, sans-serif',
  '"Gimlet Sans Variable", Inter, system-ui, sans-serif',
];

const FINGER_TOGGLE_COOLDOWN_MS = 700;
let lastFingerToggleMs = 0;
let wasIndexOverTypeButton = false;

/** Shared pinch distance (normalized) for middle / ring gesture discrimination. */
const PINCH_TOGGLE_DISTANCE = 0.14;
const SINE_TOGGLE_COOLDOWN_MS = 900;
let lastSineToggleGestureMs = 0;
let wasAnyThumbRingPinchSine = false;

/** Right thumb + middle → text wave (strict: middle closest to thumb among fingertips). */
const WAVE_TOGGLE_COOLDOWN_MS = 900;
let lastWaveToggleGestureMs = 0;
let wasAnyThumbMiddlePinchWave = false;

/** Thumb + pinky → kinetic glyph motion (strict: pinky closest among fingertips). */
const KINETIC_TOGGLE_COOLDOWN_MS = 900;
let lastKineticToggleGestureMs = 0;
let wasAnyThumbPinkyPinchKinetic = false;

const RIPPLE_TOGGLE_COOLDOWN_MS = 900;
let lastRippleToggleGestureMs = 0;
let wasAnyThumbMiddlePinchRippleLeft = false;

const FLICKER_TOGGLE_COOLDOWN_MS = 900;
let lastFlickerToggleGestureMs = 0;
let wasAnyThumbRingPinchFlickerLeft = false;

const RESET_ANIMATIONS_TOGGLE_COOLDOWN_MS = 900;
let lastResetAnimationsGestureMs = 0;
let wasAnyThumbPinkyPinchResetLeft = false;

/** Bridges to sine-p5.js (p5 sin/map over .char). */
window.__vtGetSineActive = () => sineAnimActive;
window.__vtGetWaveActive = () => waveAnimActive;
window.__vtGetKineticActive = () => kineticAnimActive;
window.__vtGetGestureWeight = () => gesture.weight;

function stretchFromInterHandRaw(raw) {
  const NEAR = 0.12;
  const COMFORT = 0.36;
  const FAR = 0.9;
  const NEUTRAL = 0.25;
  const MAX_EXTRA = 1.55;
  if (raw <= NEAR) {
    return 0;
  }
  if (raw <= COMFORT) {
    return NEUTRAL * ((raw - NEAR) / (COMFORT - NEAR));
  }
  return NEUTRAL + MAX_EXTRA * clamp((raw - COMFORT) / (FAR - COMFORT), 0, 1);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function localInSoundBand(micN, band) {
  const lo = band * 0.25;
  if (band === 0) {
    return clamp(micN / 0.25, 0, 1);
  }
  return clamp((micN - lo) / 0.25, 0, 1);
}

function applyHeroFontStackFromSound() {
  if (!heroTextEl) {
    return;
  }
  const micN = typeof window.__vtMicNorm === "number" ? window.__vtMicNorm : 0;
  const band = typeof window.__vtSoundFontBand === "number" ? window.__vtSoundFontBand : 0;
  const tLocal = localInSoundBand(micN, band);
  heroTextEl.style.fontFamily = FONT_STACK_FROM_SOUND[band] ?? FONT_STACK_FROM_SOUND[0];

  const chars = heroTextEl.querySelectorAll(".char");
  if (chars.length > 0) {
    heroTextEl.style.removeProperty("font-variation-settings");
    heroTextEl.style.removeProperty("font-weight");
    return;
  }

  if (band === 0) {
    heroTextEl.style.fontVariationSettings = `"EXPO" ${displayAvgExpo.toFixed(1)}`;
    heroTextEl.style.removeProperty("font-weight");
  } else if (band === 1) {
    const w = Math.round(280 + tLocal * 620 + gesture.weight * 80);
    heroTextEl.style.fontVariationSettings = `"wght" ${clamp(w, 200, 950)}`;
    heroTextEl.style.removeProperty("font-weight");
  } else if (band === 2) {
    heroTextEl.style.removeProperty("font-variation-settings");
    const fw = Math.round(320 + tLocal * 520 + gesture.weight * 60);
    heroTextEl.style.fontWeight = String(clamp(fw, 300, 900));
  } else {
    const w = Math.round(260 + tLocal * 640 + gesture.weight * 80);
    heroTextEl.style.fontVariationSettings = `"wght" ${clamp(w, 200, 950)}`;
    heroTextEl.style.removeProperty("font-weight");
  }
}

function distance2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Landmarks for the person's right hand only (MediaPipe `handedness` label "Right").
 * If only one hand is tracked and labels are missing, use that hand (typical selfie case).
 */
function getPersonRightHandLandmarks(results) {
  const list = results.multiHandLandmarks;
  const handed = results.multiHandedness;
  if (!list?.length) {
    return null;
  }
  if (handed?.length === list.length) {
    for (let i = 0; i < list.length; i++) {
      if (handed[i]?.label === "Right") {
        return list[i];
      }
    }
    return null;
  }
  if (list.length === 1) {
    return list[0];
  }
  return null;
}

/**
 * Person's left hand (label "Left"). Single hand without labels → that hand (selfie).
 */
function getPersonLeftHandLandmarks(results) {
  const list = results.multiHandLandmarks;
  const handed = results.multiHandedness;
  if (!list?.length) {
    return null;
  }
  if (handed?.length === list.length) {
    for (let i = 0; i < list.length; i++) {
      if (handed[i]?.label === "Left") {
        return list[i];
      }
    }
    return null;
  }
  if (list.length === 1) {
    return list[0];
  }
  return null;
}

/** Right-hand scale / height: thumb–index distance → ~0.6–2.2 after clamp. */
function pinchDistanceRaw(landmarks) {
  if (!landmarks?.[4] || !landmarks?.[8]) {
    return null;
  }
  return distance2D(landmarks[4], landmarks[8]) * 6;
}

/**
 * Left thumb–index: tighter pinch → higher weight (more intuitive than “spread = max”).
 * `d` is normalized ~0.02 (crushed) … ~0.22 (open). Full weight from a normal pinch, not only micro-gaps.
 */
function weightFromLeftThumbIndex(landmarks) {
  if (!landmarks?.[4] || !landmarks?.[8]) {
    return null;
  }
  const d = distance2D(landmarks[4], landmarks[8]);
  const D_WEIGHT_FULL = 0.078;
  const D_WEIGHT_ZERO = 0.2;
  return clamp(1 - (d - D_WEIGHT_FULL) / (D_WEIGHT_ZERO - D_WEIGHT_FULL), 0, 1);
}

/**
 * Left / right hand landmark arrays for split control: left pinch → weight (EXPO),
 * right pinch → scale (“height”). Unlabeled two-hand → [0]=left, [1]=right; one hand unlabeled → left only.
 */
function getLeftRightLandmarksForSplitPinch(results) {
  const list = results.multiHandLandmarks;
  if (!list?.length) {
    return { left: null, right: null };
  }
  const handed = results.multiHandedness;
  let left = null;
  let right = null;
  if (handed?.length === list.length) {
    for (let i = 0; i < list.length; i++) {
      if (handed[i]?.label === "Left") {
        left = list[i];
      }
      if (handed[i]?.label === "Right") {
        right = list[i];
      }
    }
  }
  if (left == null && right == null) {
    if (list.length >= 2) {
      left = list[0];
      right = list[1];
    } else if (list.length === 1) {
      left = list[0];
    }
  }
  return { left, right };
}

/** Pair of hands for inter-index stretch: prefers Left+Right labels, else first two tracked. */
function getStretchHandPairLandmarks(results) {
  const list = results.multiHandLandmarks;
  if (!list?.length) {
    return [null, null];
  }
  const handed = results.multiHandedness;
  if (handed?.length === list.length) {
    let leftLm = null;
    let rightLm = null;
    for (let i = 0; i < list.length; i++) {
      if (handed[i]?.label === "Left") {
        leftLm = list[i];
      }
      if (handed[i]?.label === "Right") {
        rightLm = list[i];
      }
    }
    if (leftLm && rightLm) {
      return [leftLm, rightLm];
    }
  }
  if (list.length >= 2) {
    return [list[0], list[1]];
  }
  return [null, null];
}

/** Left pinch → weight (EXPO); right pinch → scale (vertical / overall size); index spread → stretch. */
function updateGestureWeightScaleStretch(results) {
  const list = results.multiHandLandmarks;
  if (!list?.length) {
    gesture.weight = 0;
    gesture.scale = 1;
    gesture.stretch = 0;
    return;
  }
  const { left, right } = getLeftRightLandmarksForSplitPinch(results);
  const wL = weightFromLeftThumbIndex(left);
  const rawR = pinchDistanceRaw(right);

  if (wL != null && rawR != null) {
    gesture.weight = wL;
    gesture.scale = clamp(rawR, 0.6, 2.2);
  } else if (wL != null) {
    gesture.weight = wL;
    gesture.scale = 1;
  } else if (rawR != null) {
    gesture.weight = 0;
    gesture.scale = clamp(rawR, 0.6, 2.2);
  } else {
    gesture.weight = 0;
    gesture.scale = 1;
  }

  const [ha, hb] = getStretchHandPairLandmarks(results);
  if (ha?.[8] && hb?.[8]) {
    gesture.stretch = stretchFromInterHandRaw(distance2D(ha[8], hb[8]));
  } else {
    gesture.stretch = 0;
  }
}

/** If Splitting yields no .char nodes, build spans manually so ANIM sine + EXPO still apply. */
function ensureCharSpansFallback() {
  if (!heroTextEl) {
    return;
  }
  if (heroTextEl.querySelectorAll(".char").length > 0) {
    return;
  }
  const text = heroTextEl.textContent || "";
  if (text.length === 0) {
    return;
  }
  heroTextEl.textContent = "";
  for (const ch of text) {
    const span = document.createElement("span");
    span.className = "char";
    span.textContent = ch;
    span.setAttribute("aria-hidden", "true");
    heroTextEl.appendChild(span);
  }
}

function resplitHeroText() {
  if (!heroTextEl || !typeInputEl) {
    return;
  }
  const raw = typeInputEl.value.trim();
  heroTextEl.removeAttribute("data-splitting");
  heroTextEl.classList.remove("splitting");
  heroTextEl.textContent = raw || "\u00a0";
  if (typeof Splitting !== "undefined") {
    try {
      Splitting({ target: heroTextEl, by: "chars" });
    } catch (_) {
      /* fall through to manual spans */
    }
  }
  ensureCharSpansFallback();
  if (!sineAnimActive && !waveAnimActive && !kineticAnimActive) {
    applyUniformHandExpo();
  } else if ((waveAnimActive || kineticAnimActive) && !sineAnimActive) {
    applyUniformHandExpo({ clearTransform: false });
  }
}

function applyUniformHandExpo(options = {}) {
  const clearTransform = options.clearTransform !== false;
  if (!heroTextEl) {
    return;
  }
  const band = typeof window.__vtSoundFontBand === "number" ? window.__vtSoundFontBand : 0;
  const micN = typeof window.__vtGetMicVolumeNorm === "function" ? window.__vtGetMicVolumeNorm() : 0;
  const tLocal = localInSoundBand(micN, band);
  const chars = heroTextEl.querySelectorAll(".char");

  if (band === 0) {
    const ex = -100 + gesture.weight * 200;
    displayAvgExpo = ex;
    chars.forEach((charEl) => {
      charEl.style.fontVariationSettings = `"EXPO" ${ex.toFixed(1)}`;
      charEl.style.removeProperty("font-weight");
      charEl.style.removeProperty("opacity");
      if (clearTransform) {
        charEl.style.removeProperty("transform");
      }
    });
    return;
  }

  if (band === 1) {
    const wght = Math.round(280 + tLocal * 620 + gesture.weight * 80);
    displayAvgExpo = clamp(((wght - 400) / 500) * 100, -100, 100);
    const wClamped = clamp(wght, 200, 950);
    chars.forEach((charEl) => {
      charEl.style.fontVariationSettings = `"wght" ${wClamped}`;
      charEl.style.removeProperty("font-weight");
      charEl.style.removeProperty("opacity");
      if (clearTransform) {
        charEl.style.removeProperty("transform");
      }
    });
    return;
  }

  if (band === 2) {
    const fw = Math.round(320 + tLocal * 520 + gesture.weight * 60);
    displayAvgExpo = clamp(((fw - 560) / 360) * 100, -100, 100);
    const fwClamped = clamp(fw, 300, 900);
    chars.forEach((charEl) => {
      charEl.style.removeProperty("font-variation-settings");
      charEl.style.fontWeight = String(fwClamped);
      charEl.style.removeProperty("opacity");
      if (clearTransform) {
        charEl.style.removeProperty("transform");
      }
    });
    return;
  }

  const wght = Math.round(260 + tLocal * 640 + gesture.weight * 80);
  displayAvgExpo = clamp(((wght - 400) / 500) * 100, -100, 100);
  const wClamped = clamp(wght, 200, 950);
  chars.forEach((charEl) => {
    charEl.style.fontVariationSettings = `"wght" ${wClamped}`;
    charEl.style.removeProperty("font-weight");
    charEl.style.removeProperty("opacity");
    if (clearTransform) {
      charEl.style.removeProperty("transform");
    }
  });
}

/**
 * Same #hero-text / .char as variable font + hand scale: ring = vertical wave;
 * pinky = Kinetic Type Shop drawLetterShape math (sin/cos * 10, rotate 0.01/step) per glyph index.
 */
function composeGlyphMotion() {
  if (!heroTextEl) {
    return;
  }
  const chars = heroTextEl.querySelectorAll(".char");
  if (chars.length === 0) {
    return;
  }

  const t = frameCount;
  const waveT = 0.05 * t;
  const ampY = 8 + gesture.weight * 22;
  const kinAmp = 10 * (0.75 + gesture.weight * 0.25);

  chars.forEach((charEl, index) => {
    let tx = 0;
    let ty = 0;
    let rot = 0;

    if (waveAnimActive) {
      ty += Math.sin(waveT + index * 0.62) * ampY;
    }
    if (kineticAnimActive) {
      tx += Math.sin((t + index) * 0.11) * kinAmp;
      ty += Math.cos((t + index) * 0.012) * kinAmp;
      rot += (t + index) * 0.01;
    }

    charEl.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${rot.toFixed(4)}rad)`;
  });
}

function setTypeTabOpen(isOpen) {
  if (!typeTabEl || !typeButtonEl) {
    return;
  }
  typeTabEl.classList.toggle("is-open", isOpen);
  typeTabEl.setAttribute("aria-hidden", isOpen ? "false" : "true");
  typeButtonEl.setAttribute("aria-pressed", isOpen ? "true" : "false");
  if (isOpen && typeInputEl) {
    typeInputEl.focus();
    typeInputEl.select();
  } else if (!isOpen && typeInputEl) {
    typeInputEl.blur();
  }
}

function toggleTypeTab() {
  if (!typeTabEl) {
    return;
  }
  const isOpen = typeTabEl.classList.contains("is-open");
  setTypeTabOpen(!isOpen);
}

/** Right-hand index fingertip (landmark 8) hits #type-button — edge trigger + cooldown. */
function maybeIndexFingerToggleTypeButton(results) {
  if (!typeButtonEl || document.activeElement === typeInputEl) {
    return;
  }

  const rh = getPersonRightHandLandmarks(results);
  let overButton = false;

  if (rh?.[8]) {
    const tip = rh[8];
    const x = (1 - tip.x) * window.innerWidth;
    const y = tip.y * window.innerHeight;
    if (x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight) {
      const el = document.elementFromPoint(x, y);
      if (el && (el.id === "type-button" || el.closest("#type-button"))) {
        overButton = true;
      }
    }
  }

  const now = performance.now();
  if (
    overButton &&
    !wasIndexOverTypeButton &&
    now - lastFingerToggleMs > FINGER_TOGGLE_COOLDOWN_MS
  ) {
    toggleTypeTab();
    lastFingerToggleMs = now;
  }
  wasIndexOverTypeButton = overButton;
}

/** True only if thumb is clearly pinching the middle finger, not index/ring/pinky. */
function isThumbMiddlePinchStrict(landmarks) {
  const thumb = landmarks?.[4];
  const mid = landmarks?.[12];
  if (!thumb || !mid) {
    return false;
  }
  const dTM = distance2D(thumb, mid);
  if (dTM >= PINCH_TOGGLE_DISTANCE) {
    return false;
  }
  for (const id of [8, 16, 20]) {
    const tip = landmarks[id];
    if (!tip) {
      continue;
    }
    if (distance2D(thumb, tip) <= dTM) {
      return false;
    }
  }
  return true;
}

function maybeThumbRingToggleSineFromResults(results) {
  const rh = getPersonRightHandLandmarks(results);
  if (!rh) {
    wasAnyThumbRingPinchSine = false;
    return;
  }

  const anyPinch = isThumbRingPinchStrict(rh);

  const now = performance.now();
  if (
    anyPinch &&
    !wasAnyThumbRingPinchSine &&
    now - lastSineToggleGestureMs > SINE_TOGGLE_COOLDOWN_MS
  ) {
    sineAnimActive = !sineAnimActive;
    lastSineToggleGestureMs = now;
  }
  wasAnyThumbRingPinchSine = anyPinch;
}

/** True only if thumb is clearly pinching the ring finger. */
function isThumbRingPinchStrict(landmarks) {
  const thumb = landmarks?.[4];
  const ring = landmarks?.[16];
  if (!thumb || !ring) {
    return false;
  }
  const dTR = distance2D(thumb, ring);
  if (dTR >= PINCH_TOGGLE_DISTANCE) {
    return false;
  }
  for (const id of [8, 12, 20]) {
    const tip = landmarks[id];
    if (!tip) {
      continue;
    }
    if (distance2D(thumb, tip) <= dTR) {
      return false;
    }
  }
  return true;
}

function maybeThumbMiddleToggleWaveFromResults(results) {
  const rh = getPersonRightHandLandmarks(results);
  if (!rh) {
    wasAnyThumbMiddlePinchWave = false;
    return;
  }

  const anyPinch = isThumbMiddlePinchStrict(rh);

  const now = performance.now();
  if (
    anyPinch &&
    !wasAnyThumbMiddlePinchWave &&
    now - lastWaveToggleGestureMs > WAVE_TOGGLE_COOLDOWN_MS
  ) {
    waveAnimActive = !waveAnimActive;
    lastWaveToggleGestureMs = now;
  }
  wasAnyThumbMiddlePinchWave = anyPinch;
}

/** True only if thumb is clearly pinching the pinky. MediaPipe: thumb tip 4, pinky tip 20. */
function isThumbPinkyPinchStrict(landmarks) {
  const thumb = landmarks?.[4];
  const pinky = landmarks?.[20];
  if (!thumb || !pinky) {
    return false;
  }
  const dTP = distance2D(thumb, pinky);
  if (dTP >= PINCH_TOGGLE_DISTANCE) {
    return false;
  }
  for (const id of [8, 12, 16]) {
    const tip = landmarks[id];
    if (!tip) {
      continue;
    }
    if (distance2D(thumb, tip) <= dTP) {
      return false;
    }
  }
  return true;
}

function maybeThumbPinkyToggleKineticFromResults(results) {
  const rh = getPersonRightHandLandmarks(results);
  if (!rh) {
    wasAnyThumbPinkyPinchKinetic = false;
    return;
  }

  const anyPinch = isThumbPinkyPinchStrict(rh);

  const now = performance.now();
  if (
    anyPinch &&
    !wasAnyThumbPinkyPinchKinetic &&
    now - lastKineticToggleGestureMs > KINETIC_TOGGLE_COOLDOWN_MS
  ) {
    kineticAnimActive = !kineticAnimActive;
    lastKineticToggleGestureMs = now;
  }
  wasAnyThumbPinkyPinchKinetic = anyPinch;
}

function maybeThumbMiddleToggleRippleLeftFromResults(results) {
  const lh = getPersonLeftHandLandmarks(results);
  if (!lh) {
    wasAnyThumbMiddlePinchRippleLeft = false;
    return;
  }

  const anyPinch = isThumbMiddlePinchStrict(lh);

  const now = performance.now();
  if (
    anyPinch &&
    !wasAnyThumbMiddlePinchRippleLeft &&
    now - lastRippleToggleGestureMs > RIPPLE_TOGGLE_COOLDOWN_MS
  ) {
    rippleDisplaceActive = !rippleDisplaceActive;
    lastRippleToggleGestureMs = now;
  }
  wasAnyThumbMiddlePinchRippleLeft = anyPinch;
}

function maybeThumbRingToggleCharFlickerLeftFromResults(results) {
  const lh = getPersonLeftHandLandmarks(results);
  if (!lh) {
    wasAnyThumbRingPinchFlickerLeft = false;
    return;
  }

  const anyPinch = isThumbRingPinchStrict(lh);

  const now = performance.now();
  if (
    anyPinch &&
    !wasAnyThumbRingPinchFlickerLeft &&
    now - lastFlickerToggleGestureMs > FLICKER_TOGGLE_COOLDOWN_MS
  ) {
    charFlickerActive = !charFlickerActive;
    lastFlickerToggleGestureMs = now;
  }
  wasAnyThumbRingPinchFlickerLeft = anyPinch;
}

function clearHeroCharAnimationStyles() {
  if (!heroTextEl) {
    return;
  }
  heroTextEl.querySelectorAll(".char").forEach((el) => {
    el.style.removeProperty("transform");
    el.style.removeProperty("opacity");
  });
}

/** Disable sine, wave, kinetic, ripple, flicker; strip leftover transforms/opacity on glyphs. */
function resetAllHeroAnimations() {
  sineAnimActive = false;
  waveAnimActive = false;
  kineticAnimActive = false;
  rippleDisplaceActive = false;
  charFlickerActive = false;
  clearHeroCharAnimationStyles();
  if (heroTextEl) {
    heroTextEl.classList.remove("glyph-motion");
  }
  applyUniformHandExpo();
}

/** Left thumb + pinky (strict pinch): all animation modes off; clear transforms/opacity on glyphs. */
function maybeThumbPinkyResetAnimationsLeftFromResults(results) {
  const lh = getPersonLeftHandLandmarks(results);
  if (!lh) {
    wasAnyThumbPinkyPinchResetLeft = false;
    return;
  }

  const anyPinch = isThumbPinkyPinchStrict(lh);
  const now = performance.now();
  if (
    anyPinch &&
    !wasAnyThumbPinkyPinchResetLeft &&
    now - lastResetAnimationsGestureMs > RESET_ANIMATIONS_TOGGLE_COOLDOWN_MS
  ) {
    resetAllHeroAnimations();
    lastResetAnimationsGestureMs = now;
  }
  wasAnyThumbPinkyPinchResetLeft = anyPinch;
}

function resizeHandCanvas() {
  if (!canvasElement) {
    return;
  }
  canvasElement.width = window.innerWidth;
  canvasElement.height = window.innerHeight;
}

function drawLandmarkDot(x, y) {
  if (!canvasCtx) {
    return;
  }
  const radius = 3;
  canvasCtx.beginPath();
  canvasCtx.arc(x, y, radius, 0, Math.PI * 2);
  canvasCtx.fillStyle = "#3cff3c";
  canvasCtx.fill();
}

function onHandResults(results) {
  if (!canvasCtx || !canvasElement) {
    return;
  }
  canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
  canvasCtx.fillStyle = "#000";
  canvasCtx.fillRect(0, 0, canvasElement.width, canvasElement.height);

  if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
    wasIndexOverTypeButton = false;
    wasAnyThumbRingPinchSine = false;
    wasAnyThumbMiddlePinchRippleLeft = false;
    wasAnyThumbRingPinchFlickerLeft = false;
    wasAnyThumbPinkyPinchResetLeft = false;
    wasAnyThumbMiddlePinchWave = false;
    wasAnyThumbPinkyPinchKinetic = false;
    gesture.weight = 0;
    gesture.scale = 1;
    gesture.stretch = 0;
    return;
  }

  for (const landmarks of results.multiHandLandmarks) {
    for (const lm of landmarks) {
      const x = (1 - lm.x) * canvasElement.width;
      const y = lm.y * canvasElement.height;
      drawLandmarkDot(x, y);
    }
  }

  updateGestureWeightScaleStretch(results);

  maybeThumbRingToggleSineFromResults(results);
  maybeThumbMiddleToggleRippleLeftFromResults(results);
  maybeThumbRingToggleCharFlickerLeftFromResults(results);
  maybeThumbPinkyResetAnimationsLeftFromResults(results);
  maybeThumbMiddleToggleWaveFromResults(results);
  maybeThumbPinkyToggleKineticFromResults(results);
  maybeIndexFingerToggleTypeButton(results);
}

async function initHandTracking() {
  if (!videoElement || !canvasElement || typeof Hands === "undefined" || typeof Camera === "undefined") {
    return;
  }
  resizeHandCanvas();

  if (typeof window.__vtSmileCaptureInit === "function") {
    try {
      await window.__vtSmileCaptureInit();
    } catch (e) {
      console.warn("[variable-typography] smile capture init:", e);
    }
  }

  const hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
  });
  hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 0,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  hands.onResults(onHandResults);

  const camera = new Camera(videoElement, {
    onFrame: async () => {
      if (typeof window.__vtSmileCaptureSend === "function") {
        await window.__vtSmileCaptureSend(videoElement);
      }
      await hands.send({ image: videoElement });
    },
    width: 960,
    height: 540,
  });

  try {
    await camera.start();
    if (typeof window.__vtStartMicFont === "function") {
      window.__vtStartMicFont().catch((err) => console.warn("[mic-font] after camera:", err));
    }
  } catch (error) {
    console.error(error);
  }
}

function updateTextVisuals() {
  if (!heroTextEl) {
    return;
  }
  applyHeroFontStackFromSound();
  const hasChars = heroTextEl.querySelectorAll(".char").length > 0;
  const scale = gesture.scale;
  const stretch = clamp(gesture.stretch, 0, 2.2);

  const uniformScale = 0.7 + scale * 0.55;
  const stretchXFactor = 1 + stretch * 0.35;
  const xScale = uniformScale * stretchXFactor;
  const yScale = uniformScale;
  const tracking = clamp((stretch - 0.2) * 36, -1, 22);

  const wrappedMaxWidthPx = (window.innerWidth * 0.9) / Math.max(xScale, 0.01);
  heroTextEl.style.transform = `scale(${xScale.toFixed(3)}, ${yScale.toFixed(3)})`;
  heroTextEl.style.maxWidth = `${wrappedMaxWidthPx.toFixed(1)}px`;
  heroTextEl.style.letterSpacing = `${tracking.toFixed(2)}px`;
  if (soundFontBand !== 2 || hasChars) {
    heroTextEl.style.removeProperty("font-weight");
  }
  heroTextEl.style.color = "#fff";

  if (hasChars) {
    heroTextEl.style.removeProperty("font-variation-settings");
  }

  const glow =
    waveAnimActive || kineticAnimActive || sineAnimActive
      ? 0.35 + 0.25 * Math.sin(frameCount * 0.04)
      : 0;
  heroTextEl.style.textShadow = `0 0 ${Math.round(10 + glow * 35)}px rgba(255,255,255,${
    0.08 + glow * 0.15
  })`;

  if (heroTextWrapEl) {
    heroTextWrapEl.classList.toggle("is-ripple-on", rippleDisplaceActive);
  }
}

function updateRippleFilterAnimation() {
  if (!rippleDisplaceActive || !rippleTurbulenceEl) {
    return;
  }
  const t = frameCount * 0.055;
  const bf0 = 0.005 + 0.004 * (0.5 + 0.5 * Math.sin(t));
  const bf1 = 0.006 + 0.005 * (0.5 + 0.5 * Math.sin(t * 1.07 + 0.4));
  rippleTurbulenceEl.setAttribute("baseFrequency", `${bf0.toFixed(5)} ${bf1.toFixed(5)}`);
}

/** Random full-off / full-on per glyph each frame (runs after sine so it can override sine opacity). */
function applyCharFlickerOpacity() {
  if (!heroTextEl) {
    return;
  }
  const chars = heroTextEl.querySelectorAll(".char");
  if (chars.length === 0) {
    return;
  }
  if (charFlickerActive) {
    chars.forEach((el) => {
      el.style.opacity = Math.random() < 0.5 ? "0" : "1";
    });
  } else if (!sineAnimActive) {
    chars.forEach((el) => el.style.removeProperty("opacity"));
  }
}

function updateGlyphMotionClass() {
  if (heroTextEl) {
    heroTextEl.classList.toggle("glyph-motion", waveAnimActive || kineticAnimActive);
  }
}

function updateMetrics() {
  if (!metricsEl) {
    return;
  }
  metricsEl.textContent =
    `WEIGHT ${gesture.weight.toFixed(2)}   SCALE ${gesture.scale.toFixed(2)}   STRETCH ${gesture.stretch.toFixed(2)}`;
}

function tick() {
  try {
    if (typeof window.__vtMicAnalyserStep === "function") {
      window.__vtMicAnalyserStep();
    }
    const micN = typeof window.__vtGetMicVolumeNorm === "function" ? window.__vtGetMicVolumeNorm() : 0;
    window.__vtMicNorm = micN;
    soundFontBand = micN < 0.25 ? 0 : micN < 0.5 ? 1 : micN < 0.75 ? 2 : 3;
    window.__vtSoundFontBand = soundFontBand;

    updateGlyphMotionClass();

    if (heroTextEl) {
      if (sineAnimActive) {
        if (window.__vtP5RedrawSine) {
          window.__vtP5RedrawSine();
        }
        if (typeof window.__vtDisplayAvgExpo === "number") {
          displayAvgExpo = window.__vtDisplayAvgExpo;
        }
      } else if (!waveAnimActive && !kineticAnimActive) {
        applyUniformHandExpo();
      } else if ((waveAnimActive || kineticAnimActive) && !sineAnimActive) {
        applyUniformHandExpo({ clearTransform: false });
      }

      if (waveAnimActive || kineticAnimActive) {
        composeGlyphMotion();
      }
    }

    frameCount += 1;
    updateRippleFilterAnimation();
    updateTextVisuals();
    applyCharFlickerOpacity();
    updateMetrics();
  } catch (err) {
    console.error("[variable-typography]", err);
  }
  requestAnimationFrame(tick);
}

window.__toggleSineAnim = () => {
  sineAnimActive = !sineAnimActive;
};

function shouldIgnoreSineHotkey() {
  const el = document.activeElement;
  if (el === typeInputEl) {
    return true;
  }
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) {
    return true;
  }
  return false;
}

function onSineToggleKeydown(event) {
  if (event.repeat) {
    return;
  }
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }
  const isSpace = event.code === "Space" || event.key === " ";
  const isDigit1 = event.code === "Digit1" || event.key === "1" || event.code === "Numpad1";
  const isDigit2 = event.code === "Digit2" || event.key === "2" || event.code === "Numpad2";
  const isDigit3 = event.code === "Digit3" || event.key === "3" || event.code === "Numpad3";
  const isDigit4 = event.code === "Digit4" || event.key === "4" || event.code === "Numpad4";
  const isDigit5 = event.code === "Digit5" || event.key === "5" || event.code === "Numpad5";
  if (!isSpace && !isDigit1 && !isDigit2 && !isDigit3 && !isDigit4 && !isDigit5) {
    return;
  }
  if (shouldIgnoreSineHotkey()) {
    return;
  }
  event.preventDefault();
  if (isDigit2) {
    waveAnimActive = !waveAnimActive;
    return;
  }
  if (isDigit3) {
    kineticAnimActive = !kineticAnimActive;
    return;
  }
  if (isDigit4) {
    rippleDisplaceActive = !rippleDisplaceActive;
    return;
  }
  if (isDigit5) {
    charFlickerActive = !charFlickerActive;
    return;
  }
  sineAnimActive = !sineAnimActive;
}

window.addEventListener("keydown", onSineToggleKeydown, true);

window.addEventListener("resize", () => {
  resizeHandCanvas();
  updateTextVisuals();
  updateGlyphMotionClass();
  updateMetrics();
});

window.__toggleTypeTab = toggleTypeTab;
if (typeButtonEl) {
  typeButtonEl.addEventListener("click", toggleTypeTab);
}
document.addEventListener(
  "pointerdown",
  (event) => {
    if (!typeTabEl?.classList.contains("is-open")) {
      return;
    }
    const t = event.target;
    if (typeTabEl.contains(t) || typeButtonEl?.contains(t)) {
      return;
    }
    setTypeTabOpen(false);
  },
  true
);
if (typeInputEl && heroTextEl) {
  typeInputEl.addEventListener("input", () => {
    resplitHeroText();
    updateTextVisuals();
    updateMetrics();
  });
}

resplitHeroText();
updateTextVisuals();
updateGlyphMotionClass();
updateMetrics();
requestAnimationFrame(tick);
initHandTracking();
