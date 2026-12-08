# ISO Tracker logo and icons

![ISO Tracker](logo.png)

A stopwatch (tracking hours) with a check mark breaking out of it (the ISO plan
done). The check is the yellow of the highlighted cells on the paper ISO forms.

## Files

| File | Use |
|---|---|
| `logo.svg`, `logo.png` | Logo with name, for light backgrounds |
| `logo-dark.svg`, `logo-dark.png` | Logo with name, for dark backgrounds |
| `icon.svg`, `icon-1024.png` | App icon alone (rounded tile) |
| `favicons/favicon.ico` | Browser tab icon: 16, 32 and 48 px in one file |
| `favicons/favicon.svg` | Browser tab icon for modern browsers (bolder lines for small sizes) |
| `favicons/favicon-16x16.png`, `favicon-32x32.png` | Browser tab icon as PNG |
| `favicons/apple-touch-icon.png` | iPhone/iPad home screen, 180 px (square; iOS rounds the corners) |
| `favicons/icon-192.png`, `icon-512.png` | Android home screen / installed web app |
| `favicons/icon-maskable-512.png` | Android adaptive icon (any mask shape) |
| `favicons/site.webmanifest` | Web app manifest that lists the icons above |

The lettering in the SVG logos is outlines (font Inter, bold), so they look the
same on every computer without the font installed.

## Colours

| | |
|---|---|
| Blue (tile, from → to) | `#2563eb` → `#1e40af` |
| Brand blue ("ISO", buttons and links) | `#1d4ed8` |
| Navy (sidebar, phone app bar, browser theme colour) | `#0e2444` |
| Check yellow | `#fbbf24` |
| Text | `#0f172a` (dark backgrounds: `#f8fafc`, "ISO" `#60a5fa`) |

## Use on the web

Copy the files in `favicons/` into `public/`, then in `src/index.html`:

```html
<link rel="icon" href="favicon.ico" sizes="48x48">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="manifest" href="site.webmanifest">
```
