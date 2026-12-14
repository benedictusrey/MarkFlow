# MarkFlow icon

`MarkFlow_icon_app.png` (1024 × 1024, transparent corners) is the source of the app icon. Every icon the app
ships is generated from it:

```powershell
npx tauri icon icon/MarkFlow_icon_app.png
```

That rewrites `src-tauri/icons/`. Then copy its `32x32.png` to `src/assets/app-icon.png` (the title bar icon).

`drafts/` keeps the earlier artwork for reference. Don't use it in the app, the README or the banners.
