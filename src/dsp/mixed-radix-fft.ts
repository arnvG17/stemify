import { fft, ifft } from '../vendor/demucs-web/fft.js';

/** A real FFT for the composite lengths used by the vocal models. */
export function mixedRadixFft(size: number) {
  if (!Number.isInteger(size) || size < 2 || size % 2 !== 0) throw new Error('Invalid FFT length.');
  let radix = size;
  while (radix % 2 === 0) radix /= 2;
  if (radix > 15) throw new Error('Unsupported FFT factor.');
  const part = size / radix;
  const real = new Float32Array(size), imag = new Float32Array(size);
  const stages = Array.from({ length: radix }, () => ({ real: new Float32Array(part), imag: new Float32Array(part) }));
  const scratchReal = new Float32Array(part), scratchImag = new Float32Array(part);
  const timeReal = new Float32Array(part), timeImag = new Float32Array(part);
  const cosine = Float32Array.from({ length: size }, (_, k) => Math.cos(2 * Math.PI * k / size));
  const sine = Float32Array.from({ length: size }, (_, k) => Math.sin(2 * Math.PI * k / size));

  return { real, imag,
    forward(input: Float32Array) {
      for (let block = 0; block < radix; block++) {
        for (let i = 0; i < part; i++) timeReal[i] = input[radix * i + block];
        fft(stages[block].real, stages[block].imag, timeReal, part);
      }
      for (let k = 0; k <= size / 2; k++) {
        const i = k % part;
        let re = stages[0].real[i], im = stages[0].imag[i];
        for (let block = 1; block < radix; block++) {
          const phase = (block * k) % size, a = stages[block].real[i], b = stages[block].imag[i];
          re += a * cosine[phase] + b * sine[phase];
          im += b * cosine[phase] - a * sine[phase];
        }
        real[k] = re;
        imag[k] = im;
      }
    },
    inverse(output: Float32Array) {
      imag[0] = imag[size / 2] = 0;
      for (let k = 1; k < size / 2; k++) {
        real[size - k] = real[k];
        imag[size - k] = -imag[k];
      }
      for (let block = 0; block < radix; block++) {
        for (let i = 0; i < part; i++) {
          let re = 0, im = 0;
          for (let alias = 0; alias < radix; alias++) {
            const k = i + alias * part, phase = (block * k) % size;
            re += real[k] * cosine[phase] - imag[k] * sine[phase];
            im += imag[k] * cosine[phase] + real[k] * sine[phase];
          }
          scratchReal[i] = re;
          scratchImag[i] = im;
        }
        ifft(timeReal, timeImag, scratchReal, scratchImag, part);
        for (let i = 0; i < part; i++) output[radix * i + block] = timeReal[i] / radix;
      }
    },
  };
}
