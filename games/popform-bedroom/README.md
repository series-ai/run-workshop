# Popform Bedroom

Popform gives everyday objects the proportions of small toys. This first set contains 52 models in six groups. Open the bedroom scene, select a model, then drag to turn it. Pinch or scroll to zoom. Each model has a download link and a triangle count.

## Style guide

- Start with a shape you can recognize at 48 pixels. Round the corners. Keep the flat faces visible in the light.
- Enlarge the features that identify the object. Give the duck a wide bill. Give the robot large feet. Remove detail that disappears at phone size.
- Use one bright candy color for the main shape. Use warm cream for highlights and dark ink for small features such as eyes. Keep the surface matte.
- Use one mesh and one material per GLB. Use vertex colors, flat shading and roughness 0.78. Omit textures.
- Use Y up. Center the base on the XZ plane at Y = 0. Set the longest dimension to one unit. Set the relative sizes in the scene.

## Run the demo

Keep the run-workshop and jam-ready-assets repositories in the same parent folder. Fetch the Git LFS files for `run-popform-bedroom/3D/sim`. To select another copy, set `POPFORM_PACK` to the full path of that sim folder.

```sh
npm ci
npm test
npm run dev
```

Use `?model=duck` to open the duck. Use `?cover=1` to hide the controls. Run `npm run offline` to build `dist/Popform.html`. Open that file in a browser with WebGL 2. It contains the models and license.

## Update the models

Edit [the model definitions](scripts/models.mjs) and [the catalog](scripts/catalog.mjs). **npm run export overwrites the 52 GLBs in the selected pack.** The normal build only reads the pack.

```sh
npm run export
npm test
npx playwright install chromium
npm run thumbs
npm run proof
```

The thumbnail command updates the catalog image. The proof command builds the offline demo and checks the mobile, desktop and offline views. It saves screenshots in dist.

The [RUN License](../../LICENSE.md) applies to the models. Keep License.txt with the pack.
