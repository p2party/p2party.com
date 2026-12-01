import { checkLocation, startWalletShell } from "./shell.mjs";

// The build pins both allowed scripts in the document CSP. Loading the signer
// retrieves static code only. Secrets stay in the document that owns the keys.
if (startWalletShell()) {
  const balance = document.getElementById("balance-button");
  const status = document.getElementById("status");
  const loading = "Opening your wallet…";
  let script,
    showBalance = false;
  function load() {
    if (script) return;
    status.textContent = loading;
    script = document.createElement("script");
    script.integrity = WALLET_SIGNER_INTEGRITY;
    script.src = WALLET_SIGNER_PATH;
    script.onload = () => {
      balance.removeEventListener("click", openBalance, true);
      document.removeEventListener("click", activateLink);
      window.removeEventListener("hashchange", followHash);
      if (status.textContent === loading) status.textContent = "";
      if (showBalance && !document.getElementById("balance-dialog").open)
        balance.click();
    };
    script.onerror = () => {
      script.remove();
      script = undefined;
      showBalance = false;
      status.textContent =
        "The wallet could not load its verified signing code. Select the wallet action again to retry.";
    };
    document.head.append(script);
  }
  function followHash() {
    if (checkLocation() && location.hash && location.hash !== "#main") load();
  }
  function activateLink(event) {
    const href = event.target.closest?.("a")?.getAttribute("href");
    if (
      href?.startsWith("#") &&
      href.length > 1 &&
      href !== "#main" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    )
      load();
  }
  function openBalance(event) {
    event.stopImmediatePropagation();
    showBalance = true;
    load();
  }
  balance.addEventListener("click", openBalance, true);
  document.addEventListener("click", activateLink);
  window.addEventListener("hashchange", followHash);
  followHash();
}
