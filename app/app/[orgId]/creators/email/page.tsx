import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { saveEmailSettings } from "../crm-actions";

export const metadata = { title: "Email settings · Meravo" };

async function EmailSettings({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const [{ data: org }, { data: s }, { data: role }, { data: sends }] = await Promise.all([
    supabase.from("organizations").select("name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("email_settings").select("*").eq("org_id", orgId).maybeSingle(),
    supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle(),
    supabase.from("email_sends").select("status").eq("org_id", orgId).gte("created_at", new Date(Date.parse(new Date().toISOString()) - 30 * 86_400_000).toISOString()).limit(5000),
  ]);
  if (!org) notFound();
  const owner = role?.role === "owner";
  const count = (st: string) => (sends ?? []).filter((x) => x.status === st).length;
  const sent = (sends ?? []).filter((x) => ["sent", "delivered", "bounced", "complained"].includes(x.status)).length;
  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="creators" />
      <p className="mt-4 text-sm opacity-80"><Link href={`/app/${orgId}/creators`} className="underline">Affiliate operations</Link></p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Email settings</h1>
      <p className="page-summary">
        {!s ? "Email your approved creator messages from your own domain" : <>Sending is <strong>{s.enabled ? "on" : "off"}</strong> · {sent} sent in the last 30 days</>}
      </p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-3xl opacity-80">
          Replies come back into the inbox. Every email carries your postal address and an unsubscribe link (the law requires both);
          unsubscribes and spam complaints go straight to do-not-contact.
        </p>
      </details>
      {sp.saved === "1" && <p className="mt-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Saved.</p>}
      {s && (
        <p className="mt-4 text-sm">Last 30 days: <span className="font-semibold">{sent}</span> sent · {count("delivered")} delivered · {count("bounced")} bounced · {count("complained")} spam complaints · {count("failed") + count("blocked")} not sent.</p>
      )}

      <details className="mt-6 rounded-xl border border-current/15 p-4" open={!s}>
        <summary className="cursor-pointer font-medium">One-time setup (about 15 minutes)</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
          <li>Go to <span className="font-medium">resend.com</span> and sign up (free up to 3,000 emails a month).</li>
          <li>In Resend, click <span className="font-medium">Domains → Add domain</span>. Use a sub-domain of your brand, like <code>creators.yourbrand.com</code>, so creator emails never affect your main email. Add the DNS records it shows at your domain provider, then click <span className="font-medium">Verify</span>.</li>
          <li>In Resend, open <span className="font-medium">Receiving</span> and copy your receiving address domain (it looks like <code>abc123.resend.app</code>). That&apos;s the &ldquo;reply domain&rdquo; below.</li>
          <li>In Resend, open <span className="font-medium">Webhooks → Add endpoint</span>: URL <code>https://meravo.vercel.app/api/email/webhook</code>, events <code>email.received</code>, <code>email.delivered</code>, <code>email.bounced</code>, <code>email.complained</code>. Copy the signing secret.</li>
          <li>Ask Neil (or whoever runs Meravo) to put the Resend API key into Trigger.dev as <code>RESEND_API_KEY</code>, and the signing secret into Vercel as <code>RESEND_WEBHOOK_SECRET</code>.</li>
          <li>Fill in the form below and switch sending on.</li>
        </ol>
      </details>

      {org.is_demo ? <p className="mt-6 text-sm opacity-80">Switched off for the demo brand.</p> : !owner ? <p className="mt-6 text-sm opacity-80">Only a brand owner can change these settings.</p> : (
        <ActionForm action={saveEmailSettings.bind(null, orgId)} className="mt-6 grid max-w-2xl gap-3 text-sm sm:grid-cols-2">
          <label className="flex flex-col gap-1"><span className="font-medium">Sender name</span><input name="from_name" required maxLength={80} defaultValue={s?.from_name ?? ""} placeholder="Sam at Dew Co" className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Send from (on your verified domain)</span><input name="from_email" required defaultValue={s?.from_email ?? ""} placeholder="sam@creators.dewco.com" className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Reply domain (from Resend Receiving)</span><input name="reply_domain" required defaultValue={s?.reply_domain ?? ""} placeholder="abc123.resend.app" className={inputClass} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Most emails per day</span><input name="daily_limit" inputMode="numeric" defaultValue={s?.daily_limit ?? 40} className={inputClass} /></label>
          <label className="flex flex-col gap-1 sm:col-span-2"><span className="font-medium">Business postal address (shown in every email)</span><input name="postal_address" required maxLength={300} defaultValue={s?.postal_address ?? ""} placeholder="Dew Co, 1 Main St, Boston MA 02110, USA" className={inputClass} /></label>
          <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="enabled" defaultChecked={s?.enabled ?? false} /> <span>Sending is on</span></label>
          <p className="text-xs opacity-75 sm:col-span-2">Start low (about 40 a day) on a new domain: sending too much too soon lands in spam.</p>
          <div className="sm:col-span-2"><button className="primary-button">Save</button></div>
        </ActionForm>
      )}
    </>
  );
}

export default function EmailSettingsPage(props: PageProps<"/app/[orgId]/creators/email">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <EmailSettings params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
