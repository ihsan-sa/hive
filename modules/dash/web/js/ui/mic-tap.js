// The call's microphone tap (ui/phone.js): hands the page 2048 samples at a time from the audio thread. A file of its own because the page's policy refuses blob scripts.
registerProcessor("mic-tap", class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const x = inputs[0][0];
    if (x) for (let i = 0; i < x.length; i++) { this.b[this.n++] = x[i]; if (this.n === 2048) { this.port.postMessage(this.b.slice()); this.n = 0; } }
    return true;
  }
});
