/** The samples of a WAV file as one channel, or null when it is something else. */
export function readWav(bytes: Uint8Array): { samples: Float32Array; rate: number; channels: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 44 || word(0) !== "RIFF" || word(8) !== "WAVE") return null;
  let format: { kind: number; channels: number; rate: number; bits: number } | null = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    const start = at + 8;
    if (word(at) === "fmt " && size >= 16 && start + 16 <= bytes.length) {
      const kind = view.getUint16(start, true);
      // The real kind of a long header is in its second half.
      format = { kind: kind === 0xfffe && size >= 26 && start + 26 <= bytes.length ? view.getUint16(start + 24, true) : kind, channels: view.getUint16(start + 2, true), rate: view.getUint32(start + 4, true), bits: view.getUint16(start + 14, true) };
    } else if (word(at) === "data") {
      if (!format || format.channels < 1 || format.channels > 32 || format.rate < 8000 || format.rate > 384_000) return null;
      const { kind, channels, rate, bits } = format;
      const wide = bits / 8;
      const read = kind === 3 && bits === 32 ? (i: number) => view.getFloat32(i, true) : kind === 3 && bits === 64 ? (i: number) => view.getFloat64(i, true)
        : kind !== 1 ? null : bits === 16 ? (i: number) => view.getInt16(i, true) / 32_768 : bits === 24 ? (i: number) => (view.getUint8(i) | (view.getUint8(i + 1) << 8) | (view.getInt8(i + 2) << 16)) / 8_388_608 : bits === 32 ? (i: number) => view.getInt32(i, true) / 2_147_483_648 : bits === 8 ? (i: number) => (view.getUint8(i) - 128) / 128 : null;
      if (!read) return null;
      // Programs that stream write a length that is wrong. The end of the file is always right.
      const count = Math.floor(Math.min(size, bytes.length - start) / (wide * channels));
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += read(start + (i * channels + c) * wide);
        const mean = sum / channels;
        samples[i] = Number.isFinite(mean) ? Math.max(-1, Math.min(1, mean)) : 0;
      }
      return { samples, rate, channels };
    }
    at = start + size + (size % 2);
  }
  return null;
}
