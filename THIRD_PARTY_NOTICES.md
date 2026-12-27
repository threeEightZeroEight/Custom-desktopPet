# Third-party notices

PetStitch bundles the following third-party components, fonts, and model weights.

## Runtime dependencies

- **Electron** — MIT License — https://github.com/electron/electron
- **onnxruntime-node** — MIT License — https://github.com/microsoft/onnxruntime
- **sharp** — Apache-2.0 License — https://github.com/lovell/sharp

## Bundled fonts

- **Permanent Marker** — Apache-2.0 License — https://github.com/google/fonts/tree/main/apache/permanentmarker
- **Ma Shan Zheng** — SIL Open Font License 1.1 — https://github.com/google/fonts/tree/main/ofl/mashanzheng
- **Anton** — SIL Open Font License 1.1 — https://github.com/google/fonts/tree/main/ofl/anton

The fonts are subsetted and embedded as WOFF2 in `src/renderer/assets/fonts/`; the corresponding license texts are stored alongside them.

## Bundled model

- **u2netp.onnx** — lightweight U-2-Net saliency model used for local background removal.
  - U-2-Net: Copyright (c) 2020 Xuebin Qin, licensed under Apache-2.0 — https://github.com/xuebinqin/U-2-Net
  - ONNX conversion distributed by rembg (MIT) — https://github.com/danielgatis/rembg
  - The model file in `resources/models/u2netp.onnx` is redistributed for offline inference.

If you replace or add models, update this file with the model source, license, and attribution.
