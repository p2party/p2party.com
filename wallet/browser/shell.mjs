import {
  changedEvent,
  forgetSharedWalletBalance,
  parseTotal,
  snapshot,
} from "../../src/lib/walletTotal.ts";
const oldIntents = new Map([
  ["#move-spending-access", "#restore"],
  ["#receive-a-payment", "#receive"],
  ["#check-a-payment", "#balance"],
  ["#navigation-balance", "#balance"],
  ["#show-balance", "#balance"],
]);

export function checkLocation() {
  if (
    location.protocol !== "file:" &&
    (/^#watch=0x[0-9a-f]{40}$/i.test(location.hash) ||
      location.hash === "#check-a-public-balance")
  ) {
    location.replace("/wallet/help/" + location.hash);
    return false;
  }
  const intent = oldIntents.get(location.hash);
  if (intent) history.replaceState(null, "", intent);
  return true;
}

export function allowedWalletDocument() {
  if (
    window.top !== window.self ||
    !window.isSecureContext ||
    !window.crypto?.subtle ||
    window.opener ||
    (location.protocol !== "file:" &&
      location.hostname !== "p2party.com" &&
      !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname))
  ) {
    const notice = document.createElement("p");
    const link = document.createElement("a");
    link.href = "https://p2party.com/wallet/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open the secure P2PARTY wallet";
    notice.append(link);
    document.body.replaceChildren(notice);
    return false;
  }
  return true;
}

export function startWalletShell() {
  if (!allowedWalletDocument() || !checkLocation()) return false;
  const el = (id) => document.getElementById(id);
  function renderSharedBalance() {
    const saved = parseTotal(snapshot());
    el("shared-total").hidden = !saved;
    el("forget-total").hidden = !saved;
    el("shared-amount").textContent = saved ? saved.amount + " P2PARTY" : "";
    el("shared-height").textContent = saved
      ? "At ledger height " + saved.height + " · This tab only"
      : "";
  }
  renderSharedBalance();
  window.addEventListener(changedEvent, renderSharedBalance);
  window.addEventListener("pageshow", renderSharedBalance);
  el("forget-total").addEventListener("click", () => {
    if (forgetSharedWalletBalance()) el("account-toggle").focus();
    else
      el("status").textContent =
        "This browser could not forget this tab’s balance.";
  });
  const accountMenu = el("account-menu");
  document.addEventListener("click", (event) => {
    if (
      !accountMenu.contains(event.target) ||
      event.target.closest(".account-panel a")
    )
      accountMenu.open = false;
  });
  accountMenu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && accountMenu.open) {
      event.preventDefault();
      accountMenu.open = false;
      el("account-toggle").focus();
    }
  });
  el("save-tool").hidden = location.protocol === "file:";
  return true;
}
