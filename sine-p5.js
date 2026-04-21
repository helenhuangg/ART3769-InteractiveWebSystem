/*!
 * Sine wave on split chars: EXPO (Exposure) or wght / font-weight for sound-driven fonts.
 * p5 sin/map over .char nodes. Instance mode, no canvas — redraw is driven from script.js tick.
 */
(function () {
  if (typeof p5 === "undefined") {
    console.error("sine-p5: p5 not loaded");
    return;
  }

  new p5((p) => {
    p.setup = function () {
      p.noCanvas();
      p.noLoop();
    };

    p.draw = function () {
      const hero = document.getElementById("hero-text");
      if (!hero) {
        return;
      }
      const getActive = window.__vtGetSineActive;
      if (typeof getActive !== "function" || !getActive()) {
        return;
      }

      const chars = hero.querySelectorAll(".char");
      const time = 0.05 * p.frameCount;
      let axisSum = 0;
      const band = typeof window.__vtSoundFontBand === "number" ? window.__vtSoundFontBand : 0;
      const micN = typeof window.__vtMicNorm === "number" ? window.__vtMicNorm : 0;
      const lo = band * 0.25;
      const tLocal =
        band === 0 ? p.constrain(micN / 0.25, 0, 1) : p.constrain((micN - lo) / 0.25, 0, 1);

      if (chars.length === 0) {
        const w =
          typeof window.__vtGetGestureWeight === "function" ? window.__vtGetGestureWeight() : 0;
        if (band === 0) {
          window.__vtDisplayAvgExpo = -100 + w * 200;
        } else if (band === 2) {
          const fw = 320 + tLocal * 520 + w * 60;
          window.__vtDisplayAvgExpo = ((fw - 560) / 360) * 100;
        } else if (band === 1) {
          const g = 280 + tLocal * 620 + w * 80;
          window.__vtDisplayAvgExpo = ((g - 520) / 420) * 100;
        } else {
          const g = 260 + tLocal * 640 + w * 80;
          window.__vtDisplayAvgExpo = ((g - 520) / 420) * 100;
        }
        return;
      }

      chars.forEach((charEl, index) => {
        const sineValue = p.sin(time + index);
        const waveOn =
          typeof window.__vtGetWaveActive === "function" && window.__vtGetWaveActive();
        const kineticOn =
          typeof window.__vtGetKineticActive === "function" && window.__vtGetKineticActive();

        if (band === 0) {
          const expo = p.map(sineValue, -1, 1, -100, 100);
          axisSum += expo;
          charEl.style.fontVariationSettings = `"EXPO" ${expo.toFixed(1)}`;
          charEl.style.removeProperty("font-weight");
        } else if (band === 2) {
          const fw = p.map(sineValue, -1, 1, 340, 900);
          axisSum += fw;
          charEl.style.removeProperty("font-variation-settings");
          charEl.style.fontWeight = String(Math.round(fw));
        } else {
          const wght = p.map(sineValue, -1, 1, 310, 920);
          axisSum += wght;
          charEl.style.fontVariationSettings = `"wght" ${wght.toFixed(0)}`;
          charEl.style.removeProperty("font-weight");
        }

        const pulse = 0.88 + 0.12 * (0.5 + 0.5 * sineValue);
        charEl.style.opacity = String(pulse);
        if (!waveOn && !kineticOn) {
          charEl.style.removeProperty("transform");
        }
      });

      const avg = axisSum / chars.length;
      if (band === 0) {
        window.__vtDisplayAvgExpo = avg;
      } else if (band === 2) {
        window.__vtDisplayAvgExpo = p.constrain(((avg - 560) / 360) * 100, -100, 100);
      } else {
        window.__vtDisplayAvgExpo = p.constrain(((avg - 520) / 420) * 100, -100, 100);
      }
    };

    window.__vtP5RedrawSine = function () {
      p.redraw();
    };
  });
})();
