/*!
 * Smile-triggered full-page PNG download (Face Mesh mouth spread vs eye span + html2canvas).
 */
(function () {
  let faceMesh = null;
  let smileBaseline = null;
  let smileHoldFrames = 0;
  let lastCaptureMs = 0;

  const HOLD_FRAMES = 14;
  const COOLDOWN_MS = 5000;
  /** Smile must exceed rolling neutral by this much (ratio units, ~0.04–0.07 typical). */
  const SMILE_DELTA = 0.048;
  const BASELINE_ALPHA = 0.05;
  let captureBusy = false;

  function dist2(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** Mouth width / inter-eye distance; normalized, lighting-invariant enough for deltas. */
  function mouthToEyeRatio(lm) {
    if (!lm?.[61] || !lm?.[291] || !lm?.[33] || !lm?.[263]) {
      return null;
    }
    const mouthW = dist2(lm[61], lm[291]);
    const eyeW = dist2(lm[33], lm[263]);
    if (eyeW < 0.04) {
      return null;
    }
    return mouthW / eyeW;
  }

  async function downloadScreenshot() {
    if (captureBusy || typeof html2canvas === "undefined") {
      if (typeof html2canvas === "undefined") {
        console.warn("[smile-capture] html2canvas not loaded");
      }
      return;
    }
    captureBusy = true;
    try {
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const canvas = await html2canvas(document.body, {
        scale,
        useCORS: true,
        allowTaint: true,
        logging: false,
        backgroundColor: "#000",
      });
      await new Promise((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("toBlob failed"));
              return;
            }
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `variable-typography-${Date.now()}.png`;
            a.rel = "noopener";
            a.click();
            URL.revokeObjectURL(url);
            resolve();
          },
          "image/png",
          0.92
        );
      });
    } catch (err) {
      console.warn("[smile-capture] screenshot failed:", err);
    } finally {
      captureBusy = false;
    }
  }

  function onFaceResults(results) {
    if (!results.multiFaceLandmarks?.length) {
      smileHoldFrames = 0;
      return;
    }
    const ratio = mouthToEyeRatio(results.multiFaceLandmarks[0]);
    if (ratio == null) {
      return;
    }

    if (smileBaseline == null) {
      smileBaseline = ratio;
    } else {
      smileBaseline = smileBaseline * (1 - BASELINE_ALPHA) + ratio * BASELINE_ALPHA;
    }

    const now = performance.now();
    if (ratio - smileBaseline > SMILE_DELTA) {
      smileHoldFrames += 1;
      if (smileHoldFrames >= HOLD_FRAMES && now - lastCaptureMs > COOLDOWN_MS) {
        lastCaptureMs = now;
        smileHoldFrames = 0;
        downloadScreenshot();
      }
    } else {
      smileHoldFrames = Math.max(0, smileHoldFrames - 4);
    }
  }

  window.__vtSmileCaptureInit = async function initSmileCapture() {
    if (typeof FaceMesh === "undefined") {
      console.warn("[smile-capture] FaceMesh not available");
      return null;
    }
    const fm = new FaceMesh({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,
    });
    fm.setOptions({
      maxNumFaces: 1,
      refineLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    fm.onResults(onFaceResults);
    faceMesh = fm;
    return fm;
  };

  window.__vtSmileCaptureSend = async function sendSmileFrame(videoEl) {
    if (!faceMesh || !videoEl || videoEl.readyState < 2) {
      return;
    }
    await faceMesh.send({ image: videoEl });
  };
})();
