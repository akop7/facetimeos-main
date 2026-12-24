class OrbitPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(1600);
    this.index = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) for (const sample of channel) {
      this.samples[this.index++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.index === this.samples.length) {
        this.port.postMessage(this.samples.buffer);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor('orbit-pcm', OrbitPCM);
