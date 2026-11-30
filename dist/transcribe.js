import { env, pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2';

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
let model;

self.onmessage = async ({ data: { samples, language, translation } }) => {
  try {
    if (translation) {
      const translate = await pipeline('translation', `Xenova/opus-mt-${translation.direction}`, {
        device: 'wasm', dtype: 'q8'
      });
      const result = [];
      for (const line of translation.lines) {
        const [output] = await translate(line);
        result.push(output.translation_text);
      }
      self.postMessage({ result });
      return;
    }
    model ??= pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
      device: 'wasm',
      dtype: 'q8'
    });
    const transcribe = await model;
    self.postMessage({ status: 'Reconociendo la voz en el audio…' });
    const result = await transcribe(samples, {
      ...(language === 'auto' ? {} : { language }),
      task: 'transcribe',
      chunk_length_s: 25,
      stride_length_s: 4,
      return_timestamps: true
    });
    self.postMessage({ result });
  } catch (error) {
    model = undefined;
    self.postMessage({ error: error.message });
  }
};
