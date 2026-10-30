/**
 * vscode.ts — open a project file in VS Code from the panel.
 *
 * UXP has no "run this program" API: the only way out is the `vscode://` URL
 * scheme, which VS Code registers on install (`vscode://file/<absolute path>`).
 * Two things make that less reliable than it sounds:
 *
 *  - the scheme has to be declared in the manifest's `launchProcess.schemes`, or
 *    UXP refuses the launch outright;
 *  - `shell.openExternal` does not throw on failure — it *resolves with an error
 *    string* ("" means success), so a missing VS Code looks like a silent no-op
 *    unless the return value is checked. That is why there is a fallback to
 *    `shell.openPath`, which opens the file with whatever app owns `.json`.
 */
import { shell } from 'uxp';

/** Shown in the host's consent dialog. Localised for the host UI. */
const CONSENT_TEXT = 'Open kwikconfig.json in VS Code for editing';

/**
 * `vscode://file/<path>` for an absolute path, Windows or POSIX.
 *
 * The path is encoded with `encodeURI` (spaces and non-ASCII) plus explicit
 * escapes for `#` and `?`, which `encodeURI` leaves alone and which would
 * otherwise end the path early. Windows backslashes become slashes and the drive
 * letter is lowercased, the form VS Code documents (`vscode://file/c:/dir/x.json`).
 */
export function vscodeUriFor(filePath: string): string {
  let path = String(filePath || '').replace(/\\/g, '/');
  // C:/dir -> /c:/dir  (VS Code's documented shape; the leading slash is required)
  path = path.replace(/^([A-Za-z]):/, (_match, drive: string) => '/' + drive.toLowerCase() + ':');
  if (!path.startsWith('/')) path = '/' + path;
  return 'vscode://file' + encodeURI(path).replace(/#/g, '%23').replace(/\?/g, '%3F');
}

/** shell.* resolve with "" on success and an error string otherwise. */
async function errorOf(run: () => Promise<string>): Promise<string> {
  try {
    const result = await run();
    return result || '';
  } catch (e: any) {
    return (e && e.message) || String(e) || 'launch failed';
  }
}

/**
 * Open `filePath` in VS Code, falling back to the default `.json` handler.
 * Returns true when one of the two launches was accepted.
 */
export async function openInVSCode(filePath: string): Promise<boolean> {
  const schemeError = await errorOf(() => shell.openExternal(vscodeUriFor(filePath), CONSENT_TEXT));
  if (!schemeError) return true;

  // VS Code missing, scheme not declared, or the user declined the consent dialog.
  console.warn('exporter: vscode:// launch refused, opening with the default app instead', schemeError);
  const pathError = await errorOf(() => shell.openPath(filePath, CONSENT_TEXT));
  if (pathError) {
    console.warn('exporter: cannot open', filePath, pathError);
    return false;
  }
  return true;
}
