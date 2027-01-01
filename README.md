# party-cam

A party camera that runs in the browser. Guests take photos and videos at `/camera`; the host sees them all at `/host-dashboard`.

- **Camera:** front and back cameras, flash, timer, pinch to zoom, tap and slide up or down for brightness, automatic color, and a gallery on the phone.
- **Sharing:** everything a guest takes is kept on their phone and sent to the host in the background, also after being offline. Guests are told this before they start. Deleting a photo takes it back from the host too.
- **Dashboard:** password-protected, updates by itself, with who took what, full-screen viewing, download and delete.

## Run

Needs Node 24 or newer.

```sh
npm install
npm start     # http://localhost:8080/camera and http://localhost:8080/host-dashboard
```

The first start makes up a host password and saves it in `data/host-password.txt`. To choose your own, copy `.env.example` to `.env`. Photos are kept in `data/`, which is not part of the repository.

`npm run dev` does the same with instant updates while editing.

Browsers only allow camera access over HTTPS or on `localhost`, so phones need an HTTPS address. To host it, run `npm start` on a server with a permanent disk, behind something that provides HTTPS, and set `HOST=0.0.0.0` and `TRUST_PROXY=1`.

## Code

| Folder | What it does |
|---|---|
| `src/engine` | Camera, zoom, recording, image processing and storage on the phone. No React |
| `src/camera` | The guest's screens, and sharing in the background |
| `src/dashboard` | The host's screens |
| `src/ui` | Pieces both use. Buttons, icons and inputs are OpenAI's [Apps SDK UI](https://github.com/openai/apps-sdk-ui) |
| `server` | Serves the pages, receives photos, keeps them on disk with a SQLite list |

Import `styles.css` before any component: their styles must come after Tailwind's base.

## Test

```sh
npx playwright install chromium   # once
npm test            # everything, using Chromium's simulated camera
npm run test:unit   # logic and server only, a second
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
- [ ] Photos and videos reach the dashboard, also after losing the connection for a while
- [ ] Videos recorded on an iPhone play on the dashboard, and the other way around

## Known limits

- Tapping focuses on that spot only where the browser allows it; elsewhere the square just marks where brightness is adjusted.
- Zoom numbers are nominal, because browsers don't report real focal lengths. Without a matching lens or camera zoom, the image is cropped, which lowers its resolution.
- On phones that expose each lens as a separate camera, the lens changes when the pinch ends, with a brief blink.
- Photos come from the video stream, so they have less detail than the phone's own camera app.
- Videos are recorded from the preview at up to 1080 × 1440. They are MP4 where the browser can record it (Safari, recent Chrome), otherwise WebM. Phones that expose each lens separately can't change lens while recording.
- One party at a time: everyone with the link adds to the same collection.
- Anyone who has the camera link can upload. Share it only with guests.
- A video is sent in one piece, so a lost connection starts it again. The limit is 500 MB, about 8 minutes.
- The browser may delete stored photos, for example when its data is cleared or, in Safari, after about a week without visits.
