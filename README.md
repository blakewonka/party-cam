# party-cam

A photo and video camera that runs in the browser: front and back cameras, flash, pinch to zoom, tap and slide up or down for brightness, automatic color, and an on-device gallery. Plain HTML, CSS and JavaScript with no build step.

Photos and videos are stored in the browser (IndexedDB) on the phone that took them. Nothing is uploaded.

## Run

```sh
npm start   # http://localhost:8080/camera
```

Browsers only allow camera access over HTTPS or on `localhost`, so testing on a phone needs an HTTPS address. The app is at `/camera`; the root address forwards there. Hosting only needs `index.html`, `camera/`, `styles.css` and `js/`.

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
- [ ] Pinching in the camera frame zooms smoothly and doesn't zoom the page
- [ ] Pinching in past 1× uses the ultra-wide (the limit is 1× if the browser exposes none)
- [ ] Saved photos match the preview, upright, in portrait and landscape
- [ ] Videos record with sound, match the preview, and play in the gallery and after sharing
- [ ] The camera resumes after locking the phone or switching apps
- [ ] Share opens the share sheet, and photos are still there after closing the browser

## Known limits

- Tapping focuses on that spot only where the browser allows it; elsewhere the square just marks where brightness is adjusted.
- Zoom numbers are nominal, because browsers don't report real focal lengths. Without a matching lens or camera zoom, the image is cropped, which lowers its resolution.
- On phones that expose each lens as a separate camera, the lens changes when the pinch ends, with a brief blink.
- Photos come from the video stream, so they have less detail than the phone's own camera app.
- Videos are recorded from the preview at up to 1080 × 1440. They are MP4 where the browser can record it (Safari, recent Chrome), otherwise WebM. Phones that expose each lens separately can't change lens while recording.
- The browser may delete stored photos, for example when its data is cleared or, in Safari, after about a week without visits.
