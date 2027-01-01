import { applyDocumentTheme } from '@openai/apps-sdk-ui/theme';

/** Light or dark, like the rest of the device. */
export function followDeviceTheme() {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const follow = () => applyDocumentTheme(dark.matches ? 'dark' : 'light');
  follow();
  dark.addEventListener('change', follow);
}
