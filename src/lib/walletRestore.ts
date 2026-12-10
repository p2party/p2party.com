import { documentHref } from "./nativeShell";

export const WALLET_HOME_URL = documentHref("/wallet/");
export const WALLET_RESTORE_URL = WALLET_HOME_URL + "#restore";
export const WALLET_CREATE_URL = WALLET_HOME_URL + "#create";
export const WALLET_RECEIVE_URL = WALLET_HOME_URL + "#receive";
export const WALLET_BALANCE_URL = WALLET_HOME_URL + "#balance";
