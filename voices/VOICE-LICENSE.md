# Licenses in this package

This package contains two kinds of files with different licenses:

1. **JavaScript glue** (`*.lib.module.js`), which registers the voice with
   BlazorSpeech: GPL-3.0-only, like the rest of BlazorSpeech
   (https://github.com/GimliCZ/BlazorSpeech/blob/master/LICENSE).

2. **The Piper voice model** (`voice/*.onnx`, `voice/*.onnx.json`): trained by
   third parties and distributed under the terms in the voice's model card,
   reproduced below and included unchanged as `voice/MODEL_CARD`. Some Piper
   voices allow non-commercial use only, and some licenses (e.g. CC BY)
   require attribution. Read the model card before you use the voice, for
   example on a monetized stream.

The voice files come unmodified from the rhasspy/piper-voices repository on
Hugging Face (https://huggingface.co/rhasspy/piper-voices). `voice/voice.lock.json`
records the revision and the size, MD5 and SHA-256 of each file.
