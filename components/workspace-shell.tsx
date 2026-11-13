"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Wordmark, Icon } from "./identity";
import { signOut } from "@/app/app/actions";
import { resetDemo } from "@/app/demo/actions";
import { NumberColumns } from "./number-columns";

// The customer's path: start here → find what sells → make content → sell through creators → measure.
const groups = [
  {
    label: "Start here",
    links: [
      ["today", "Today"],
      ["data", "Your data"],
      ["connections", "Connections"],
      ["brand", "Brand memory"],
    ],
  },
  {
    label: "Run the account",
    links: [
      ["onboarding", "Onboarding"],
      ["plan", "Media plan"],
      ["changes", "Changes"],
      ["report", "Client report"],
    ],
  },
  {
    label: "Find what sells",
    links: [
      ["teardown", "Creative teardown"],
      ["discover", "Top content"],
      ["market", "Skincare sales"],
      ["library", "Content library"],
    ],
  },
  {
    label: "Make content that sells",
    links: [
      ["launch/priority", "SKU priority"],
      ["products", "Products"],
      ["launch", "Launch kit"],
      ["briefs", "Weekly briefs"],
      ["review", "Expert review"],
    ],
  },
  {
    label: "Sell through creators",
    links: [["creators", "Creators"]],
  },
  {
    label: "Measure",
    links: [
      ["tests", "Experiments"],
      ["economics", "Economics"],
      ["skills", "Ad account checks"],
    ],
  },
];

export function WorkspaceShell({
  orgId,
  orgName,
  demo,
  hide = [],
  children,
}: {
  orgId: string;
  orgName: string;
  /** Set when this is the shared demo brand. */
  demo?: { owner: boolean; anonymous: boolean } | null;
  /** Menu items to leave out (pages that are switched off for this account, e.g. the sales tracker before it runs). */
  hide?: string[];
  children: ReactNode;
}) {
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 701px)");
    const closeOnDesktop = () => {
      if (desktop.matches) drawer.current?.close();
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  const pathname = usePathname();
  const seg = pathname.split("/");
  // Two-part links (e.g. "launch/priority") win over their parent section.
  const deep = seg[3] && seg[4] ? `${seg[3]}/${seg[4]}` : null;
  const active = deep && groups.some((g) => g.links.some(([key]) => key === deep)) ? deep : seg[3] ?? "today";
  const current =
    groups.flatMap((g) => g.links).find(([key]) => key === active)?.[1] ??
    "Workspace";
  const navigation = (
    <>
      <div className="sidebar-logo">
        <Wordmark />
        <button
          className="mobile-close"
          aria-label="Close navigation"
          onClick={() => drawer.current?.close()}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <nav aria-label="Main navigation">
        {groups.map((g) => ({ ...g, links: g.links.filter(([key]) => !hide.includes(key)) })).filter((g) => g.links.length).map((group) => (
          <div className="nav-group" key={group.label}>
            <p>{group.label}</p>
            {group.links.map(([key, label]) => (
              <Link
                key={key}
                href={`/app/${orgId}/${key}`}
                aria-current={active === key ? "page" : undefined}
                onClick={() => drawer.current?.close()}
              >
                <Icon name={key} />
                <span>{label}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-footer">
          <Link href="/app" onClick={() => drawer.current?.close()}>
            Switch brand
          </Link>
          <form action={signOut}>
            <button>Sign out</button>
          </form>
        </div>
      </div>
    </>
  );
  return (
    <div className="workspace">
      <a className="skip-link" href="#workspace-content">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Workspace sidebar">
        {navigation}
      </aside>
      <dialog
        ref={drawer}
        className="mobile-drawer"
        aria-label="Workspace navigation"
        onClick={(event) => {
          if (event.target === event.currentTarget) drawer.current?.close();
        }}
      >
        <div className="drawer-content">{navigation}</div>
      </dialog>
      <div className="workspace-body">
        <header className="workspace-topbar">
          <div className="topbar-location">
            <button
              className="mobile-menu"
              aria-haspopup="dialog"
              aria-label="Open navigation"
              onClick={() => drawer.current?.showModal()}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            <span>{orgName}</span>
            <span aria-hidden="true">/</span>
            <strong>{current}</strong>
          </div>
          <div className="topbar-right">
            {active !== "data" && (
              <Link className="topbar-action secondary-button" href={`/app/${orgId}/data`}>
                Upload data
              </Link>
            )}
            <Link href="/app" className="brand-switch" aria-label={`${orgName}: switch brand`}>
              <span className="brand-avatar" aria-hidden="true">
                {orgName.slice(0, 1).toUpperCase()}
              </span>
              <span>
                <strong>{orgName}</strong>
                <small>{demo ? "Demo brand" : "Switch brand"}</small>
              </span>
              <Icon name="chevron" />
            </Link>
          </div>
        </header>
        {demo && (
          <div className="demo-banner" role="note">
            <p>
              <strong>Demo brand.</strong> Sample data only. AI, data collection and imports are switched off, and
              other visitors can see what you click.
            </p>
            <div className="demo-banner-actions">
              {demo.owner && (
                <form action={resetDemo.bind(null, orgId)}>
                  <button className="secondary-button" type="submit">Reset demo</button>
                </form>
              )}
              {demo.anonymous && (
                <form action={signOut}>
                  <button className="secondary-button" type="submit">Sign in with your brand</button>
                </form>
              )}
            </div>
          </div>
        )}
        {children}
        <NumberColumns />
      </div>
    </div>
  );
}
