"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Wordmark, Icon } from "./identity";
import { signOut } from "@/app/app/actions";
import { resetDemo } from "@/app/demo/actions";

// Three areas, matching how we explain Meravo: Find what sells, Make content that sells, Sell through creators.
const groups = [
  {
    label: "Workspace",
    links: [
      ["today", "Today"],
      ["data", "Upload your data"],
      ["brand", "Brand memory"],
      ["connections", "Connections"],
    ],
  },
  {
    label: "Find: what sells",
    links: [
      ["market", "Skincare sales"],
      ["discover", "Top content"],
      ["teardown", "Creative teardown"],
    ],
  },
  {
    label: "Make: content that sells",
    links: [
      ["launch/priority", "SKU priority"],
      ["products", "Products"],
      ["launch", "Launch kit"],
      ["briefs", "Weekly briefs"],
      ["library", "Content library"],
      ["review", "Expert review"],
    ],
  },
  {
    label: "Sell: creators & results",
    links: [
      ["creators", "Creators"],
      ["tests", "Experiments"],
      ["economics", "Economics"],
    ],
  },
];

export function WorkspaceShell({
  orgId,
  orgName,
  demo,
  children,
}: {
  orgId: string;
  orgName: string;
  /** Set when this is the shared demo brand. */
  demo?: { owner: boolean; anonymous: boolean } | null;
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
          ×
        </button>
      </div>
      <Link
        href="/app"
        className="brand-switch"
        onClick={() => drawer.current?.close()}
      >
        <span className="brand-avatar">
          {orgName.slice(0, 1).toUpperCase()}
        </span>
        <span>
          <strong>{orgName}</strong>
          <small>TikTok Shop workspace</small>
        </span>
        <span aria-hidden="true">⌄</span>
      </Link>
      <nav aria-label="Main navigation">
        {groups.map((group) => (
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
                {active === key && <span className="nav-dot" />}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="approval-note">
          <Icon name="review" />
          <span>
            Your brand. Your call.
            <small>Every activation needs your approval.</small>
          </span>
        </div>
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
              ☰
            </button>
            <span>{orgName}</span>
            <span aria-hidden="true">/</span>
            <strong>{current}</strong>
          </div>
          <Link
            className="topbar-action"
            href={`/app/${orgId}/data`}
          >
            Upload your data <Icon name="arrow" />
          </Link>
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
                  <button className="primary-button" type="submit">Sign in with your brand</button>
                </form>
              )}
            </div>
          </div>
        )}
        {children}
        <footer className="workspace-footer">
          <span>MERAVO / GROWTH, WITH EVIDENCE.</span>
          <span>Find → Make → Sell</span>
        </footer>
      </div>
    </div>
  );
}
