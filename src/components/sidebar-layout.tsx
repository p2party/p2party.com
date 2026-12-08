"use client";

import { SiteBrand } from "./SiteBrand";
import * as Headless from "@headlessui/react";
import React, { useState } from "react";
import { NavbarItem } from "./navbar";

function OpenMenuIcon() {
  return (
    <svg data-slot='icon' viewBox='0 0 20 20' aria-hidden='true'>
      <path d='M2 6.75C2 6.33579 2.33579 6 2.75 6H17.25C17.6642 6 18 6.33579 18 6.75C18 7.16421 17.6642 7.5 17.25 7.5H2.75C2.33579 7.5 2 7.16421 2 6.75ZM2 13.25C2 12.8358 2.33579 12.5 2.75 12.5H17.25C17.6642 12.5 18 12.8358 18 13.25C18 13.6642 17.6642 14 17.25 14H2.75C2.33579 14 2 13.6642 2 13.25Z' />
    </svg>
  );
}

function CloseMenuIcon() {
  return (
    <svg data-slot='icon' viewBox='0 0 20 20' aria-hidden='true'>
      <path d='M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z' />
    </svg>
  );
}

function MobileSidebar({
  open,
  close,
  children,
}: React.PropsWithChildren<{ open: boolean; close: () => void }>) {
  return (
    <Headless.Dialog
      open={open}
      onClose={close}
      aria-label='Room menu'
      className='relative z-[80] lg:hidden'
    >
      <Headless.DialogBackdrop
        transition
        className='fixed inset-0 bg-zinc-950/60 transition data-closed:opacity-0 data-enter:duration-300 data-enter:ease-out data-leave:duration-200 data-leave:ease-in'
      />
      <Headless.DialogPanel
        transition
        className='site-tokens fixed top-[var(--app-viewport-top,0px)] left-[var(--app-viewport-left,0px)] h-[var(--app-viewport-height,100dvh)] w-[var(--app-viewport-width,100%)] max-w-80 bg-(--site-surface) text-(--site-ink) transition duration-300 ease-in-out data-closed:-translate-x-full'
      >
        <div className='flex h-full min-h-0 flex-col overflow-y-auto pt-(--safe-area-inset-top) pr-(--safe-area-inset-right) pb-[max(0px,calc(var(--safe-area-inset-bottom)-var(--app-viewport-bottom-occlusion,0px)))] pl-(--safe-area-inset-left)'>
          <div className='-mb-3 px-4 pt-3'>
            <Headless.CloseButton
              as={NavbarItem}
              aria-label='Close room menu'
              title='Close room menu'
            >
              <CloseMenuIcon />
            </Headless.CloseButton>
          </div>
          {children}
        </div>
      </Headless.DialogPanel>
    </Headless.Dialog>
  );
}

/**
 * The room's frame: its menu beside the conversation on a wide screen, in a
 * drawer on a phone. `header` draws the site's header above the room, given
 * the button that opens the drawer; `drawerLinks` adds the site's sections to
 * the drawer, given how to close it. A room outside the site passes neither.
 */
export function SidebarLayout({
  header,
  drawerLinks,
  navbar,
  sidebar,
  children,
}: React.PropsWithChildren<{
  header?: (roomMenu: React.ReactNode) => React.ReactNode;
  drawerLinks?: (close: () => void) => React.ReactNode;
  navbar: React.ReactNode;
  sidebar: React.ReactNode;
}>) {
  const [showSidebar, setShowSidebar] = useState(false);

  return (
    <div className='room-shell site-tokens fixed top-[var(--app-viewport-top,0px)] left-[var(--app-viewport-left,0px)] isolate flex h-[var(--app-viewport-height,100dvh)] w-[var(--app-viewport-width,100%)] flex-col overflow-hidden bg-white pt-(--safe-area-inset-top) pr-(--safe-area-inset-right) pb-[max(0px,calc(var(--safe-area-inset-bottom)-var(--app-viewport-bottom-occlusion,0px)))] pl-(--safe-area-inset-left) lg:bg-zinc-50 dark:bg-black dark:lg:bg-zinc-950'>
      {header && (
        <div className='room-site-header shrink-0'>
          {header(
            <button
              className='room-menu-trigger'
              type='button'
              aria-label='Open room menu'
              title='Open room menu'
              aria-haspopup='dialog'
              aria-expanded={showSidebar}
              onClick={() => setShowSidebar(true)}
            >
              <OpenMenuIcon />
            </button>,
          )}
        </div>
      )}

      <div className='relative flex min-h-0 flex-1 max-lg:flex-col'>
        {/* Sidebar on desktop */}
        <div className='absolute inset-y-0 left-0 w-64 max-lg:hidden'>
          {sidebar}
        </div>

        {/* Sidebar on mobile */}
        <MobileSidebar open={showSidebar} close={() => setShowSidebar(false)}>
          {sidebar}
          {drawerLinks && (
            <nav aria-label='Site sections' className='room-drawer-links'>
              {drawerLinks(() => setShowSidebar(false))}
            </nav>
          )}
        </MobileSidebar>

        {/* Navbar on mobile */}
        <header
          className={
            "room-mobile-toolbar relative z-50 flex shrink-0 items-center border-b-2 px-1 sm:px-4 lg:hidden" +
            (header ? " room-short-toolbar" : "")
          }
        >
          <div className='py-2'>
            <NavbarItem
              onClick={() => setShowSidebar(true)}
              aria-label='Open room menu'
              title='Open room menu'
            >
              <OpenMenuIcon />
            </NavbarItem>
          </div>
          {header && <SiteBrand />}
          <div className='min-w-0 flex-1'>{navbar}</div>
        </header>

        {/* Content */}
        <main className='flex min-h-0 flex-1 flex-col overflow-hidden lg:min-w-0 lg:py-2 lg:pr-2 lg:pl-64'>
          <div className='flex min-h-0 grow flex-col bg-white lg:border-2 lg:border-zinc-950 lg:px-10 lg:pb-2 dark:bg-black dark:lg:border-zinc-200'>
            <div className='mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col'>
              {children}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
