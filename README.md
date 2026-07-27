# OpenAI's Codex Micro: Buyer's Remorse, Rendered

I bought one, regretted it, and made a 3D version that’s arguably just as useful, so you don’t have to buy one.

**[Open the live interactive demo](https://jizhang.io/articles/i-bought-the-buttons/)**

![The Codex Micro reconstruction in the browser](./media/hero.png)

![Orbiting, pressing keys, and exploding the assembly](./media/codex-micro-demo.webp)

**[▶ Watch the same 16 seconds with sound](./media/codex-micro-demo.mp4)**

## The hardware tax, rendered

This is an interactive, open-source reconstruction of the Codex Micro control pad, rebuilt from photographs and written entirely in code.

No product CAD. No photogrammetry scan. No generated mesh hidden in the repository. The acrylic enclosure, frosted keycaps, switches, controls, lighting, underside, and tiny details are assembled from procedural Three.js geometry.

The original object was so gloriously unnecessary that the buyer's remorse became the brief. I wanted to see how far a browser model could go using observation, code, and an unreasonable amount of attention to plastic thickness.

Why open source it? Because the joke is better if you can inspect the screws.

## How it was built

The reconstruction was driven by [**img2threejs**](https://github.com/img2threejs/img2threejs), an agent skill that rebuilds the object in a reference image as a code-only, procedural, quality-gated, animation-ready Three.js model. It is worth a look on its own.

You point it at photographs and it runs a staged sculpting pipeline: classify the object, enumerate the details that make it recognizable, emit TypeScript pass by pass, render each pass, and compare the render against the reference before it is allowed to continue. Nothing is scanned or generated as a mesh. The silhouette, the acrylic thickness, the keycap fillets, and the underside traces all exist as code that a human can read and change.

Everything in this repository is that output, plus hand tuning on lighting, audio, and interaction.

## Things to try

- Drag anywhere on the model to orbit, including directly on a keycap
- Tap a key to press it and hear its synthesized switch sound
- Press the microphone key to turn on the diffused recording light
- Rotate the white control and move the black joystick
- Inspect Hero, Top, Side, and Bottom views
- Explode the assembly into layers
- Export the generated model as a `.glb`

## Run it locally

Requirements:

- Node.js 20 or newer
- npm

```bash
npm install
npm run dev
```

Build the static production site:

```bash
npm run build
```

Preview the production build:

```bash
npm run preview
```

Do not open `index.html` directly through a `file://` URL. Browsers block the TypeScript module imports in that mode. Use the Vite development server or preview command above.

## Use the controls from code

The page exposes `window.controlPad` after the scene initializes:

```js
window.controlPad.press("key-mic-wide");

window.controlPad.setEdgeLight("breathe", "#ff7a45");
window.controlPad.setEdgeLight("reactive", "#6a8cff");
window.controlPad.setEdgeLight("off");

window.controlPad.rotateKnob("white-rotary-knob", Math.PI / 8);
window.controlPad.moveJoystick("black-navigation-joystick", 0.65, -0.2);
window.controlPad.centerJoystick("black-navigation-joystick");
```

Subscribe to the interactions:

```js
const stopPress = window.controlPad.onPress(({ id, recording }) => {
  console.log(id, recording);
});

const stopKnob = window.controlPad.onKnob(({ id, angle, delta, phase }) => {
  console.log(id, angle, delta, phase);
});

const stopJoystick = window.controlPad.onJoystick(({ id, x, y, phase }) => {
  console.log(id, x, y, phase);
});
```

The microphone key is a programmable control, not a recording implementation. Connecting it to real audio capture requires browser permission and your own `getUserMedia()` and `MediaRecorder` logic.

## What is actually in the model

- `src/model.ts` builds the enclosure, plate, switches, keycaps, controls, underside, lights, and materials.
- `src/main.ts` owns the renderer, camera, touch arbitration, Web Audio synthesis, public API, and GLB export.
- `src/style.css` handles the editorial presentation and responsive layout.
- `src/assets/codex-logo.svg` provides the vector mark used by the model.

The runtime shares procedural textures and geometry where possible, adapts pixel ratio and frame rate to the viewport, and keeps the article readable if WebGL initialization fails.

## Accuracy

This is a visual reconstruction, not manufacturing data.

- Dimensions are inferred from photographs and familiar key spacing.
- Hidden ports and unseen internal structures are not invented.
- Tiny markings reproduce placement and density when the source text is not legible.
- Acrylic, plastic, leather, and metal are approximated for real-time rendering.

It is useful for web presentation, interaction experiments, animation, and remixing. It is not suitable for fabrication.

## Repository scope

This repository contains the standalone interactive reconstruction and the assets required to build it. Source photographs, local review material, server configuration, credentials, and unrelated projects are excluded.

## Disclaimer

This is an unofficial, independent reconstruction and commentary project. It is not affiliated with or endorsed by OpenAI or Work Louder. Product names and marks belong to their respective owners.

## License

The source code is available under the [MIT License](./LICENSE).
