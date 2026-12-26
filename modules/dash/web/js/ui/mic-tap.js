// The call's microphone tap (ui/phone.js): hands the page 2048 samples at a time from the audio thread. A file of its own because the page's policy refuses blob scripts.
// A second input, when something is connected to it, comes along as `plain`: the same moments of the plain copy of the mic.
registerProcessor("mic-tap", class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.p = new Float32Array(2048); this.n = 0; this.two = 0; }
  process(inputs) {
    const x = inputs[0][0], y = inputs[1] && inputs[1][0];
    if (x) for (let i = 0; i < x.length; i++) {
      this.b[this.n] = x[i]; this.p[this.n++] = y ? y[i] : 0; if (y) this.two++;
      if (this.n === 2048) { this.port.postMessage({ x: this.b.slice(), plain: this.two === 2048 ? this.p.slice() : null }); this.n = this.two = 0; }
    }
    return true;
  }
});
