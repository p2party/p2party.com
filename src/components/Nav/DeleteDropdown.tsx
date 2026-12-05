import {
  Dropdown,
  DropdownButton,
  DropdownMenu,
  DropdownItem,
} from "../dropdown";
import { NavbarItem } from "../navbar";

import { UserMinusIcon, FireIcon } from "@heroicons/react/16/solid";

import PurgeAlert from "../alerts/PurgeAlert";

import { usePurge } from "../../hooks/usePurge";
import { TrashIcon } from "@heroicons/react/20/solid";

/**
 * The purges, and what they did.
 *
 * The rows used to hand the purges straight to onClick, which discarded the
 * promise each returned. With no unhandledrejection listener and no error
 * boundary in this app, a purge that only half settled reported nothing --
 * while the screen reported success anyway, because the identity reset lands
 * before the durable deletions are awaited, so the row that was clicked
 * vanishes either way.
 *
 * `usePurge` runs them and keeps the outcome; PurgeAlert says what happened.
 * The state lives here rather than in the chrome because the work outlives the
 * click that started it and this component is what survives the menu closing.
 * The dialog is mounted beside the menu, not inside it: a Headless UI menu
 * unmounts its panel as it closes and would take the report with it.
 *
 * The sidebar carries the same menu, worded the same, over the same hook.
 */
const DeleteDropdown = () => {
  const { hasAccount, pending, outcome, run, retry, dismiss } = usePurge();

  return (
    <>
      <Dropdown>
        <DropdownButton
          as={NavbarItem}
          aria-label='Delete your data'
          title='Delete your data'
        >
          <TrashIcon />
        </DropdownButton>
        <DropdownMenu className='min-w-64' anchor='bottom start'>
          {hasAccount && (
            <DropdownItem onClick={() => run("identity")}>
              <UserMinusIcon />
              Remove account from device
            </DropdownItem>
          )}
          <DropdownItem onClick={() => run("everything")}>
            <FireIcon />
            Purge All Data
          </DropdownItem>
        </DropdownMenu>
      </Dropdown>

      <PurgeAlert
        pending={pending}
        outcome={outcome}
        onRetry={retry}
        onClose={dismiss}
      />
    </>
  );
};

export default DeleteDropdown;
