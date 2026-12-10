import { ArrowUturnLeftIcon, KeyIcon } from "@heroicons/react/16/solid";
import { IdentificationIcon } from "@heroicons/react/20/solid";
import {
  Dropdown,
  DropdownButton,
  DropdownItem,
  DropdownMenu,
} from "./dropdown";
import { NavbarItem } from "./navbar";
import { SidebarItem } from "./sidebar";
import { IDENTITY_ACTIONS, type IdentityAction } from "../pages/routeTable";

const icons = { backup: KeyIcon, restore: ArrowUturnLeftIcon };

export default function IdentityDropdown({
  sidebar = false,
  open,
}: {
  sidebar?: boolean;
  open: (action: IdentityAction) => void;
}) {
  return (
    <Dropdown>
      {sidebar ? (
        <DropdownButton as={SidebarItem}>
          <span className='flex min-w-0 items-center gap-3'>
            <IdentificationIcon className='size-9 lg:size-7' />
            <span className='min-w-0'>
              <span className='block truncate text-sm/5 font-medium text-(--site-ink)'>
                Account
              </span>
              <span className='block truncate font-mono text-xs/5 font-normal text-(--site-muted)'>
                Create, back up, restore
              </span>
            </span>
          </span>
        </DropdownButton>
      ) : (
        <DropdownButton
          as={NavbarItem}
          aria-label='Account options'
          title='Account options'
        >
          <IdentificationIcon />
        </DropdownButton>
      )}
      <DropdownMenu className='min-w-64' anchor='bottom start'>
        {IDENTITY_ACTIONS.map(({ action, label }) => {
          const Icon = icons[action];
          return (
            <DropdownItem key={action} onClick={() => open(action)}>
              <Icon />
              {label}
            </DropdownItem>
          );
        })}
      </DropdownMenu>
    </Dropdown>
  );
}
