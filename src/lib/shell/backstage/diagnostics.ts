// The text Copy diagnostics puts on the clipboard: versions and a summary of the settings, with no paths and no
// document content. It is meant for a bug report, so it stays in English.
import type { Settings } from '../../state/settings.svelte';

export interface DiagnosticsInput {
  version: string;
  build: string;
  channel: string;
  webview: string;
  os: string;
  settings: Settings;
}

/** What draws the page: WebView2 on Windows, WebKit on macOS, Electron's Chromium on Linux. */
export function engineName(userAgent: string = navigator.userAgent): string {
  if (/Electron\//.test(userAgent)) return 'Chromium';
  return /Edg\//.test(userAgent) ? 'WebView2' : 'WebKit';
}

const on = (v: boolean): string => (v ? 'on' : 'off');

export function diagnosticsText(i: DiagnosticsInput): string {
  const s = i.settings;
  return [
    `MarkFlow ${i.version} (${i.channel}, build ${i.build})`,
    `${engineName()} ${i.webview}`,
    i.os,
    '',
    'Settings',
    `Theme: ${s.theme.id}, follow system ${on(s.theme.followSystem)}`,
    `Editor: ${s.editor.fontSize} px, line height ${s.editor.lineHeight}, word wrap ${on(s.editor.wordWrap)}, line numbers ${on(s.editor.lineNumbers)}, readable width ${on(s.editor.readableWidth)}, syntax marks ${on(s.editor.syntaxMarks)}, focus mode ${on(s.editor.focusMode)}, typewriter ${on(s.editor.typewriter)}`,
    `Preview: ${s.preview.font} font, remote images ${on(s.preview.remoteImages)}`,
    `Suggestions: ${s.suggestions.intensity}, spelling ${on(s.suggestions.spelling)}`,
    `Appearance: Mica ${on(s.appearance.mica)}, Snap Layouts hover ${on(s.appearance.snapHover)}`,
    `Ribbon: ${s.ui.ribbonMode}, ${s.ui.qat.length} commands in the Quick Access Toolbar`,
    `Custom shortcuts: ${Object.keys(s.keys.overrides).length}`,
  ].join('\n');
}

/** The build the app was made from: the short commit hash at build time, "dev" when there was none. */
export const buildHash = (): string => (typeof __BUILD_HASH__ === 'string' && __BUILD_HASH__ ? __BUILD_HASH__ : 'dev');
