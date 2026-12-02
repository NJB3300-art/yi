# ohabbi

Do VFX with just your phone or computer: put yourself inside any 3D world, move the camera around, and record it.

## What it does

- **Green screen or no green screen**: you choose when the app opens.
  - *Green screen*: a chroma keyer that picks the key color automatically and has strength, softness and spill controls.
  - *No green screen*: AI person segmentation (MediaPipe) cuts you out of any background.
- **Import 3D environments**: `.glb`, `.gltf` (select the .gltf together with its .bin and textures), `.obj`, `.fbx`. They're centered and placed on the ground automatically.
- **360° skies**: import an equirectangular `.jpg`, `.png` or `.hdr`.
- **Move the camera through the scene with you in it**
  - Phone: left joystick moves, ▲/▼ go up and down, drag to look, and **Handheld** mode turns the virtual camera as you physically move your phone.
  - Computer: WASD/arrow keys move, Q/E go down/up, Shift goes faster, drag to look.
- **Record** video (with mic audio) and take **photos** of the result.
- Tune your size, position and rotation, and set whether you always face the camera, are mirrored, or cast a ground shadow.

## Run it

It's a static site with no build step.

- **Online:** go to repo **Settings → Pages → Source: GitHub Actions**. Every push to `main` then deploys to `https://njb3300-art.github.io/yi/`.
- **Local:** `python3 -m http.server 8000`, then open `http://localhost:8000`. The camera needs `localhost` or HTTPS.

## Tech

Plain HTML/CSS/JS, [three.js](https://threejs.org) for 3D, and [MediaPipe Tasks Vision](https://developers.google.com/mediapipe) for the AI cutout. Both are loaded from a CDN.
