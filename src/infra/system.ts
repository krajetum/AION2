// Desktop integration: autostart, updates from GitHub Releases, the tray "Mute for 1 hour" event (src-tauri/src/lib.rs).
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { check, Update } from "@tauri-apps/plugin-updater";

export const isDesktop = isTauri;

export const getAutostart = () => isEnabled();

/** Returns the state actually set. */
export async function setAutostart(on: boolean) {
  await (on ? enable() : disable());
  return isEnabled();
}

/**
 * The Windows installer closes and relaunches the app itself. `beta`: the beta manifest, which always names the newest
 * build of either channel (src-tauri/src/updates.rs); turned off, the stable one, so the next stable release takes over.
 */
export const findUpdate = async (beta: boolean) =>
  beta ? invoke<ConstructorParameters<typeof Update>[0] | null>("update_check_beta").then((m) => m && new Update(m)) : check();

/** Installs an update, which closes the app: `before` (the last save) runs once it is downloaded. */
export async function installUpdate(update: Update, before: () => Promise<void>) {
  await update.download();
  await before();
  await update.install();
}

/** The tray's Quit: the app closes once `before` is done (lib.rs: after 3 s anyway). */
export const onTrayQuit = (before: () => Promise<void>) => listen("tray-quit", () => before().finally(() => invoke("quit")));

export const onTrayMute = (handler: () => void) => listen("tray-mute", handler);

/**
 * Web links open in the player's browser: the webview opens no window for `target="_blank"`, so in the desktop app
 * they did nothing (the shugo.gg profile link, 2026-10-28). Every http(s) link of the page, current and future.
 */
export function openLinksInBrowser() {
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !/^https?:/.test(a.href) || e.defaultPrevented) return;
    e.preventDefault();
    invoke("open_url", { url: a.href }).catch((err) => console.warn("Could not open the link", err));
  });
}

/** The local MCP server for Claude (src-tauri/src/mcp.rs). Rejects when its port is taken. */
export const MCP_URL = "http://127.0.0.1:47821/mcp";
export const mcpServer = (on: boolean) => (isTauri() ? invoke<void>("mcp_server", { on }) : Promise.resolve());
