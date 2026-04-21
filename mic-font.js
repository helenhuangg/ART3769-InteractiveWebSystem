/*!
 * Mic RMS → smoothed 0–1 for sound-driven font progression (Web Audio).
 *
 * Critical: new AudioContext() is often "suspended" until resume() runs *after* it exists.
 * We also start the graph after camera/mic permission where possible.
 */
(function () {
  let audioCtx = null;
  let analyser = null;
  let stream = null;
  let timeData = null;
  let smoothNorm = 0;
  /** @type {Promise<void> | null} */
  let startInFlight = null;
  let lastRms = 0;
  let lastError = null;

  function clamp(x, lo, hi) {
    return Math.min(hi, Math.max(lo, x));
  }

  function mapLinear(v, a, b, c, d) {
    if (b <= a) {
      return c;
    }
    return c + ((d - c) * (v - a)) / (b - a);
  }

  async function startMicAudio() {
    if (analyser && audioCtx && stream) {
      if (audioCtx.state === "suspended") {
        await audioCtx.resume().catch(() => {});
      }
      return;
    }
    if (startInFlight) {
      return startInFlight;
    }
    lastError = null;
    startInFlight = (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("getUserMedia missing (need https or localhost)");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        audioCtx = new AudioContext();
        await audioCtx.resume().catch(() => {});

        const src = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.55;
        src.connect(analyser);
        timeData = new Float32Array(analyser.fftSize);

        if (audioCtx.state === "suspended") {
          await audioCtx.resume().catch(() => {});
        }
      } catch (err) {
        lastError = err;
        console.warn("[mic-font] start failed:", err);
        stream = null;
        audioCtx = null;
        analyser = null;
        timeData = null;
        startInFlight = null;
        throw err;
      }
    })();
    await startInFlight;
    startInFlight = null;
  }

  function step() {
    window.__vtMicDiag = {
      ctx: audioCtx?.state ?? "off",
      rms: lastRms,
      norm: smoothNorm,
      err: lastError ? String(lastError.message || lastError) : "",
    };

    if (!analyser || !timeData || !audioCtx) {
      return;
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    analyser.getFloatTimeDomainData(timeData);
    let sum = 0;
    for (let i = 0; i < timeData.length; i++) {
      const x = timeData[i];
      sum += x * x;
    }
    const rms = Math.sqrt(sum / timeData.length);
    lastRms = rms;
    const target = clamp(mapLinear(rms, 0.0015, 0.09, 0, 1), 0, 1);
    smoothNorm += (target - smoothNorm) * 0.18;
  }

  window.__vtMicAnalyserStep = step;
  window.__vtGetMicVolumeNorm = () => smoothNorm;
  window.__vtStartMicFont = startMicAudio;

  function onResumeGesture() {
    if (audioCtx?.state === "suspended") {
      audioCtx.resume().catch(() => {});
    } else {
      startMicAudio().catch(() => {});
    }
  }

  document.addEventListener("pointerdown", onResumeGesture, { passive: true });
  document.addEventListener("keydown", onResumeGesture, { passive: true });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "visible") {
        onResumeGesture();
      }
    },
    { passive: true }
  );
})();
