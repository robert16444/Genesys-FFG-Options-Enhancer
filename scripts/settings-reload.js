export async function offerWorldReload() {
  if (!game.user?.isGM) return false;
  const polish = (game.i18n?.lang ?? "en").startsWith("pl");
  const dialog = globalThis.foundry?.applications?.api?.DialogV2;
  const confirmed = dialog?.confirm ? await dialog.confirm({
    window: {title: polish ? "Przeładować świat?" : "Reload the world?"},
    content: `<p>${polish
      ? "Zmiany zapisane. Przeładować teraz świat dla wszystkich graczy, aby zastosować nowe ustawienia?"
      : "Settings saved. Reload the world for all players now to apply the changes?"}</p>`,
    rejectClose: false
  }) : (await globalThis.Dialog?.confirm?.({
    title: polish ? "Przeładować świat?" : "Reload the world?",
    content: polish ? "Przeładować teraz świat dla wszystkich graczy?" : "Reload the world for everyone now?"
  })) ?? false;
  if (!confirmed) return false;
  try { game.socket?.emit?.("module.genesys-ffg-options-enhancer", {type: "reloadAll"}); }
  catch (error) { console.warn("Genesys FFG Options Enhancer | remote reload failed", error); }
  setTimeout(() => globalThis.window?.location?.reload?.(), 200);
  return true;
}
