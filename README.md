# party-cam

A camera that runs in the browser: front and back cameras, flash, lenses, color and brightness, and an on-device gallery. Plain HTML, CSS and JavaScript with no build step.

Photos are stored in the browser (IndexedDB) on the phone that took them. Nothing is uploaded.

## Run

```sh
npm start   # http://localhost:8080
```

Browsers only allow camera access over HTTPS or on `localhost`, so testing on a phone needs an HTTPS address. Hosting only needs `index.html`, `styles.css` and `js/`.

## Test

```sh
npm install   # Playwright; also needs `npx playwright install chromium`
npm test      # everything, using Chromium's simulated camera
npm run test:unit
```

## Check on real phones

The simulated camera can't prove these. Try them in Safari on iPhone and Chrome on Android:

- [ ] Back and front cameras open, and switching works repeatedly
- [ ] Back flash fires for the photo and turns off; front flash lights the screen
- [ ] 13, 24, 35, 50 and 77 show the expected framing (13 is hidden if the browser exposes no ultra-wide)
- [ ] Saved photos match the preview, upright, in portrait and landscape
- [ ] The camera resumes after locking the phone or switching apps
- [ ] Share opens the share sheet, and photos are still there after closing the browser

## Known limits

- Lens numbers are nominal, because browsers don't report real focal lengths. Without a matching lens or camera zoom, the image is cropped, which lowers its resolution.
- Photos come from the video stream, so they have less detail than the phone's own camera app.
- The browser may delete stored photos, for example when its data is cleared or, in Safari, after about a week without visits.
